/**
 * "Revert this change" on one hunk: the API asks the runner (`git.revertHunk`) and says in words what stops it, a
 * runner too old for the method above all (it is new in 0.52). The revert itself is tested with a real runner in
 * apps/runner/src/diff-review.test.ts.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let answer: () => unknown = () => ({ ok: true });
const asked: { method: string; params: unknown }[] = [];

beforeAll(async () => {
	t = await createTestApp();
	const { db, links } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.51.0", capabilities: { os: "linux", arch: "x64", hostname: "b", cpus: 1, memBytes: 1, docker: null, gpu: [], display: false, driver: "docker", posixMode: "numeric" } }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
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
