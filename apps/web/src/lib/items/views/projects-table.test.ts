// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { pageState } from "#lib/workspace/project-groups.ts";
import { PAGE_GROUPS } from "#lib/workspace/projects-page.svelte.ts";
import { hasWork, moveInQueue, projectsTable, readyToShip, rowOf, TABLE_GROUPS, tableGroupOf, type WorkContainer } from "./projects-table.ts";

const worktree = (branch: string, extra: Record<string, unknown> = {}) => ({ mode: "worktree", branch, additions: 12, deletions: 3, pr: null, ...extra });

/** Projects as the demo seed has them: one per state the old Projects page groups by. */
function project(id: string, status: string, agentState: string, extra: Record<string, unknown> = {}): WorkContainer {
	return { id, slug: id, title: `Project ${id}`, status, agentState, flow: "spec", criteria: null, setup: null, closedAt: null, deletingAt: null, readyToMergeAt: null, agent: { provider: "claude", model: null, effort: null }, repos: [worktree(`${id}-branch`)], testRuns: [], background: [], updatedAt: `2026-12-${String(10 + id.length).padStart(2, "0")}T10:00:00Z`, ...extra } as unknown as WorkContainer;
}

const seeded = [
	project("ask", "ready", "awaiting_input"),
	project("run", "ready", "running"),
	project("review", "done", "idle"),
	project("ship", "done", "idle", { repos: [worktree("ship-branch", { pr: { number: 7, url: "https://example.test/pull/7", state: "open", mergeable: "mergeable", draft: false } })] }),
	project("merge", "done", "idle", { readyToMergeAt: "2026-12-20T10:00:00Z" }),
	project("merged", "done", "idle", { repos: [worktree("m", { pr: { number: 3, url: "https://example.test/pull/3", state: "merged", mergeable: "unknown", draft: false } })] }),
	project("stopped", "stopped", "idle"),
	project("draft", "draft", "idle"),
	project("idea", "draft", "idle", { agent: { provider: null, model: null, effort: null }, repos: [] }),
	project("closed", "done", "idle", { closedAt: "2026-12-01T00:00:00Z" }),
];

describe("the Projects table", () => {
	test("puts every project with work in the group the old Projects page did, Ready to merge under Ready to ship", () => {
		const groups = projectsTable(seeded);
		for (const c of seeded.filter(hasWork)) {
			const old = pageState(c).group;
			const now = groups.find((g) => g.rows.some((r) => r.id === c.id))?.id;
			expect(now).toBe(old === "merge" ? "ship" : old);
		}
		expect(groups.find((g) => g.id === "ship")!.rows.map((r) => r.id).toSorted()).toEqual(["merge", "ship"]);
	});

	test("has the old page's headings, in its order", () => {
		const old = PAGE_GROUPS.filter((g) => g.id !== "merge").map((g) => [g.id, g.label]);
		expect(TABLE_GROUPS.map((g) => [g.id, g.label]).toSorted()).toEqual(old.toSorted());
		expect(TABLE_GROUPS.map((g) => g.label)).toEqual(["Needs you", "Working", "Ready to review", "Ready to ship", "Merged", "Stopped", "Draft"]);
	});

	test("leaves out items no agent started and without a worktree, and closed projects", () => {
		const ids = projectsTable(seeded).flatMap((g) => g.rows.map((r) => r.id));
		expect(ids).not.toContain("idea");
		expect(ids).not.toContain("closed");
		expect(ids).toContain("draft");
	});

	test("a row reads the agent, branches, diff stat, pull request and checks", () => {
		const row = rowOf(project("ship", "done", "idle", { repos: [worktree("a", { pr: { number: 7, url: "u", state: "open", mergeable: "mergeable", draft: true } }), worktree("b")], testRuns: [{ label: "e2e", passed: 40, failed: 2, endedAt: "2026-12-20T10:00:00Z", exitCode: 1, processId: null }] }));
		expect(row).toMatchObject({ agent: "Claude", branches: ["a", "b"], additions: 24, deletions: 6, pr: { number: 7, state: "open", draft: true }, checks: { state: "fail", label: "2 failed" } });
	});
});

describe("Ready to ship", () => {
	test("lists projects ready to ship that are not queued yet", () => {
		const queue = [{ containerId: "merge", state: "queued" }] as never;
		expect(readyToShip(seeded, queue).map((c) => c.id)).toEqual(["ship"]);
		expect(tableGroupOf(seeded[4]!)).toBe("ship");
	});

	test("a dragged item lands before the one it was dropped on, or at the end", () => {
		expect(moveInQueue(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
		expect(moveInQueue(["a", "b", "c"], "a", null)).toEqual(["b", "c", "a"]);
		expect(moveInQueue(["a", "b", "c"], "a", "x")).toEqual(["a", "b", "c"]);
	});
});
