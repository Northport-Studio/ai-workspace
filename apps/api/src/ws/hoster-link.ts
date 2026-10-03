import { randomToken, sha256Hex } from "@yard/shared";
import { HOSTER_PROTOCOL_VERSION, type HosterHelloMessage, HosterLinkMessage, LinkCloseCode } from "@yard/shared/protocol";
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

/** Which hosters are connected right now. Placement and app calls come with hoster.md's later steps. */
export class HosterLinks {
	private readonly online = new Map<string, { since: number; close: (code: number, reason: string) => void }>();
	isOnline = (id: string) => this.online.has(id);
	attach(id: string, close: (code: number, reason: string) => void) {
		this.online.get(id)?.close(4009, "superseded by a newer connection");
		this.online.set(id, { since: Date.now(), close });
	}
	detach(id: string, close: (code: number, reason: string) => void) {
		if (this.online.get(id)?.close === close) this.online.delete(id);
	}
	disconnect(id: string, reason: string) {
		this.online.get(id)?.close(LinkCloseCode.tokenRejected, reason);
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
				return;
			}
			if (!data.hello) {
				if (message.type !== "hello") return ws.close(LinkCloseCode.helloInvalid, "expected hello");
				if (message.protocol !== HOSTER_PROTOCOL_VERSION) return ws.close(LinkCloseCode.versionMismatch, `protocol ${HOSTER_PROTOCOL_VERSION} required`);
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
			deps.hosters.attach(row.id, data.close!);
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
