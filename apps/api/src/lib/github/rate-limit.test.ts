/**
 * GitHub's rate limits as `githubRest` sees them: which error answers are a rate limit and how long to wait, a plain
 * 403 that is not one, and no call reaching GitHub while a token is limited.
 */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { Env } from "../../env.ts";
import { budgetOf, GithubRateLimitError, rateLimitOf, resetRateLimits } from "./rate-limit.ts";
import { GithubError, githubRest } from "./rest.ts";

let answer: () => Response = () => Response.json({ ok: true });
let hits = 0;
const server = Bun.serve({
	port: 0,
	fetch() {
		hits++;
		return answer();
	},
});
const env = { GITHUB_API_URL: `http://localhost:${server.port}` } as Env;
afterAll(() => server.stop(true));

beforeEach(() => {
	resetRateLimits();
	hits = 0;
});

const caught = async (token: string): Promise<unknown> => githubRest(env, "/repos/o/r/pulls/1", { token }).then(() => null, (err: unknown) => err);

describe("GitHub's rate limits", () => {
	test("403 with x-ratelimit-remaining 0: the primary limit, until x-ratelimit-reset; no call reaches GitHub until then", async () => {
		const reset = Math.ceil(Date.now() / 1000) + 600;
		answer = () => Response.json({ message: "API rate limit exceeded for user ID 58189782." }, { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) } });
		const err = await caught("ghu_primary");
		expect(err).toBeInstanceOf(GithubRateLimitError);
		expect(err).toMatchObject({ kind: "primary", resetAt: reset * 1000, status: 429, code: "github_rate_limited" });
		expect(err).not.toBeInstanceOf(GithubError);
		// Limited: the next calls fail here, and GitHub never hears of them. Another token is not held up.
		answer = () => Response.json({ ok: true });
		expect(await caught("ghu_primary")).toMatchObject({ kind: "primary", resetAt: reset * 1000 });
		expect(hits).toBe(1);
		expect(await caught("ghu_other")).toBeNull();
		expect(hits).toBe(2);
	});

	test("429 with retry-after: a secondary limit, for that many seconds", async () => {
		answer = () => Response.json({ message: "You have exceeded a secondary rate limit." }, { status: 429, headers: { "retry-after": "30" } });
		const before = Date.now();
		const err = (await caught("ghu_retry")) as GithubRateLimitError;
		expect(err).toBeInstanceOf(GithubRateLimitError);
		expect(err.kind).toBe("secondary");
		expect(err.resetAt).toBeGreaterThanOrEqual(before + 30_000);
		expect(err.resetAt).toBeLessThan(Date.now() + 31_000);
	});

	test("a secondary-limit message without headers: 60 s, doubled for each further one on the token within the hour, at most 15 min", async () => {
		answer = () => Response.json({ message: "You have exceeded a secondary rate limit. Please wait a few minutes before you try again." }, { status: 403 });
		const first = (await caught("ghu_secondary")) as GithubRateLimitError;
		expect(first).toBeInstanceOf(GithubRateLimitError);
		expect(first.kind).toBe("secondary");
		expect(first.resetAt - Date.now()).toBeGreaterThan(55_000);
		expect(first.resetAt - Date.now()).toBeLessThanOrEqual(60_000);
		// The next ones, each after the last wait ended.
		const message = "You have exceeded a secondary rate limit.";
		const t0 = Date.now();
		const waits = [1, 2, 3, 4, 5].map((n) => {
			const now = t0 + n * 61_000;
			return rateLimitOf("ghu_secondary", 403, new Headers(), message, now)!.resetAt - now;
		});
		expect(waits).toEqual([120_000, 240_000, 480_000, 900_000, 900_000]);
		// An hour without one: back to a minute.
		const later = t0 + 3 * 60 * 60_000;
		expect(rateLimitOf("ghu_secondary", 403, new Headers(), message, later)!.resetAt - later).toBe(60_000);
	});

	test("a plain 403 (missing permissions) is not a rate limit", async () => {
		answer = () => Response.json({ message: "Resource not accessible by integration" }, { status: 403, headers: { "x-ratelimit-remaining": "4999" } });
		const err = await caught("ghu_forbidden");
		expect(err).toBeInstanceOf(GithubError);
		expect(err).not.toBeInstanceOf(GithubRateLimitError);
		expect(err).toMatchObject({ githubStatus: 403, status: 403 });
		// Not remembered as a limit either.
		expect(await caught("ghu_forbidden")).toBeInstanceOf(GithubError);
		expect(hits).toBe(2);
	});

	test("the budget left is read from every answer", async () => {
		const reset = Math.ceil(Date.now() / 1000) + 900;
		answer = () => Response.json({ ok: true }, { headers: { "x-ratelimit-remaining": "42", "x-ratelimit-reset": String(reset), "x-ratelimit-resource": "core" } });
		expect(await caught("ghu_budget")).toBeNull();
		expect(budgetOf("ghu_budget")).toEqual({ remaining: 42, resetAt: reset * 1000 });
	});
});
