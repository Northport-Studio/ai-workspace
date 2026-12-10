/**
 * The Changes tab's "Revert this change" with a real API, a real runner (process driver) and the stand-in GitHub: one
 * hunk of a file's diff is taken back out of the worktree, uncommitted, and the others stay; a hunk the file no longer
 * has is refused and changes nothing; a committed change is undone in the working tree without a new commit; and the
 * path and hunk are checked, so the patch cannot reach another file.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AgentAccount, AgentLoginState, Container } from "@yard/shared/contract";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let wsId: string;
let c: Container;

const LINES = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu"];
const q = () => `scope=worktree&container=${c.slug}&repo=atlas`;
const base = () => `/v1/workspaces/${wsId}`;
const read = async (path: string) => (await alex.json<{ content: string }>(`${base()}/fs/file?${q()}&path=${path}`)).content;
const write = (path: string, content: string) => alex.json(`${base()}/fs/file?${q()}&path=${path}`, { method: "PUT", json: { content } });
/** The hunks of a file's diff, each from its `@@` line on, as the Changes tab sends them. */
const hunks = async (target: string, path: string) => {
	const { diff } = await alex.json<{ diff: string }>(`${base()}/git/diff?${q()}&target=${encodeURIComponent(target)}&path=${path}`);
	return diff.split(/^(?=@@ )/m).slice(1);
};
const revert = (path: string, hunk: string) => alex.request(`${base()}/git/revert-hunk?${q()}`, { json: { path, hunk } });

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas"] });
	await gh.addRepo("northport/atlas", { files: { "README.md": "# atlas\n" } });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Atlas", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
	await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });
	const atlasId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos.every((r) => r.status === "ready"), 20_000, "clones");
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "the agent");
	const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, {
		json: { title: "Greek", instructions: `Greek\n@@write atlas/list.md\n${LINES.join("\n")}\n@@end\n@@run cd atlas && git add -A && git commit -q -m list`, flow: "direct", repos: [{ repoId: atlasId, mode: "worktree" }] },
	});
	await until(async () => (await alex.json<Container>(`/v1/containers/${made.id}`)).status === "done", 40_000, "the project to be done");
	c = await alex.json<Container>(`/v1/containers/${made.id}`);
}, 120_000);
afterAll(async () => {
	await stack.stop();
	gh.stop?.();
});

describe("revert one change", () => {
	test("one hunk of the uncommitted diff goes; the other stays, and nothing is committed", async () => {
		const edited = LINES.map((line, i) => (i === 1 ? "BETA" : i === 10 ? "LAMBDA" : line));
		await write("list.md", `${edited.join("\n")}\n`);
		const [first, second] = await hunks("uncommitted", "list.md");
		expect(second).toContain("+LAMBDA");
		const commitsBefore = (await alex.json<{ commits: unknown[] }>(`${base()}/git/commits?${q()}`)).commits.length;

		expect((await revert("list.md", second!)).status).toBe(200);
		expect(await read("list.md")).toBe(`${LINES.map((line, i) => (i === 1 ? "BETA" : line)).join("\n")}\n`);
		expect(await hunks("uncommitted", "list.md")).toEqual([first!]);
		expect((await alex.json<{ commits: unknown[] }>(`${base()}/git/commits?${q()}`)).commits.length).toBe(commitsBefore);

		// The same hunk again: the file no longer has it, so it is refused and the file is as it was.
		const again = await revert("list.md", second!);
		expect(again.status).toBe(409);
		expect(((await again.json()) as { code: string }).code).toBe("hunk_stale");
		expect(await read("list.md")).toContain("BETA");
	}, 60_000);

	test("a hunk of a commit is undone in the working tree, as an uncommitted change", async () => {
		await alex.json(`${base()}/git/discard?${q()}`, { json: { paths: ["list.md"] } });
		const { commits } = await alex.json<{ commits: { sha: string; message: string }[] }>(`${base()}/git/commits?${q()}`);
		const sha = commits.find((m) => m.message === "list")!.sha;
		const [added] = await hunks(sha, "list.md");
		expect(added).toStartWith("@@ -0,0 +1,12 @@");
		expect((await revert("list.md", added!)).status).toBe(200);
		// Reversing the hunk that added the file takes the file away, and the change waits uncommitted.
		const files = await alex.json<{ files: { path: string; status: string }[] }>(`${base()}/git/diff-files?${q()}&target=uncommitted`);
		expect(files.files).toContainEqual(expect.objectContaining({ path: "list.md", status: "D" }));
		await alex.json(`${base()}/git/discard?${q()}`, { json: { paths: ["list.md"] } });
		expect(await read("list.md")).toBe(`${LINES.join("\n")}\n`);
	}, 60_000);

	test("the path and the hunk are checked: nothing outside the one file is touched", async () => {
		await write("list.md", `${LINES.map((line, i) => (i === 0 ? "ALPHA" : line)).join("\n")}\n`);
		const [hunk] = await hunks("uncommitted", "list.md");
		expect((await revert("../list.md", hunk!)).status).toBe(400);
		expect((await revert("/etc/passwd", hunk!)).status).toBe(400);
		// A second file's header smuggled into the hunk is not a hunk line.
		expect((await revert("list.md", `${hunk}diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n-# atlas\n+# pwned\n`)).status).toBe(400);
		expect((await revert("list.md", "rm -rf /\n")).status).toBe(400);
		// The hunk names list.md; sent for README.md it does not apply there.
		expect((await revert("README.md", hunk!)).status).toBe(409);
		expect(await read("README.md")).toBe("# atlas\n");
		expect(await read("list.md")).toStartWith("ALPHA\n");
	}, 60_000);
});
