// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { changeClass, changedFolders, CodeCommit, codeRoots, type CommitIO } from "./code-app.svelte.ts";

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
		const io: CommitIO = { commit: async (_ws, _root, message) => (sent.push(message), "abc123") };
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
		const box = new CodeCommit(() => ({ workspaceId: "ws_1", root: { scope: "workspace" } }), { notify: (t) => void notes.push(t), committed: () => {} }, { commit: async () => Promise.reject(new Error("conflict")) });
		box.message = "Try";
		expect(await box.commit()).toBe(false);
		expect(box.message).toBe("Try");
		expect(notes[0]).toStartWith("Could not commit");
	});
});
