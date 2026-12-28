// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { finishedWord, GroupOrder, groupProjects, nextProject, nextStep, pageState, projectDocState, projectGroup } from "./project-groups.ts";

type Row = Pick<ContainerDto, "id" | "status" | "agentState" | "flow" | "criteria" | "updatedAt">;

const row = (id: string, status: Row["status"], agentState: Row["agentState"], updatedAt: string): Row => ({ id, status, agentState, flow: "spec", criteria: null, updatedAt }) as unknown as Row;

describe("nextProject", () => {
	// In the sidebar's order: "ask" (Needs you), "draft" (Drafts), "run-new" then "run-old" (Running).
	const list = [
		row("draft", "draft", "idle", "2026-01-04"),
		row("run-old", "ready", "running", "2026-01-01"),
		row("ask", "ready", "awaiting_input", "2026-01-02"),
		row("run-new", "ready", "running", "2026-01-03"),
	];

	test("goes to the project listed after the one closed, or the one before when the last one is closed", () => {
		expect(nextProject(list, "ask")?.id).toBe("draft");
		expect(nextProject(list, "draft")?.id).toBe("run-new");
		expect(nextProject(list, "run-new")?.id).toBe("run-old");
		expect(nextProject(list, "run-old")?.id).toBe("run-new");
	});

	test("is null when no other project is open", () => {
		expect(nextProject([list[0]!], "draft")).toBeNull();
		expect(nextProject([], "draft")).toBeNull();
	});
});

describe("groupProjects with a GroupOrder", () => {
	const ids = (groups: { items: Row[] }[]) => groups.map((g) => g.items.map((item) => item.id));

	test("keeps projects where they are while they stay in their group", () => {
		const order = new GroupOrder();
		const a = row("a", "ready", "running", "2026-01-02");
		const b = row("b", "ready", "running", "2026-01-01");
		expect(ids(groupProjects([a, b], order))).toEqual([["a", "b"]]);
		// "b" is written to again (its progress, a test run): it stays below "a".
		expect(ids(groupProjects([a, { ...b, updatedAt: "2026-01-05" }], order))).toEqual([["a", "b"]]);
	});

	test("puts a project that moves into a group at its top", () => {
		const order = new GroupOrder();
		const a = row("a", "ready", "running", "2026-01-02");
		const b = row("b", "ready", "awaiting_input", "2026-01-01");
		expect(ids(groupProjects([a, b], order))).toEqual([["b"], ["a"]]);
		expect(ids(groupProjects([a, { ...b, agentState: "running" }], order))).toEqual([["b", "a"]]);
	});

	test("lists drafts above the projects ready for review", () => {
		const review = row("review", "done", "idle", "2026-01-03");
		const draft = row("draft", "draft", "idle", "2026-01-01");
		const running = row("running", "ready", "running", "2026-01-02");
		const ask = row("ask", "ready", "awaiting_input", "2026-01-01");
		expect(groupProjects([review, draft, running, ask]).map((g) => g.group)).toEqual(["needs_you", "drafts", "review", "running"]);
	});

	test("orders by updatedAt without one", () => {
		const a = row("a", "ready", "running", "2026-01-02");
		const b = row("b", "ready", "running", "2026-01-03");
		expect(ids(groupProjects([a, b]))).toEqual([["b", "a"]]);
	});
});

describe("a project waiting for an answer", () => {
	test("needs you at the done stage too", () => {
		const asked = row("asked", "done", "awaiting_input", "2026-01-01");
		expect(projectGroup(asked)).toBe("needs_you");
		expect(nextStep(asked)).toBe("Answer the agent");
		expect(projectGroup(row("idle", "done", "idle", "2026-01-01"))).toBe("review");
	});
});

describe("pageState", () => {
	const repo = (extra: object) => ({ mode: "worktree", commits: 2, dirty: 0, unpushed: 2, pushed: false, pr: null, ...extra });
	const withRepos = (status: Row["status"], repos: object[]) => ({ ...row("p", status, "idle", "2026-01-01"), repos }) as unknown as Row;

	test("a row's word agrees with its group's heading", () => {
		expect(pageState(row("a", "done", "idle", "2026-01-01"))).toMatchObject({ group: "review", label: "Ready to review" });
		expect(pageState(withRepos("done", [repo({})]))).toMatchObject({ group: "ship", label: "Ready to push" });
		expect(pageState(withRepos("done", [repo({ unpushed: 0, pushed: true, pr: { state: "merged" } })]))).toMatchObject({ group: "merged", label: "Merged" });
		expect(pageState(row("s", "ready", "idle", "2026-01-01"))).toMatchObject({ group: "stopped", label: "Stopped" });
		expect(pageState(row("d", "draft", "idle", "2026-01-01"))).toMatchObject({ group: "drafts", label: "Draft" });
		expect(pageState(row("q", "done", "awaiting_input", "2026-01-01"))).toMatchObject({ group: "needs_you", label: "Needs input" });
		expect(pageState(row("w", "ready", "running", "2026-01-01"))).toMatchObject({ group: "running", label: "Working" });
	});

	test("the sidebar's word for a finished project: merged once its work is merged, nothing left on the branch", () => {
		expect(finishedWord(row("a", "done", "idle", "2026-01-01"))).toBe("ready");
		expect(finishedWord(withRepos("done", [repo({})]))).toBe("ready");
		expect(finishedWord(withRepos("done", [repo({ pushed: true, unpushed: 0, pr: { state: "open", mergeable: "mergeable" } })]))).toBe("ready");
		// Merged: the branch has no commits left over the base, its pull request merged.
		expect(finishedWord(withRepos("done", [repo({ commits: 0, unpushed: 0, pushed: true, pr: { state: "merged", mergeable: "unknown" } })]))).toBe("merged");
		expect(projectGroup(withRepos("done", [repo({ commits: 0, unpushed: 0, pushed: true, pr: { state: "merged", mergeable: "unknown" } })]))).toBe("review");
	});

	test("a project marked ready to merge waits in its own group until it merges or its agent works again", () => {
		const marked = (base: Row, extra: Partial<Row> = {}) => ({ ...base, readyToMergeAt: "2026-01-02T00:00:00.000Z", ...extra }) as Row;
		expect(pageState(marked(withRepos("done", [repo({})])))).toMatchObject({ group: "merge", label: "Ready to merge" });
		expect(projectGroup(marked(row("m", "done", "idle", "2026-01-01")))).toBe("merge");
		expect(nextStep(marked(row("m", "done", "idle", "2026-01-01")))).toBe("Queue for merge");
		expect(pageState(marked(withRepos("done", [repo({ unpushed: 0, pushed: true, pr: { state: "merged" } })])))).toMatchObject({ group: "merged" });
		expect(pageState(marked(row("q", "done", "awaiting_input", "2026-01-01")))).toMatchObject({ group: "needs_you" });
		expect(pageState(marked(row("w", "ready", "running", "2026-01-01")))).toMatchObject({ group: "running" });
	});
});

describe("projectDocState", () => {
	const now = Date.parse("2026-01-01T12:00:00Z");
	test("a draft is New, a running project Working", () => {
		expect(projectDocState(row("d", "draft", "idle", "2026-01-01"), { now })).toBe("new");
		expect(projectDocState(row("w", "ready", "running", "2026-01-01"), { now })).toBe("working");
	});
	test("a question is Waiting for approval; a finished project Ready to merge", () => {
		expect(projectDocState(row("q", "ready", "awaiting_input", "2026-01-01"), { now })).toBe("waiting");
		expect(projectDocState(row("r", "done", "idle", "2026-01-01"), { now })).toBe("ready");
	});
	test("the merge queue and the agent's silence speak", () => {
		expect(projectDocState(row("m", "done", "idle", "2026-01-01"), { now, mergeItem: { state: "checks" } })).toBe("merging");
		expect(projectDocState(row("s", "ready", "running", "2026-01-01"), { now, lastEventAt: now - 11 * 60 * 1000 })).toBe("stalled");
	});
});
