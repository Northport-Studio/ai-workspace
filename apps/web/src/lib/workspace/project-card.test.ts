// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { projectChecks, projectSteps } from "./project-card.ts";

type Run = ContainerDto["testRuns"][number];
const run = (state: Run["state"], failed: number, endedAt: string | null): Run => ({ state, failed, endedAt }) as unknown as Run;
const criteria = (lastCheck: { ok: boolean; at: string } | null) => ({ lastCheck }) as unknown as ContainerDto["criteria"];

describe("projectSteps", () => {
	test("reads the progress file's steps first", () => {
		const progress = { phases: [{ title: null, steps: [{ n: 1, text: "Parser", status: "done" }, { n: 2, text: "Runner", status: "in_progress" }, { n: 3, text: "API", status: "blocked" }, { n: 4, text: "UI", status: "pending" }] }] } as unknown as ContainerDto["progress"];
		expect(projectSteps({ progress, plan: [] }).map((step) => step.state)).toEqual(["done", "active", "blocked", "todo"]);
	});

	test("falls back to the agent's task list", () => {
		const plan = [{ text: "Read the layout", status: "completed" }, { content: "Add the rail", status: "in_progress" }] as unknown as ContainerDto["plan"];
		expect(projectSteps({ progress: null, plan })).toEqual([
			{ text: "Read the layout", state: "done" },
			{ text: "Add the rail", state: "active" },
		]);
	});
});

describe("projectChecks", () => {
	test("says Not run when nothing ran", () => {
		expect(projectChecks({ testRuns: [], criteria: criteria(null) })).toEqual({ label: "Not run", tone: "neutral" });
	});

	test("a run going with failures is failing", () => {
		expect(projectChecks({ testRuns: [run("running", 2, null)], criteria: criteria(null) })).toEqual({ label: "2 failing", tone: "danger" });
	});

	test("the newer of the last run and the last check says it", () => {
		const runs = [run("failed", 1, "2026-10-01T10:00:00Z")];
		expect(projectChecks({ testRuns: runs, criteria: criteria({ ok: true, at: "2026-10-01T11:00:00Z" }) }).label).toBe("Passed");
		expect(projectChecks({ testRuns: runs, criteria: criteria({ ok: true, at: "2026-10-01T09:00:00Z" }) }).label).toBe("1 failing");
	});
});
