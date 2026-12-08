import { describe, expect, test } from "bun:test";
import { containerStatusInfo, criteriaHolding, openCriteriaCount, shipState, type ContainerAgentState, type ContainerShipRepo, type ContainerStatus } from "./container-status.ts";

const kind = (status: ContainerStatus, agentState: ContainerAgentState, more: Omit<Parameters<typeof containerStatusInfo>[1], "agentState"> = {}) => containerStatusInfo(status, { agentState, ...more }).kind;

describe("containerStatusInfo", () => {
	test("the kind follows the agent first, then the status; the stage follows the status", () => {
		for (const status of ["creating", "draft", "ready"] as const) expect(kind(status, "awaiting_input")).toBe("needs_input");
		expect(kind("creating", "error")).toBe("setup_failed");
		expect(kind("ready", "error")).toBe("error");
		expect(kind("ready", "idle")).toBe("stopped");
		for (const status of ["draft", "ready", "done"] as const) expect(kind(status, "background")).toBe("background");
		for (const status of ["draft", "ready", "done"] as const) expect(kind(status, "running")).toBe("working");
		expect(kind("draft", "idle")).toBe("draft");
		expect(kind("done", "idle")).toBe("done");
		expect((["creating", "draft", "ready", "done"] as const).map((status) => containerStatusInfo(status, { agentState: "running" }).stageIndex)).toEqual([0, 1, 2, 3]);
	});

	test("a done project with criteria still open is never plain done, until they are ticked or accepted", () => {
		expect(kind("done", "idle", { criteria: { done: 9, total: 10 } })).toBe("done_open");
		expect(kind("done", "idle", { criteria: { done: 9, total: 10, accepted: true } })).toBe("done");
		expect(kind("done", "idle", { criteria: { done: 10, total: 10 } })).toBe("done");
		expect(kind("done", "idle", { criteria: { done: 0, total: 0 } })).toBe("done");
		expect(kind("done", "running", { criteria: { done: 9, total: 10 } })).toBe("working");
		expect(kind("ready", "running", { criteria: { done: 1, total: 10 } })).toBe("working");
	});

	test("a done project whose worktree pull requests are all merged is merged; one still open or closed keeps it done", () => {
		const merged = { state: "merged" as const };
		expect(kind("done", "idle", { prs: [merged, merged] })).toBe("merged");
		expect(kind("done", "idle", { prs: [merged, { state: "open" }] })).toBe("done");
		expect(kind("done", "idle", { prs: [{ state: "closed" }] })).toBe("done");
		expect(kind("done", "idle", { prs: [] })).toBe("done");
		expect(kind("done", "running", { prs: [merged] })).toBe("working");
		expect(kind("ready", "idle", { prs: [merged] })).toBe("stopped");
	});
});

describe("shipState", () => {
	const repo = (over: Partial<ContainerShipRepo>): ContainerShipRepo => ({ mode: "worktree", commits: 2, dirty: 0, unpushed: 0, pushed: true, pr: null, ...over });
	const pr = (state: "open" | "closed" | "merged", mergeable: "mergeable" | "conflicting" | "unknown" = "mergeable") => ({ state, mergeable });

	test("reads where the branches stand", () => {
		expect(shipState([repo({ dirty: 1 })])).toBe("needs_push");
		expect(shipState([repo({ pushed: false })])).toBe("needs_push");
		expect(shipState([repo({})])).toBe("needs_pr");
		expect(shipState([repo({ pr: pr("open", "conflicting") })])).toBe("conflicts");
		expect(shipState([repo({ pr: pr("open", "unknown") })])).toBe("checking");
		expect(shipState([repo({ pr: pr("open") })])).toBe("mergeable");
		expect(shipState([repo({ pr: pr("merged") }), repo({ pr: pr("open") })])).toBe("mergeable");
		expect(shipState([repo({ pr: pr("merged") }), repo({ mode: "readonly", commits: 0 })])).toBe("merged");
		expect(shipState([repo({ commits: 0 }), repo({ mode: "readonly" })])).toBeNull();
	});
});

describe("criteria that rank their priorities", () => {
	const priorities = (must: [number, number], should: [number, number], nice: [number, number]) => ({
		must: { done: must[0], total: must[1], skipped: 0 },
		should: { done: should[0], total: should[1], skipped: 0 },
		nice: { done: nice[0], total: nice[1], skipped: 0 },
	});

	test("only open must-haves hold a done project up; skipped or accepted ones do not", () => {
		const held = { done: 11, total: 18, priorities: priorities([7, 9], [4, 7], [0, 2]) };
		expect(criteriaHolding(held)).toBe(2);
		expect(openCriteriaCount(held)).toBe(2);
		expect(kind("done", "idle", { criteria: held })).toBe("done_open");
		expect(openCriteriaCount({ done: 16, total: 18, priorities: priorities([9, 9], [7, 7], [0, 2]) })).toBe(0);
		expect(criteriaHolding({ done: 1, total: 3, priorities: { ...priorities([1, 2], [0, 1], [0, 0]), must: { done: 1, total: 2, skipped: 1 } } })).toBe(0);
		expect(openCriteriaCount({ ...held, accepted: true })).toBe(0);
		expect(openCriteriaCount({ done: 9, total: 10 })).toBe(1);
	});
});
