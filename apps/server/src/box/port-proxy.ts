/**
 * Private previews (docs/previews.md): the runner's half. The API carries a visitor's HTTP request or WebSocket to
 * this runner as edge-tunnel frames on a `preview.open` stream; here it is sent to a port inside the box and the
 * answer goes back the same way.
 *
 * The runner never connects to a box's address: a box has no route from every runner (a runner in a container,
 * Docker Desktop), and a dev server usually listens on 127.0.0.1 only. Each TCP connection instead runs a small
 * relay inside the box (`docker exec … python3 -c RELAY <port>`) that connects to the port on the box's loopback and
 * pipes bytes over its stdin and stdout. HTTP is spoken by Bun's own client against a loopback listener of this
 * process (one per box and port, closed when idle) whose every connection is such a relay, so keep-alive reuses one
 * relay for many requests.
 */
import { windowsProcesses } from "../windows/procs.ts";
import type { Socket, TCPSocketListener } from "bun";
import type { BoxPort } from "@yard/shared/contract";
import { HOP_HEADERS, TUNNEL_WS_MESSAGE_BYTES, type TunnelFrame } from "@yard/shared/protocol";
import { headerPairs, InBody, OutBody } from "@yard/shared/tunnel-mux";
import type { StreamContext } from "../rpc.ts";
import { log } from "../log.ts";
import { type BoxDriver, type BoxSpec, type ExecHandle, runInBox } from "./driver.ts";

/** The one stream number on a `preview.open` stream: each link stream carries one exchange. */
export const PREVIEW_STREAM = 1;
/** A loopback listener with no connection for this long is closed. */
const IDLE_MS = 2 * 60_000;
/** Relays one box port may have at once (each is a `docker exec`). */
const MAX_RELAYS = 32;
/** How long a request waits for the server's status line. */
const RESPONSE_TIMEOUT_MS = 60_000;

/**
 * Connects to the port on the box's loopback (127.0.0.1, then ::1) and pipes stdin to it and it to stdout. Exits 2
 * when nothing answers there.
 */
const RELAY = `
import os, socket, sys, threading
port = int(sys.argv[1])
s = None
for host in ("127.0.0.1", "::1"):
    try:
        s = socket.create_connection((host, port), timeout=5)
        break
    except OSError:
        s = None
if s is None:
    sys.stderr.write("nothing listens on port %d\\n" % port)
    sys.exit(2)
s.settimeout(None)
def up():
    try:
        while True:
            data = os.read(0, 65536)
            if not data:
                break
            s.sendall(data)
    except OSError:
        pass
    try:
        s.shutdown(socket.SHUT_WR)
    except OSError:
        pass
threading.Thread(target=up, daemon=True).start()
try:
    while True:
        data = s.recv(65536)
        if not data:
            break
        os.write(1, data)
except OSError:
    pass
`;

/**
 * Lists listening TCP sockets with the process holding each: `/proc/net/tcp{,6}` for the sockets, `/proc/<pid>/fd`
 * for their owners. Sockets whose owner cannot be seen (another user's, outside the box) are left out. With a box id
 * (the process driver, where every box shares the host) only processes whose environment carries `YARD_BOX=<id>`
 * count. One JSON array on stdout.
 */
const PORTS = `
import json, os, sys
box = sys.argv[1] if len(sys.argv) > 1 else ""
socks = {}
for path in ("/proc/net/tcp", "/proc/net/tcp6"):
    try:
        lines = open(path).read().splitlines()[1:]
    except OSError:
        continue
    for line in lines:
        f = line.split()
        if len(f) < 10 or f[3] != "0A":
            continue
        addr, port = f[1].split(":")
        socks.setdefault(f[9], (int(port, 16), addr))
def name(addr):
    if len(addr) == 8:
        return ".".join(str(int(addr[i:i + 2], 16)) for i in (6, 4, 2, 0))
    if addr == "0" * 32:
        return "::"
    if addr == "0" * 24 + "01000000":
        return "::1"
    if addr.startswith("0000000000000000FFFF0000"):
        return name(addr[24:])
    return "::" + addr[-8:].lower()
def ppid(pid):
    try:
        stat = open("/proc/%d/stat" % pid).read()
        return int(stat[stat.rindex(")") + 2:].split()[1])
    except (OSError, ValueError, IndexError):
        return 0
def tagged(pid):
    try:
        return ("YARD_BOX=" + box).encode() in open("/proc/%d/environ" % pid, "rb").read().split(b"\\0")
    except OSError:
        return False
owners = {}
for entry in os.listdir("/proc"):
    if not entry.isdigit():
        continue
    pid = int(entry)
    try:
        fds = os.listdir("/proc/%d/fd" % pid)
    except OSError:
        continue
    for fd in fds:
        try:
            target = os.readlink("/proc/%d/fd/%s" % (pid, fd))
        except OSError:
            continue
        if target.startswith("socket:[") and target[8:-1] in socks:
            owners.setdefault(target[8:-1], pid)
out = {}
for inode, (port, addr) in socks.items():
    pid = owners.get(inode)
    if pid is None or (box and not tagged(pid)):
        continue
    if port in out:
        continue
    chain, at = [], ppid(pid)
    while at > 1 and len(chain) < 64:
        chain.append(at)
        at = ppid(at)
    try:
        cmd = open("/proc/%d/cmdline" % pid, "rb").read().replace(b"\\0", b" ").decode("utf-8", "replace").strip()
    except OSError:
        cmd = ""
    out[port] = {"port": port, "address": name(addr), "pid": pid, "ancestors": chain, "command": cmd[:300]}
print(json.dumps(sorted(out.values(), key=lambda p: p["port"])))
`;

/** The ports something in the box listens on. */
export async function listBoxPorts(driver: BoxDriver, spec: BoxSpec): Promise<BoxPort[]> {
	// Windows (direct mode): no /proc, and a process's environment (`YARD_BOX`) cannot be read from outside it. The
	// runner tracks what each box started by process tree, and Get-NetTCPConnection says who listens (`windows/procs.ts`).
	if (driver.name === "process" && process.platform === "win32") return windowsProcesses.ports(spec.id);
	const argv = ["python3", "-c", PORTS, ...(driver.name === "process" ? [spec.id] : [])];
	const res = await runInBox(driver, spec, argv, { timeoutMs: 15_000, maxBytes: 1024 * 1024 });
	if (res.code !== 0) throw new Error(res.stderr.trim().split("\n").at(-1) || `the port listing exited with ${res.code}`);
	return parseBoxPorts(res.stdout);
}

export function parseBoxPorts(text: string): BoxPort[] {
	let raw: unknown;
	try {
		raw = JSON.parse(text.trim().split("\n").at(-1) ?? "[]");
	} catch {
		return [];
	}
	if (!Array.isArray(raw)) return [];
	const out: BoxPort[] = [];
	for (const p of raw as Partial<BoxPort>[]) {
		if (typeof p?.port !== "number" || p.port < 1 || p.port > 65535) continue;
		out.push({
			port: p.port,
			address: String(p.address ?? "").slice(0, 64),
			pid: typeof p.pid === "number" ? p.pid : null,
			ancestors: Array.isArray(p.ancestors) ? p.ancestors.filter((n): n is number => Number.isInteger(n)).slice(0, 64) : [],
			command: String(p.command ?? "").slice(0, 300),
		});
	}
	return out;
}

interface Relay {
	exec: ExecHandle;
	/** Bytes from the server not yet taken by the loopback socket. */
	backlog: Uint8Array[];
	drained: (() => void) | null;
}

/** A loopback listener for one box port: every connection to it is a relay into the box. */
class Bridge {
	private relays = 0;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private readonly listener: TCPSocketListener<Relay | undefined>;

	constructor(
		private readonly driver: BoxDriver,
		private readonly spec: BoxSpec,
		private readonly port: number,
		private readonly onIdle: () => void,
	) {
		this.listener = Bun.listen<Relay | undefined>({
			hostname: "127.0.0.1",
			port: 0,
			socket: {
				open: (socket) => this.open(socket),
				data: (socket, data) => {
					const relay = socket.data;
					if (!relay?.exec.write) return;
					relay.exec.write(data);
				},
				drain: (socket) => {
					const relay = socket.data;
					if (!relay) return;
					this.flush(socket, relay);
				},
				close: (socket) => this.closed(socket),
				error: (socket) => this.closed(socket),
			},
		});
		this.arm();
	}

	get address(): string {
		return `127.0.0.1:${this.listener.port}`;
	}

	stop(): void {
		if (this.timer) clearTimeout(this.timer);
		this.listener.stop(true);
	}

	private arm(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = this.relays > 0 ? null : setTimeout(this.onIdle, IDLE_MS);
		this.timer?.unref?.();
	}

	private open(socket: Socket<Relay | undefined>): void {
		if (this.relays >= MAX_RELAYS) return void socket.end();
		this.relays += 1;
		this.arm();
		const exec = this.driver.exec(this.spec, ["python3", "-c", RELAY, String(this.port)], { interactive: true });
		const relay: Relay = { exec, backlog: [], drained: null };
		socket.data = relay;
		void (async () => {
			const reader = exec.stdout.getReader();
			try {
				for (;;) {
					const { done, value } = await reader.read();
					if (done) break;
					relay.backlog.push(value);
					this.flush(socket, relay);
					// The browser's side is slower than the box: wait for it before reading more.
					while (relay.backlog.length) await new Promise<void>((resolve) => (relay.drained = resolve));
				}
			} catch {
				// The relay went away; the socket closes below.
			} finally {
				socket.end();
			}
		})();
		void new Response(exec.stderr).text().then((text) => {
			if (text.trim()) log.info("preview_relay_stderr", { box: this.spec.id, port: this.port, text: text.trim().slice(0, 200) });
		});
	}

	private flush(socket: Socket<Relay | undefined>, relay: Relay): void {
		while (relay.backlog.length) {
			const chunk = relay.backlog[0]!;
			const written = socket.write(chunk);
			if (written < chunk.byteLength) {
				relay.backlog[0] = chunk.subarray(Math.max(0, written));
				return;
			}
			relay.backlog.shift();
		}
		relay.drained?.();
		relay.drained = null;
	}

	private closed(socket: Socket<Relay | undefined>): void {
		const relay = socket.data;
		if (!relay) return;
		socket.data = undefined;
		relay.backlog = [];
		relay.drained?.();
		relay.exec.closeStdin?.();
		// The relay ends by itself once both directions are closed; this is for one that hangs.
		setTimeout(() => relay.exec.kill(), 5_000).unref?.();
		this.relays -= 1;
		this.arm();
	}
}

/**
 * Request headers for the server in the box: it is browsed at `localhost:<port>`, as it would be on a laptop. Shared
 * by private previews (the API's frames) and published ports (`hosting/published.ts`), which reach `host` from outside.
 */
export function boxRequestHeaders(pairs: Iterable<[string, string]>, host: string, remoteAddr: string, port: number, givenProto?: "http" | "https"): Headers {
	const headers = new Headers();
	for (const [name, value] of pairs) if (!HOP_HEADERS.has(name.toLowerCase()) && name.toLowerCase() !== "host") headers.append(name, value);
	const proto = givenProto ?? (headers.get("x-forwarded-proto") === "http" ? "http" : "https");
	const external = `${proto}://${host}`;
	const local = `http://localhost:${port}`;
	headers.set("host", `localhost:${port}`);
	headers.set("x-forwarded-host", host);
	headers.set("x-forwarded-proto", proto);
	headers.set("x-forwarded-for", remoteAddr);
	// Frameworks compare Origin with Host (CSRF checks, SvelteKit's form actions): both say localhost.
	const origin = headers.get("origin");
	if (origin === external) headers.set("origin", local);
	const referer = headers.get("referer");
	if (referer?.startsWith(`${external}/`)) headers.set("referer", local + referer.slice(external.length));
	return headers;
}

const requestHeaders = (frame: Extract<TunnelFrame, { type: "open" }>, port: number) => boxRequestHeaders(frame.headers, frame.host, frame.remoteAddr, port);

/** Response headers for the visitor: a redirect to localhost goes to the preview's own host; cookies lose a localhost domain. */
export function boxResponseHeaders(res: Response, host: string, proto: string, port: number): [string, string][] {
	const out: [string, string][] = [];
	for (const [name, value] of headerPairs(res.headers, HOP_HEADERS)) {
		const n = name.toLowerCase();
		if (n === "location") {
			out.push([name, value.replace(new RegExp(`^https?://(localhost|127\\.0\\.0\\.1|\\[::1\\]|0\\.0\\.0\\.0):${port}(?=/|$)`, "i"), `${proto}://${host}`)]);
		} else if (n === "set-cookie") {
			out.push([name, value.replace(/;\s*domain=(localhost|127\.0\.0\.1)\s*(?=;|$)/i, "")]);
		} else out.push([name, value]);
	}
	// Bun's client joins several Set-Cookie headers into one entry only for `get`; `headerPairs` keeps them apart.
	return out;
}

const plain = (stream: StreamContext, status: number, text: string) => {
	stream.write({ type: "response", stream: PREVIEW_STREAM, status, headers: [["content-type", "text/plain; charset=utf-8"]] } satisfies TunnelFrame);
	stream.write({ type: "data", stream: PREVIEW_STREAM, data: Buffer.from(text).toString("base64") } satisfies TunnelFrame);
	stream.write({ type: "end", stream: PREVIEW_STREAM } satisfies TunnelFrame);
	stream.end();
};

/** Serves preview exchanges for this runner's boxes. */
export class BoxPortProxy {
	private readonly bridges = new Map<string, Bridge>();

	constructor(private readonly driver: BoxDriver) {}

	private bridge(spec: BoxSpec, port: number): Bridge {
		const key = `${spec.id}:${port}`;
		let bridge = this.bridges.get(key);
		if (!bridge) {
			bridge = new Bridge(this.driver, spec, port, () => {
				this.bridges.get(key)?.stop();
				this.bridges.delete(key);
			});
			this.bridges.set(key, bridge);
		}
		return bridge;
	}

	/** Where this process reaches a box's port: a loopback listener whose every connection is a relay into the box. */
	address(spec: BoxSpec, port: number): string {
		return this.bridge(spec, port).address;
	}

		/** Forgets a box's listeners (it is going away). */
	forget(boxId: string): void {
		for (const [key, bridge] of this.bridges) {
			if (!key.startsWith(`${boxId}:`)) continue;
			bridge.stop();
			this.bridges.delete(key);
		}
	}

	stopAll(): void {
		for (const bridge of this.bridges.values()) bridge.stop();
		this.bridges.clear();
	}

	/** One `preview.open` stream: waits for its `open` frame, then serves it. */
	serve(spec: BoxSpec, port: number, stream: StreamContext): void {
		let started = false;
		let request: InBody | null = null;
		let response: OutBody | null = null;
		let socket: WebSocket | null = null;
		let ended = false;
		const abort = new AbortController();
		const send = (frame: TunnelFrame) => {
			if (!ended) stream.write(frame);
		};
		const finish = () => {
			if (ended) return;
			ended = true;
			stream.end();
		};
		stream.onEnd(() => {
			ended = true;
			abort.abort();
			request?.error("closed");
			response?.abort();
			if (socket && socket.readyState <= WebSocket.OPEN) socket.close(1001, "the visitor went away");
		});
		stream.onData((chunk) => {
			const frame = chunk as TunnelFrame;
			switch (frame?.type) {
				case "open":
					if (started) return;
					started = true;
					if (frame.websocket) socket = this.openSocket(spec, port, frame, send, finish);
					else {
						request = new InBody(send, PREVIEW_STREAM);
						void this.openRequest(spec, port, frame, request, (out) => (response = out), send, finish, abort.signal);
					}
					return;
				case "data":
					return request?.push(frame.data);
				case "end":
					return request?.end();
				case "window":
					return response?.grant(frame.bytes);
				case "reset":
					abort.abort();
					request?.error(frame.reason ?? "reset");
					response?.abort();
					return finish();
				case "ws.frame":
					if (socket?.readyState === WebSocket.OPEN) {
						const bytes = Buffer.from(frame.data, "base64");
						socket.send(frame.binary ? bytes : bytes.toString("utf8"));
					}
					return;
				case "ws.close":
					if (socket && socket.readyState <= WebSocket.OPEN) socket.close(frame.code && (frame.code === 1000 || frame.code >= 3000) ? frame.code : 1000, frame.reason);
					return finish();
				default:
					return;
			}
		});
	}

	private async openRequest(spec: BoxSpec, port: number, frame: Extract<TunnelFrame, { type: "open" }>, request: InBody, setResponse: (out: OutBody) => void, send: (frame: TunnelFrame) => void, finish: () => void, signal: AbortSignal): Promise<void> {
		const headers = requestHeaders(frame, port);
		const proto = headers.get("x-forwarded-proto")!;
		const hasBody = !["GET", "HEAD"].includes(frame.method.toUpperCase());
		if (!hasBody) request.end();
		const bridge = this.bridge(spec, port);
		const timeout = AbortSignal.any([signal, AbortSignal.timeout(RESPONSE_TIMEOUT_MS)]);
		let res: Response;
		try {
			res = await fetch(`http://${bridge.address}${frame.path}`, {
				method: frame.method,
				headers,
				body: hasBody ? request.readable : undefined,
				redirect: "manual",
				signal: timeout,
				// Bun streams a request body with this set.
				duplex: "half",
				decompress: false,
				keepalive: true,
			} as RequestInit);
		} catch (err) {
			if (signal.aborted) return finish();
			const message = err instanceof Error ? err.message : String(err);
			log.info("preview_request_failed", { box: spec.id, port, error: message.slice(0, 200) });
			send({ type: "response", stream: PREVIEW_STREAM, status: 502, headers: [["content-type", "text/plain; charset=utf-8"], ["x-yard-preview", "unreachable"]] });
			send({ type: "data", stream: PREVIEW_STREAM, data: Buffer.from(`Nothing answers on port ${port} in this project's box.`).toString("base64") });
			send({ type: "end", stream: PREVIEW_STREAM });
			return finish();
		}
		send({ type: "response", stream: PREVIEW_STREAM, status: res.status, headers: boxResponseHeaders(res, frame.host, proto, port) });
		const out = new OutBody(send, PREVIEW_STREAM);
		setResponse(out);
		try {
			await out.pump(frame.method.toUpperCase() === "HEAD" ? null : res.body);
		} catch {
			send({ type: "reset", stream: PREVIEW_STREAM, reason: "the server's answer broke off" });
		}
		finish();
	}

	private openSocket(spec: BoxSpec, port: number, frame: Extract<TunnelFrame, { type: "open" }>, send: (frame: TunnelFrame) => void, finish: () => void): WebSocket {
		const bridge = this.bridge(spec, port);
		const protocols = (frame.headers.find(([n]) => n.toLowerCase() === "sec-websocket-protocol")?.[1] ?? "")
			.split(",")
			.map((p) => p.trim())
			.filter(Boolean);
		const headers: Record<string, string> = {};
		requestHeaders(frame, port).forEach((value, name) => {
			if (name !== "sec-websocket-protocol") headers[name] = value;
		});
		const socket = new WebSocket(`ws://${bridge.address}${frame.path}`, { headers, protocols } as never);
		socket.binaryType = "arraybuffer";
		let opened = false;
		socket.addEventListener("open", () => {
			opened = true;
			send({ type: "ws.open", stream: PREVIEW_STREAM, ...(socket.protocol ? { protocol: socket.protocol } : {}) });
		});
		socket.addEventListener("message", (event) => {
			const binary = typeof event.data !== "string";
			const bytes = binary ? Buffer.from(event.data as ArrayBuffer) : Buffer.from(event.data as string, "utf8");
			if (bytes.byteLength > TUNNEL_WS_MESSAGE_BYTES) return socket.close(1009, "message too big for a preview");
			send({ type: "ws.frame", stream: PREVIEW_STREAM, binary, data: bytes.toString("base64") });
		});
		socket.addEventListener("close", (event) => {
			if (!opened) send({ type: "response", stream: PREVIEW_STREAM, status: 502, headers: [["content-type", "text/plain; charset=utf-8"]] }), send({ type: "end", stream: PREVIEW_STREAM });
			else send({ type: "ws.close", stream: PREVIEW_STREAM, code: event.code, reason: event.reason.slice(0, 123) });
			finish();
		});
		return socket;
	}
}
