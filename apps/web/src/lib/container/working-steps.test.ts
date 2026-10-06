// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import { workingSteps } from "./working-steps.ts";

type Container = components["schemas"]["Container"];

const project = (patch: Partial<Container>) => ({ status: "ready", flow: "spec", agentState: "running", plan: [], activity: null, ...patch }) as Container;
const plan = [
	{ text: "Sketch the change", status: "completed" },
	{ text: "Write the code", status: "in_progress" },
	{ text: "Run the tests", status: "pending" },
] as Container["plan"];

describe("the steps a sidebar row lists", () => {
	test("the plan's task in progress is the working step; the finished steps and the live one go under it", () => {
		const working = workingSteps(project({ plan, activity: { text: "Editing row.svelte", steps: ["Read a.ts", "Read b.ts"], writingSpec: false } }));
		expect(working).toEqual({ caption: "Write the code", steps: ["Read a.ts", "Read b.ts"], live: "Editing row.svelte" });
	});

	test("with a progress file its current step is the working step, before the plan's task", () => {
		const progress = { state: "working", currentPhase: 1, updated: null, lastAction: null, phases: [{ title: "Build", steps: [{ n: 1, text: "Parser", status: "done", note: null, commit: null }, { n: 2, text: "Runner reads the file", status: "in_progress", note: null, commit: null }] }] } as Container["progress"];
		const working = workingSteps(project({ plan, progress, activity: { text: "Editing store.ts", steps: ["Read a.ts"], writingSpec: false } }));
		expect(working).toEqual({ caption: "Runner reads the file", steps: ["Read a.ts"], live: "Editing store.ts" });
	});

	test("while the spec is drafted the working step is writing spec.md (setting up without a spec)", () => {
		const activity = { text: "Reading schema.ts", steps: ["Read a.ts"], writingSpec: false };
		expect(workingSteps(project({ status: "creating", activity }))).toEqual({ caption: "writing spec.md", steps: ["Read a.ts"], live: "Reading schema.ts" });
		expect(workingSteps(project({ status: "creating", flow: "direct", activity: null })).caption).toBe("setting up");
	});

	test("without a plan the live line is the caption, and not repeated under it", () => {
		expect(workingSteps(project({ activity: { text: "Running bun test", steps: ["Read a.ts"], writingSpec: false } }))).toEqual({ caption: "Running bun test", steps: ["Read a.ts"], live: null });
	});

	test("a live line whose step already finished is not listed twice", () => {
		expect(workingSteps(project({ plan, activity: { text: "Reading b.ts", steps: ["Read a.ts", "Read b.ts"], writingSpec: false } })).live).toBeNull();
	});

	test("nothing while the agent does not run", () => {
		for (const agentState of ["idle", "awaiting_input", "error"] as const) {
			expect(workingSteps(project({ agentState, plan, activity: { text: "Reading b.ts", steps: ["Read a.ts"], writingSpec: false } }))).toEqual({ caption: null, steps: [], live: null });
		}
	});
});
