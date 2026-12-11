/**
 * Conditional GETs: an answer GitHub gave with an `etag` is asked again with `if-none-match`, and its 304 (which does
 * not count against the rate limit) is answered with what was kept.
 */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { startFakeGithub } from "@yard/shared/testing";
import type { Env } from "../../env.ts";
import { resetRateLimits } from "./rate-limit.ts";
import { GithubError, githubErrorMessage, githubRest, resetConditional } from "./rest.ts";

const gh = startFakeGithub();
gh.addUser("a", { repos: ["o/r", "o/s"] });
gh.addUser("b", { repos: ["o/r", "o/s"] });
const repo = await gh.addRepo("o/r", { private: false, description: "v1" });
await gh.addRepo("o/s", { private: false });
const env = { GITHUB_API_URL: gh.url } as Env;
afterAll(() => gh.stop());

beforeEach(() => {
	resetRateLimits();
	resetConditional();
	gh.requests.length = 0;
	gh.etags = true;
	repo.description = "v1";
});

const get = (token?: string, path = "/repos/o/r") => githubRest<{ description: string | null }>(env, path, { token });
const asked = () => gh.requests.map((r) => r.ifNoneMatch);

describe("conditional GETs", () => {
	test("the second GET carries the etag, and GitHub's 304 is answered with the kept body", async () => {
		expect(await get("ghu_a")).toMatchObject({ description: "v1" });
		expect(await get("ghu_a")).toMatchObject({ description: "v1" });
		expect(asked()).toEqual([null, expect.stringMatching(/^".+"$/)]);
	});

	test("a changed answer replaces the kept one", async () => {
		await get("ghu_a");
		repo.description = "v2";
		expect(await get("ghu_a")).toMatchObject({ description: "v2" });
		expect(await get("ghu_a")).toMatchObject({ description: "v2" });
		const [first, second, third] = asked();
		expect(first).toBeNull();
		expect(second).not.toBeNull();
		expect(third).not.toBeNull();
		expect(third).not.toBe(second);
	});

	test("kept per token and per URL, never without a token", async () => {
		await get("ghu_a");
		await get("ghu_b");
		await get("ghu_a", "/repos/o/s");
		await get();
		await get();
		expect(asked()).toEqual([null, null, null, null, null]);
	});

	test("an answer without an etag is not kept, and other methods are never conditional", async () => {
		gh.etags = false;
		await get("ghu_a");
		await get("ghu_a");
		gh.etags = true;
		await githubRest(env, "/repos/o/r", { token: "ghu_a", method: "PATCH", body: {} });
		await githubRest(env, "/repos/o/r", { token: "ghu_a", method: "PATCH", body: {} });
		expect(asked()).toEqual([null, null, null, null]);
	});
});

describe("errors", () => {
	const refuse = (status: number, body: unknown) => gh.answerNext(1, () => Response.json(body, { status }));
	const failure = (path = "/repos/o/r/pulls") => githubRest(env, path, { token: "ghu_a", method: "POST", body: {} }).then(() => null, (err: GithubError) => err);

	test("a 422 says why: each of GitHub's errors by its message, else by resource, field and code; the body is kept", async () => {
		const body = { message: "Validation Failed", errors: [{ resource: "PullRequest", code: "custom", message: "A pull request already exists for northport:copy-chat-message-urls." }, { resource: "PullRequest", field: "base", code: "invalid" }], documentation_url: "https://docs.github.com/rest" };
		refuse(422, body);
		const err = await failure();
		expect(err).toBeInstanceOf(GithubError);
		expect(err!.githubStatus).toBe(422);
		expect(err!.message).toBe("Validation Failed: A pull request already exists for northport:copy-chat-message-urls.; PullRequest base invalid");
		expect(err!.body).toEqual(body);
	});

	test("without errors the message is GitHub's alone; a long one is cut short", async () => {
		refuse(405, { message: "Pull Request is not mergeable" });
		expect((await failure())!.message).toBe("Pull Request is not mergeable");
		refuse(422, { message: "Validation Failed", errors: ["x".repeat(2000)] });
		const long = (await failure())!.message;
		expect(long.length).toBe(500);
		expect(long.startsWith("Validation Failed: xxx")).toBe(true);
	});
});

describe("githubErrorMessage", () => {
	test("adds the detail of GitHub's errors list to a bare 'Validation failed'", () => {
		expect(githubErrorMessage({ message: "Validation failed", errors: [{ resource: "PullRequest", code: "custom", message: "No commits between main and x" }] }, 422)).toBe("Validation failed: No commits between main and x");
		expect(githubErrorMessage({ message: "Validation failed", errors: [{ resource: "PullRequest", field: "base", code: "invalid" }] }, 422)).toBe("Validation failed: PullRequest base invalid");
		expect(githubErrorMessage({ message: "Not Found" }, 404)).toBe("Not Found");
		expect(githubErrorMessage(null, 500)).toBe("GitHub answered 500");
	});
});
