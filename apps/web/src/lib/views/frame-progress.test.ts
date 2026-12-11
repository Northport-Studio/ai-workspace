// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { frameProgress } from "./frame-progress.ts";

describe("frameProgress", () => {
	test("a project's progress file as a frame reads it: steps by phase, and how many are done", () => {
		expect(frameProgress(null)).toBeNull();
		const step = (text: string, status: "done" | "in_progress" | "pending") => ({ n: null, text, status, note: "a note", commit: null });
		const out = frameProgress({
			state: "working",
			currentPhase: 2,
			updated: "2026-12-11",
			lastAction: "Wrote the overview",
			phases: [
				{ title: null, steps: [] },
				{ title: "Phase 1", steps: [step("Read", "done"), step("Plan", "done")] },
				{ title: "Phase 2", steps: [step("Build", "in_progress"), step("Test", "pending")] },
			],
		});
		expect(out).toEqual({
			state: "working",
			lastAction: "Wrote the overview",
			updated: "2026-12-11",
			done: 2,
			total: 4,
			phases: [
				{ title: "Phase 1", steps: [{ text: "Read", status: "done" }, { text: "Plan", status: "done" }] },
				{ title: "Phase 2", steps: [{ text: "Build", status: "in_progress" }, { text: "Test", status: "pending" }] },
			],
		});
	});
});
