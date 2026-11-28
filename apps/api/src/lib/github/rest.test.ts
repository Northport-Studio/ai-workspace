/**
 * Conditional GETs: an answer GitHub gave with an `etag` is asked again with `if-none-match`, and its 304 (which does
 * not count against the rate limit) is answered with what was kept.
 */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { Env } from "../../env.ts";
import { resetRateLimits } from "./rate-limit.ts";
import { githubRest, resetConditional } from "./rest.ts";

let version = 1;
let withEtag = true;
const seen: { auth: string | null; ifNoneMatch: string | null; method: string }[] = [];
const server = Bun.serve({
	port: 0,
	fetch(req) {
		const ifNoneMatch = req.headers.get("if-none-match");
		seen.push({ auth: req.headers.get("authorization"), ifNoneMatch, method: req.method });
		const etag = `"v${version}"`;
		if (withEtag && ifNoneMatch === etag) return new Response(null, { status: 304, headers: { etag } });
		return Response.json({ version }, { headers: withEtag ? { etag } : {} });
	},
});
const env = { GITHUB_API_URL: `http://localhost:${server.port}` } as Env;
afterAll(() => server.stop(true));

beforeEach(() => {
	resetRateLimits();
	resetConditional();
	seen.length = 0;
	version = 1;
	withEtag = true;
});

const get = (token?: string, path = "/repos/o/r/pulls/1") => githubRest<{ version: number }>(env, path, { token });

describe("conditional GETs", () => {
	test("the second GET carries the etag, and GitHub's 304 is answered with the kept body", async () => {
		expect(await get("ghu_a")).toEqual({ version: 1 });
		expect(await get("ghu_a")).toEqual({ version: 1 });
		expect(seen.map((s) => s.ifNoneMatch)).toEqual([null, '"v1"']);
	});

	test("a changed answer replaces the kept one", async () => {
		await get("ghu_a");
		version = 2;
		expect(await get("ghu_a")).toEqual({ version: 2 });
		expect(await get("ghu_a")).toEqual({ version: 2 });
		expect(seen.map((s) => s.ifNoneMatch)).toEqual([null, '"v1"', '"v2"']);
	});

	test("kept per token and per URL, never without a token", async () => {
		await get("ghu_a");
		await get("ghu_b");
		await get("ghu_a", "/repos/o/r/pulls/2");
		await get();
		await get();
		expect(seen.map((s) => s.ifNoneMatch)).toEqual([null, null, null, null, null]);
	});

	test("an answer without an etag is not kept, and other methods are never conditional", async () => {
		withEtag = false;
		await get("ghu_a");
		await get("ghu_a");
		withEtag = true;
		await githubRest(env, "/repos/o/r/pulls/1", { token: "ghu_a", method: "PATCH", body: {} });
		await githubRest(env, "/repos/o/r/pulls/1", { token: "ghu_a", method: "PATCH", body: {} });
		expect(seen.map((s) => s.ifNoneMatch)).toEqual([null, null, null, null]);
	});
});
