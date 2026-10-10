import { evaluateCondition } from "./condition";
import { censorValue } from "./censor";
import { parseHtmlToTree, parseXmlToTree } from "./parsers";
import { executeStepRequest, type FetchLike } from "./step-engine";
import { resolveCaptureValue } from "./template";
import type { NetworkPolicy } from "./ssrf";
import type {
	ExecStep,
	ExecutionContext,
	StepContext,
	StepResultData,
	StepSkipReason,
	TerminalRunStatus,
} from "./types";

export type StepPlan =
	| { action: "skip"; reason: StepSkipReason; explanation?: string }
	| { action: "execute"; isCleanup: boolean };

/** Extra attempts granted to a step whose failure was blamed on this runner. */
const RUNNER_FAULT_EXTRA_ATTEMPTS = 1;
const MAX_RETRIES = 10;

/**
 * What happens to one step, given whether an earlier step already failed.
 * A prior failure skips the step unless it is `alwaysRun` (cleanup); only
 * then is `runIf` evaluated, so a cleanup step's own `runIf` can still skip it.
 */
export function planStepExecution(step: ExecStep, failedSoFar: boolean, ctx: ExecutionContext): StepPlan {
	if (failedSoFar && !step.alwaysRun) return { action: "skip", reason: "previous_failure" };
	if (step.runIf) {
		const outcome = evaluateCondition(step.runIf, ctx);
		if (!outcome.value) return { action: "skip", reason: "condition", explanation: outcome.explanation };
	}
	return { action: "execute", isCleanup: failedSoFar };
}

function skippedResult(reason: StepSkipReason, isCleanup: boolean, explanation?: string): StepResultData {
	return {
		status: "skipped",
		statusCode: null,
		responseTimeMs: null,
		responseBody: null,
		responseHeaders: null,
		responseContentType: null,
		assertionResults: [],
		logOutput: explanation ? [explanation] : [],
		error: null,
		attempts: 0,
		skipReason: reason,
		isCleanup,
		failureSource: null,
	};
}

export interface IndexedStepResult extends StepResultData {
	index: number;
	stepId: string | null;
	name: string | null;
	method: string;
	url: string;
}

export interface RunFlowResult {
	status: TerminalRunStatus;
	startedAt: string;
	durationMs: number;
	steps: IndexedStepResult[];
}

export interface RunFlowOptions {
	/** Address policy: `allowPrivate: false` on official runners. */
	networkPolicy?: NetworkPolicy;
	/** Replaces the global fetch (tests). */
	fetch?: FetchLike;
	/** Called after each step, for live progress. */
	onStep?: (result: IndexedStepResult) => void;
	/** Resolves true when this runner's own egress works (see `isNetworkLevelFailure`). */
	probeEgress?: () => Promise<boolean>;
	/** Values masked in everything the run returns (secret environment variables). */
	secrets?: string[];
	/** Receives the run's final context (step responses, captures): a single-step test builds on it. */
	onContext?: (context: ExecutionContext) => void;
	/** Waits between retries; replaced in tests. */
	sleep?: (ms: number) => Promise<void>;
}

export interface FlowInput {
	steps: ExecStep[];
}

function stepContextFrom(result: StepResultData): StepContext {
	let parsedBody: unknown = result.responseBody;
	try {
		parsedBody = JSON.parse(result.responseBody || "");
	} catch {
		// keep raw text
	}
	const ct = result.responseContentType || "";
	return {
		status: result.statusCode || 0,
		headers: result.responseHeaders || {},
		body: parsedBody,
		html: ct.includes("html") ? parseHtmlToTree(result.responseBody || "") : null,
		xml: ct.includes("xml") && !ct.includes("html") ? parseXmlToTree(result.responseBody || "") : null,
		contentType: ct,
	};
}

const SECRET_MASK = "••••••";

/** Replaces every occurrence of a secret value; short values (under 4 chars) would mask noise, so they are left. */
export function maskSecrets(text: string, secrets: readonly string[]): string {
	let out = text;
	for (const secret of secrets) {
		if (secret.length < 4) continue;
		out = out.split(secret).join(SECRET_MASK);
	}
	return out;
}

/** Masks secrets everywhere a step result can carry text. */
export function redactStepResult<T extends StepResultData>(result: T, secrets: readonly string[]): T {
	if (secrets.length === 0) return result;
	const mask = (v: string) => maskSecrets(v, secrets);
	return {
		...result,
		responseBody: result.responseBody == null ? null : mask(result.responseBody),
		responseHeaders: result.responseHeaders
			? Object.fromEntries(Object.entries(result.responseHeaders).map(([k, v]) => [k, mask(v)]))
			: null,
		logOutput: result.logOutput.map(mask),
		error: result.error == null ? null : mask(result.error),
		assertionResults: result.assertionResults.map((a) => JSON.parse(mask(JSON.stringify(a))) as typeof a),
		...("url" in result && typeof result.url === "string" ? { url: mask(result.url) } : {}),
	};
}

/**
 * Runs a flow's steps in order: `runIf` skips, `alwaysRun` cleanup steps,
 * retries, captures. Response bodies of sensitive steps are censored and
 * secrets masked before a result leaves the engine.
 *
 * A run whose only faults were blamed on this runner's own network ends
 * `inconclusive`: it says nothing about the target.
 */
export async function runFlow(
	flow: FlowInput,
	env: Record<string, string>,
	options: RunFlowOptions = {},
): Promise<RunFlowResult> {
	const started = Date.now();
	const secrets = options.secrets ?? [];
	const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
	const context: ExecutionContext = { steps: [], env, captures: {} };
	let overallStatus: "passed" | "failed" | "timeout" = "passed";
	let sawRunnerFault = false;
	const results: IndexedStepResult[] = [];

	for (let i = 0; i < flow.steps.length; i++) {
		const step = flow.steps[i]!;
		const failedSoFar = overallStatus !== "passed" || sawRunnerFault;
		const plan = planStepExecution(step, failedSoFar, context);

		let result: StepResultData;
		if (plan.action === "skip") {
			(context.steps as (StepContext | undefined)[])[i] = undefined;
			result = skippedResult(plan.reason, failedSoFar, plan.explanation);
		} else {
			const maxAttempts = 1 + Math.min(Math.max(step.retries ?? 0, 0), MAX_RETRIES);
			let attempts = 0;
			let extraUsed = 0;
			for (attempts = 1; ; attempts++) {
				result = await executeStepRequest(step, context, {
					networkPolicy: options.networkPolicy,
					fetch: options.fetch,
					probeEgress: options.probeEgress,
				});
				if (result.status === "passed") break;
				const runnerFault = result.failureSource === "runner";
				if (attempts >= maxAttempts) {
					if (!runnerFault || extraUsed >= RUNNER_FAULT_EXTRA_ATTEMPTS) break;
					extraUsed++;
				}
				await sleep(step.retryDelayMs || 250);
			}
			result = { ...result!, attempts, skipReason: null, isCleanup: plan.isCleanup };

			if (result.status === "passed" || result.status === "failed") {
				const ctx = stepContextFrom(result);
				context.steps[i] = ctx;
				if (step.captures?.length) {
					for (const capture of step.captures) {
						context.captures![capture.name] = resolveCaptureValue(capture, ctx, context);
					}
					result.logOutput = [...result.logOutput, `captured: ${step.captures.map((c) => c.name).join(", ")}`];
				}
			} else {
				(context.steps as (StepContext | undefined)[])[i] = undefined;
			}

			if (result.status !== "passed") {
				if (result.failureSource === "runner") sawRunnerFault = true;
				else overallStatus = result.status === "timeout" ? "timeout" : "failed";
			}
			if (step.sensitiveBody && result.responseBody) {
				result = { ...result, responseBody: censorValue(result.responseBody) };
			}
		}

		const indexed = redactStepResult(
			{ ...result, index: i, stepId: step.id ?? null, name: step.name ?? null, method: step.method, url: step.url },
			secrets,
		);
		results.push(indexed);
		options.onStep?.(indexed);
	}

	options.onContext?.(context);
	const status: TerminalRunStatus = overallStatus === "passed" && sawRunnerFault ? "inconclusive" : overallStatus;
	return { status, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started, steps: results };
}

export interface TestStepInput {
	step: ExecStep;
	/** Contexts of earlier steps from the last run, for `{{steps.N…}}`. */
	previousSteps?: StepContext[];
	captures?: Record<string, unknown>;
}

/** Runs one step on its own (the editor's "Run step"). No retries, no `runIf`. */
export async function testStep(
	input: TestStepInput,
	env: Record<string, string>,
	options: Omit<RunFlowOptions, "onStep" | "sleep"> = {},
): Promise<IndexedStepResult> {
	const context: ExecutionContext = { steps: input.previousSteps ?? [], env, captures: input.captures ?? {} };
	let result = await executeStepRequest(input.step, context, {
		networkPolicy: options.networkPolicy,
		fetch: options.fetch,
		probeEgress: options.probeEgress,
	});
	if (input.step.sensitiveBody && result.responseBody) result = { ...result, responseBody: censorValue(result.responseBody) };
	return redactStepResult(
		{
			...result,
			attempts: 1,
			skipReason: null,
			isCleanup: false,
			index: context.steps.length,
			stepId: input.step.id ?? null,
			name: input.step.name ?? null,
			method: input.step.method,
			url: input.step.url,
		},
		options.secrets ?? [],
	);
}
