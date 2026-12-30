/**
 * The proxy's request log, per app (A72 "Proxy" logs): Traefik writes one JSON line per request to
 * `<proxy dir>/access/access.log` (only the fields kept in `ACCESS_LOG_FIELDS`, no headers); the runner reads what is
 * new every second, finds the app by the router's name (`yard-<instance>-<port>…@file`) and adds a `proxy` line to that
 * app's log: `GET /path → 200 · 12 ms`. Query strings are dropped (they may hold tokens). The file is emptied once it
 * passes `MAX_BYTES`, so it never grows without bound.
 */
import { closeSync, existsSync, mkdirSync, openSync, readSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Where the proxy container writes it, and the fields it keeps. */
export const ACCESS_LOG_MOUNT = "/var/log/yard-proxy";
export const ACCESS_LOG_FIELDS = ["RouterName", "RequestMethod", "RequestPath", "DownstreamStatus", "Duration"] as const;
const MAX_BYTES = 20 * 1024 ** 2;
const POLL_MS = 1000;
/** At most this much is read per poll; a burst past it is skipped rather than held in memory. */
const MAX_READ = 2 * 1024 ** 2;

/** Traefik's `accessLog` block for the static config. */
export function accessLogConfig(): object {
	return {
		filePath: `${ACCESS_LOG_MOUNT}/access.log`,
		format: "json",
		fields: { defaultMode: "drop", names: Object.fromEntries(ACCESS_LOG_FIELDS.map((f) => [f, "keep"])), headers: { defaultMode: "drop" } },
	};
}

export interface ProxyRequestLine {
	router: string;
	text: string;
}

/** One access-log line as an app's log line, or null (not an app's router, or not JSON). */
export function parseAccessLine(raw: string): ProxyRequestLine | null {
	let j: Record<string, unknown>;
	try {
		j = JSON.parse(raw) as Record<string, unknown>;
	} catch {
		return null;
	}
	const router = typeof j.RouterName === "string" ? j.RouterName.replace(/@.*$/, "") : "";
	if (!router.startsWith("yard-")) return null;
	const method = typeof j.RequestMethod === "string" ? j.RequestMethod.slice(0, 10) : "?";
	const path = typeof j.RequestPath === "string" ? (j.RequestPath.split("?")[0] ?? "").slice(0, 300) : "";
	const status = typeof j.DownstreamStatus === "number" ? j.DownstreamStatus : 0;
	const ms = typeof j.Duration === "number" ? Math.round(j.Duration / 1e6) : null;
	return { router, text: `${method} ${path || "/"} → ${status || "?"}${ms !== null ? ` · ${ms} ms` : ""}` };
}

/** Which app a router serves: the router names start with `yard-<routerId(instanceId)>-`. */
export function instanceOfRouter(router: string, instanceIds: Iterable<string>): string | null {
	// The longest match wins: `yard-a-b-web` is `a-b`'s, not `a`'s.
	let best: { id: string; length: number } | null = null;
	for (const id of instanceIds) {
		const prefix = `yard-${id.toLowerCase().replace(/[^a-z0-9-]/g, "-")}-`;
		if (router.startsWith(prefix) && (!best || prefix.length > best.length)) best = { id, length: prefix.length };
	}
	return best?.id ?? null;
}

export interface AccessLogTailOptions {
	file: string;
	/** The instances there are logs for now. */
	instances: () => Iterable<string>;
	push: (instanceId: string, text: string) => void;
	pollMs?: number;
}

export class AccessLogTail {
	private offset = 0;
	private rest = "";
	private timer: ReturnType<typeof setInterval> | null = null;

	constructor(private readonly o: AccessLogTailOptions) {}

	/** Makes the file (the proxy only appends to one that is there) and starts reading from its end. */
	start(): void {
		mkdirSync(dirname(this.o.file), { recursive: true, mode: 0o755 });
		if (!existsSync(this.o.file)) writeFileSync(this.o.file, "", { mode: 0o644 });
		this.offset = statSync(this.o.file).size;
		this.timer ??= setInterval(() => this.poll(), this.o.pollMs ?? POLL_MS);
	}

	stop(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}

	/** Reads what was added since the last poll. */
	poll(): void {
		if (!existsSync(this.o.file)) return;
		const size = statSync(this.o.file).size;
		if (size < this.offset) this.offset = 0;
		if (size === this.offset) return;
		const start = Math.max(this.offset, size - MAX_READ);
		const buf = Buffer.alloc(size - start);
		const fd = openSync(this.o.file, "r");
		try {
			readSync(fd, buf, 0, buf.length, start);
		} finally {
			closeSync(fd);
		}
		this.offset = size;
		const lines = (this.rest + buf.toString("utf8")).split("\n");
		this.rest = lines.pop() ?? "";
		const ids = [...this.o.instances()];
		for (const raw of lines) {
			const line = raw ? parseAccessLine(raw) : null;
			if (!line) continue;
			const id = instanceOfRouter(line.router, ids);
			if (id) this.o.push(id, line.text);
		}
		if (size > MAX_BYTES) {
			truncateSync(this.o.file, 0);
			this.offset = 0;
			this.rest = "";
		}
	}
}
