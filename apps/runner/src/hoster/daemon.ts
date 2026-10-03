/**
 * The hoster daemon, first slice (docs/hoster.md, Order of work 1): it keeps
 * a link to the API (`/ws/hoster`, hello with a device proof, welcome, pings,
 * backoff) and serves its domain itself, routing by `Host`:
 * `yard.<domain>` is the hoster's own page, `hello.<domain>` a built-in
 * static app that proves DNS, TLS and routing, anything else "no app here".
 * Apps, builds and the reverse proxy come with the next steps.
 */
import { HOSTER_PROTOCOL_VERSION, HosterLinkMessage, LinkCloseCode } from "@yard/shared/protocol";
import { existsSync, readFileSync } from "node:fs";
import { arch, cpus, hostname, platform, totalmem } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { DeviceIdentity } from "../device.ts";
import { log } from "../log.ts";
import { writeFileAtomic } from "../persist.ts";
import { RUNNER_VERSION } from "../version.ts";

export const HosterConfig = z.object({
	apiUrl: z.string(),
	token: z.string(),
	domain: z.string().regex(/^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$|^localhost$/i, "a domain such as preview.example.com"),
	listen: z.string().default("0.0.0.0:443"),
	tls: z.enum(["off", "manual"]).default("off"),
	cert: z.string().optional(),
	key: z.string().optional(),
});
export type HosterConfig = z.infer<typeof HosterConfig>;

export const hosterDir = (runnerDataDir: string) => join(runnerDataDir, "hoster");
const configFile = (dir: string) => join(dir, "hoster.json");

export function loadHosterConfig(dir: string): HosterConfig | null {
	const file = configFile(dir);
	if (!existsSync(file)) return null;
	const parsed = HosterConfig.safeParse(JSON.parse(readFileSync(file, "utf8")));
	return parsed.success ? parsed.data : null;
}

/** The token is in here: 0600, like the runner's own config. */
export function saveHosterConfig(dir: string, config: HosterConfig): void {
	writeFileAtomic(configFile(dir), `${JSON.stringify(config, null, 2)}\n`, 0o600);
}

const page = (title: string, body: string) =>
	`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><body style="font:15px/1.5 system-ui;background:#0b0b0c;color:#e8e8ea;display:grid;place-items:center;min-height:100vh;margin:0"><main style="max-width:520px;padding:24px"><h1 style="font-size:22px">${title}</h1><p>${body}</p></main>`;

export interface HosterDaemon {
	hosterId: () => string | null;
	connected: () => boolean;
	fatal: () => string | null;
	port: number;
	stop(): void;
}

export interface HosterOptions {
	device: () => Promise<DeviceIdentity>;
	backoffMinMs?: number;
}

export function startHoster(config: HosterConfig, options: HosterOptions): HosterDaemon {
	let hosterId: string | null = null;
	let ws: WebSocket | null = null;
	let stopped = false;
	let fatal: string | null = null;
	let backoff = options.backoffMinMs ?? 1000;
	let pinger: ReturnType<typeof setInterval> | null = null;

	const domain = config.domain.toLowerCase();
	const [host, port] = [config.listen.slice(0, config.listen.lastIndexOf(":")), Number(config.listen.slice(config.listen.lastIndexOf(":") + 1))];
	const server = Bun.serve({
		hostname: host || "0.0.0.0",
		port,
		...(config.tls === "manual" && config.cert && config.key ? { tls: { cert: readFileSync(config.cert, "utf8"), key: readFileSync(config.key, "utf8") } } : {}),
		fetch(req) {
			const name = (req.headers.get("host") ?? "").split(":")[0]!.toLowerCase();
			const headers = { "content-type": "text/html; charset=utf-8", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
			if (name === `yard.${domain}` || name === domain) {
				if (new URL(req.url).pathname === "/healthz") return Response.json({ hoster: "yard", version: RUNNER_VERSION, connected: hosterId !== null });
				return new Response(page("Yard hoster", `This machine serves previews under <code>*.${domain}</code>. ${hosterId ? "It is connected." : "It is not connected to Yard right now."}`), { headers });
			}
			if (name === `hello.${domain}`) return new Response(page("It works", `<code>${name}</code> reached this hoster: the wildcard DNS record, the certificate and the routing are right.`), { headers });
			return new Response(page("No app here", `Nothing is published at <code>${name || "this address"}</code>.`), { status: 404, headers });
		},
	});

	let lastFrameAt = Date.now();
	const retry = () => {
		if (stopped) return;
		setTimeout(() => void connect(), backoff);
		backoff = Math.min(30_000, backoff * 2);
	};

	const connect = async () => {
		if (stopped) return;
		// The device first: without it there is nothing to prove, so try again later instead of giving up.
		let device: DeviceIdentity;
		try {
			device = await options.device();
		} catch (err) {
			log.error("hoster_device_unavailable", { error: String(err), retryInMs: backoff });
			return retry();
		}
		const socket = new WebSocket(`${config.apiUrl.replace(/^http/, "ws").replace(/\/$/, "")}/ws/hoster`, { headers: { authorization: `Bearer ${config.token}` } } as never);
		ws = socket;
		lastFrameAt = Date.now();
		const send = (m: HosterLinkMessage) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(m));
		socket.addEventListener("open", () => {
			const total = cpus().length;
			send({
				type: "hello",
				protocol: HOSTER_PROTOCOL_VERSION,
				version: RUNNER_VERSION,
				domain,
				tls: config.tls,
				capabilities: { maxApps: 0, buildCpus: total, memoryMb: Math.round(totalmem() / 1048576), os: platform(), arch: arch(), hostname: hostname().slice(0, 255) },
				device: device.info,
			});
		});
		socket.addEventListener("message", async (event) => {
			lastFrameAt = Date.now();
			const parsed = HosterLinkMessage.safeParse(JSON.parse(String(event.data)));
			if (!parsed.success) return;
			const m = parsed.data;
			if (m.type === "challenge") send({ type: "proof", signature: await device.sign(m.nonce) });
			else if (m.type === "welcome") {
				hosterId = m.hosterId;
				backoff = options.backoffMinMs ?? 1000;
				log.info("hoster_connected", { hosterId, domain });
				pinger = setInterval(() => send({ type: "ping", t: Date.now() }), 10_000);
			} else if (m.type === "ping") send({ type: "pong", t: m.t });
		});
		socket.addEventListener("close", (event) => {
			if (ws !== socket) return;
			hosterId = null;
			if (pinger) clearInterval(pinger);
			if (stopped) return;
			if ([LinkCloseCode.tokenRejected, LinkCloseCode.deviceRejected, LinkCloseCode.versionMismatch, LinkCloseCode.helloInvalid].includes(event.code as never)) {
				fatal = event.code === LinkCloseCode.deviceRejected ? "this hoster is pinned to another machine; an org admin can Reset device on the Hosters page" : event.code === LinkCloseCode.tokenRejected ? "the API rejected this hoster's token" : `the API refused the connection (${event.code} ${event.reason})`;
				log.error("hoster_fatal", { code: event.code, reason: event.reason });
				return;
			}
			log.warn("hoster_link_closed", { code: event.code, retryInMs: backoff });
			retry();
		});
	};
	void connect();
	// The API pings every 10 s: a link that has been quiet for 35 s is dead (a half-open socket says nothing), so it is
	// dropped and dialled again, as the runner does.
	const watchdog = setInterval(() => {
		if (ws && hosterId && Date.now() - lastFrameAt > 35_000) {
			log.warn("hoster_link_silent", { ms: Date.now() - lastFrameAt });
			ws.close(4000, "silence");
		}
	}, 5_000);
	log.info("hoster_listening", { listen: config.listen, port: server.port, tls: config.tls, domain });

	return {
		hosterId: () => hosterId,
		connected: () => hosterId !== null,
		fatal: () => fatal,
		port: server.port ?? port,
		stop() {
			stopped = true;
			clearInterval(watchdog);
			if (pinger) clearInterval(pinger);
			ws?.close(1000, "hoster stopping");
			server.stop(true);
		},
	};
}
