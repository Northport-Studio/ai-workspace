import { compareVersions, randomToken, sha256Hex, VERSION_RE } from "@yard/shared";
import { LINK_MAX_FRAME_BYTES, LINK_PROTOCOL_MIN, LINK_PROTOCOL_VERSION, LinkCloseCode, type LinkHello, LinkMessage } from "@yard/shared/protocol";
import type { z } from "zod";
import type { ServerWebSocket } from "bun";
import { eq, or } from "drizzle-orm";
import { org, runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { linkFrame, type RunnerSocket } from "../lib/link-registry.ts";
import { verifyDeviceProof } from "../lib/runner-devices.ts";
import { completeSetup } from "../lib/runner-setup.ts";
import { pathMatcher, type WsData, type WsRoute } from "./router.ts";
import { forwardedClient } from "../lib/client-ip.ts";

/**
 * The oldest runner this API accepts on the link. An older one is closed with `versionMismatch` (fatal on every
 * runner: it stops reconnecting) and a reason that says how to update. Code behind it may assume this version.
 */
export const MIN_RUNNER_VERSION = "0.60.0";

/** Why a runner of `version` is refused (`runner_outdated`), or null when it may connect. */
export function runnerOutdated(version: string): string | null {
	if (VERSION_RE.test(version) && compareVersions(version, MIN_RUNNER_VERSION) >= 0) return null;
	// A WebSocket close reason holds at most 123 bytes: this is at most 112 (the version is cut to 20 ASCII characters).
	return `runner_outdated: Runner v${version.replace(/[^\x20-\x7e]/g, "?").slice(0, 20)} is older than ${MIN_RUNNER_VERSION}, the oldest supported. Update it: yard update`;
}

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
	/** Device pinning: the hello waiting for its proof, and the nonce it must sign. */
	hello: z.infer<typeof LinkHello> | null;
	nonce: string | null;
	/** Held until an admin decides about this machine (the change's id). */
	heldFor: string | null;
	/** Where the connection came from, for the admin's view of a device change. */
	ip: string | null;
	/** Connected with the runner's setup token (its hash): once greeted, it is handed the runner token in exchange. */
	setupHash: string | null;
	/** The worst event-loop lag the runner reported in its last pong (0.37.2 and up). */
	loopLagMs: number | null;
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

	const startPings = (ws: ServerWebSocket<WsData>, data: LinkData) => {
		if (data.pingTimer) return;
		data.pingTimer = setInterval(() => {
			if (Date.now() - data.lastFrameAt > SILENCE_MS) return ws.close(LinkCloseCode.silent, "silent");
			data.socket!.send({ type: "ping", t: Date.now() });
		}, PING_EVERY_MS);
	};

	/** The runner is who it says (and on a machine it may use): attach it and say welcome. */
	const greet = async (ws: ServerWebSocket<WsData>, data: LinkData, message: z.infer<typeof LinkHello>) => {
		if (data.helloTimer) clearTimeout(data.helloTimer);
		// The vault encryption key, kept only when the device key just proven (and pinned) signed it.
		const [pinned] = await deps.db.select().from(runner).where(eq(runner.id, data.runnerId));
		if (pinned && message.encryptionKey) await deps.vaults.acceptKey(pinned, message).catch((err) => console.error(JSON.stringify({ tag: "vault_key_failed", runnerId: data.runnerId, error: String(err) })));
		// Everything the welcome says is read first, so it follows the attach with no wait in between.
		const [listed] = await deps.db.select({ name: runner.name, scope: runner.scope, org: org.name }).from(runner).leftJoin(org, eq(org.id, runner.orgId)).where(eq(runner.id, data.runnerId));
		const directKeys = await deps.direct.publicKeys();
		const attached = deps.links.attach(data.runnerId, data.socket!, { capabilities: message.capabilities, version: message.version, instance: message.instance, protocol: message.protocol, previousExit: message.previousExit ?? null });
		if (message.previousExit) console.warn(JSON.stringify({ tag: "runner_previous_exit", runnerId: data.runnerId, version: message.version, ...message.previousExit }));
		if (!attached.ok) {
			// Not greeted: closing it must not detach the connection that holds the link.
			return ws.close(LinkCloseCode.duplicate, `another runner with this token is connected (${attached.heldBy})`.slice(0, 120));
		}
		data.greeted = true;
		data.socket!.send({ type: "welcome", runnerId: data.runnerId, serverTime: new Date().toISOString(), directKeys, webOrigins: deps.env.WEB_ORIGINS, ...listed });
		startPings(ws, data);
		// The first real connection swaps the setup token for the runner token (lib/runner-setup.ts).
		if (data.setupHash) void completeSetup(deps, data.runnerId, data.setupHash).catch((err) => console.error(JSON.stringify({ tag: "runner_setup_failed", runnerId: data.runnerId, error: String(err) })));
		// Its public address, when trusted proxies say it: Wake picks a relay behind the same one (v1/machines.ts wakePlan).
		await deps.db
			.update(runner)
			.set({ capabilities: message.capabilities, version: message.version, lastSeenAt: new Date(), ...(data.ip ? { lastPublicIp: data.ip } : {}) })
			.where(eq(runner.id, data.runnerId));
		// After the welcome: make the org's vault if it has none, and hand the runner the vault keys it holds.
		deps.vaults.connected(data.runnerId);
		// An upgraded install migrates by itself: the projects (and data jobs) that waited for this computer go now.
		deps.layoutMoves?.kick();
		deps.dataMigrations?.kick();
	};

	return {
		name: "runner-link",
		match: pathMatcher("/ws/runner"),

		async upgrade(req) {
			const header = req.headers.get("authorization") ?? "";
			const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
			if (!token) return new Response("missing token", { status: 401 });
			// The runner token, or the setup token of a runner that has not connected yet.
			const hash = await sha256Hex(token);
			const [row] = await deps.db.select({ id: runner.id, setupTokenHash: runner.setupTokenHash }).from(runner).where(or(eq(runner.tokenHash, hash), eq(runner.setupTokenHash, hash)));
			// An unknown token is still upgraded and then closed with 4003: a plain HTTP 401 would look
			// like a network problem to the runner, and it would retry forever.
			const ip = deps.env.TRUST_PROXY ? (forwardedClient(req.headers.get("x-forwarded-for"), deps.env.TRUST_PROXY_HOPS) ?? null) : null;
			return { runnerId: row?.id ?? "", socket: null, greeted: false, lastFrameAt: Date.now(), helloTimer: null, pingTimer: null, hello: null, nonce: null, heldFor: null, ip, loopLagMs: null, setupHash: row && row.setupTokenHash === hash ? hash : null };
		},

		open(ws, data) {
			if (!data.runnerId) return ws.close(LinkCloseCode.tokenRejected, "token rejected");
			data.socket = {
				// Throws `too_large` rather than send what the runner's end would refuse.
				send: (message) => void ws.send(linkFrame(message)),
				close: (code, reason) => ws.close(code, reason),
			};
			data.helloTimer = setTimeout(() => {
				if (!data.greeted && !data.heldFor) ws.close(LinkCloseCode.helloTimeout, "no hello");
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
				if (data.heldFor) {
					// Held for an admin's decision: kept alive, given nothing.
					if (message.type === "ping") data.socket!.send({ type: "pong", t: message.t });
					return;
				}
				// A ping before the welcome (a runner whose watchdog fired while it signed the challenge, a busy start) is
				// answered: closing for it with helloInvalid stops the runner for good.
				if (message.type === "ping") return data.socket!.send({ type: "pong", t: message.t });
				if (data.hello && data.nonce) {
					if (message.type !== "proof") return ws.close(LinkCloseCode.helloInvalid, "expected proof");
					const hello = data.hello;
					if (!hello.device || !(await verifyDeviceProof(hello.device, data.nonce, message.signature))) return ws.close(LinkCloseCode.deviceProofInvalid, "device proof did not verify");
					data.nonce = null;
					const [row] = await deps.db.select().from(runner).where(eq(runner.id, data.runnerId));
					if (!row) return ws.close(LinkCloseCode.tokenRejected, "token rejected");
					const decision = await deps.devices.decide(row, hello.device, data.ip);
					if (decision.action === "reject") return ws.close(LinkCloseCode.deviceRejected, "an admin refused this machine for this runner");
					if (decision.action === "hold") {
						data.heldFor = decision.change.id;
						data.socket!.send({ type: "pending", reason: "device_change" });
						deps.devices.hold(data.runnerId, {
							changeId: decision.change.id,
							admit: async () => {
								data.heldFor = null;
								await greet(ws, data, hello);
							},
							reject: () => ws.close(LinkCloseCode.deviceRejected, "an admin refused this machine for this runner"),
						});
						startPings(ws, data);
						return;
					}
					return greet(ws, data, hello);
				}
				if (message.type !== "hello") return ws.close(LinkCloseCode.helloInvalid, "expected hello");
				if (message.protocol < LINK_PROTOCOL_MIN || message.protocol > LINK_PROTOCOL_VERSION) return ws.close(LinkCloseCode.versionMismatch, `protocol ${LINK_PROTOCOL_MIN}–${LINK_PROTOCOL_VERSION} required`);
				const outdated = runnerOutdated(message.version);
				if (outdated) {
					console.warn(JSON.stringify({ tag: "runner_outdated", runnerId: data.runnerId, version: message.version, min: MIN_RUNNER_VERSION }));
					return ws.close(LinkCloseCode.versionMismatch, outdated);
				}
				if (message.device && message.protocol >= 2) {
					// Prove the device before anything else: the nonce is signed with the device key.
					data.hello = message;
					data.nonce = randomToken(24);
					data.socket!.send({ type: "challenge", nonce: data.nonce });
					return;
				}
				// A runner too old to prove a device connects unpinned (for one release), but never as a runner that is
				// already pinned: that would make the pin pointless.
				const [row] = await deps.db.select({ pinned: runner.devicePublicKey }).from(runner).where(eq(runner.id, data.runnerId));
				if (row?.pinned) return ws.close(LinkCloseCode.deviceRejected, "this runner is pinned to a machine; update the runner so it can prove it is that machine");
				return greet(ws, data, message);
			}

			if (message.type === "ping") return data.socket!.send({ type: "pong", t: message.t });
			if (message.type === "pong") {
				if (message.loopLagMs !== undefined) data.loopLagMs = message.loopLagMs;
				return deps.links.heard(data.runnerId, data.socket!, Math.max(0, Date.now() - message.t), message.host, message.boxes);
			}
			await deps.links.receive(data.runnerId, message);
		},

		async close(_ws, data, code, reason) {
			stop(data);
			if (data.heldFor) deps.devices.release(data.runnerId, data.heldFor);
			if (data.socket && data.greeted) {
				// Why it went: the close code says who ended it (4005 silent, 4006 not answering, 1006 the connection broke).
				// 1009: a message over the frame limit (`LINK_MAX_FRAME_BYTES`) reached this server; both ends check for that, so it is a bug.
				console.warn(JSON.stringify({ tag: "runner_link_closed", runnerId: data.runnerId, code, reason: reason || null, silentForMs: Date.now() - data.lastFrameAt, loopLagMs: data.loopLagMs, ...(code === 1009 ? { tooLarge: true, limitBytes: LINK_MAX_FRAME_BYTES } : {}) }));
				deps.links.detach(data.runnerId, data.socket, code);
				await deps.db.update(runner).set({ lastSeenAt: new Date() }).where(eq(runner.id, data.runnerId)).catch(() => {});
			}
		},
	};
}
