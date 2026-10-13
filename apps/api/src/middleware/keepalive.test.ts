import { afterAll, describe, expect, test } from "bun:test";
import { KEEPALIVE_HEADER, KEEPALIVE_TYPE, keepAliveFetch } from "@yard/shared/client";
import { Hono } from "hono";
import { keepAlive } from "./keepalive.ts";

/** A push that takes a while, one that is refused, and a short route that is not kept alive. */
const app = new Hono();
let pushes = 0;
app.use("*", keepAlive((req, env) => app.fetch(req, env), 20));
app.post("/v1/workspaces/w/git/push", async (c) => {
	await Bun.sleep(150);
	pushes++;
	return c.json({ branch: "ctr/x", sawHeader: c.req.header(KEEPALIVE_HEADER) ?? null });
});
app.post("/v1/containers/c/push", (c) => c.json({ error: "Connect GitHub", code: "github_not_connected" }, 400));
app.post("/v1/containers/c/stop", (c) => c.json({ ok: true }));

const server = Bun.serve({ port: 0, fetch: (req) => app.fetch(req) });
const base = `http://localhost:${server.port}`;
afterAll(() => server.stop(true));

describe("keep-alive for long requests", () => {
	test("answers at once, sends newlines while it waits, then the real answer", async () => {
		const started = Date.now();
		const res = await fetch(`${base}/v1/workspaces/w/git/push`, { method: "POST", headers: { [KEEPALIVE_HEADER]: "1" } });
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toStartWith(KEEPALIVE_TYPE);
		const reader = res.body!.getReader();
		const first = await reader.read();
		// The first byte comes before the push is done: a proxy sees the response begin.
		expect(Date.now() - started).toBeLessThan(150);
		let text = new TextDecoder().decode(first.value);
		for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) text += new TextDecoder().decode(chunk.value);
		const lines = text.split("\n").filter(Boolean);
		expect(text.startsWith("\n\n")).toBe(true);
		expect(lines).toHaveLength(1);
		expect(JSON.parse(lines[0]!)).toEqual({ status: 200, contentType: "application/json", body: JSON.stringify({ branch: "ctr/x", sawHeader: null }) });
	});

	test("the client gets the real status and body back", async () => {
		const f = keepAliveFetch();
		const ok = await f(`${base}/v1/workspaces/w/git/push`, { method: "POST" });
		expect(ok.status).toBe(200);
		expect(await ok.json()).toEqual({ branch: "ctr/x", sawHeader: null });
		const refused = await f(`${base}/v1/containers/c/push`, { method: "POST" });
		expect(refused.status).toBe(400);
		expect(await refused.json()).toEqual({ error: "Connect GitHub", code: "github_not_connected" });
	});

	test("other requests are answered as they are", async () => {
		const res = await fetch(`${base}/v1/containers/c/stop`, { method: "POST", headers: { [KEEPALIVE_HEADER]: "1" } });
		expect(res.headers.get("content-type")).toStartWith("application/json");
		const plain = await fetch(`${base}/v1/workspaces/w/git/push`, { method: "POST" });
		expect(plain.headers.get("content-type")).toStartWith("application/json");
	});

	test("the push goes on to the end when the browser leaves", async () => {
		const before = pushes;
		const controller = new AbortController();
		const res = await fetch(`${base}/v1/workspaces/w/git/push`, { method: "POST", headers: { [KEEPALIVE_HEADER]: "1" }, signal: controller.signal });
		await res.body!.getReader().read();
		controller.abort();
		await Bun.sleep(250);
		expect(pushes).toBe(before + 1);
	});
});
