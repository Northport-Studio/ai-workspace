import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import type { Socket } from "bun";
import { DockerDriver } from "./docker.ts";
import type { BoxSpec, ExecHandle } from "./driver.ts";
import { runInBox } from "./driver.ts";
import { Demuxer, DockerEngine, dockerSocket, type EngineStats, planFromExecArgs, statsRow } from "./engine.ts";

/** A multiplexed frame: 8-byte header (stream, 0, 0, 0, big-endian length), then the payload. */
function frame(stream: 1 | 2, payload: string): Uint8Array {
	const body = new TextEncoder().encode(payload);
	const out = new Uint8Array(8 + body.length);
	out[0] = stream;
	new DataView(out.buffer).setUint32(4, body.length);
	out.set(body, 8);
	return out;
}

/**
 * A fake Docker daemon on a unix socket, speaking the endpoints `engine.ts` calls. `Bun.serve` cannot hand over a
 * hijacked connection the way `POST /exec/{id}/start` does, so it is plain HTTP/1.1 on `Bun.listen`. The command an
 * exec runs decides what it does: `print <stdout> <stderr> <code>`, `cat` (echoes stdin once it is closed), `hang`.
 */
function fakeDaemon(path: string) {
	const created: Record<string, unknown>[] = [];
	const execs = new Map<string, { cmd: string[]; code: number }>();
	const stats: Record<string, EngineStats> = {};
	type Conn = { buf: Buffer; hijacked: null | { cmd: string[]; stdin: Buffer } };
	const respond = (socket: Socket<Conn>, status: number, body: unknown) => {
		const text = typeof body === "string" ? body : JSON.stringify(body);
		socket.write(`HTTP/1.1 ${status} X\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(text)}\r\nConnection: close\r\n\r\n${text}`);
		socket.end();
	};
	const route = (socket: Socket<Conn>, method: string, url: string, body: string) => {
		const [path] = url.split("?");
		let m: RegExpMatchArray | null;
		if (path === "/_ping") return respond(socket, 200, "OK");
		if ((m = path!.match(/^\/containers\/([^/]+)\/exec$/)) && method === "POST") {
			if (m[1] === "yard-stopped") return respond(socket, 409, { message: "container yard-stopped is not running" });
			const spec = JSON.parse(body) as { Cmd: string[] };
			created.push(spec);
			const id = `e${execs.size + 1}`;
			// Past the shared-umask wrapper (`sh -c 'umask 002; exec "$@"' sh …`).
			const cmd = spec.Cmd[0] === "sh" && spec.Cmd[1] === "-c" ? spec.Cmd.slice(4) : spec.Cmd;
			execs.set(id, { cmd, code: 0 });
			return respond(socket, 201, { Id: id });
		}
		if ((m = path!.match(/^\/exec\/([^/]+)\/start$/))) {
			const exec = execs.get(m[1]!)!;
			socket.write("HTTP/1.1 101 UPGRADED\r\nContent-Type: application/vnd.docker.multiplexed-stream\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n");
			socket.data.hijacked = { cmd: exec.cmd, stdin: Buffer.alloc(0) };
			const [name, ...args] = exec.cmd;
			if (name === "print") {
				// One frame cut across writes, to make the client put it back together.
				const all = Buffer.concat([frame(1, args[0]!), frame(2, args[1]!), frame(1, "!")]);
				socket.write(all.subarray(0, 5));
				setTimeout(() => {
					socket.write(all.subarray(5, 11));
					socket.write(all.subarray(11));
					exec.code = Number(args[2]);
					socket.end();
				}, 5);
			}
			return;
		}
		if ((m = path!.match(/^\/exec\/([^/]+)\/json$/))) return respond(socket, 200, { Running: false, ExitCode: execs.get(m[1]!)!.code });
		if ((m = path!.match(/^\/containers\/([^/]+)\/stats$/))) {
			const doc = stats[decodeURIComponent(m[1]!)];
			return doc ? respond(socket, 200, doc) : respond(socket, 404, { message: "No such container" });
		}
		respond(socket, 404, { message: `unknown ${method} ${path}` });
	};
	const server = Bun.listen<Conn>({
		unix: path,
		// Docker reads the client's half-close as the end of stdin, and still answers.
		allowHalfOpen: true,
		socket: {
			open(socket) {
				socket.data = { buf: Buffer.alloc(0), hijacked: null };
			},
			data(socket, chunk) {
				if (socket.data.hijacked) {
					socket.data.hijacked.stdin = Buffer.concat([socket.data.hijacked.stdin, chunk]);
					return;
				}
				socket.data.buf = Buffer.concat([socket.data.buf, chunk]);
				const end = socket.data.buf.indexOf("\r\n\r\n");
				if (end < 0) return;
				const head = socket.data.buf.subarray(0, end).toString("latin1").split("\r\n");
				const length = Number(head.find((h) => /^content-length:/i.test(h))?.split(":")[1] ?? 0);
				const rest = socket.data.buf.subarray(end + 4);
				if (rest.length < length) return;
				const [method, url] = head[0]!.split(" ");
				socket.data.buf = Buffer.alloc(0);
				route(socket, method!, url!, rest.subarray(0, length).toString("utf8"));
			},
			// The client closed its write side: the end of stdin.
			end(socket) {
				const h = socket.data.hijacked;
				if (h?.cmd[0] === "cat") {
					socket.write(frame(1, h.stdin.toString("utf8")));
					socket.end();
				}
			},
		},
	});
	return { server, created, stats };
}

const dir = mkdtempSync(join(tmpdir(), "yard-engine-"));
const socketPath = join(dir, "docker.sock");
let daemon: ReturnType<typeof fakeDaemon>;
beforeAll(() => {
	daemon = fakeDaemon(socketPath);
});
afterAll(() => {
	daemon.server.stop(true);
	rmSync(dir, { recursive: true, force: true });
});

async function collect(handle: ExecHandle) {
	const [stdout, stderr, code] = await Promise.all([new Response(handle.stdout).text(), new Response(handle.stderr).text(), handle.exited]);
	return { stdout, stderr, code };
}

const noCli = () => {
	throw new Error("the CLI should not run");
};

describe("exec over the Engine API", () => {
	test("stdout and stderr are split from the multiplexed stream, frames cut anywhere, and the exit code read after", async () => {
		const engine = new DockerEngine(socketPath);
		const res = await collect(engine.exec({ container: "yard-ws-ws_1", cmd: ["print", "out", "err", "3"], env: [] }, undefined, noCli));
		expect(res).toEqual({ stdout: "out!", stderr: "err", code: 3 });
	});

	test("stdin is written and its end reaches the command", async () => {
		const engine = new DockerEngine(socketPath);
		const text = "héllo\n".repeat(20_000);
		const res = await collect(engine.exec({ container: "yard-ws-ws_1", cmd: ["cat"], env: [] }, text, noCli));
		expect(res).toEqual({ stdout: text, stderr: "", code: 0 });
	});

	test("a container that is not running fails as `docker exec` does", async () => {
		const res = await collect(new DockerEngine(socketPath).exec({ container: "yard-stopped", cmd: ["true"], env: [] }, undefined, noCli));
		expect(res).toEqual({ stdout: "", stderr: "Error response from daemon: container yard-stopped is not running\n", code: 1 });
	});

	test("kill drops the connection and reports the signal", async () => {
		const handle = new DockerEngine(socketPath).exec({ container: "yard-ws-ws_1", cmd: ["hang"], env: [] }, undefined, noCli);
		await Bun.sleep(30);
		handle.kill();
		expect(await collect(handle)).toEqual({ stdout: "", stderr: "", code: 143 });
	});

	test("without an answering socket the CLI runs, and its output comes through", async () => {
		let ran = 0;
		const cli = (): ExecHandle => {
			ran++;
			return { stdout: new Response("from cli").body!, stderr: new Response("").body!, exited: Promise.resolve(7), kill: () => {} };
		};
		expect(await collect(new DockerEngine(join(dir, "missing.sock")).exec({ container: "c", cmd: ["x"], env: [] }, undefined, cli))).toEqual({ stdout: "from cli", stderr: "", code: 7 });
		expect(await collect(new DockerEngine(null).exec({ container: "c", cmd: ["x"], env: [] }, "in", cli))).toEqual({ stdout: "from cli", stderr: "", code: 7 });
		expect(ran).toBe(2);
	});

	test("the driver sends what `docker exec` would run: user, working directory, environment and the umask wrapper", async () => {
		const spec = { id: "ws-ws_1", workspaceId: "ws_1", home: "/var/lib/yard/home/yws-1", workdir: "/var/lib/yard/home/yws-1", gid: 61000, member: { id: "u", user: "ym-1-a", uid: 62005, dir: "/x" } } as BoxSpec;
		const driver = new DockerDriver("yard-box:latest", async () => ({ code: 0, stdout: "", stderr: "" }), undefined, () => null, "", undefined, new DockerEngine(socketPath));
		const before = daemon.created.length;
		const res = await runInBox(driver, spec, ["cat"], { stdin: "data", env: { A: "1" }, cwd: "/var/lib/yard/home/yws-1/app" });
		expect(res).toMatchObject({ code: 0, stdout: "data" });
		expect(daemon.created[before]).toMatchObject({
			AttachStdin: true,
			Tty: false,
			User: "62005:61000",
			WorkingDir: "/var/lib/yard/home/yws-1/app",
			Cmd: ["sh", "-c", 'umask 002; exec "$@"', "sh", "cat"],
		});
		expect(daemon.created[before]!.Env).toEqual(expect.arrayContaining(["HOME=/home/members/ym-1-a/home", "USER=ym-1-a", "A=1"]));
	});

	test("`docker exec` arguments become the request's fields; an unknown flag keeps the CLI", () => {
		expect(planFromExecArgs(["exec", "-i", "-u", "1:2", "-w", "/w", "-e", "A=1", "yard-ws-1", "ls", "-l"])).toEqual({ container: "yard-ws-1", cmd: ["ls", "-l"], env: ["A=1"], workdir: "/w", user: "1:2" });
		expect(planFromExecArgs(["exec", "-t", "yard-ws-1", "ls"])).toBeNull();
	});

	test("a header and its payload split over many chunks come out whole", () => {
		const got: string[] = [];
		const demux = new Demuxer((stream, payload) => got.push(`${stream}:${new TextDecoder().decode(payload)}`));
		const all = Buffer.concat([frame(1, "abc"), frame(2, ""), frame(2, "de"), frame(1, "f")]);
		for (const byte of all) demux.push(new Uint8Array([byte]));
		expect(got).toEqual(["stdout:abc", "stderr:de", "stdout:f"]);
	});
});

describe("stats over the Engine API", () => {
	// Shaped as Docker's API reference documents `GET /containers/{id}/stats?stream=false` on cgroup v2.
	const doc: EngineStats = {
		read: "2026-12-08T10:00:01.5Z",
		cpu_stats: { cpu_usage: { total_usage: 2_400_000_000 }, system_cpu_usage: 100_000_000_000, online_cpus: 4 },
		precpu_stats: { cpu_usage: { total_usage: 2_000_000_000 }, system_cpu_usage: 98_000_000_000 },
		memory_stats: { usage: 1_100_000_000, limit: 2_147_483_648, stats: { inactive_file: 100_000_000 } },
		networks: { eth0: { rx_bytes: 1170, tx_bytes: 126 }, eth1: { rx_bytes: 30, tx_bytes: 4 } },
		pids_stats: { current: 12 },
	};

	test("the CLI's figures: CPU over both samples times the CPUs, memory without the inactive page cache", () => {
		expect(statsRow("yard-ws-ws_1", doc)).toEqual({ name: "yard-ws-ws_1", cpuPercent: 80, memBytes: 1_000_000_000, memLimitBytes: 2_147_483_648, netRxBytes: 1200, netTxBytes: 130, pids: 12 });
		// A stopped container answers with an empty reading.
		expect(statsRow("x", { read: "0001-01-01T00:00:00Z" })).toBeNull();
	});

	test("only running containers that exist are listed", async () => {
		daemon.stats["yard-ws-ws_1"] = doc;
		daemon.stats["yard-ws-ws_2"] = { read: "0001-01-01T00:00:00Z" };
		const rows = await new DockerEngine(socketPath).stats(["yard-ws-ws_1", "yard-ws-ws_2", "yard-ws-gone"]);
		expect(rows.map((r) => r.name)).toEqual(["yard-ws-ws_1"]);
	});
});

describe("which socket the CLI uses", () => {
	test("DOCKER_HOST, then the current context, then the default socket; anything not unix keeps the CLI", () => {
		const home = join(dir, "home");
		expect(dockerSocket({ DOCKER_HOST: "unix:///run/user/1000/docker.sock" }, home)).toBe("/run/user/1000/docker.sock");
		expect(dockerSocket({ DOCKER_HOST: "tcp://10.0.0.2:2376" }, home)).toBeNull();
		expect(dockerSocket({ DOCKER_HOST: "ssh://me@box" }, home)).toBeNull();
		expect(dockerSocket({}, home)).toBe("/var/run/docker.sock");
		expect(dockerSocket({}, home, "win32")).toBeNull();
		const meta = join(home, ".docker", "contexts", "meta", createHash("sha256").update("desktop-linux").digest("hex"));
		mkdirSync(meta, { recursive: true });
		writeFileSync(join(meta, "meta.json"), JSON.stringify({ Name: "desktop-linux", Endpoints: { docker: { Host: "unix:///home/me/.docker/desktop/docker.sock" } } }));
		writeFileSync(join(home, ".docker", "config.json"), JSON.stringify({ currentContext: "desktop-linux" }));
		expect(dockerSocket({}, home)).toBe("/home/me/.docker/desktop/docker.sock");
		expect(dockerSocket({ DOCKER_CONTEXT: "remote" }, home)).toBeNull();
	});
});
