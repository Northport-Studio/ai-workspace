import { sha256Hex } from "@yard/shared";
import { LINK_PROTOCOL_VERSION, LinkCloseCode, LinkMessage } from "@yard/shared/protocol";
import type { ServerWebSocket } from "bun";
import { eq } from "drizzle-orm";
import { runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { RunnerSocket } from "../lib/link-registry.ts";
import { pathMatcher, type WsData, type WsRoute } from "./router.ts";

const HELLO_TIMEOUT_MS = 5_000;
const PING_EVERY_MS = 10_000;
/** Three missed pings: a runner that stopped answering is shown offline within about half a minute. */
const SILENCE_MS = 35_000;

interface LinkData {
	/** Empty when the token was not recognised; the socket is then closed with a code the runner understands. */
	runnerId: string;
	socket: RunnerSocket | null;
	greeted: boolean;
	lastFrameAt: number;
	helloTimer: ReturnType<typeof setTimeout> | null;
	pingTimer: ReturnType<typeof setInterval> | null;
}

/**
 * `GET /ws/runner` — where runners connect. The bearer token is checked at
 * upgrade (only its hash is stored); the runner must then say `hello` with a
 * compatible protocol version within five seconds.
 */
export function runnerLinkRoute(deps: AppDeps): WsRoute<LinkData> {
	const stop = (data: LinkData) => {
		if (data.helloTimer) clearTimeout(data.helloTimer);
		if (data.pingTimer) clearInterval(data.pingTimer);
	};

	return {
		name: "runner-link",
		match: pathMatcher("/ws/runner"),

		async upgrade(req) {
			const header = req.headers.get("authorization") ?? "";
			const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
			if (!token) return new Response("missing token", { status: 401 });
			const [row] = await deps.db.select({ id: runner.id }).from(runner).where(eq(runner.tokenHash, await sha256Hex(token)));
			// An unknown token is still upgraded and then closed with 4003: a plain HTTP 401 would look
			// like a network problem to the runner, and it would retry forever.
			return { runnerId: row?.id ?? "", socket: null, greeted: false, lastFrameAt: Date.now(), helloTimer: null, pingTimer: null };
		},

		open(ws, data) {
			if (!data.runnerId) return ws.close(LinkCloseCode.tokenRejected, "token rejected");
			data.socket = {
				send: (message) => void ws.send(JSON.stringify(message)),
				close: (code, reason) => ws.close(code, reason),
			};
			data.helloTimer = setTimeout(() => {
				if (!data.greeted) ws.close(LinkCloseCode.helloTimeout, "no hello");
			}, HELLO_TIMEOUT_MS);
		},

		async message(ws: ServerWebSocket<WsData>, data, raw) {
			data.lastFrameAt = Date.now();
			if (data.socket && data.greeted) deps.links.heard(data.runnerId, data.socket);
			let parsed: ReturnType<typeof LinkMessage.safeParse>;
			try {
				parsed = LinkMessage.safeParse(JSON.parse(typeof raw === "string" ? raw : raw.toString("utf8")));
			} catch {
				return;
			}
			if (!parsed.success) {
				if (!data.greeted) ws.close(LinkCloseCode.helloInvalid, "invalid hello");
				return;
			}
			const message = parsed.data;

			if (!data.greeted) {
				if (message.type !== "hello") return ws.close(LinkCloseCode.helloInvalid, "expected hello");
				if (message.protocol !== LINK_PROTOCOL_VERSION) return ws.close(LinkCloseCode.versionMismatch, `protocol ${LINK_PROTOCOL_VERSION} required`);
				if (data.helloTimer) clearTimeout(data.helloTimer);
				const attached = deps.links.attach(data.runnerId, data.socket!, { capabilities: message.capabilities, version: message.version, instance: message.instance });
				if (!attached.ok) {
					// Not greeted: closing it must not detach the connection that holds the link.
					return ws.close(LinkCloseCode.duplicate, `another runner with this token is connected (${attached.heldBy})`.slice(0, 120));
				}
				data.greeted = true;
				await deps.db.update(runner).set({ capabilities: message.capabilities, version: message.version, lastSeenAt: new Date() }).where(eq(runner.id, data.runnerId));
				data.socket!.send({ type: "welcome", runnerId: data.runnerId, serverTime: new Date().toISOString() });
				data.pingTimer = setInterval(() => {
					if (Date.now() - data.lastFrameAt > SILENCE_MS) return ws.close(LinkCloseCode.helloTimeout, "silent");
					data.socket!.send({ type: "ping", t: Date.now() });
				}, PING_EVERY_MS);
				return;
			}

			if (message.type === "ping") return data.socket!.send({ type: "pong", t: message.t });
			if (message.type === "pong") return deps.links.heard(data.runnerId, data.socket!, Math.max(0, Date.now() - message.t));
			await deps.links.receive(data.runnerId, message);
		},

		async close(_ws, data) {
			stop(data);
			if (data.socket && data.greeted) {
				deps.links.detach(data.runnerId, data.socket);
				await deps.db.update(runner).set({ lastSeenAt: new Date() }).where(eq(runner.id, data.runnerId)).catch(() => {});
			}
		},
	};
}
