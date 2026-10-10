/**
 * `repo.blobs`: the parsers against what git prints (fixtures captured from git 2.39), and the method against a real
 * clone: a linked file's blob id at the head of the workspace's copy, null once it is gone, and who last touched it.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { RpcError } from "../rpc.ts";
import { createTestRunner, git, type TestRunner } from "../testing/harness.ts";
import { isRepoPath, parseLastCommit, parseLsTree } from "./blobs.ts";

const fixture = (name: string) => readFileSync(join(import.meta.dir, "__fixtures__", name), "utf8");

describe("parsers", () => {
	test("ls-tree -z gives each file its blob; a path that is not there is simply absent", () => {
		const found = parseLsTree(fixture("ls-tree-z.txt"));
		expect([...found.keys()]).toEqual([".env.example", "api/routes/checkout.ts", "docs dir/open api.yaml", "link.ts"]);
		expect(found.get("api/routes/checkout.ts")).toBe("78981922613b2afb6025042ff6bd878ac1994e85");
		expect(found.has("missing.ts")).toBe(false);
		expect(parseLsTree("040000 tree 61780798228d17af2d34fce4cfbdf35556832472\tapi\0").size).toBe(0);
		expect(parseLsTree("").size).toBe(0);
	});

	test("the last commit of a path has its id, its author and its time", () => {
		expect(parseLastCommit(fixture("log-last-commit.txt"))).toEqual({ sha: "0d1f97ca4b02a7c9d5428b6aefbd80d15878314d", author: "Alex Kim", at: "2026-03-09T09:30:00+01:00" });
		expect(parseLastCommit("")).toBeNull();
		expect(parseLastCommit("fatal: bad revision\n")).toBeNull();
	});

	test("only paths inside the repository are taken", () => {
		for (const ok of ["a.ts", "api/routes/checkout.ts", ".env.example", "docs dir/open api.yaml"]) expect(isRepoPath(ok)).toBe(true);
		for (const bad of ["", "/etc/passwd", "../x", "a/../../x", "a//b", "./a", "-rf", ":(glob)**", "a\nb", "a\0b"]) expect(isRepoPath(bad)).toBe(false);
	});
});

describe("repo.blobs on a real clone", () => {
	const WS = "ws_blobs000000000000000000000";
	let t: TestRunner;
	let other: string;
	let base: string;

	const push = async (message: string) => {
		await git(other, "add", "-A");
		await git(other, "commit", "-q", "--author=Hannah Lee <hannah@northport.dev>", "-m", message);
		await git(other, "push", "-q", "origin", "HEAD:main");
	};
	const fetch = () => t.call("repo.ensure", { workspaceId: WS, slug: "atlas", url: `file://${join(base, "atlas.git")}` });
	const blobs = (paths: { path: string; known?: string | null }[]) => t.call("repo.blobs", { workspaceId: WS, slug: "atlas", paths });

	beforeAll(async () => {
		t = createTestRunner();
		await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" });
		base = mkdtempSync(join(tmpdir(), "yard-blobs-"));
		const remote = join(base, "atlas.git");
		other = join(base, "other");
		mkdirSync(remote);
		await git(remote, "init", "--bare", "-q", "-b", "main");
		await git(base, "clone", "-q", remote, other);
		mkdirSync(join(other, "api"));
		writeFileSync(join(other, "api", "checkout.ts"), "export const total = 1;\n");
		writeFileSync(join(other, ".env.example"), "HOST=\n");
		await push("init");
		await fetch();
	});
	afterAll(async () => {
		await t.stop();
		rmSync(base, { recursive: true, force: true });
	});

	test("a linked file has a blob id; one that is not there has none; no commit is looked up unless asked", async () => {
		const first = await blobs([{ path: "api/checkout.ts" }, { path: ".env.example" }, { path: "nope.ts" }]);
		expect(first.head).toMatch(/^[0-9a-f]{40}$/);
		expect(first.files.map((f) => [f.path, !!f.blob, f.commit])).toEqual([["api/checkout.ts", true, null], [".env.example", true, null], ["nope.ts", false, null]]);
		expect(first.files[0]!.blob).toBe((await git(other, "rev-parse", "HEAD:api/checkout.ts")).trim());
	});

	test("after a fetch a changed file has a new blob and names its commit; a deleted one is gone and names the commit that removed it", async () => {
		const before = await blobs([{ path: "api/checkout.ts" }, { path: ".env.example" }]);
		const known = Object.fromEntries(before.files.map((f) => [f.path, f.blob]));
		writeFileSync(join(other, "api", "checkout.ts"), "export const total = 2;\n");
		rmSync(join(other, ".env.example"));
		await push("Change the total, drop the example");
		// Nothing moves until the workspace's copy is fetched.
		expect((await blobs([{ path: "api/checkout.ts", known: known["api/checkout.ts"] }])).files[0]).toMatchObject({ blob: known["api/checkout.ts"], commit: null });
		await fetch();
		const after = await blobs([{ path: "api/checkout.ts", known: known["api/checkout.ts"] }, { path: ".env.example", known: known[".env.example"] }]);
		const sha = (await git(other, "rev-parse", "HEAD")).trim();
		expect(after.head).toBe(sha);
		expect(after.files[0]!.blob).not.toBe(known["api/checkout.ts"]);
		expect(after.files[0]!.commit).toMatchObject({ sha, author: "Hannah Lee" });
		expect(after.files[1]).toMatchObject({ path: ".env.example", blob: null, commit: { sha, author: "Hannah Lee" } });
	});

	test("a path outside the repository, or a repository that is not cloned, is refused", async () => {
		const code = async (run: () => Promise<unknown>) => run().then(() => "ok", (err) => (err instanceof RpcError ? err.code : String(err)));
		expect(await code(() => blobs([{ path: "../../etc/passwd" }]))).toBe("invalid_path");
		expect(await code(() => t.call("repo.blobs", { workspaceId: WS, slug: "nope", paths: [{ path: "a.ts" }] }))).toBe("repo_not_cloned");
	});
});
