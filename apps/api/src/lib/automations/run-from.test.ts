import { describe, expect, test } from "bun:test";
import { skippedBefore } from "./run.ts";

describe("run from a step", () => {
	const steps = [
		{ id: "build", name: "Build", type: "script" },
		{ id: "record", name: "Record", type: "agent" },
		{ id: "post", name: "Post", type: "notify" },
	];

	test("the steps before it are skipped outcomes the engine goes on after", () => {
		const at = "2026-12-31T00:00:00.000Z";
		expect(skippedBefore(steps, "post", at)).toEqual([
			{ id: "build", name: "Build", type: "script", status: "skipped", startedAt: at, durationMs: 0, output: {}, error: null, log: ["Run from post"] },
			{ id: "record", name: "Record", type: "agent", status: "skipped", startedAt: at, durationMs: 0, output: {}, error: null, log: ["Run from post"] },
		]);
	});

	test("the first step, an unknown one or none runs the whole flow", () => {
		expect(skippedBefore(steps, "build")).toBeUndefined();
		expect(skippedBefore(steps, "nope")).toBeUndefined();
		expect(skippedBefore(steps, undefined)).toBeUndefined();
	});
});
