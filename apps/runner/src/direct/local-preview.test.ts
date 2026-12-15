import { afterEach, describe, expect, test } from "bun:test";
import type { DirectTicketPayload } from "@yard/shared/protocol";
import type { Server } from "bun";
import { RpcRegistry } from "../rpc.ts";
import { LOCAL_PREVIEW_COOKIE, LocalPreviews, localPreviewUrl, previewHost } from "./local-preview.ts";
import { startDirectServer } from "./server.ts";

const PROJECT = "ctr_01jabcdefghjkmnpqrstvwxyz0";
const LABEL = PROJECT.slice(4);

async function keys() {
	const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as unknown as CryptoKeyPair;
	const raw = Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64");
	const sign = async (payload: Partial<DirectTicketPayload>) => {
		const full: DirectTicketPayload = { tid: "dtk_1", kid: "k1", aud: "rnr_test", sub: "usr_1", ws: "wsp_1", ctr: "site", purpose: "preview", project: PROJECT, port: 3000, exp: Math.floor(Date.now() / 1000) + 60, ...payload };
		const body = Buffer.from(JSON.stringify(full)).toString("base64url");
		const signature = Buffer.from(await crypto.subtle.sign({ name: "Ed25519" }, pair.privateKey, new TextEncoder().encode(body))).toString("base64url");
		return `${body}.${signature}`;
	};
	return { list: [{ kid: "k1", publicKey: raw }], sign };
}

const stops: (() => void)[] = [];
afterEach(() => {
	for (const stop of stops.splice(0)) stop();
});

/** A dev server in the "box", the runner's loopback listener in front of it, and what the API was asked. */
async function setup(over: { authorize?: boolean; recheck?: () => boolean; running?: boolean } = {}) {
	const seen: { cookie: string | null; host: string | null }[] = [];
	const box = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(req, srv) {
			if (req.headers.get("upgrade") === "websocket") return srv.upgrade(req) ? undefined : new Response("no", { status: 400 });
			seen.push({ cookie: req.headers.get("cookie"), host: req.headers.get("host") });
			const url = new URL(req.url);
			if (url.pathname === "/go") return new Response(null, { status: 302, headers: { location: `http://localhost:3000/there` } });
			const headers = new Headers({ "content-type": "text/plain" });
			headers.append("set-cookie", "app=1; Path=/");
			headers.append("set-cookie", `${LOCAL_PREVIEW_COOKIE}=forged; Path=/`);
			return new Response(`hello ${url.pathname}`, { headers });
		},
		websocket: {
			message: (ws, m) => {
				ws.send(`echo ${m}`);
			},
		},
	});
	stops.push(() => box.stop(true));
	const k = await keys();
	const calls: string[] = [];
	let released = 0;
	const api = {
		call: async (method: string) => {
			calls.push(method);
			if (method === "direct.authorize" && over.authorize === false) throw new Error("ticket_refused");
			if (method === "direct.recheck" && over.recheck && !over.recheck()) throw new Error("ticket_refused");
			return { ok: true };
		},
		emit: () => {},
	};
	const server = startDirectServer(
		{
			runnerId: () => "rnr_test",
			keys: () => k.list,
			webOrigins: () => ["https://app.yard.test"],
			device: () => null,
			api: () => api as never,
			registry: new RpcRegistry(),
			version: "test",
			previewBox: async () => (over.running === false ? null : { address: `127.0.0.1:${box.port}`, release: () => void released++ }),
		},
		{ listen: "127.0.0.1:0", local: true },
	) as Server<unknown>;
	stops.push(() => server.stop(true));
	const host = `3000-${LABEL}.localhost:${server.port}`;
	const get = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) => fetch(`http://127.0.0.1:${server.port}${path}`, { redirect: "manual", ...init, headers: { host, ...init.headers } });
	const signIn = async (payload: Partial<DirectTicketPayload> = {}) => get(`/__yard/auth?ticket=${await k.sign(payload)}&next=${encodeURIComponent("/app?x=1")}`);
	const cookieOf = (res: Response) => res.headers.get("set-cookie")?.match(new RegExp(`${LOCAL_PREVIEW_COOKIE}=([^;]+)`))?.[1] ?? null;
	return { server, box, host, get, signIn, cookieOf, calls, seen, released: () => released, sign: k.sign };
}

describe("local previews", () => {
	test("reads the host label", () => {
		expect(previewHost(`3000-${LABEL}.localhost:4100`, 4100)).toEqual({ port: 3000, project: PROJECT, host: `3000-${LABEL}.localhost:4100` });
		expect(previewHost(`3000-${LABEL}.localhost:4101`, 4100)).toBeNull();
		expect(previewHost(`70000-${LABEL}.localhost:4100`, 4100)).toBeNull();
		expect(previewHost(`3000-${LABEL}.evil.test:4100`, 4100)).toBeNull();
		expect(previewHost("127.0.0.1:4100", 4100)).toBeNull();
		expect(localPreviewUrl("http://127.0.0.1:4100", PROJECT, 5173)).toBe(`http://5173-${LABEL}.localhost:4100`);
	});

	test("a ticket becomes a host-only cookie and a redirect that drops it", async () => {
		const s = await setup();
		const res = await s.signIn();
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe("/app?x=1");
		expect(res.headers.get("referrer-policy")).toBe("no-referrer");
		const cookie = res.headers.get("set-cookie") ?? "";
		expect(cookie).toContain("HttpOnly");
		expect(cookie).toContain("SameSite=None");
		expect(cookie).toContain("Partitioned");
		expect(cookie).not.toContain("Domain");
		expect(s.calls).toEqual(["direct.authorize"]);
	});

	test("a ticket for another project or port, or one the API refuses, opens nothing", async () => {
		const s = await setup();
		expect((await s.signIn({ project: "ctr_01jzzzzzzzzzzzzzzzzzzzzzzz" })).status).toBe(403);
		expect((await s.signIn({ port: 3001 })).status).toBe(403);
		expect((await s.signIn({ purpose: "file" })).status).toBe(403);
		expect(s.calls).toEqual([]);
		const refused = await setup({ authorize: false });
		expect((await refused.signIn()).status).toBe(403);
	});

	test("next stays on the preview's host", async () => {
		const s = await setup();
		const res = await s.get(`/__yard/auth?ticket=${await s.sign({})}&next=${encodeURIComponent("//evil.test/x")}`);
		expect(res.headers.get("location")).toBe("/");
	});

	test("with the cookie the box answers; Yard's cookies go neither way", async () => {
		const s = await setup();
		const token = s.cookieOf(await s.signIn());
		expect((await s.get("/")).status).toBe(401);
		const res = await s.get("/page", { headers: { cookie: `${LOCAL_PREVIEW_COOKIE}=${token}; yard_session=secret; theme=dark` } });
		expect(res.status).toBe(200);
		expect(await res.text()).toBe("hello /page");
		expect(s.seen.at(-1)).toEqual({ cookie: "theme=dark", host: "localhost:3000" });
		expect(res.headers.getSetCookie()).toEqual(["app=1; Path=/"]);
		const moved = await s.get("/go", { headers: { cookie: `${LOCAL_PREVIEW_COOKIE}=${token}` } });
		expect(moved.headers.get("location")).toBe(`http://${s.host}/there`);
		expect(s.released()).toBe(2);
	});

	test("a cookie works on its own host only", async () => {
		const s = await setup();
		const token = s.cookieOf(await s.signIn());
		const other = await fetch(`http://127.0.0.1:${s.server.port}/`, { headers: { host: `3001-${LABEL}.localhost:${s.server.port}`, cookie: `${LOCAL_PREVIEW_COOKIE}=${token}` } });
		expect(other.status).toBe(401);
	});

	test("a stopped box says so", async () => {
		const s = await setup({ running: false });
		const token = s.cookieOf(await s.signIn());
		expect((await s.get("/", { headers: { cookie: `${LOCAL_PREVIEW_COOKIE}=${token}` } })).status).toBe(502);
	});

	test("WebSockets reach the box", async () => {
		const s = await setup();
		const token = s.cookieOf(await s.signIn());
		const ws = new WebSocket(`ws://127.0.0.1:${s.server.port}/hmr`, { headers: { host: s.host, cookie: `${LOCAL_PREVIEW_COOKIE}=${token}` } } as never);
		const reply = await new Promise<string>((resolve, reject) => {
			ws.onopen = () => ws.send("hi");
			ws.onmessage = (e) => resolve(String(e.data));
			ws.onerror = () => reject(new Error("socket failed"));
		});
		ws.close();
		expect(reply).toBe("echo hi");
	});

	test("the API is asked again after half a minute, and a refusal ends the cookie", async () => {
		let now = 1_000_000;
		let allowed = true;
		const rechecks: string[] = [];
		const ticket = { tid: "dtk_9", kid: "k1", aud: "rnr_test", sub: "usr_1", ws: "wsp_1", ctr: "site", purpose: "preview", project: PROJECT, port: 3000, exp: 0 } as DirectTicketPayload;
		const previews = new LocalPreviews({
			readTicket: async () => ticket,
			authorize: async () => true,
			recheck: async (tid) => {
				rechecks.push(tid);
				return allowed;
			},
			open: async () => null,
			now: () => now,
		});
		const srv = { upgrade: () => false, timeout: () => {} };
		const target = previewHost(`3000-${LABEL}.localhost:4100`, 4100)!;
		const signed = await previews.fetch(new Request(`http://${target.host}/__yard/auth?ticket=x`), target, srv);
		const token = signed?.headers.get("set-cookie")?.match(/=([^;]+)/)?.[1];
		const visit = () => previews.fetch(new Request(`http://${target.host}/`, { headers: { cookie: `${LOCAL_PREVIEW_COOKIE}=${token}` } }), target, srv);
		expect((await visit())?.status).toBe(502);
		expect(rechecks).toEqual([]);
		now += 31_000;
		expect((await visit())?.status).toBe(502);
		expect(rechecks).toEqual(["dtk_9"]);
		allowed = false;
		now += 31_000;
		expect((await visit())?.status).toBe(401);
		allowed = true;
		expect((await visit())?.status).toBe(401);
		expect(rechecks).toEqual(["dtk_9", "dtk_9"]);
	});

	test("the loopback listener still refuses other hosts", async () => {
		const s = await setup();
		const res = await fetch(`http://127.0.0.1:${s.server.port}/files`, { headers: { host: `evil.test:${s.server.port}` } });
		expect(res.status).toBe(421);
	});
});
