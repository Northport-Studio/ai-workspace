// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { changeClass, changedFolders, changesLabel, CodeCommit, codeRoots, type CommitIO } from "./code-app.svelte.ts";

const none = { commitAll: async () => ({ commits: [], skipped: [] }), worktrees: async () => [] };

describe("code app", () => {
	test("roots: home, open projects' worktrees, reference clones", () => {
		const roots = codeRoots(
			[{ repo: { slug: "upstream" } }] as never,
			[
				{ slug: "launch", title: "Launch", closedAt: null, repos: [{ slug: "app", repoSlug: "app", mode: "worktree" }, { slug: "ref", repoSlug: "ref", mode: "readonly" }] },
				{ slug: "old", title: "Old", closedAt: "2026-01-01T00:00:00Z", repos: [{ slug: "app", repoSlug: "app", mode: "worktree" }] },
			] as never,
		);
		expect(roots.map((r) => [r.group, r.label, r.readOnly])).toEqual([
			["home", "Project home", false],
			["worktrees", "Launch · app", false],
			["repos", "upstream", true],
		]);
	});

	test("changed folders and letters", () => {
		expect([...changedFolders(new Map([["src/lib/a.ts", "M"], ["README.md", "A"]]))].sort()).toEqual(["src", "src/lib"]);
		expect(["A", "M", "D", "C"].map((b) => changeClass(b as never))).toEqual(["a", "m", "d", "u"]);
	});

	test("commit sends the message, clears it and reports", async () => {
		const sent: string[] = [];
		const notes: string[] = [];
		let committed = 0;
		const io: CommitIO = { ...none, commit: async (_ws, _root, message) => (sent.push(message), "abc123") };
		const box = new CodeCommit(() => ({ workspaceId: "ws_1", root: { scope: "workspace" } }), { notify: (t) => void notes.push(t), committed: () => void committed++ }, io);
		expect(box.canCommit).toBe(false);
		box.message = "  Fix the tree  ";
		expect(box.canCommit).toBe(true);
		expect(await box.commit()).toBe(true);
		expect(sent).toEqual(["Fix the tree"]);
		expect(box.message).toBe("");
		expect(notes).toEqual(["Committed"]);
		expect(committed).toBe(1);
	});

	test("a failed commit keeps the message", async () => {
		const notes: string[] = [];
		const box = new CodeCommit(() => ({ workspaceId: "ws_1", root: { scope: "workspace" } }), { notify: (t) => void notes.push(t), committed: () => {} }, { ...none, commit: async () => Promise.reject(new Error("conflict")) });
		box.message = "Try";
		expect(await box.commit()).toBe(false);
		expect(box.message).toBe("Try");
		expect(notes[0]).toStartWith("Could not commit");
	});

	test("a worktree root commits all its project's repos together (A18)", async () => {
		const notes: string[] = [];
		const calls: string[] = [];
		const io: CommitIO = {
			commit: async () => (calls.push("one"), "x"),
			commitAll: async (_ws, container, message) => (calls.push(`${container}:${message}`), { commits: [{ repo: "app", sha: "a" }, { repo: "api", sha: "b" }], skipped: ["docs"] }),
			worktrees: async () => [
				{ repo: "app", branch: "launch", changed: 3, aheadBase: 1, behindBase: 0 },
				{ repo: "api", branch: "launch", changed: 2, aheadBase: 0, behindBase: 0 },
			],
		};
		const box = new CodeCommit(() => ({ workspaceId: "ws_1", root: { scope: "worktree", container: "launch", repo: "app" } }), { notify: (t) => void notes.push(t), committed: () => {} }, io);
		await box.loadWorktrees();
		expect(changesLabel(3, box.worktrees)).toBe("5 files in 2 repos");
		box.message = "Ship it";
		expect(await box.commit()).toBe(true);
		expect(calls).toEqual(["launch:Ship it"]);
		expect(notes).toEqual(["Committed 2 repos together"]);
		expect(changesLabel(1, null)).toBe("1 file");
	});
});
