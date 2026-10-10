import { expect, test } from "bun:test";
import { FlowStep, type FlowRunResult, type StepResult } from "../../shared/src/contract/monitors.ts";
import type { ExecStep } from "./types";
import type { IndexedStepResult, RunFlowResult } from "./run-flow";

// The wire shapes and the engine's types must stay assignable both ways.
const toEngine = (s: FlowStep): ExecStep => s;
const fromEngine = (r: RunFlowResult): FlowRunResult => r;
const stepFromEngine = (r: IndexedStepResult): StepResult => r;

test("a parsed FlowStep is an engine step", () => {
	const step = FlowStep.parse({ id: "s1", name: "Health", method: "GET", url: "{{env.HOST}}/health" });
	expect(toEngine(step).timeoutMs).toBe(15_000);
	expect(typeof fromEngine).toBe("function");
	expect(typeof stepFromEngine).toBe("function");
});
