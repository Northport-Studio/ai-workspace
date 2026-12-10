/**
 * The way out for a mod's code that may use the network: an HTTP proxy (CONNECT for https, absolute-form for plain
 * http) that lets through only the hosts the mod lists under `needs` (`network: host`). A `script` step's job gets
 * HTTP_PROXY / HTTPS_PROXY / ALL_PROXY pointing here and, on Docker, a network with no way out but this proxy
 * (`DockerDriver.egressNetwork`); an `http` step (mods-http.ts) checks every hop with the same `resolveEgress`.
 *
 * A host is checked as a name (`hostAllowed`: a listed port must match, else only 443 and 80), then resolved here, and
 * the connection goes to the address that was checked (pinned), so a name that answers differently the next time
 * (DNS rebinding) cannot reach anything else. Every answer must be a public address: a private, loopback, link-local,
 * metadata or other non-public one is refused unless that address is itself listed (`network: 10.0.0.5`), or the
 * computer allows private addresses (`allowPrivate`, self-hosted computers) and it is not the metadata address. An
 * address written as a host (`127.0.0.1`, `2130706433`, `[::1]`) must be listed as itself. A refusal is a 403 with
 * `X-Yard-Egress: blocked` and an `egress_blocked` log line.
 */
import { lookup } from "node:dns/promises";
import { connect, createServer, isIP, type Server, type Socket } from "node:net";
import { classifyAddress } from "@yard/monitors";
import { hostAllowed } from "@yard/shared/mod";
import { log as runnerLog } from "./log.ts";

export interface EgressPolicy {
	/** The mod's `network:` hosts (`api.example.com`, `*.example.com`, `example.com:8443`, `10.0.0.5`). */
	allow: readonly string[];
	/** Private and loopback addresses may be reached by a listed name (self-hosted computers). Never the metadata address. */
	allowPrivate: boolean;
}

export type EgressResolve = (host: string) => Promise<{ address: string; family: number }[]>;
export type EgressLog = (event: string, fields: Record<string, unknown>) => void;

/** Why a host was not let through. */
export class EgressRefused extends Error {
	constructor(
		readonly host: string,
		readonly port: number,
		readonly reason: string,
	) {
		super(`Blocked: ${host}:${port} ${reason}`);
		this.name = "EgressRefused";
	}
}

const defaultResolve: EgressResolve = (host) => lookup(host, { all: true, verbatim: true });

const bare = (host: string) => (host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host);

/** The host as a URL reads it: lower case, no trailing dot, an address in its usual form (`2130706433` → `127.0.0.1`). */
export function normalizeHost(host: string): string | null {
	const raw = bare(host.trim());
	if (!raw || /[\s/\\?#@]/.test(raw)) return null;
	try {
		return bare(new URL(`http://${isIP(raw) === 6 ? `[${raw}]` : raw}/`).hostname).replace(/\.$/, "");
	} catch {
		return null;
	}
}

/** Whether the mod lists this host and port: 443 and 80 by the name alone, any other port only when listed with it. */
export function egressListed(host: string, port: number, allow: readonly string[]): boolean {
	const shown = isIP(host) === 6 ? `[${host}]` : host;
	const url = port === 443 ? `https://${shown}/` : port === 80 ? `http://${shown}/` : `https://${shown}:${port}/`;
	return hostAllowed(url, allow);
}

/** An address the mod lists as itself (no pattern): only that can open a non-public address to a mod. */
const listedAsItself = (address: string, allow: readonly string[]) => allow.some((entry) => normalizeHost(entry.split(/:(?=\d+$)/)[0] ?? "") === address);

/**
 * Checks one destination and answers the address to connect to. Refuses (`EgressRefused`) a host the mod does not
 * list, a name that does not resolve, and a name or address that is not public (see the top of this file).
 */
export async function resolveEgress(host: string, port: number, policy: EgressPolicy, resolve: EgressResolve = defaultResolve): Promise<{ host: string; address: string; family: number }> {
	const name = normalizeHost(host);
	if (!name) throw new EgressRefused(host, port, "is not a host name");
	if (!Number.isInteger(port) || port < 1 || port > 65535) throw new EgressRefused(name, port, "is not a port");
	if (!egressListed(name, port, policy.allow)) throw new EgressRefused(name, port, "is not under the mod's needs (network: …)");
	const literal = isIP(name);
	if (literal && !listedAsItself(name, policy.allow)) throw new EgressRefused(name, port, "is an address: list it as itself under needs to use it");
	let answers: { address: string; family: number }[];
	try {
		answers = literal ? [{ address: name, family: literal }] : await resolve(name);
	} catch (err) {
		throw new EgressRefused(name, port, `did not resolve (${err instanceof Error ? err.message : String(err)})`);
	}
	if (!answers.length) throw new EgressRefused(name, port, "did not resolve");
	for (const { address } of answers) {
		const kind = classifyAddress(address);
		if (kind === "public") continue;
		if (listedAsItself(address, policy.allow)) continue;
		if (policy.allowPrivate && kind !== "metadata") continue;
		throw new EgressRefused(name, port, `resolves to a ${kind.replace("_", "-")} address (${address})`);
	}
	return { host: name, address: answers[0]!.address, family: answers[0]!.family };
}

export interface EgressProxyOptions {
	policy: EgressPolicy;
	/** Where it listens: the egress network's gateway for a Docker job, else 127.0.0.1. */
	hostname?: string;
	port?: number;
	resolve?: EgressResolve;
	log?: EgressLog;
	/** Put on every log line: the workspace and mod. */
	context?: Record<string, unknown>;
}

export interface EgressProxy {
	hostname: string;
	port: number;
	/** `http://host:port`, for HTTP_PROXY and the like. */
	url: string;
	/** How many requests it refused. */
	readonly blocked: number;
	stop(): Promise<void>;
}

const MAX_HEAD = 16 * 1024;
const HEAD_TIMEOUT_MS = 10_000;
const MAX_CONNECTIONS = 64;
const HOP_HEADERS = /^(proxy-[a-z-]+|connection|keep-alive|te|trailer|upgrade)$/i;

function reply(socket: Socket, status: number, text: string, body: string, extra: Record<string, string> = {}): void {
	const headers = { "Content-Type": "text/plain; charset=utf-8", "Content-Length": String(Buffer.byteLength(body)), Connection: "close", ...extra };
	socket.end(`HTTP/1.1 ${status} ${text}\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n${body}`);
}

/** `host:port` of a CONNECT, `[v6]:port` included. */
function authority(target: string): { host: string; port: number } | null {
	const m = /^(\[[^\]]+\]|[^:[\]]+):(\d{1,5})$/.exec(target);
	return m ? { host: bare(m[1]!), port: Number(m[2]) } : null;
}

/** Starts the proxy. Each connection carries one CONNECT tunnel or one plain http request (`Connection: close`). */
export async function startEgressProxy(options: EgressProxyOptions): Promise<EgressProxy> {
	const { policy } = options;
	const resolve = options.resolve ?? defaultResolve;
	const write = options.log ?? ((event, fields) => runnerLog.warn(event, fields));
	const sockets = new Set<Socket>();
	let blocked = 0;

	const refuse = (client: Socket, err: EgressRefused, method: string) => {
		blocked++;
		write("egress_blocked", { ...options.context, method, host: err.host, port: err.port, reason: err.reason });
		reply(client, 403, "Forbidden", `${err.message}\n`, { "X-Yard-Egress": "blocked" });
	};

	/** Connects to the checked address; a failure before it is connected is a 502 to the client. */
	const open = (client: Socket, to: { host: string; address: string; family: number }, port: number, connected: (upstream: Socket) => void) => {
		let up = false;
		const upstream = connect({ host: to.address, port, family: to.family });
		upstream.once("connect", () => {
			up = true;
			connected(upstream);
		});
		upstream.once("error", (err) => {
			if (!up) reply(client, 502, "Bad Gateway", `${to.host}:${port}: ${err.message}\n`);
		});
	};

	const tunnel = (client: Socket, upstream: Socket, first: Buffer | null) => {
		sockets.add(upstream);
		upstream.on("close", () => sockets.delete(upstream));
		upstream.on("error", () => client.destroy());
		client.on("error", () => upstream.destroy());
		client.on("close", () => upstream.destroy());
		upstream.on("close", () => client.destroy());
		if (first?.length) upstream.write(first);
		client.pipe(upstream);
		upstream.pipe(client);
	};

	const handle = async (client: Socket, head: string, rest: Buffer) => {
		const [requestLine = "", ...lines] = head.split("\r\n");
		const [method = "", target = "", version = ""] = requestLine.split(" ");
		if (!/^HTTP\/1\.[01]$/.test(version)) return reply(client, 400, "Bad Request", "Not an HTTP/1 request.\n");
		if (method === "CONNECT") {
			const at = authority(target);
			if (!at) return reply(client, 400, "Bad Request", "CONNECT needs host:port.\n");
			let to: Awaited<ReturnType<typeof resolveEgress>>;
			try {
				to = await resolveEgress(at.host, at.port, policy, resolve);
			} catch (err) {
				if (err instanceof EgressRefused) return refuse(client, err, method);
				throw err;
			}
			return open(client, to, at.port, (upstream) => {
				client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
				tunnel(client, upstream, rest);
			});
		}
		let url: URL;
		try {
			url = new URL(target);
		} catch {
			return reply(client, 400, "Bad Request", "Ask for a whole http:// address, or CONNECT for https.\n");
		}
		if (url.protocol !== "http:") return reply(client, 400, "Bad Request", "Only http:// goes through as a plain request; https goes through CONNECT.\n");
		if (url.username || url.password) return reply(client, 400, "Bad Request", "No user name or password in the address.\n");
		const port = Number(url.port || 80);
		let to: Awaited<ReturnType<typeof resolveEgress>>;
		try {
			to = await resolveEgress(url.hostname, port, policy, resolve);
		} catch (err) {
			if (err instanceof EgressRefused) return refuse(client, err, method);
			throw err;
		}
		const headers = lines.filter((line) => {
			const name = line.slice(0, line.indexOf(":")).trim();
			return name && !HOP_HEADERS.test(name) && !/^host$/i.test(name);
		});
		const out = `${method} ${url.pathname}${url.search} HTTP/1.1\r\nHost: ${url.host}\r\n${headers.join("\r\n")}${headers.length ? "\r\n" : ""}Connection: close\r\n\r\n`;
		open(client, to, port, (upstream) => tunnel(client, upstream, Buffer.concat([Buffer.from(out, "latin1"), rest])));
	};

	const server: Server = createServer((client) => {
		if (sockets.size >= MAX_CONNECTIONS) {
			reply(client, 503, "Service Unavailable", "Too many connections.\n");
			return;
		}
		sockets.add(client);
		client.on("close", () => sockets.delete(client));
		client.on("error", () => client.destroy());
		client.setTimeout(HEAD_TIMEOUT_MS, () => client.destroy());
		let buffered = Buffer.alloc(0);
		const onData = (chunk: Buffer) => {
			buffered = Buffer.concat([buffered, chunk]);
			const end = buffered.indexOf("\r\n\r\n");
			if (end < 0) {
				if (buffered.length > MAX_HEAD) {
					client.off("data", onData);
					reply(client, 431, "Request Header Fields Too Large", "The request head is too large.\n");
				}
				return;
			}
			client.off("data", onData);
			client.pause();
			client.setTimeout(0);
			const head = buffered.subarray(0, end).toString("latin1");
			const rest = buffered.subarray(end + 4);
			handle(client, head, rest).catch((err: unknown) => reply(client, 502, "Bad Gateway", `${err instanceof Error ? err.message : String(err)}\n`));
		};
		client.on("data", onData);
	});

	const hostname = options.hostname ?? "127.0.0.1";
	await new Promise<void>((done, fail) => {
		server.once("error", fail);
		server.listen(options.port ?? 0, hostname, () => {
			server.off("error", fail);
			done();
		});
	});
	const address = server.address();
	const port = typeof address === "object" && address ? address.port : 0;
	return {
		hostname,
		port,
		url: `http://${isIP(hostname) === 6 ? `[${hostname}]` : hostname}:${port}`,
		get blocked() {
			return blocked;
		},
		stop: () =>
			new Promise<void>((done) => {
				for (const socket of sockets) socket.destroy();
				server.close(() => done());
			}),
	};
}
