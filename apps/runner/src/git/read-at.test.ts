import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { RpcError } from "../rpc.ts";
import { createTestRunner, git, type TestRunner } from "../testing/harness.ts";

/*
 * `git.filesAt` and `git.readAt`: a reference clone read at a branch it does not have checked out, at a tag and at a
 * commit, without its checkout moving. What cannot name a commit (an option, a path trick) is refused.
 */
const WS = "ws_readat000000000000000000000";
let t: TestRunner;
const root = { workspaceId: WS, scope: "repo" as const, repo: "atlas" };
const failure = async (run: () => Promise<unknown>): Promise<string> => {
	try {
		await run();
	} catch (err) {
		return err instanceof RpcError ? err.code : `not an RpcError: ${String(err)}`;
	}
	return "no error";
};

beforeAll(async () => {
	t = createTestRunner();
	await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" });
	const base = mkdtempSync(join(tmpdir(), "yard-read-at-"));
	const remote = join(base, "atlas.git");
	const other = join(base, "other");
	mkdirSync(remote);
	await git(remote, "init", "--bare", "-q", "-b", "main");
	await git(base, "clone", "-q", remote, other);
	writeFileSync(join(other, "README.md"), "# atlas\n");
	await git(other, "add", "-A");
	await git(other, "commit", "-q", "-m", "init");
	await git(other, "tag", "v1");
	await git(other, "push", "-q", "origin", "HEAD:main", "v1");
	await git(other, "checkout", "-q", "-b", "release/2.0");
	writeFileSync(join(other, "README.md"), "# atlas 2.0\n");
	writeFileSync(join(other, "notes.txt"), "only on the release\n");
	await git(other, "add", "-A");
	await git(other, "commit", "-q", "-m", "release");
	await git(other, "push", "-q", "origin", "release/2.0");
	await t.call("repo.ensure", { workspaceId: WS, slug: "atlas", url: `file://${remote}` });
});
afterAll(() => t.stop());

test("a branch the clone has not checked out is listed and read, and the checkout stays where it was", async () => {
	const listed = await t.call("git.filesAt", { root, ref: "release/2.0" });
	expect(listed.files.sort()).toEqual(["README.md", "notes.txt"]);
	expect((await t.call("git.readAt", { root, ref: "release/2.0", path: "README.md" })).content).toBe("# atlas 2.0\n");
	expect((await t.call("fs.read", { root, path: "README.md" })).content).toBe("# atlas\n");
	expect((await t.call("git.files", { root })).files).toEqual(["README.md"]);
});

test("a tag and a commit id are read too", async () => {
	const tagged = await t.call("git.readAt", { root, ref: "v1", path: "README.md" });
	expect(tagged.content).toBe("# atlas\n");
	expect((await t.call("git.readAt", { root, ref: tagged.commit.slice(0, 10), path: "README.md" })).content).toBe("# atlas\n");
});

test("what names nothing, or is not a ref or a path, is refused", async () => {
	expect(await failure(() => t.call("git.filesAt", { root, ref: "nope" }))).toBe("unknown_ref");
	expect(await failure(() => t.call("git.readAt", { root, ref: "main", path: "notes.txt" }))).toBe("not_found");
	expect(await failure(() => t.call("git.filesAt", { root, ref: "--output=/tmp/x" }))).toBe("invalid_ref");
	expect(await failure(() => t.call("git.readAt", { root, ref: "main", path: "../etc/passwd" }))).toBe("invalid_path");
	expect(await failure(() => t.call("git.filesAt", { root: { workspaceId: WS, scope: "workspace" }, ref: "main" }))).toBe("invalid_request");
});
