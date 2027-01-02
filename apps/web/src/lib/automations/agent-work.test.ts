// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { DraftAutomationResult, AutomationChanges, AutomationRun } from "@yard/shared/contract";
import { AutomationDraftState, chipText, type DraftClient } from "./draft.svelte.ts";
import { elapsedText, testRunView, TestRunState, type TestRunClient } from "./test-run.svelte.ts";

const STEPS = [
	{ id: "fetch", name: "Fetch" },
	{ id: "check", name: "Check" },
	{ id: "notify", name: "Notify" },
];

function run(over: Partial<AutomationRun> = {}): AutomationRun {
	return { id: "run_1", automationId: "aut_1", status: "running", test: true, startedAt: new Date(Date.now() - 16 * 60_000).toISOString(), finishedAt: null, steps: [], ...over } as unknown as AutomationRun;
}

describe("test run (A59)", () => {
	test("the banner counts steps, time, passes and warnings", () => {
		const r = run({ steps: [{ id: "fetch", name: "Fetch", status: "passed" }, { id: "check", name: "Check", status: "skipped" }] as unknown as AutomationRun["steps"] });
		const view = testRunView(r, STEPS, Date.now());
		expect(view.live).toBe(true);
		expect(view.step).toBe(3);
		expect(view.of).toBe(3);
		expect(view.current).toBe("Notify");
		expect(view.passed).toBe(1);
		expect(view.warned).toBe(1);
		expect(view.elapsed).toBe("16 min");
		expect(elapsedText(40_000)).toBe("40 s");
	});

	test("start asks for a test run, Stop stops it", async () => {
		const calls: string[] = [];
		const client: TestRunClient = {
			start: async (id) => (calls.push(`start ${id}`), run()),
			get: async () => run(),
			stop: async (r) => (calls.push(`stop ${r}`), run({ status: "stopped", finishedAt: new Date().toISOString() })),
		};
		const said: string[] = [];
		const state = new TestRunState({ client, notify: (t) => said.push(t) });
		expect(await state.start("aut_1", STEPS)).toBe(true);
		expect(said[0]).toContain("only to you");
		// A second start while one is live is refused.
		expect(await state.start("aut_1", STEPS)).toBe(false);
		await state.stop();
		expect(calls).toEqual(["start aut_1", "stop run_1"]);
		expect(state.view?.live).toBe(false);
		state.destroy();
	});
});

const made: DraftAutomationResult = { automationId: "aut_9", title: "Check the site", chatId: "chat_1" };
const changes: AutomationChanges = { files: [{ path: "flow.yaml", added: 6, removed: 1 }], flowYaml: "steps: []\n", flow: { schema: "yard/flow@1", name: "site" } as unknown as AutomationChanges["flow"], problems: [], version: 3 };

describe("drafted by agents (A60)", () => {
	test("Draft the flow sends the sentence and empties the composer", async () => {
		const sent: unknown[] = [];
		const client: DraftClient = { draft: async (...a) => (sent.push(a), made), changes: async () => changes, keep: async () => ({}) };
		const said: string[] = [];
		const shown: string[] = [];
		const s = new AutomationDraftState(() => ({ project: "prj_shed" }), { client, notify: (t) => said.push(t), ondrafted: (m) => shown.push(m.automationId) });
		s.setPrompt("  Check the site every hour ");
		expect(await s.draft()).toBe(true);
		expect(sent).toEqual([["prj_shed", "Check the site every hour", null]]);
		expect(s.prompt).toBe("");
		expect(s.last?.automationId).toBe("aut_9");
		expect(shown).toEqual(["aut_9"]);
		expect(said[0]).toContain("Nothing runs until you turn it on");
	});

	test("diff chips read, and Keep changes saves over the version", async () => {
		const kept: unknown[] = [];
		const client: DraftClient = { draft: async () => made, changes: async () => changes, keep: async (...a) => (kept.push(a), {}) };
		const s = new AutomationDraftState(() => ({ project: "prj_shed" }), { client, notify: () => {} });
		await s.loadChanges("aut_1");
		expect(s.pending).toBe(true);
		expect(chipText(s.changes!.files[0]!)).toBe("flow.yaml +6 −1");
		expect(await s.keep()).toBe(true);
		expect(kept).toEqual([["aut_1", changes.flow, 3]]);
	});

	test("an invalid flow on disk cannot be kept", async () => {
		const bad = { ...changes, flow: null, problems: ["steps: expected an array"] };
		const said: string[] = [];
		const client: DraftClient = { draft: async () => made, changes: async () => bad, keep: async () => ({}) };
		const s = new AutomationDraftState(() => ({ project: "prj_shed" }), { client, notify: (t) => said.push(t) });
		await s.loadChanges("aut_1");
		expect(await s.keep()).toBe(false);
		expect(said[0]).toContain("steps: expected an array");
	});
});
