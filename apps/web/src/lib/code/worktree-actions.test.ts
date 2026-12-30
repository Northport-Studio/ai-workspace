// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { WorktreeRef } from "./code-app.svelte.ts";
import { branchProblem, WorktreeActions, type WorktreeIO } from "./worktree-actions.svelte.ts";

const ref = (over: Partial<WorktreeRef> = {}): WorktreeRef => ({ containerId: "c1", title: "Launch", repo: "app", branch: "yard/launch", pushed: false, dirty: 0, ...over });

function setup(io: Partial<WorktreeIO> = {}) {
	const calls: unknown[][] = [];
	const notes: [string, string | undefined][] = [];
	const done: unknown[] = [];
	const full: WorktreeIO = {
		rename: async (...args) => (calls.push(["rename", ...args]), { id: "c1" } as never),
		remove: async (...args) => (calls.push(["remove", ...args]), { id: "c1" } as never),
		...io,
	};
	const actions = new WorktreeActions({ notify: (t, tone) => void notes.push([t, tone]), done: (c) => void done.push(c) }, full);
	return { actions, calls, notes, done };
}

describe("worktree actions", () => {
	test("branch names", () => {
		expect(branchProblem("  ", "a")).toBe("Name the branch.");
		expect(branchProblem("a", "a")).toBe("That is its name already.");
		expect(branchProblem("has space", "a")).toContain("git does not accept");
		expect(branchProblem(" yard/next ", "a")).toBeNull();
	});

	test("rename sends the trimmed name, reports and hands the container on", async () => {
		const { actions, calls, notes, done } = setup();
		actions.start("rename", ref());
		expect(actions.branch).toBe("yard/launch");
		expect(actions.problem).toBe("That is its name already.");
		expect(await actions.submit()).toBe(false);
		actions.setBranch(" yard/next ");
		expect(await actions.submit()).toBe(true);
		expect(calls).toEqual([["rename", "c1", "app", "yard/next"]]);
		expect(notes).toEqual([["Renamed the branch to yard/next", undefined]]);
		expect(done).toEqual([{ id: "c1" }]);
		expect(actions.open).toBeNull();
	});

	test("remove forces only a dirty worktree; a refusal keeps the dialog with the reason", async () => {
		const { actions, calls } = setup();
		actions.start("remove", ref({ dirty: 3 }));
		expect(actions.problem).toBeNull();
		expect(await actions.submit()).toBe(true);
		actions.start("remove", ref());
		await actions.submit();
		expect(calls).toEqual([
			["remove", "c1", "app", true],
			["remove", "c1", "app", false],
		]);

		const failing = setup({ remove: async () => Promise.reject(new Error("The worktree has changes")) });
		failing.actions.start("remove", ref());
		expect(await failing.actions.submit()).toBe(false);
		expect(failing.actions.open?.action).toBe("remove");
		expect(failing.actions.error).toContain("changes");
		expect(failing.done).toEqual([]);
	});
});
