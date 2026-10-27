import { describe, expect, test } from "bun:test";
import { containerStatusInfo, criteriaHolding, criteriaLabel, criteriaSentence, openCriteriaCount, shipState, type ContainerAgentState, type ContainerShipRepo, type ContainerStatus } from "./container-status.ts";

const AGENT: ContainerAgentState[] = ["idle", "running", "awaiting_input", "error"];
const of = (status: ContainerStatus, agentState: ContainerAgentState, direct = false) => {
	const { label, tone } = containerStatusInfo(status, { direct, agentState });
	return `${label} ${tone}`;
};

describe("containerStatusInfo", () => {
	test("an agent waiting for an answer reads “Needs input” at every stage but done", () => {
		for (const status of ["creating", "draft", "ready"] as const) expect(of(status, "awaiting_input")).toBe("Needs input warn");
		expect(of("creating", "awaiting_input", true)).toBe("Needs input warn");
	});

	test("a setup that failed reads “Setup failed”, with or without a spec", () => {
		expect(of("creating", "error")).toBe("Setup failed danger");
		expect(of("creating", "error", true)).toBe("Setup failed danger");
	});

	test("a run that failed reads “Failed”, one that stopped short reads “Stopped”", () => {
		expect(of("ready", "error")).toBe("Failed danger");
		expect(of("ready", "idle")).toBe("Stopped neutral");
	});

	test("a project being created reads “Writing spec”, or “Setting up” when it skips the spec", () => {
		for (const agentState of ["running", "idle"] as const) {
			expect(of("creating", agentState)).toBe("Writing spec info");
			expect(of("creating", agentState, true)).toBe("Setting up info");
		}
	});

	test("a draft reads “Draft” while no agent is at it, a failed draft included", () => {
		for (const agentState of ["idle", "error"] as const) expect(of("draft", agentState)).toBe("Draft neutral");
	});

	test("a draft whose agent runs (a chat turn after a Stop) reads “Working”, and stays at the Draft stage", () => {
		expect(containerStatusInfo("draft", { agentState: "running" })).toEqual({ kind: "working", label: "Working", tone: "info", stageIndex: 1 });
		expect(containerStatusInfo("draft", { agentState: "background" })).toEqual({ kind: "background", label: "Working in background", tone: "info", stageIndex: 1 });
	});

	test("work the agent left running in the box reads “Working in background”, at the Draft, the Working and the Done stage", () => {
		expect(of("draft", "background")).toBe("Working in background info");
		expect(of("ready", "background")).toBe("Working in background info");
		expect(of("done", "background")).toBe("Working in background info");
		expect(containerStatusInfo("done", { agentState: "background", criteria: { done: 1, total: 3 } }).kind).toBe("background");
	});

	test("Working only while the agent runs", () => {
		expect(of("ready", "running")).toBe("Working info");
		for (const agentState of AGENT.filter((state) => state !== "running")) expect(of("ready", agentState)).not.toContain("Working");
	});

	test("a done project reads “Done”, or “Working” while an agent is at it again", () => {
		for (const agentState of AGENT.filter((state) => state !== "running")) expect(of("done", agentState)).toBe("Done ok");
		expect(containerStatusInfo("done", { agentState: "running" })).toEqual({ kind: "working", label: "Working", tone: "info", stageIndex: 3 });
	});

	test("the kind names the case and the stage follows the status", () => {
		expect(containerStatusInfo("ready", { agentState: "error" })).toEqual({ kind: "error", label: "Failed", tone: "danger", stageIndex: 2 });
		expect(containerStatusInfo("creating", { agentState: "error" }).kind).toBe("setup_failed");
		expect(containerStatusInfo("ready", { agentState: "idle" }).kind).toBe("stopped");
		expect((["creating", "draft", "ready", "done"] as const).map((status) => containerStatusInfo(status, { agentState: "running" }).stageIndex)).toEqual([0, 1, 2, 3]);
	});

	test("a done project with criteria still open reads “K criteria open” in yellow, never “Done”, until they are ticked or accepted", () => {
		const done = (criteria: { done: number; total: number; accepted?: boolean } | null, agentState: ContainerAgentState = "idle") => containerStatusInfo("done", { agentState, criteria });
		expect(done({ done: 10, total: 11 })).toEqual({ kind: "done_open", label: "1 criterion open", tone: "warn", stageIndex: 3 });
		expect(done({ done: 9, total: 10 })).toEqual({ kind: "done_open", label: "1 criterion open", tone: "warn", stageIndex: 3 });
		expect(done({ done: 7, total: 10 }).label).toBe("3 criteria open");
		expect(done({ done: 9, total: 10, accepted: true })).toEqual({ kind: "done", label: "Done", tone: "ok", stageIndex: 3 });
		expect(done({ done: 10, total: 10 })).toEqual({ kind: "done", label: "Done", tone: "ok", stageIndex: 3 });
		expect(done({ done: 9, total: 10, accepted: true }).kind).toBe("done");
		// A project without a spec (direct) has nothing to tick.
		expect(done({ done: 0, total: 0 }).kind).toBe("done");
		expect(done(null).kind).toBe("done");
		// Working on them again reads "Working", like any done project whose agent is at it.
		expect(done({ done: 9, total: 10 }, "running").kind).toBe("working");
		// Open criteria only matter once the project is done.
		expect(containerStatusInfo("ready", { agentState: "running", criteria: { done: 1, total: 10 } }).kind).toBe("working");
	});

	test("a done project whose worktree pull requests are all merged reads “Merged”; one still open or closed keeps “Done”", () => {
		const merged = { state: "merged" as const };
		expect(containerStatusInfo("done", { agentState: "idle", prs: [merged, merged] })).toEqual({ kind: "merged", label: "Merged", tone: "ok", stageIndex: 3 });
		expect(containerStatusInfo("done", { agentState: "idle", prs: [merged, { state: "open" }] }).kind).toBe("done");
		expect(containerStatusInfo("done", { agentState: "idle", prs: [{ state: "closed" }] }).kind).toBe("done");
		expect(containerStatusInfo("done", { agentState: "idle", prs: [] }).kind).toBe("done");
		expect(containerStatusInfo("done", { agentState: "running", prs: [merged] }).kind).toBe("working");
		expect(containerStatusInfo("ready", { agentState: "idle", prs: [merged] }).kind).toBe("stopped");
	});

	test("criteriaLabel and criteriaSentence word the open criteria the same everywhere", () => {
		expect(criteriaLabel({ done: 10, total: 11 })).toBe("10 of 11 met, 1 open");
		expect(criteriaLabel({ done: 0, total: 0 })).toBe("0 of 0 met, 0 open");
		expect(criteriaSentence({ done: 10, total: 11 }, [{ text: "The e2e covers it", reason: "no browser here" }])).toBe("1 of 11 criteria still open: “The e2e covers it” (no browser here)");
		const many = Array.from({ length: 5 }, (_, i) => ({ text: `C${i}` }));
		expect(criteriaSentence({ done: 5, total: 10 }, many)).toBe("5 of 10 criteria still open: “C0”; “C1”; “C2”, and 2 more");
		expect(criteriaSentence({ done: 0, total: 1 }, [])).toBe("1 of 1 criterion still open");
		expect(criteriaSentence({ done: 3, total: 3 }, [])).toBe("");
	});
});

describe("shipState", () => {
	const repo = (over: Partial<ContainerShipRepo>): ContainerShipRepo => ({ mode: "worktree", commits: 2, dirty: 0, unpushed: 0, pushed: true, pr: null, ...over });
	const pr = (state: "open" | "closed" | "merged", mergeable: "mergeable" | "conflicting" | "unknown" = "mergeable") => ({ state, mergeable });

	test("a done project reads where its branches stand instead of plain “Done”", () => {
		expect(shipState([repo({ dirty: 1 })])).toBe("needs_push");
		expect(shipState([repo({ pushed: false })])).toBe("needs_push");
		expect(shipState([repo({})])).toBe("needs_pr");
		expect(shipState([repo({ pr: pr("open", "conflicting") })])).toBe("conflicts");
		expect(shipState([repo({ pr: pr("open", "unknown") })])).toBe("checking");
		expect(shipState([repo({ pr: pr("open") })])).toBe("mergeable");
		expect(shipState([repo({ pr: pr("merged") }), repo({ pr: pr("open") })])).toBe("mergeable");
		expect(shipState([repo({ pr: pr("merged") }), repo({ mode: "readonly", commits: 0 })])).toBe("merged");
		expect(containerStatusInfo("done", { agentState: "idle", ship: "needs_pr" }).label).toBe("Ready for PR");
		expect(containerStatusInfo("done", { agentState: "idle", ship: "merged" }).label).toBe("Merged");
	});

	test("a project that changed nothing has no ship state and reads “Done”", () => {
		expect(shipState([repo({ commits: 0 }), repo({ mode: "readonly" })])).toBeNull();
		expect(containerStatusInfo("done", { agentState: "idle", ship: shipState([]) }).label).toBe("Done");
	});
});

describe("criteria that rank their priorities", () => {
	const priorities = (must: [number, number], should: [number, number], nice: [number, number]) => ({
		must: { done: must[0], total: must[1], skipped: 0 },
		should: { done: should[0], total: should[1], skipped: 0 },
		nice: { done: nice[0], total: nice[1], skipped: 0 },
	});

	test("only open must-haves hold a done project up, and the label names them", () => {
		const held = { done: 11, total: 18, priorities: priorities([7, 9], [4, 7], [0, 2]) };
		expect(criteriaHolding(held)).toBe(2);
		expect(openCriteriaCount(held)).toBe(2);
		expect(containerStatusInfo("done", { agentState: "idle", criteria: held }).label).toBe("2 must-haves open");
		const musts = { done: 16, total: 18, priorities: priorities([9, 9], [7, 7], [0, 2]) };
		expect(openCriteriaCount(musts)).toBe(0);
		expect(containerStatusInfo("done", { agentState: "idle", criteria: musts, ship: "needs_pr" })).toMatchObject({ kind: "done", label: "Ready for PR" });
	});

	test("a skipped must-have no longer holds; accepting as is lets everything through", () => {
		expect(criteriaHolding({ done: 1, total: 3, priorities: { ...priorities([1, 2], [0, 1], [0, 0]), must: { done: 1, total: 2, skipped: 1 } } })).toBe(0);
		expect(openCriteriaCount({ done: 11, total: 18, accepted: true, priorities: priorities([7, 9], [4, 7], [0, 2]) })).toBe(0);
	});

	test("without priorities, or with every criterion a must-have, it reads as before", () => {
		expect(openCriteriaCount({ done: 9, total: 10 })).toBe(1);
		const unranked = { done: 9, total: 10, priorities: priorities([9, 10], [0, 0], [0, 0]) };
		expect(containerStatusInfo("done", { agentState: "idle", criteria: unranked }).label).toBe("1 criterion open");
		expect(criteriaSentence(unranked, [{ text: "X" }])).toBe("1 of 10 criteria still open: “X”");
	});

	test("the sentence names only the open must-haves", () => {
		const criteria = { done: 11, total: 18, breakdown: { priorities: priorities([7, 9], [4, 7], [0, 2]) } };
		const open = [
			{ text: "Select all", priority: "must" as const },
			{ text: "Partial failures", reason: "waits for the API", priority: "must" as const },
			{ text: "Undo", priority: "should" as const },
		];
		expect(criteriaSentence(criteria, open)).toBe("2 of 9 must-haves still open: “Select all”; “Partial failures” (waits for the API)");
	});
});
