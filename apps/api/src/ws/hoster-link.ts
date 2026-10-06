import { randomToken, RequestError, sha256Hex } from "@yard/shared";
import {
	type HosterApiMethod,
	hosterApiMethods,
	type HosterEvent,
	hosterEvents,
	HOSTER_PROTOCOL_MIN,
	HOSTER_PROTOCOL_VERSION,
	type HosterHelloMessage,
	HosterLinkMessage,
	type HosterMethod,
	hosterMethods,
	LinkCloseCode,
} from "@yard/shared/protocol";
import type { z } from "zod";
import type { ServerWebSocket } from "bun";
import { and, eq, ne, sql } from "drizzle-orm";
import { hoster } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { hosterDomain } from "../lib/hoster-domain.ts";
import { verifyDeviceProof } from "../lib/runner-devices.ts";
import { pathMatcher, type WsData, type WsRoute } from "./router.ts";

const HELLO_TIMEOUT_MS = 5_000;
const PING_EVERY_MS = 10_000;
const SILENCE_MS = 35_000;

const CALL_TIMEOUT_MS = 30_000;

type HosterApiHandler<M extends HosterApiMethod> = (hosterId: string, params: z.output<(typeof hosterApiMethods)[M]["params"]>) => Promise<z.input<(typeof hosterApiMethods)[M]["result"]>>;
type HosterEventHandler<E extends HosterEvent> = (hosterId: string, payload: z.output<(typeof hosterEvents)[E]>) => void | Promise<void>;

/** Thrown when a hoster cannot be reached or refuses a call; maps to an HTTP status for route handlers. */
export class HosterCallError extends RequestError {
	constructor(code: string, message: string) {
		super(code === "hoster_offline" || code === "hoster_outdated" || code === "no_docker" || code === "not_on_branch" ? 409 : code === "timeout" ? 504 : code === "not_found" ? 404 : code === "invalid_params" || code === "refused" || code === "unknown_table" ? 400 : 502, code, message);
	}
}

interface Live {
	since: number;
	close: (code: number, reason: string) => void;
	send: ((message: HosterLinkMessage) => void) | null;
	protocol: number;
}

/**
 * Which hosters are connected right now, and RPC to them: the API calls
 * `hosterMethods`, a hoster calls `hosterApiMethods` and emits
 * `hosterEvents`. Held per API process, like the runner links.
 */
export class HosterLinks {
	private readonly online = new Map<string, Live>();
	private readonly pending = new Map<string, { hosterId: string; resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
	// biome-ignore lint/suspicious/noExplicitAny: handlers are stored type-erased and validated at dispatch
	private readonly apiHandlers = new Map<string, (hosterId: string, params: any) => unknown>();
	// biome-ignore lint/suspicious/noExplicitAny: as above
	private readonly eventHandlers = new Map<string, ((hosterId: string, payload: any) => unknown)[]>();
	private readonly statusListeners: ((hosterId: string, online: boolean) => void)[] = [];
	private nextId = 1;

	isOnline = (id: string) => this.online.has(id);
	/** Connected and new enough to run apps. */
	canRunApps = (id: string) => (this.online.get(id)?.protocol ?? 0) >= 2;

	attach(id: string, close: (code: number, reason: string) => void, send: ((message: HosterLinkMessage) => void) | null = null, protocol = HOSTER_PROTOCOL_VERSION) {
		const previous = this.online.get(id);
		previous?.close(4009, "superseded by a newer connection");
		if (previous) this.fail(id);
		this.online.set(id, { since: Date.now(), close, send, protocol });
		for (const l of this.statusListeners) l(id, true);
	}
	detach(id: string, close: (code: number, reason: string) => void) {
		if (this.online.get(id)?.close !== close) return;
		this.online.delete(id);
		this.fail(id);
		for (const l of this.statusListeners) l(id, false);
	}
	disconnect(id: string, reason: string) {
		this.online.get(id)?.close(LinkCloseCode.tokenRejected, reason);
	}
	onStatus(listener: (hosterId: string, online: boolean) => void) {
		this.statusListeners.push(listener);
	}

	private fail(id: string) {
		for (const [key, p] of this.pending) {
			if (p.hosterId !== id) continue;
			clearTimeout(p.timer);
			this.pending.delete(key);
			p.reject(new HosterCallError("hoster_offline", "The hoster disconnected."));
		}
	}

	/** Calls a method on a hoster; params and result are checked against the protocol. */
	async call<M extends HosterMethod>(hosterId: string, method: M, params: z.input<(typeof hosterMethods)[M]["params"]>, options: { timeoutMs?: number } = {}): Promise<z.output<(typeof hosterMethods)[M]["result"]>> {
		const live = this.online.get(hosterId);
		if (!live?.send) throw new HosterCallError("hoster_offline", "The hoster for these apps is offline.");
		if (live.protocol < 2) throw new HosterCallError("hoster_outdated", "This hoster is too old to run apps: update it (yard update) and start it again.");
		const send = live.send;
		const id = `h${this.nextId++}`;
		const result = await new Promise<unknown>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new HosterCallError("timeout", `The hoster did not answer ${method} in time.`));
			}, options.timeoutMs ?? CALL_TIMEOUT_MS);
			this.pending.set(id, { hosterId, resolve, reject, timer });
			send({ type: "rpc.req", id, method, params });
		});
		const parsed = hosterMethods[method].result.safeParse(result);
		if (!parsed.success) throw new HosterCallError("invalid_result", `The hoster returned an unexpected result for ${method}.`);
		return parsed.data as z.output<(typeof hosterMethods)[M]["result"]>;
	}

	handle<M extends HosterApiMethod>(method: M, handler: HosterApiHandler<M>): void {
		this.apiHandlers.set(method, handler);
	}

	on<E extends HosterEvent>(name: E, handler: HosterEventHandler<E>): void {
		const list = this.eventHandlers.get(name) ?? [];
		list.push(handler);
		this.eventHandlers.set(name, list);
	}

	/** One RPC or event frame from a greeted hoster. */
	async receive(hosterId: string, message: HosterLinkMessage): Promise<void> {
		const live = this.online.get(hosterId);
		if (!live) return;
		if (message.type === "rpc.res") {
			const p = this.pending.get(message.id);
			if (!p || p.hosterId !== hosterId) return;
			this.pending.delete(message.id);
			clearTimeout(p.timer);
			if (message.ok) p.resolve(message.result);
			else p.reject(new HosterCallError(message.error?.code ?? "hoster_error", message.error?.message ?? "The hoster reported an error."));
		} else if (message.type === "rpc.req") {
			const reply = (body: { ok: true; result: unknown } | { ok: false; error: { code: string; message: string } }) => live.send?.({ type: "rpc.res", id: message.id, ...body });
			const def = (hosterApiMethods as Record<string, { params: z.ZodType }>)[message.method];
			const handler = this.apiHandlers.get(message.method);
			if (!def || !handler) return reply({ ok: false, error: { code: "unknown_method", message: `unknown method ${message.method}` } });
			const params = def.params.safeParse(message.params);
			if (!params.success) return reply({ ok: false, error: { code: "invalid_params", message: params.error.issues[0]?.message ?? "invalid params" } });
			try {
				reply({ ok: true, result: await handler(hosterId, params.data) });
			} catch (err) {
				reply({ ok: false, error: { code: err instanceof RequestError ? err.code : "internal", message: err instanceof Error ? err.message : String(err) } });
			}
		} else if (message.type === "event") {
			const schema = (hosterEvents as Record<string, z.ZodType>)[message.name];
			const payload = schema?.safeParse(message.payload);
			if (!payload?.success) return;
			for (const handler of this.eventHandlers.get(message.name) ?? []) {
				try {
					await handler(hosterId, payload.data);
				} catch (err) {
					console.error(JSON.stringify({ tag: "hoster_event_failed", event: message.name, error: String(err) }));
				}
			}
		}
	}
}

interface Data {
	hosterId: string;
	greeted: boolean;
	hello: HosterHelloMessage | null;
	nonce: string | null;
	lastFrameAt: number;
	timers: ReturnType<typeof setTimeout>[];
	close: ((code: number, reason: string) => void) | null;
}

/**
 * `GET /ws/hoster` — where hosters connect, with the same framing as the
 * runner link: a bearer token at upgrade, then hello, a device challenge, and
 * welcome. A hoster is pinned to the first machine that proves itself;
 * another one is refused (4013) until an admin resets the device.
 */
export function hosterLinkRoute(deps: AppDeps): WsRoute<Data> {
	const send = (ws: ServerWebSocket<WsData>, message: HosterLinkMessage) => void ws.send(JSON.stringify(message));

	return {
		name: "hoster-link",
		match: pathMatcher("/ws/hoster"),

		async upgrade(req) {
			const header = req.headers.get("authorization") ?? "";
			const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
			if (!token) return new Response("missing token", { status: 401 });
			const [row] = await deps.db.select({ id: hoster.id }).from(hoster).where(eq(hoster.tokenHash, await sha256Hex(token)));
			return { hosterId: row?.id ?? "", greeted: false, hello: null, nonce: null, lastFrameAt: Date.now(), timers: [], close: null };
		},

		open(ws, data) {
			if (!data.hosterId) return ws.close(LinkCloseCode.tokenRejected, "token rejected");
			data.close = (code, reason) => ws.close(code, reason);
			data.timers.push(setTimeout(() => !data.greeted && ws.close(LinkCloseCode.helloTimeout, "no hello"), HELLO_TIMEOUT_MS));
		},

		async message(ws, data, raw) {
			data.lastFrameAt = Date.now();
			let message: HosterLinkMessage;
			try {
				const parsed = HosterLinkMessage.safeParse(JSON.parse(typeof raw === "string" ? raw : raw.toString("utf8")));
				if (!parsed.success) return data.greeted ? undefined : ws.close(LinkCloseCode.helloInvalid, "invalid frame");
				message = parsed.data;
			} catch {
				return;
			}
			if (data.greeted) {
				if (message.type === "ping") send(ws, { type: "pong", t: message.t });
				else if (message.type === "rpc.req" || message.type === "rpc.res" || message.type === "event") await deps.hosters.receive(data.hosterId, message);
				return;
			}
			if (!data.hello) {
				if (message.type !== "hello") return ws.close(LinkCloseCode.helloInvalid, "expected hello");
				if (message.protocol < HOSTER_PROTOCOL_MIN || message.protocol > HOSTER_PROTOCOL_VERSION) return ws.close(LinkCloseCode.versionMismatch, `protocol ${HOSTER_PROTOCOL_MIN}–${HOSTER_PROTOCOL_VERSION} required`);
				if (!message.device) return ws.close(LinkCloseCode.helloInvalid, "a hoster must prove its device");
				const domain = hosterDomain(deps.env, message.domain);
				if (!domain) return ws.close(LinkCloseCode.helloInvalid, "the hoster's domain must be a domain of its own, not the app's or a parent of it");
				message.domain = domain;
				data.hello = message;
				data.nonce = randomToken(24);
				return send(ws, { type: "challenge", nonce: data.nonce });
			}
			if (message.type !== "proof" || !data.nonce) return ws.close(LinkCloseCode.helloInvalid, "expected proof");
			const hello = data.hello;
			const device = hello.device!;
			if (!(await verifyDeviceProof(device, data.nonce, message.signature))) return ws.close(LinkCloseCode.deviceProofInvalid, "device proof did not verify");
			const [row] = await deps.db.select().from(hoster).where(eq(hoster.id, data.hosterId));
			if (!row) return ws.close(LinkCloseCode.tokenRejected, "token rejected");
			if (row.scope === "official" && row.domain && row.domain !== hello.domain) return ws.close(LinkCloseCode.helloInvalid, `this hoster is registered for ${row.domain}`);
			const [taken] = await deps.db.select({ id: hoster.id }).from(hoster).where(and(sql`lower(${hoster.domain}) = ${hello.domain}`, ne(hoster.id, row.id)));
			if (taken) return ws.close(LinkCloseCode.helloInvalid, "another hoster already serves this domain");
			const pinned = row.devicePublicKey;
			if (pinned && (pinned !== device.publicKey || row.deviceMachineIdHash !== device.machineIdHash)) {
				return ws.close(LinkCloseCode.deviceRejected, "this hoster is pinned to another machine; an admin can reset its device");
			}
			const saved = await deps.db
				.update(hoster)
				.set({
					domain: hello.domain,
					tlsMode: hello.tls,
					version: hello.version,
					capabilities: hello.capabilities,
					lastSeenAt: new Date(),
					...(pinned ? {} : { devicePublicKey: device.publicKey, deviceMachineIdHash: device.machineIdHash, deviceHostname: device.hostname, devicePinnedAt: new Date() }),
				})
				.where(eq(hoster.id, row.id))
				.then(() => true, () => false);
			// Two hosters saying the same domain at once: the unique index lets one in.
			if (!saved) return ws.close(LinkCloseCode.helloInvalid, "another hoster already serves this domain");
			data.greeted = true;
			deps.hosters.attach(row.id, data.close!, (m) => send(ws, m), hello.protocol);
			send(ws, { type: "welcome", hosterId: row.id, serverTime: new Date().toISOString() });
			data.timers.push(
				setInterval(() => {
					if (Date.now() - data.lastFrameAt > SILENCE_MS) return ws.close(LinkCloseCode.helloTimeout, "silent");
					send(ws, { type: "ping", t: Date.now() });
				}, PING_EVERY_MS),
			);
		},

		async close(_ws, data) {
			for (const t of data.timers) clearTimeout(t);
			if (data.greeted && data.close) {
				deps.hosters.detach(data.hosterId, data.close);
				await deps.db.update(hoster).set({ lastSeenAt: new Date() }).where(eq(hoster.id, data.hosterId)).catch(() => {});
			}
		},
	};
}
