// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { automationActions, automationBar, itemStep, type StepInput } from "./item-step.ts";

const item = (over: Partial<StepInput["item"]> = {}): StepInput["item"] => ({ status: "planned", statusReason: "not_started", agentState: null, deletedAt: null, ...over });
const step = (over: Partial<StepInput> = {}) => itemStep({ item: item(), box: null, startLabel: "Start with Claude", ...over });

describe("what an item asks for now", () => {
	test("not started: start it, or mark it done", () => {
		for (const box of [null, { unstarted: true }]) expect(step({ box })).toMatchObject({ kind: "not-started", actions: [{ id: "start", label: "Start with Claude", primary: true }, { id: "mark-done" }] });
		expect(step({ canStart: false })).toMatchObject({ actions: [{ reason: expect.stringContaining("Connect an agent account") }, {}] });
	});

	test("nothing while the agent works, waits for a slot or asks something", () => {
		expect(step({ item: item({ status: "agents_working", agentState: "running" }), box: {} })).toBe("none");
		expect(step({ item: item({ status: "queued", statusReason: "queued" }) })).toBe("none");
		expect(step({ item: item({ status: "needs_you", statusReason: "awaiting_input" }), box: {} })).toBe("none");
		expect(step({ item: item({ deletedAt: "2026-03-01T00:00:00Z" }) })).toBe("none");
	});

	test("an item whose agent wrote an automation: opening it is the step, then marking the item done", () => {
		expect(automationBar({ kind: "no-repo" }, { title: "Berlin weather", enabled: false })).toEqual({ kind: "no-repo", head: "Automation drafted", text: "Berlin weather is off: read it, then turn it on." });
		expect(automationActions([{ id: "take-files", label: "Open its files" }, { id: "close", label: "Mark done", primary: true }])).toEqual([{ id: "open-automation", label: "Open the automation", primary: true }, { id: "close", label: "Mark done", primary: false }]);
	});

	test("a plan to approve and an error are the item's own; the rest is the pull request flow's", () => {
		expect(step({ item: item({ status: "needs_you", statusReason: "plan_approval" }), box: {} })).toMatchObject({ kind: "plan", actions: [{ id: "plan", primary: true }] });
		expect(step({ item: item({ status: "needs_you", statusReason: "error" }), box: {} })).toMatchObject({ kind: "error", actions: [{ label: "Start again" }, {}] });
		expect(step({ item: item({ status: "needs_you", statusReason: "review" }), box: {} })).toBe("box");
		expect(step({ item: item({ status: "done", statusReason: "merged" }), box: { closedAt: "2026-03-01T00:00:00Z" } })).toBe("box");
		expect(step({ item: item({ status: "done", statusReason: "marked_done" }) })).toBe("none");
	});
});
