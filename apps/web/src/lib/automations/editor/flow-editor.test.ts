// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { FlowBundle, type AutomationDetail, type FlowBundleStep, type SaveFlowResult } from "@yard/shared/contract";
import { STEP_TYPES, addStep, blankFlow, flowProblems, freeStepId, moveStep, newStep, removeAt, stepSummary, FlowEditorState, type FlowEditorClient } from "./flow-editor.svelte.ts";

describe("flow editor steps", () => {
	test("every step type makes a step FlowBundle takes", () => {
		for (const { type } of STEP_TYPES) {
			const flow = { ...blankFlow("Each type"), steps: [newStep(type, [])] };
			expect(flowProblems(flow)).toEqual([]);
			expect(stepSummary(flow.steps[0]!)).not.toBe("");
		}
	});

	test("adds after a step with an id not taken", () => {
		let steps: FlowBundleStep[] = [newStep("script", [])];
		steps = addStep(steps, "script");
		steps = addStep(steps, "notify", 0);
		expect(steps.map((s) => s.id)).toEqual(["script", "notify", "script-2"]);
		expect(freeStepId(steps, "notify")).toBe("notify-2");
	});

	test("moves and removes", () => {
		expect(moveStep(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
		expect(moveStep(["a", "b", "c"], 2, -5)).toEqual(["c", "a", "b"]);
		expect(removeAt(["a", "b", "c"], 1)).toEqual(["a", "c"]);
	});

	test("problems name their step", () => {
		const flow = blankFlow("Twice");
		const twice = { ...flow, steps: [flow.steps[0]!, { ...flow.steps[0]! }] };
		expect(flowProblems(twice)).toEqual([{ path: "steps.1.id", message: 'step id "script" is used twice', step: 1 }]);
		expect(flowProblems({ ...flow, steps: [] })[0]?.path).toBe("steps");
	});
});

function fakeClient(): FlowEditorClient & { saved: { flow: FlowBundle; base: number }[] } {
	const saved: { flow: FlowBundle; base: number }[] = [];
	const result = (flow: FlowBundle, version: number): SaveFlowResult => ({ automation: { id: "obj_1", flow, version } as AutomationDetail, version, bundle: "written", problem: null });
	return {
		saved,
		load: async () => ({ id: "obj_1", flow: blankFlow("Loaded"), version: 3 }) as AutomationDetail,
		create: async (_p, flow) => result(flow, 1),
		save: async (_id, flow, base) => (saved.push({ flow, base }), result(flow, base + 1)),
		files: async () => ({ object: {} as never, files: [{ path: "flow.yaml", dir: false, size: 120, mtimeMs: 0, schema: null, readOnly: false }], truncated: false }),
	};
}

describe("FlowEditorState", () => {
	test("edits the draft, refuses an invalid save, and saves over the version it opened", async () => {
		const client = fakeClient();
		const ed = new FlowEditorState(() => ({ project: "p1", id: "obj_1" }), { client });
		await ed.load();
		expect(ed.version).toBe(3);
		ed.addStep("notify");
		expect(ed.selected).toBe(1);
		ed.moveStep(1, 0);
		expect(ed.flow!.steps.map((s) => s.type)).toEqual(["notify", "script"]);
		expect(ed.selected).toBe(0);
		ed.updateStep(1, { id: "notify" });
		expect(await ed.save()).toBe(false);
		expect(ed.saveError).toContain("problem");
		ed.updateStep(1, { id: "build" });
		expect(await ed.save()).toBe(true);
		expect(client.saved[0]!.base).toBe(3);
		expect(ed.version).toBe(4);
		expect(ed.dirty).toBe(false);
		ed.removeStep(0);
		ed.removeStep(0);
		expect(ed.flow!.steps.map((s) => s.id)).toEqual(["build"]);
	});

	test("a new automation is made in the project and named from its title", async () => {
		const made: string[] = [];
		const ed = new FlowEditorState(() => ({ project: "p1", id: null }), { client: fakeClient(), onsaved: (id) => made.push(id) });
		await ed.load();
		ed.set({ title: "Nightly build" });
		expect(ed.flow!.name).toBe("nightly-build");
		ed.addTrigger("schedule");
		ed.setButton({ label: "Build" });
		expect(await ed.save()).toBe(true);
		expect(made).toEqual(["obj_1"]);
		ed.setView("files");
		await ed.loadFiles();
		expect(ed.files.map((f) => f.path)).toEqual(["flow.yaml"]);
	});
});
