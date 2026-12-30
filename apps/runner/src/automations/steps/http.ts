/**
 * An `http` step (A55): one request with its assertions and captures, run **in the project's box** by `yard-check`
 * (the same tool health-check flows use, with its SSRF guard: `packages/monitors/src/ssrf.ts`), never from this process.
 * Flow templates (`{{inputs.x}}`, `{{steps.a.b}}`) are resolved first; `{{env.X}}` the box resolves from `env`.
 */
import type { FlowBundleStep, FlowStep } from "@yard/shared/contract";
import type { HandlerResult } from "@yard/monitors";
import { runMonitor } from "../../monitors.ts";
import type { AutomationBox } from "../engine.ts";

type HttpStep = Extract<FlowBundleStep, { type: "http" }>;

const BODY_OUT = 4 * 1024;

/** Resolves flow templates but leaves `{{env.…}}` for the box (so values stay in `env`, which the scrubber knows). */
const keepEnv = (resolve: (t: string) => string) => (text: string) =>
	text
		.split(/(\{\{\s*env\.[A-Za-z_][A-Za-z0-9_]*\s*\}\})/)
		.map((part, i) => (i % 2 ? part : resolve(part)))
		.join("");

/** The flow step as `monitor.run` takes it. */
export function toMonitorStep(step: HttpStep, resolve: (t: string) => string): FlowStep {
	const r = keepEnv(resolve);
	return {
		...step.request,
		id: step.id,
		name: step.name,
		runIf: null,
		alwaysRun: false,
		url: r(step.request.url),
		headers: Object.fromEntries(Object.entries(step.request.headers).map(([k, v]) => [k, r(v)])),
		body: step.request.body == null ? null : r(step.request.body),
	} as FlowStep;
}

export async function runHttpStep(
	box: AutomationBox,
	step: HttpStep,
	run: { workspaceId: string; runId: string; env: Record<string, string>; secretNames: string[]; allowPrivate: boolean },
	resolve: (t: string) => string,
): Promise<HandlerResult> {
	const result = await runMonitor(
		box.driver,
		box.spec,
		{ workspaceId: run.workspaceId, runId: run.runId, steps: [toMonitorStep(step, resolve)], env: run.env, secretNames: run.secretNames, allowPrivate: run.allowPrivate, timeoutMs: Math.min(15 * 60_000, Math.max(5_000, (step.timeoutMs ?? step.request.timeoutMs) + 10_000)) },
		() => {},
	);
	const s = result.steps[0];
	if (!s) return { status: "error", error: "the check returned no step" };
	const output = { statusCode: s.statusCode, responseTimeMs: s.responseTimeMs, body: s.responseBody?.slice(0, BODY_OUT) ?? null, assertions: s.assertionResults };
	const status = s.status === "skipped" ? "passed" : s.status;
	return { status, output, error: s.error, log: s.logOutput };
}
