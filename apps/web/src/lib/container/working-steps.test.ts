// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import { workingCaption } from "./working-steps.ts";

type Container = components["schemas"]["Container"];

const project = (patch: Partial<Container>) => ({ status: "ready", flow: "spec", agentState: "running", plan: [], activity: null, ...patch }) as Container;
const plan = [
	{ text: "Sketch the change", status: "completed" },
	{ text: "Write the code", status: "in_progress" },
	{ text: "Run the tests", status: "pending" },
] as Container["plan"];

describe("the line a sidebar row shows", () => {
	test("the plan's task in progress is the working step, not what the agent runs", () => {
		expect(workingCaption(project({ plan, activity: { text: "Running cd ~/workspace/x && bun test", steps: ["Read a.ts"], writingSpec: false } }))).toBe("Write the code");
	});

	test("with a progress file its current step is the working step, before the plan's task", () => {
		const progress = { state: "working", currentPhase: 1, updated: null, lastAction: null, phases: [{ title: "Build", steps: [{ n: 1, text: "Parser", status: "done", note: null, commit: null }, { n: 2, text: "Runner reads the file", status: "in_progress", note: null, commit: null }] }] } as Container["progress"];
		expect(workingCaption(project({ plan, progress, activity: { text: "Editing store.ts", steps: ["Read a.ts"], writingSpec: false } }))).toBe("Runner reads the file");
	});

	test("while the spec is drafted the working step is writing spec.md (setting up without a spec)", () => {
		expect(workingCaption(project({ status: "creating", activity: { text: "Reading schema.ts", steps: [], writingSpec: false } }))).toBe("writing spec.md");
		expect(workingCaption(project({ status: "creating", flow: "direct", activity: null }))).toBe("setting up");
	});

	test("without a plan the live line is the caption", () => {
		expect(workingCaption(project({ activity: { text: "Running bun test", steps: ["Read a.ts"], writingSpec: false } }))).toBe("Running bun test");
	});

	test("a command reads without its cd; a bare cd keeps the step before it, else says working", () => {
		expect(workingCaption(project({ activity: { text: "Running cd ~/workspace/x && bun test", steps: [], writingSpec: false } }))).toBe("Running bun test");
		expect(workingCaption(project({ activity: { text: "Running cd ~/workspace/x", steps: ["Read a.ts", "Ran cd ~/workspace/x && bun test", "Ran cd ~/workspace/y"], writingSpec: false } }))).toBe("Ran bun test");
		expect(workingCaption(project({ activity: { text: "Running cd ~/workspace/x", steps: [], writingSpec: false } }))).toBe("working");
	});

	test("nothing while the agent does not run", () => {
		for (const agentState of ["idle", "awaiting_input", "error"] as const) {
			expect(workingCaption(project({ agentState, plan, activity: { text: "Reading b.ts", steps: ["Read a.ts"], writingSpec: false } }))).toBeNull();
		}
	});
});
