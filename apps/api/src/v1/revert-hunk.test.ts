/**
 * "Revert this change" on one hunk: the API asks the runner (`git.revertHunk`) and says in words what stops it, a
 * runner too old for the method above all (it is new in 0.52). The revert itself is tested with a real runner in
 * apps/runner/src/diff-review.test.ts.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let answer: () => unknown = () => ({ ok: true });
const asked: { method: string; params: unknown }[] = [];

beforeAll(async () => {
	t = await createTestApp();
	const { links } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	wsId = await t.addWorkspace(orgId, alex, { runnerId: await t.addRunner(orgId) });
	links.isOnline = () => true;
	links.call = (async (_runner: string, method: string, params: unknown) => {
		asked.push({ method, params });
		return answer();
	}) as never;
});
afterAll(() => t.close());

const url = (scope = "worktree") => `/v1/workspaces/${wsId}/git/revert-hunk?scope=${scope}&container=bulk-select&repo=atlas`;
const body = { path: "src/a.ts", hunk: "@@ -1 +1 @@\n-a\n+b\n" };
const refusal = (code: string, message: string) => () => {
	throw Object.assign(new Error(message), { code });
};

describe("revert one hunk", () => {
	test("the hunk goes to the project's worktree on the workspace's runner", async () => {
		answer = () => ({ ok: true });
		expect((await alex.post(url(), body)).status).toBe(200);
		expect(asked.at(-1)).toEqual({ method: "git.revertHunk", params: { root: { workspaceId: wsId, scope: "worktree", container: "bulk-select", repo: "atlas" }, path: "src/a.ts", hunk: body.hunk } });
	});

	test("only a worktree's changes are reverted", async () => {
		expect((await alex.post(url("workspace"), body)).status).toBe(400);
		expect((await alex.post(url("repo"), body)).status).toBe(400);
	});

	test("a runner older than the method says to update it", async () => {
		answer = refusal("unknown_method", "unknown method git.revertHunk");
		const res = await alex.post(url(), body);
		expect(res.status).toBe(409);
		const said = (await res.json()) as { code: string; error: string };
		expect(said.code).toBe("runner_outdated");
		expect(said.error).toContain("update it");
	});

	test("a hunk the file no longer has is refused as stale, in the runner's words", async () => {
		answer = refusal("hunk_stale", "src/a.ts no longer has this change as shown: the diff has moved on.");
		const res = await alex.post(url(), body);
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("hunk_stale");
	});
});

describe("revert from a project's history", () => {
	const history = (commit = "abc1234") => `/v1/projects/${wsId}/history/${commit}/revert`;
	const twoHunks = "diff --git a/src/a.ts b/src/a.ts\nindex 1..2 100644\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-a\n+b\n@@ -9 +9 @@\n-c\n+d\n";

	test("one hunk is taken out of the project home and committed by the caller", async () => {
		asked.length = 0;
		answer = () => ({ ok: true, sha: "def5678" });
		const res = await alex.post(history(), { mode: "hunk", path: "src/a.ts", hunk: body.hunk });
		expect(res.status).toBe(200);
		expect(asked.map((a) => a.method)).toEqual(["git.revertHunk", "git.commit"]);
		expect(asked[0]!.params).toEqual({ root: { workspaceId: wsId, scope: "workspace" }, path: "src/a.ts", hunk: body.hunk });
		expect((asked[1]!.params as { message: string }).message).toBe("Revert a change in src/a.ts from abc1234");
	});

	test("one file: each of its hunks, from the bottom up, and those the file no longer has are counted as skipped", async () => {
		asked.length = 0;
		answer = () => {
			const last = asked.at(-1)!;
			if (last.method === "git.diff") return { diff: twoHunks, truncated: false };
			if (last.method === "git.revertHunk" && (last.params as { hunk: string }).hunk.startsWith("@@ -1 ")) throw Object.assign(new Error("stale"), { code: "hunk_stale" });
			return { ok: true, sha: "def5678" };
		};
		const res = await alex.post(history(), { mode: "file", path: "src/a.ts" });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true, sha: "def5678", skipped: 1 });
		expect(asked.filter((a) => a.method === "git.revertHunk").map((a) => (a.params as { hunk: string }).hunk)).toEqual(["@@ -9 +9 @@\n-c\n+d\n", "@@ -1 +1 @@\n-a\n+b\n"]);
		expect(asked.at(-1)!.method).toBe("git.commit");
	});

	test("a hunk the file no longer has is refused as stale, and nothing is committed", async () => {
		asked.length = 0;
		answer = refusal("hunk_stale", "src/a.ts no longer has this change as shown.");
		const res = await alex.post(history(), { mode: "hunk", path: "src/a.ts", hunk: body.hunk });
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("hunk_stale");
		expect(asked.some((a) => a.method === "git.commit")).toBe(false);
	});

	test("a file or hunk revert names its file", async () => {
		expect((await alex.post(history(), { mode: "file" })).status).toBe(400);
		expect((await alex.post(history(), { mode: "hunk", path: "src/a.ts" })).status).toBe(400);
	});
});
