import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { KEEPALIVE_HEADER, KEEPALIVE_TYPE, unwrapKeepAlive } from "@yard/shared/client";
import { body, createTestApp, type TestApp } from "./testing/harness.ts";

let t: TestApp;
beforeAll(async () => {
	t = await createTestApp();
});
afterAll(() => t.close());

describe("api shell", () => {
	test("health responds on both paths", async () => {
		for (const path of ["/health", "/v1/health"]) {
			const res = await t.request(path);
			expect(res.status).toBe(200);
			expect((await body(res)).ok).toBe(true);
		}
	});

	test("CORS allows the web origin with credentials and nothing else", async () => {
		const ok = await t.request("/v1/health");
		expect(ok.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
		expect(ok.headers.get("access-control-allow-credentials")).toBe("true");
		const other = await t.request("/v1/health", { origin: "http://evil.example" });
		expect(other.headers.get("access-control-allow-origin")).toBeNull();
	});

	test("mutating requests from an unknown origin are refused", async () => {
		const res = await t.request("/v1/health", { method: "POST", origin: "http://evil.example" });
		expect(res.status).toBe(403);
		expect((await body(res)).code).toBe("bad_origin");
	});

	test("a long request asked to stay alive answers through the whole app, with CORS, inside a 200", async () => {
		const res = await t.request("/v1/workspaces/ws_nope/git/push?scope=worktree&container=c&repo=r", { method: "POST", headers: { [KEEPALIVE_HEADER]: "1" } });
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toStartWith(KEEPALIVE_TYPE);
		expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
		const inner = unwrapKeepAlive(await res.text());
		expect(inner.status).toBe(401);
		expect(((await inner.json()) as { code: string }).code).toBeString();
		// From an origin that may not write, the refusal is inside, and the browser may not read it.
		const other = await t.request("/v1/workspaces/ws_nope/git/push", { method: "POST", origin: "http://evil.example", headers: { [KEEPALIVE_HEADER]: "1" } });
		expect(other.headers.get("access-control-allow-origin")).toBeNull();
		expect(unwrapKeepAlive(await other.text()).status).toBe(403);
	});

	test("unknown routes return the standard error body", async () => {
		const res = await t.request("/v1/nope");
		expect(res.status).toBe(404);
		expect(await res.json()).toEqual({ error: "not found", code: "not_found" });
	});

	test("the OpenAPI document lists the versioned routes", async () => {
		const doc = await body(await t.request("/v1/openapi.json"));
		expect(Object.keys(doc.paths)).toContain("/v1/health");
	});
});
