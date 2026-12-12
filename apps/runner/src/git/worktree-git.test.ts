import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { buildConflictPrompt } from "@yard/shared/chat";
import type { AgentEvent } from "@yard/shared/contract";
import { git, gitRepo, tempDir } from "@yard/shared/testing";
import { RpcError, type StreamContext } from "../rpc.ts";
import { createTestRunner, type TestRunner } from "../testing/harness.ts";
import { until } from "../testing/stack.ts";

/*
 * The git actions of a project worktree against a real remote: a bare repository, a second clone standing in for
 * "someone else pushed to main", and the project's branch `ctr/<slug>` in a worktree made by the runner.
 */
const WS = "ws_gitactions0000000000000000";
const SLUG = "git-actions";
const AUTHOR = { name: "Alex Kim", email: "alex@northport.dev" };
let t: TestRunner;
let home: string;
let remote: string;
/** A clone outside Yard: what other people push from. */
let other: string;
let tree: string;
const root = { workspaceId: WS, scope: "worktree" as const, container: SLUG, repo: "atlas" };
const BASE = "origin/main";

const status = () => t.call("git.status", { root, base: BASE });
const projectRepo = async () => (await t.call("container.status", { workspaceId: WS, slug: SLUG, repos: [{ slug: "atlas", base: BASE }] })).repos[0];
const failure = async (run: () => Promise<unknown>): Promise<string> => {
	try {
		await run();
	} catch (err) {
		return err instanceof RpcError ? err.code : `not an RpcError: ${String(err)}`;
	}
	return "no error";
};

function writeFiles(dir: string, map: Record<string, string>): void {
	for (const [path, content] of Object.entries(map)) {
		mkdirSync(join(dir, path, ".."), { recursive: true });
		writeFileSync(join(dir, path), content);
	}
}

/** Someone else changes files on main and pushes them. */
async function pushToMain(map: Record<string, string>, message: string): Promise<void> {
	await git(other, "checkout", "-q", "main");
	await git(other, "pull", "-q", "--ff-only", "origin", "main");
	writeFiles(other, map);
	await git(other, "add", "-A");
	await git(other, "commit", "-q", "-m", message);
	await git(other, "push", "-q", "origin", "main");
}

/** A commit on the project's branch, made in the worktree the way the Git tab does. */
async function commitHere(file: string, content: string, message: string): Promise<void> {
	writeFileSync(join(tree, file), content);
	await t.call("git.commit", { root, message, author: AUTHOR });
}

beforeAll(async () => {
	t = createTestRunner();
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" })).home;
	const base = tempDir("yard-git-actions-");
	remote = await gitRepo({ bare: true, dir: join(base, "atlas.git"), files: { "README.md": "# atlas\n", "config.txt": "colour = blue\n" } });
	other = join(base, "other");
	await git(base, "clone", "-q", remote, other);
	await t.call("repo.ensure", { workspaceId: WS, slug: "atlas", url: `file://${remote}` });
	await t.call("container.create", { workspaceId: WS, slug: SLUG, repos: [{ slug: "atlas", mode: "worktree", branch: `ctr/${SLUG}`, base: BASE }], blockIds: [], attachments: [] });
	tree = join(home, SLUG, "atlas");
});
afterAll(() => t.stop());

describe("git actions of a worktree", () => {
	test("status counts the branch against its base and says nothing is half done", async () => {
		expect(await status()).toMatchObject({ branch: `ctr/${SLUG}`, aheadBase: 0, behindBase: 0, operation: null, conflicted: [], dirty: 0 });
		await commitHere("feature.txt", "one\n", "Add the feature");
		expect(await status()).toMatchObject({ aheadBase: 1, behindBase: 0 });
	});

	test("fetch refreshes origin/* and moves nothing in the tree", async () => {
		await pushToMain({ "docs.md": "docs\n" }, "Add docs");
		// Nothing is known about it until someone fetches.
		expect((await status()).behindBase).toBe(0);
		const head = (await status()).head;
		await t.call("git.fetch", { root });
		expect(await status()).toMatchObject({ aheadBase: 1, behindBase: 1, head, dirty: 0 });
		expect(existsSync(join(tree, "docs.md"))).toBe(false);
		// The project's numbers say the same.
		expect(await projectRepo()).toMatchObject({ aheadBase: 1, behindBase: 1, upstreamBehind: 0, operation: null, conflicted: [] });
	});

	test("update from the base merges it in when nothing conflicts", async () => {
		expect(await t.call("git.conflictPreview", { root, base: BASE })).toEqual({ conflicts: false, files: [] });
		const merged = await t.call("git.updateFromBase", { root, base: BASE, author: AUTHOR });
		expect(merged.result).toBe("merged");
		expect(existsSync(join(tree, "docs.md"))).toBe(true);
		expect(await status()).toMatchObject({ aheadBase: 2, behindBase: 0, dirty: 0, operation: null });
		// The merge commit is the person's, like every commit made from Yard.
		expect((await t.call("git.log", { root, limit: 1 })).commits[0]).toMatchObject({ author: "Alex Kim" });
		expect((await t.call("git.updateFromBase", { root, base: BASE, author: AUTHOR })).result).toBe("up_to_date");
	});

	test("update refuses a tree with uncommitted files", async () => {
		writeFileSync(join(tree, "scratch.txt"), "wip\n");
		expect(await failure(() => t.call("git.updateFromBase", { root, base: BASE, author: AUTHOR }))).toBe("uncommitted_changes");
		await t.call("git.discard", { root, paths: [] });
	});

	test("pull fast-forwards to the branch's upstream, and leaves a diverged branch alone", async () => {
		expect(await failure(() => t.call("git.pull", { root }))).toBe("no_upstream");
		// The process driver has no askpass and a file:// remote needs no token.
		await t.call("git.push", { root, auth: { token: "unused" }, url: `file://${remote}` });
		expect((await t.call("git.pull", { root })).updated).toBe(false);

		// Someone pushes to the project's branch from elsewhere: the worktree is behind its upstream.
		await git(other, "fetch", "-q", "origin");
		await git(other, "checkout", "-q", "-B", `ctr/${SLUG}`, `origin/ctr/${SLUG}`);
		writeFileSync(join(other, "remote-only.txt"), "from elsewhere\n");
		await git(other, "add", "-A");
		await git(other, "commit", "-q", "-m", "A commit made elsewhere");
		await git(other, "push", "-q", "origin", `ctr/${SLUG}`);
		await t.call("git.fetch", { root });
		expect(await projectRepo()).toMatchObject({ upstreamBehind: 1, unpushed: 0 });
		expect(await t.call("git.pull", { root })).toMatchObject({ updated: true });
		expect(readFileSync(join(tree, "remote-only.txt"), "utf8")).toBe("from elsewhere\n");

		// Diverged: a commit here and another one there.
		writeFileSync(join(other, "remote-only.txt"), "changed elsewhere\n");
		await git(other, "commit", "-q", "-am", "Another commit elsewhere");
		await git(other, "push", "-q", "origin", `ctr/${SLUG}`);
		await commitHere("local-only.txt", "local\n", "A commit made here");
		const before = await status();
		expect(await failure(() => t.call("git.pull", { root }))).toBe("upstream_diverged");
		expect(await status()).toMatchObject({ head: before.head, dirty: 0, operation: null, ahead: 1, behind: 1 });
		expect(readFileSync(join(tree, "remote-only.txt"), "utf8")).toBe("from elsewhere\n");
		// Put the branch back in step for what follows: the other clone takes this side.
		await git(other, "fetch", "-q", "origin");
		await git(tree, "merge", "-q", "--no-edit", `origin/ctr/${SLUG}`);
		await t.call("git.push", { root, auth: { token: "unused" }, url: `file://${remote}` });
	});

	test("a conflict with the base is previewed without touching the tree, and an update that hits it leaves the worktree as it was", async () => {
		await pushToMain({ "config.txt": "colour = green\n" }, "Main picks green");
		await commitHere("config.txt", "colour = red\n", "The branch picks red");
		await t.call("git.fetch", { root });
		const before = await status();
		expect(await t.call("git.conflictPreview", { root, base: BASE })).toEqual({ conflicts: true, files: ["config.txt"] });
		expect(await status()).toMatchObject({ head: before.head, dirty: 0, operation: null });

		const update = await t.call("git.updateFromBase", { root, base: BASE, author: AUTHOR });
		expect(update).toMatchObject({ result: "conflict", files: ["config.txt"], head: before.head });
		expect(await status()).toMatchObject({ head: before.head, dirty: 0, operation: null, conflicted: [] });
		expect(readFileSync(join(tree, "config.txt"), "utf8")).toBe("colour = red\n");
	});

	test("a merge left half done is reported with its files; commit, pull and update refuse; abort restores the tree", async () => {
		const before = await status();
		// What an agent or a terminal leaves behind when it stops in the middle.
		await git(tree, "merge", "--no-edit", BASE).catch(() => {});
		const stuck = await status();
		expect(stuck).toMatchObject({ operation: "merge", conflicted: ["config.txt"] });
		expect(stuck.dirty).toBeGreaterThan(0);
		expect(await projectRepo()).toMatchObject({ operation: "merge", conflicted: ["config.txt"] });

		expect(await failure(() => t.call("git.commit", { root, message: "by accident", author: AUTHOR }))).toBe("git_operation_in_progress");
		expect(await failure(() => t.call("git.pull", { root }))).toBe("git_operation_in_progress");
		expect(await failure(() => t.call("git.updateFromBase", { root, base: BASE, author: AUTHOR }))).toBe("git_operation_in_progress");

		expect(await t.call("git.abort", { root })).toEqual({ aborted: "merge" });
		expect(await status()).toMatchObject({ head: before.head, dirty: 0, operation: null, conflicted: [] });
		expect(readFileSync(join(tree, "config.txt"), "utf8")).toBe("colour = red\n");
		expect(await failure(() => t.call("git.abort", { root }))).toBe("nothing_to_abort");
	});

	test("an update with keep leaves the merge half done for resolving by hand; finishing refuses while a marker is left, then commits the merge", async () => {
		const before = await status();
		const update = await t.call("git.updateFromBase", { root, base: BASE, author: AUTHOR, keep: true });
		expect(update).toMatchObject({ result: "conflict", files: ["config.txt"], head: before.head });
		expect(await status()).toMatchObject({ operation: "merge", conflicted: ["config.txt"] });
		expect(readFileSync(join(tree, "config.txt"), "utf8")).toMatch(/^<<<<<<< /m);

		expect(await failure(() => t.call("git.finishMerge", { root, author: AUTHOR }))).toBe("unresolved_conflicts");
		writeFileSync(join(tree, "config.txt"), "colour = red and green\n");
		const { sha } = await t.call("git.finishMerge", { root, author: AUTHOR });
		expect(await status()).toMatchObject({ head: sha, dirty: 0, operation: null, conflicted: [] });
		expect(await git(tree, "rev-parse", "HEAD^2")).toBe(await git(tree, "rev-parse", BASE));
		expect(await failure(() => t.call("git.finishMerge", { root, author: AUTHOR }))).toBe("nothing_to_finish");

		// Taken back out, so the agent's turn below finds the conflict again.
		await git(tree, "reset", "-q", "--hard", before.head!);
	});

	test("the agent resolves the conflict: a merge commit of the base on the project's branch, a clean tree, and after the push nothing conflicts", async () => {
		const prompt = `<!-- yard:mode=chat -->\n\nAlex says:\n\n<message>\n${buildConflictPrompt({ dir: "atlas", branch: `ctr/${SLUG}`, base: BASE, files: ["config.txt"] })}\n</message>`;
		const chunks: AgentEvent[] = [];
		let ended: number | null = null;
		const ctx: StreamContext = { sid: "s", write: (chunk) => chunks.push(chunk as AgentEvent), end: (code) => (ended = code ?? 0), onData: () => {}, onEnd: () => {} };
		await t.runner.registry.openStream("agent.turn", { workspaceId: WS, turnId: "t_resolve", provider: "fake", container: SLUG, prompt, author: AUTHOR }, ctx);
		await until(() => ended !== null, 30_000, "the resolving turn");
		expect(chunks.at(-1)).toMatchObject({ type: "done", code: 0 });

		const after = await status();
		expect(after).toMatchObject({ dirty: 0, operation: null, conflicted: [], behindBase: 0 });
		// The newest commit is a merge whose second parent is the base's tip.
		expect(await git(tree, "rev-parse", "HEAD^2")).toBe(await git(tree, "rev-parse", BASE));
		expect(readFileSync(join(tree, "config.txt"), "utf8")).not.toMatch(/^(<<<<<<<|=======|>>>>>>>)/m);
		expect((await t.call("git.log", { root, limit: 1 })).commits[0]).toMatchObject({ author: "Alex Kim" });

		// Pushed, the branch on the remote merges into main without a conflict: what GitHub calls mergeable.
		await t.call("git.push", { root, auth: { token: "unused" }, url: `file://${remote}` });
		expect(await t.call("git.conflictPreview", { root, base: BASE })).toEqual({ conflicts: false, files: [] });
		await git(other, "fetch", "-q", "origin");
		await git(other, "checkout", "-q", "main");
		await git(other, "pull", "-q", "--ff-only", "origin", "main");
		await git(other, "merge", "-q", "--no-edit", `origin/ctr/${SLUG}`);
	});

	test("two branches that both add migration 0001: the merge finishes without the agent, ours move to 0002 and the journal is regenerated", async () => {
		const D = "apps/api/drizzle";
		const entry = (idx: number, tag: string) => ({ idx, version: "7", when: 1_700_000_000_000 + idx, tag, breakpoints: true });
		const snapshot = (id: string, prevId: string, tables: string[]) => JSON.stringify({ id, prevId, version: "7", dialect: "postgresql", tables: Object.fromEntries(tables.map((t) => [t, {}])) }, null, 2);
		const journal = (tags: string[]) => JSON.stringify({ version: "7", dialect: "postgresql", entries: tags.map((tag, i) => entry(i, tag)) }, null, 2);
		// Both start from 0000.
		await pushToMain({ [`${D}/0000_init.sql`]: "CREATE TABLE a ();\n", [`${D}/meta/_journal.json`]: journal(["0000_init"]), [`${D}/meta/0000_snapshot.json`]: snapshot("s0", "00000000-0000-0000-0000-000000000000", ["a"]) }, "Add the first migration");
		expect((await t.call("git.updateFromBase", { root, base: BASE, author: AUTHOR })).result).toBe("merged");

		// Main adds 0001_base_thing; the project adds 0001_our_thing.
		await pushToMain({ [`${D}/0001_base_thing.sql`]: "CREATE TABLE b ();\n", [`${D}/meta/_journal.json`]: journal(["0000_init", "0001_base_thing"]), [`${D}/meta/0001_snapshot.json`]: snapshot("s1-base", "s0", ["a", "b"]) }, "Add the base's migration");
		writeFiles(tree, { [`${D}/0001_our_thing.sql`]: "CREATE TABLE c ();\n", [`${D}/meta/_journal.json`]: journal(["0000_init", "0001_our_thing"]), [`${D}/meta/0001_snapshot.json`]: snapshot("s1-ours", "s0", ["a", "c"]) });
		await t.call("git.commit", { root, message: "Add our migration", author: AUTHOR });
		await t.call("git.fetch", { root });
		// git alone stops on the journal and the snapshot.
		expect((await t.call("git.conflictPreview", { root, base: BASE })).files.sort()).toEqual([`${D}/meta/0001_snapshot.json`, `${D}/meta/_journal.json`]);

		const update = await t.call("git.updateFromBase", { root, base: BASE, author: AUTHOR });
		expect(update).toMatchObject({ result: "merged", files: [], renumbered: [{ from: `${D}/0001_our_thing.sql`, to: `${D}/0002_our_thing.sql` }] });
		expect(await status()).toMatchObject({ dirty: 0, operation: null, conflicted: [], behindBase: 0 });
		expect(await git(tree, "rev-parse", "HEAD^2")).toBe(await git(tree, "rev-parse", BASE));
		expect(existsSync(join(tree, D, "0001_our_thing.sql"))).toBe(false);
		expect(readFileSync(join(tree, D, "0001_base_thing.sql"), "utf8")).toBe("CREATE TABLE b ();\n");
		expect(readFileSync(join(tree, D, "0002_our_thing.sql"), "utf8")).toBe("CREATE TABLE c ();\n");
		// Base's journal and snapshot as base has them, then ours, chained after base's last snapshot.
		const merged = JSON.parse(readFileSync(join(tree, D, "meta/_journal.json"), "utf8")) as { entries: { idx: number; tag: string; when: number }[] };
		expect(merged.entries.map((e) => [e.idx, e.tag])).toEqual([
			[0, "0000_init"],
			[1, "0001_base_thing"],
			[2, "0002_our_thing"],
		]);
		expect(merged.entries[2]!.when).toBe(1_700_000_000_001);
		expect(JSON.parse(readFileSync(join(tree, D, "meta/0001_snapshot.json"), "utf8"))).toMatchObject({ id: "s1-base", prevId: "s0" });
		expect(JSON.parse(readFileSync(join(tree, D, "meta/0002_snapshot.json"), "utf8"))).toMatchObject({ id: "s1-ours", prevId: "s1-base", tables: { a: {}, c: {} } });
		expect((await t.call("git.log", { root, limit: 1 })).commits[0]).toMatchObject({ author: "Alex Kim" });
		// Nothing left to merge.
		expect((await t.call("git.updateFromBase", { root, base: BASE, author: AUTHOR })).result).toBe("up_to_date");
	});

	test("a real conflict next to the migrations is left to the agent, with the tree as it was", async () => {
		const before = await status();
		await pushToMain({ "config.txt": "colour = green\n" }, "Green on main");
		await commitHere("config.txt", "colour = purple\n", "Purple here");
		const update = await t.call("git.updateFromBase", { root, base: BASE, author: AUTHOR });
		expect(update).toMatchObject({ result: "conflict", files: ["config.txt"] });
		expect(update.renumbered).toBeUndefined();
		expect(await status()).toMatchObject({ dirty: 0, operation: null, conflicted: [] });
		expect((await status()).head).not.toBe(before.head);
	});
});
