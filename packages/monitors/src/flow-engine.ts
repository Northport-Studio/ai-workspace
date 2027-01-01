/**
 * The automation step engine (plan A, A55): runs a `.flow`'s steps in order, for what were three engines (actions,
 * health-check flows, cron monitors). Pure and transport-free: the steps that touch the world (script, agent, http,
 * browser, notify, approval, wait, automation) are handlers the caller gives (the runner runs scripts and agents with
 * `driver.exec` in the box, HTTP through `yard-check` with the SSRF guard); `branch`, `assert` and `health` run here.
 *
 * Rules, the same as `runFlow`'s for HTTP steps: a failed step skips what follows unless it is `alwaysRun` (cleanup);
 * then `if` is evaluated, so a cleanup step's own `if` can still skip it. A `branch` whose condition is false skips the
 * rest of the flow (not a failure). A `health` step turns the outcomes before it into a health status; the run's health
 * is the worst of them (`unknown` without one).
 *
 * Templates: `{{inputs.x}}`, `{{trigger.x}}`, `{{steps.<id>.<output>}}` and `{{env.X}}`, plus everything `template.ts`
 * reads (`captures`, `response`). Structural types only: `@yard/shared`'s `FlowBundleStep` is assignable to `FlowStepLike`.
 */
import { compareValues, isUnaryOperator } from "./assertions";
import { evaluateCondition } from "./condition";
import { resolveOperand, resolveTemplates } from "./template";
import type { ComparisonOperator, ExecutionContext, StepStatus } from "./types";

export type FlowHealth = "up" | "degraded" | "down" | "unknown";

/** What the engine needs of a step; handlers see the whole step. */
export interface FlowStepLike {
	id: string;
	name: string;
	type: string;
	if?: string;
	alwaysRun?: boolean;
	timeoutMs?: number;
	/** Tries again this many times while the step fails; the last try is its outcome. */
	retries?: number;
}

export interface FlowStepOutcome {
	id: string;
	name: string;
	type: string;
	status: StepStatus;
	startedAt: string;
	durationMs: number;
	/** What later steps read as `{{steps.<id>.<key>}}`. */
	output: Record<string, unknown>;
	error: string | null;
	log: string[];
	/** A health step's verdict. */
	health?: FlowHealth;
	skipReason?: "previous_failure" | "condition" | "branch" | "stopped";
	/** The step waits on something outside (an approval, a timer): the run stops here and resumes later. */
	waiting?: { label: string; until?: string };
}

export interface FlowRunState {
	inputs: Record<string, unknown>;
	trigger: Record<string, unknown>;
	env: Record<string, string>;
	/** Outcomes so far, in order. */
	outcomes: FlowStepOutcome[];
}

export interface HandlerResult {
	status: "passed" | "failed" | "timeout" | "error";
	output?: Record<string, unknown>;
	error?: string | null;
	log?: string[];
	waiting?: { label: string; until?: string };
}

export type StepHandler<S extends FlowStepLike = FlowStepLike> = (step: S, state: FlowRunState, resolve: (text: string) => string) => Promise<HandlerResult>;

export interface RunFlowStepsOptions<S extends FlowStepLike> {
	inputs?: Record<string, unknown>;
	trigger?: Record<string, unknown>;
	env?: Record<string, string>;
	/** By step type. A type without a handler (and not built in) is an `error` outcome. */
	handlers: Partial<Record<string, StepHandler<S>>>;
	/** Start after the steps already done (a resumed run): their outcomes, in order. */
	resumeFrom?: FlowStepOutcome[];
	onStep?: (outcome: FlowStepOutcome) => void;
	/** Checked before each step; true stops the run (Stop). */
	stopped?: () => boolean;
	now?: () => number;
}

export interface FlowStepsResult {
	status: "passed" | "failed" | "waiting" | "stopped";
	outcomes: FlowStepOutcome[];
	/** The worst `health` step's verdict; `unknown` without one. */
	health: FlowHealth;
}

const ROOTS = /\{\{\s*(inputs|trigger)(\.|\s*\}\})/g;
const STEP_REF = /\{\{\s*steps\.([A-Za-z][A-Za-z0-9_-]*)\./g;

/** A flow template in the dialect `template.ts` reads (`inputs.x` → `captures.inputs.x`, `steps.build.x` → `captures.steps.build.x`). */
export function toEngineTemplate(text: string): string {
	return text.replace(ROOTS, (_m, root: string, rest: string) => `{{captures.${root}${rest}`).replace(STEP_REF, (_m, id: string) => `{{captures.steps.${id}.`);
}

/** The template context of a run so far. */
export function contextOf(state: FlowRunState): ExecutionContext {
	const steps: Record<string, unknown> = {};
	for (const o of state.outcomes) steps[o.id] = { ...o.output, status: o.status, health: o.health ?? null };
	return { steps: [], env: state.env, captures: { inputs: state.inputs, trigger: state.trigger, steps } };
}

export const resolveFlowTemplate = (text: string, state: FlowRunState): string => resolveTemplates(toEngineTemplate(text), contextOf(state));

export function evaluateFlowCondition(expr: string, state: FlowRunState): { value: boolean; explanation: string; error: string | null } {
	return evaluateCondition(toEngineTemplate(expr), contextOf(state));
}

const RANK: Record<FlowHealth, number> = { unknown: 0, up: 1, degraded: 2, down: 3 };
export const worstHealth = (all: readonly FlowHealth[]): FlowHealth => all.reduce<FlowHealth>((w, h) => (RANK[h] > RANK[w] ? h : w), "unknown");

/** A health step's verdict over outcomes before it (or those named in `from`): any failure `down`, slow `degraded`. */
export function healthOfOutcomes(before: readonly Pick<FlowStepOutcome, "id" | "status" | "durationMs" | "type">[], from: readonly string[] = [], degradedMs?: number): FlowHealth {
	const read = (from.length ? before.filter((o) => from.includes(o.id)) : before).filter((o) => o.type !== "health");
	const ran = read.filter((o) => o.status !== "skipped");
	if (ran.length === 0) return "unknown";
	if (ran.some((o) => o.status !== "passed")) return "down";
	if (degradedMs !== undefined && ran.some((o) => o.durationMs > degradedMs)) return "degraded";
	return "up";
}

type Builtin = (step: FlowStepLike & Record<string, unknown>, state: FlowRunState) => HandlerResult & { health?: FlowHealth };

const BUILTINS: Record<string, Builtin> = {
	branch: () => ({ status: "passed" }),
	assert: (step, state) => {
		const ctx = contextOf(state);
		const operator = step.operator as ComparisonOperator;
		const left = resolveOperand(toEngineTemplate(String(step.left ?? "")), ctx);
		const right = isUnaryOperator(operator) ? undefined : resolveOperand(toEngineTemplate(String(step.right ?? "")), ctx);
		const passed = compareValues(left, operator, right);
		return { status: passed ? "passed" : "failed", output: { actual: left, expected: right ?? null }, ...(passed ? {} : { error: `${String(step.left)} ${operator} ${step.right ?? ""}`.trim() }) };
	},
	health: (step, state) => {
		const health = healthOfOutcomes(state.outcomes, (step.from as string[] | undefined) ?? [], step.degradedMs as number | undefined);
		// The block yields a status; it fails only when the status is down, so a status page and alerts can read the run.
		return { status: health === "down" ? "failed" : "passed", health, output: { health, ...(step.component ? { component: step.component } : {}) } };
	},
};

/** Runs `steps` in order with `handlers`; see the module comment for the rules. */
export async function runFlowSteps<S extends FlowStepLike>(steps: readonly S[], opts: RunFlowStepsOptions<S>): Promise<FlowStepsResult> {
	const now = opts.now ?? Date.now;
	const state: FlowRunState = { inputs: opts.inputs ?? {}, trigger: opts.trigger ?? {}, env: opts.env ?? {}, outcomes: [...(opts.resumeFrom ?? [])] };
	let failed = state.outcomes.some((o) => o.status !== "passed" && o.status !== "skipped" && o.type !== "health");
	let branchedOff = false;
	let stopped = false;
	const record = (o: FlowStepOutcome) => {
		state.outcomes.push(o);
		opts.onStep?.(o);
	};
	const skip = (step: S, reason: NonNullable<FlowStepOutcome["skipReason"]>, log: string[] = []) =>
		record({ id: step.id, name: step.name, type: step.type, status: "skipped", startedAt: new Date(now()).toISOString(), durationMs: 0, output: {}, error: null, log, skipReason: reason });

	for (const step of steps.slice(state.outcomes.length)) {
		if (!stopped && opts.stopped?.()) stopped = true;
		if (stopped) {
			skip(step, "stopped");
			continue;
		}
		if (branchedOff && !step.alwaysRun) {
			skip(step, "branch");
			continue;
		}
		if (failed && !step.alwaysRun) {
			skip(step, "previous_failure");
			continue;
		}
		if (step.if && step.type !== "branch") {
			const c = evaluateFlowCondition(step.if, state);
			if (!c.value) {
				skip(step, "condition", [c.error ?? c.explanation]);
				continue;
			}
		}
		const started = now();
		let result: HandlerResult & { health?: FlowHealth } = { status: "error", error: "not run" };
		const tries = 1 + Math.max(0, Math.min(step.retries ?? 0, 5));
		for (let attempt = 1; attempt <= tries; attempt++) {
			try {
				if (step.type === "branch") {
					const c = evaluateFlowCondition(step.if ?? "true", state);
					result = c.error ? { status: "error", error: c.error } : { status: "passed", output: { taken: c.value }, log: [c.explanation] };
					if (!c.error && !c.value) branchedOff = true;
				} else {
					const builtin = BUILTINS[step.type];
					const handler = opts.handlers[step.type];
					if (handler) result = await handler(step, state, (text) => resolveFlowTemplate(text, state));
					else if (builtin) result = builtin(step as S & Record<string, unknown>, state);
					else result = { status: "error", error: `no handler for ${step.type} steps on this runner` };
				}
			} catch (err) {
				result = { status: "error", error: err instanceof Error ? err.message : String(err) };
			}
			if (result.status === "passed" || result.waiting || attempt === tries || opts.stopped?.()) {
				if (attempt > 1) result = { ...result, log: [...(result.log ?? []), `Try ${attempt} of ${tries}`] };
				break;
			}
		}
		const outcome: FlowStepOutcome = {
			id: step.id,
			name: step.name,
			type: step.type,
			status: result.status,
			startedAt: new Date(started).toISOString(),
			durationMs: Math.max(0, now() - started),
			output: result.output ?? {},
			error: result.error ?? null,
			log: result.log ?? [],
			...(result.health ? { health: result.health } : {}),
			...(result.waiting ? { waiting: result.waiting } : {}),
		};
		record(outcome);
		if (result.waiting) return { status: "waiting", outcomes: state.outcomes, health: runHealth(state.outcomes) };
		// A health step reports; it is not what failed (the steps it read did).
		if (result.status !== "passed" && step.type !== "health") failed = true;
	}
	const status = stopped ? "stopped" : failed || state.outcomes.some((o) => o.type === "health" && o.health === "down") ? "failed" : "passed";
	return { status, outcomes: state.outcomes, health: runHealth(state.outcomes) };
}

const runHealth = (outcomes: readonly FlowStepOutcome[]): FlowHealth => worstHealth(outcomes.flatMap((o) => (o.health ? [o.health] : [])));
