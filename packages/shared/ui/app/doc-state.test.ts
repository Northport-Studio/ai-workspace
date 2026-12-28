import { describe, expect, test } from "bun:test";
import { DOC_STATE_INFO, DOC_STATES, docState, STALL_MS, type DocStateInput } from "./doc-state.ts";
import type { ContainerShipRepo } from "./container-status.ts";

const now = Date.parse("2026-12-28T12:00:00Z");
const base: DocStateInput = { status: "draft", agentState: "idle", now };
const at = (input: Partial<DocStateInput>) => docState({ ...base, ...input });

const repo = (over: Partial<ContainerShipRepo> = {}): ContainerShipRepo => ({ mode: "worktree", commits: 3, dirty: 0, unpushed: 0, pushed: true, pr: { state: "open", mergeable: "mergeable" }, ...over });

describe("docState: each state of the legend", () => {
	test("New: a draft, nothing running", () => expect(at({})).toBe("new"));
	test("Working: the agent writes the spec", () => expect(at({ status: "creating", agentState: "running" })).toBe("working"));
	test("Working: the agent implements", () => expect(at({ status: "ready", agentState: "running", lastEventAt: now - 1000 })).toBe("working"));
	test("Working: in the background", () => expect(at({ status: "ready", agentState: "background" })).toBe("working"));
	test("Waiting for approval: the agent asked something", () => expect(at({ status: "ready", agentState: "awaiting_input" })).toBe("waiting"));
	test("Waiting for approval: a finished doc whose agent asked something", () => expect(at({ status: "done", agentState: "awaiting_input" })).toBe("waiting"));
	test("Waiting for approval: running but blocked in its progress file", () => expect(at({ status: "ready", agentState: "running", progressBlocked: true })).toBe("waiting"));
	test("Ready to merge: done, its PR merges cleanly", () => expect(at({ status: "done", repos: [repo()] })).toBe("ready"));
	test("Ready to merge: done with nothing to ship yet", () => expect(at({ status: "done" })).toBe("ready"));
	test("Merging: the queue has it", () => {
		for (const state of ["queued", "preparing", "waiting", "checks", "merging"] as const) expect(at({ status: "done", mergeItem: { state } })).toBe("merging");
	});
	test("Done: the queue merged it", () => expect(at({ status: "done", mergeItem: { state: "merged" } })).toBe("done"));
	test("Done: every PR merged", () => expect(at({ status: "done", repos: [repo({ pr: { state: "merged", mergeable: "unknown" } })] })).toBe("done"));
	test("Conflict: the PR clashes with main", () => expect(at({ status: "done", repos: [repo({ pr: { state: "open", mergeable: "conflicting" } })] })).toBe("conflict"));
	test("Conflict: the queue's agent resolves it", () => expect(at({ status: "done", mergeItem: { state: "resolving" } })).toBe("conflict"));
	test("Failed: the agent failed", () => expect(at({ status: "ready", agentState: "error" })).toBe("failed"));
	test("Failed: setup failed", () => expect(at({ status: "creating", agentState: "error" })).toBe("failed"));
	test("Failed: the queue gave up, not over a conflict", () => expect(at({ status: "done", mergeItem: { state: "failed" }, repos: [repo()] })).toBe("failed"));
	test("Stalled: running, silent for 10 minutes", () => expect(at({ status: "ready", agentState: "running", lastEventAt: new Date(now - STALL_MS).toISOString() })).toBe("stalled"));
});

describe("docState: transitions the legend names", () => {
	test("New → Working → Ready to merge → Merging → Done", () => {
		const steps: Partial<DocStateInput>[] = [{}, { status: "ready", agentState: "running" }, { status: "done", repos: [repo()] }, { status: "done", repos: [repo()], mergeItem: { state: "merging" } }, { status: "done", mergeItem: { state: "merged" } }];
		expect(steps.map(at)).toEqual(["new", "working", "ready", "merging", "done"]);
	});
	test("Working → Waiting for approval → Working once answered", () => {
		expect([at({ status: "ready", agentState: "running" }), at({ status: "ready", agentState: "awaiting_input" }), at({ status: "ready", agentState: "running" })]).toEqual(["working", "waiting", "working"]);
	});
	test("Working → Stalled → Working when an event comes", () => {
		const running = { status: "ready", agentState: "running" } as const;
		expect(at({ ...running, lastEventAt: now - STALL_MS - 1 })).toBe("stalled");
		expect(at({ ...running, lastEventAt: now })).toBe("working");
	});
	test("Merging → Conflict → Merging after it is resolved", () => {
		expect([at({ status: "done", mergeItem: { state: "merging" } }), at({ status: "done", mergeItem: { state: "resolving" } }), at({ status: "done", mergeItem: { state: "checks" } })]).toEqual(["merging", "conflict", "merging"]);
	});
	test("A removed queue item no longer holds the doc", () => expect(at({ status: "done", repos: [repo()], mergeItem: { state: "removed" } })).toBe("ready"));
	test("Ready to merge → Working when Request changes starts a round", () => expect(at({ status: "ready", agentState: "running" })).toBe("working"));
});

test("every state has a label and legend line", () => {
	for (const state of DOC_STATES) expect(DOC_STATE_INFO[state].label.length).toBeGreaterThan(0);
	expect(DOC_STATES.filter((s) => DOC_STATE_INFO[s].problem)).toEqual(["conflict", "failed", "stalled"]);
});
