/**
 * The automation engine on a runner (plan A, A55; `automations@1`): one engine for what were actions, health-check
 * flows and cron monitors. It reads the `.flow` bundle (`loader.ts`), runs its steps with the step engine of
 * `@yard/monitors` (`runFlowSteps`: order, `if`, cleanup, branch, assert, health), and gives the steps that touch the
 * world to handlers here: `script` (`steps/script.ts`) and `http` (`steps/http.ts`) run **in the project's box**;
 * `notify` is handed back for the API to deliver (the runner posts nothing); `approval`, `wait`, `agent` and
 * `automation` steps stop the run as `waiting` with what the API has to do, and the API resumes it with `resumeFrom`
 * (an agent step is a turn the API starts, as an action's agent step was).
 *
 * Secrets: sealed values are opened here just before the run, registered with the log scrubber for its length, given
 * only to the steps that name them, and masked out of everything the run returns. The run's record
 * (`.meta/runs/<run>.json`) holds outcomes without secret values; `.meta/state.json` keeps the last run's summary.
 */
import type { FlowBundle, FlowBundleStep } from "@yard/shared/contract";
import { FlowBundle as FlowSchema } from "@yard/shared/contract";
import type { AutomationRunResult } from "@yard/shared/protocol";
import { runFlowSteps, type FlowStepOutcome, type StepHandler } from "@yard/monitors";
import type { z } from "zod";
import type { AutomationRunParams } from "@yard/shared/protocol";
import { hold, maskSecrets } from "../actions/index.ts";
import type { BoxDriver, BoxSpec } from "../box/driver.ts";
import { bundleMetaPath, flowBundlePath } from "../fs/layout.ts";
import { safeReadText, safeWrite } from "../fs/safe.ts";
import { RpcError } from "../rpc.ts";
import { readFlow } from "./loader.ts";
import { runHttpStep } from "./steps/http.ts";
import { runScriptStep } from "./steps/script.ts";

type Params = z.output<typeof AutomationRunParams>;

export interface AutomationBox {
	driver: BoxDriver;
	spec: BoxSpec;
	/** The bundle's folder as the box sees it. */
	flowDir: string;
}

export interface AutomationEngineDeps {
	driver: BoxDriver;
	/** The project's home on this machine and its box, started. */
	box(workspaceId: string): Promise<{ home: string; spec: BoxSpec }>;
	/** Opens sealed values (the vault). */
	open(sealed: NonNullable<Params["sealedEnv"]>): Promise<Record<string, string>>;
}

const MAX_RUN_RECORD = 1024 * 1024;

/** A step that names no secret gets none: only the plain `env` and the secrets it lists. */
function envFor(step: FlowBundleStep, plain: Record<string, string>, secrets: Record<string, string>): Record<string, string> {
	const out = { ...plain };
	for (const name of step.secrets) if (secrets[name] !== undefined) out[name] = secrets[name]!;
	return out;
}

/** Every string in `v` with the secret values masked. */
function maskDeep<T>(v: T, values: string[]): T {
	if (!values.length) return v;
	return JSON.parse(maskSecrets(JSON.stringify(v), values)) as T;
}

export class AutomationEngine {
	private readonly running = new Map<string, { stop: boolean; kills: Set<() => void> }>();

	constructor(private readonly deps: AutomationEngineDeps) {}

	/**
	 * The flow to run: the saved one the API sent, which a person saved or turned on. What the bundle's `flow.yaml` has
	 * that it does not (an agent's edit nobody kept yet) never runs; the file is read only when the API sent no flow.
	 * `source` says whether the flow has its bundle on this computer.
	 */
	private flowOf(home: string, p: Params): { flow: FlowBundle; source: "bundle" | "index" } {
		const read = readFlow(home, p.slug);
		const source = read.problems[0] === "no flow.yaml" ? "index" : "bundle";
		if (p.flow) {
			const parsed = FlowSchema.safeParse(p.flow);
			if (!parsed.success) throw new RpcError("flow_invalid", parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
			return { flow: parsed.data, source };
		}
		if (read.flow) return { flow: read.flow, source };
		if (source === "index") throw new RpcError("flow_not_found", `no ${read.path}/flow.yaml`);
		throw new RpcError("flow_invalid", `${read.path}/flow.yaml: ${read.problems.slice(0, 5).join("; ")}`);
	}

	async run(p: Params): Promise<AutomationRunResult> {
		if (this.running.has(p.runId)) throw new RpcError("run_running", `run ${p.runId} is running already`);
		const { home, spec } = await this.deps.box(p.workspaceId);
		const { flow, source } = this.flowOf(home, p);
		const secrets = { ...(p.secretEnv ?? {}), ...(p.sealedEnv ? await this.deps.open(p.sealedEnv) : {}) };
		const secretValues = Object.values(secrets);
		const release = hold(secretValues);
		const control = { stop: false, kills: new Set<() => void>() };
		this.running.set(p.runId, control);
		const box: AutomationBox = { driver: this.deps.driver, spec, flowDir: this.deps.driver.boxPath(spec, `${home}/${flowBundlePath(p.slug)}`) };
		const track = (kill: () => void) => {
			control.kills.add(kill);
			return () => control.kills.delete(kill);
		};
		const notifications: AutomationRunResult["notifications"] = [];
		const handlers: Partial<Record<string, StepHandler<FlowBundleStep>>> = {
			script: (s, _st, resolve) => runScriptStep(box, p.runId, s as Extract<FlowBundleStep, { type: "script" }>, envFor(s, p.env, secrets), resolve, track),
			http: (s, _st, resolve) =>
				runHttpStep(box, s as Extract<FlowBundleStep, { type: "http" }>, { workspaceId: p.workspaceId, runId: p.runId, env: envFor(s, p.env, secrets), secretNames: s.secrets, allowPrivate: p.allowPrivate }, resolve),
			notify: async (s, _st, resolve) => {
				const n = s as Extract<FlowBundleStep, { type: "notify" }>;
				const message = maskSecrets(resolve(n.message), secretValues).slice(0, 8000);
				notifications.push({ stepId: n.id, message, to: p.test ? [] : n.to });
				return { status: "passed", output: { message, to: p.test ? ["you (test run)"] : n.to } };
			},
			approval: async (s) => ({ status: "passed", waiting: { label: "an approval" }, output: { approvers: (s as Extract<FlowBundleStep, { type: "approval" }>).approvers } }),
			wait: async (s) => {
				const w = (s as Extract<FlowBundleStep, { type: "wait" }>).wait;
				return { status: "passed", waiting: { label: w.label ?? "a person" } };
			},
			agent: async (s, _st, resolve) => {
				const a = s as Extract<FlowBundleStep, { type: "agent" }>;
				return { status: "passed", waiting: { label: "an agent turn" }, output: { prompt: maskSecrets(resolve(a.prompt), secretValues), ...(a.agent ? { agent: a.agent } : {}) } };
			},
			automation: async (s, _st, resolve) => {
				const a = s as Extract<FlowBundleStep, { type: "automation" }>;
				return { status: "passed", waiting: { label: `automation ${a.run}` }, output: { run: a.run, with: Object.fromEntries(Object.entries(a.with).map(([k, v]) => [k, resolve(v)])) } };
			},
		};
		const deadline = setTimeout(() => this.stop(p.runId), p.timeoutMs);
		const started = new Date().toISOString();
		try {
			const result = await runFlowSteps(flow.steps, {
				inputs: p.inputs,
				trigger: p.trigger,
				env: p.env,
				handlers,
				resumeFrom: p.resumeFrom as FlowStepOutcome[] | undefined,
				stopped: () => control.stop,
			});
			const out: AutomationRunResult = maskDeep({ status: result.status, health: result.health, outcomes: result.outcomes, notifications, source }, secretValues);
			this.record(home, p, flow, started, out);
			return out;
		} finally {
			clearTimeout(deadline);
			this.running.delete(p.runId);
			release();
		}
	}

	/** Stop: what is left is skipped, the running step's process group killed. */
	stop(runId: string): boolean {
		const c = this.running.get(runId);
		if (!c) return false;
		c.stop = true;
		for (const kill of c.kills) kill();
		return true;
	}

	/** `.meta/runs/<run>.json` and the last run in `.meta/state.json` (of a flow that has its bundle only). */
	private record(home: string, p: Params, flow: FlowBundle, startedAt: string, out: AutomationRunResult): void {
		if (out.source !== "bundle") return;
		const dir = flowBundlePath(p.slug);
		try {
			const run = JSON.stringify({ runId: p.runId, flow: flow.name, startedAt, endedAt: new Date().toISOString(), test: p.test, status: out.status, health: out.health, outcomes: out.outcomes.map((o) => ({ ...o, log: o.log.map((l) => l.slice(-8000)) })) }, null, 2);
			if (run.length <= MAX_RUN_RECORD) safeWrite(home, bundleMetaPath(dir, `runs/${p.runId}.json`), `${run}\n`);
			let state: Record<string, unknown> = {};
			try {
				state = JSON.parse(safeReadText(home, bundleMetaPath(dir, "state.json")) ?? "{}") as Record<string, unknown>;
			} catch {
				// a state file someone broke: rewritten
			}
			if (!p.test) safeWrite(home, bundleMetaPath(dir, "state.json"), `${JSON.stringify({ ...state, lastRun: { runId: p.runId, at: startedAt, status: out.status, health: out.health } }, null, 2)}\n`);
		} catch {
			// The record is a convenience; the API keeps the run.
		}
	}
}
