/**
 * `.flow` bundles on the runner link (DM20, A54): the API indexes what were actions, health-check flows and cron
 * monitors and asks the runner to write each as `.yard/automations/<slug>.flow/` (`flow.yaml`, `scripts/` copied from
 * the action's folder in `actions/`, `.meta/state.json`). The runner owns the files; it never overwrites a bundle that
 * has a `flow.yaml` already (someone may have edited it).
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";
import { SealedValue } from "./vault.ts";

export const FLOW_WRITE_MAX = 200;

const Slug = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

export const FlowBundleWrite = z.object({
	slug: Slug,
	/** `flow.yaml` as text (`yard/flow@1`); names secrets and `lgn_…` logins, never their values. */
	flowYaml: z.string().min(1).max(256 * 1024),
	/** The action folder (`actions/<slug>/`) whose files become `scripts/` (all but `action.yaml`). */
	scriptsFrom: Slug.optional(),
	/** `.meta/state.json`: the index's state (object id, legacy ids, enabled), ids only. */
	state: z.record(z.string(), z.unknown()),
});
export type FlowBundleWrite = z.infer<typeof FlowBundleWrite>;

export const FlowBundleWriteResult = z.object({
	slug: Slug,
	/** `written`; `exists` (it had a `flow.yaml`: left as it is); `skipped` (a v1 home, on runners before 0.78); `failed` with `error`. */
	state: z.enum(["written", "exists", "skipped", "failed"]),
	scripts: z.number().int(),
	error: z.string().optional(),
});
export type FlowBundleWriteResult = z.infer<typeof FlowBundleWriteResult>;

// ---------------------------------------------------------------------------
// Running a flow (A55, `automations@1`)
// ---------------------------------------------------------------------------

/** The runner can run a `.flow` (`automations.run`); without it the API keeps running the old engines. */
export const AUTOMATIONS_FEATURE = "automations@1";

const StepStatusOf = z.enum(["passed", "failed", "timeout", "error", "skipped"]);

/** One step's outcome (the engine's `FlowStepOutcome`); secret values are masked before it leaves the runner. */
export const FlowStepOutcomeWire = z.object({
	id: z.string().max(64),
	name: z.string().max(200),
	type: z.string().max(32),
	status: StepStatusOf,
	startedAt: z.string(),
	durationMs: z.number().int().min(0),
	output: z.record(z.string(), z.unknown()),
	error: z.string().nullable(),
	log: z.array(z.string()),
	health: z.enum(["up", "degraded", "down", "unknown"]).optional(),
	skipReason: z.enum(["previous_failure", "condition", "branch", "stopped"]).optional(),
	waiting: z.object({ label: z.string(), until: z.string().optional() }).optional(),
});
export type FlowStepOutcomeWire = z.infer<typeof FlowStepOutcomeWire>;

export const AutomationRunParams = z.object({
	workspaceId: z.string().min(1).max(64),
	runId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
	slug: Slug,
	/** The saved flow: what runs. Without it the bundle's `flow.yaml` does (runners before 0.78 run that one whenever it is there). */
	flow: z.record(z.string(), z.unknown()).optional(),
	inputs: z.record(z.string(), z.unknown()).default({}),
	/** What started it (`{type: "schedule"}`, a webhook's body, an event's fields). */
	trigger: z.record(z.string(), z.unknown()).default({}),
	env: z.record(z.string(), z.string()).default({}),
	/** Secret values sealed to the org vault, opened on the runner just before the steps that name them. */
	sealedEnv: z.record(z.string(), SealedValue).optional(),
	/** Secrets stored before the vault (plain): given only to the steps that name them and masked like sealed ones. */
	secretEnv: z.record(z.string(), z.string()).optional(),
	/** Outcomes of a run that waited (an approval, an agent turn): it goes on after them. */
	resumeFrom: z.array(FlowStepOutcomeWire).max(50).optional(),
	/** A test run: Notify steps post only to the person testing (the API delivers). */
	test: z.boolean().default(false),
	allowPrivate: z.boolean().default(false),
	timeoutMs: z.number().int().min(1000).max(6 * 3_600_000).default(30 * 60_000),
});

export const AutomationRunResult = z.object({
	status: z.enum(["passed", "failed", "waiting", "stopped"]),
	health: z.enum(["up", "degraded", "down", "unknown"]),
	outcomes: z.array(FlowStepOutcomeWire),
	/** Notify steps' messages for the API to deliver (the runner posts nothing itself). */
	notifications: z.array(z.object({ stepId: z.string(), message: z.string().max(8000), to: z.array(z.string()) })),
	/** `bundle`: the flow has its folder on the computer; `index`: only the API's copy. */
	source: z.enum(["bundle", "index"]),
});
export type AutomationRunResult = z.infer<typeof AutomationRunResult>;

export const automationMethods = {
	"automations.writeBundles": defineMethod(
		z.object({ workspaceId: z.string().min(1).max(64), bundles: z.array(FlowBundleWrite).max(FLOW_WRITE_MAX) }),
		z.object({ results: z.array(FlowBundleWriteResult) }),
	),
	/** Runs a `.flow` in the project's box (scripts with `driver.exec`, HTTP with `yard-check`); resolves when it ends or waits. */
	"automations.run": defineMethod(AutomationRunParams, AutomationRunResult),
	/** Stops a run: what is left is skipped, the running script's process group killed. */
	"automations.stop": defineMethod(z.object({ workspaceId: z.string().min(1).max(64), runId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }), z.object({ stopped: z.boolean() })),
	/**
	 * The project's `.flow` bundles as the runner reads them: each parsed, or what is wrong with it. Ones an agent wrote in
	 * its item's folder are copied into the project home first (0.78+); `from` is that item's folder name. `keep`:
	 * bundles not to copy over (automations that are on: their scripts run).
	 */
	"automations.list": defineMethod(
		z.object({ workspaceId: z.string().min(1).max(64), keep: z.array(z.string().max(100)).max(10_000).optional() }),
		z.object({ bundles: z.array(z.object({ slug: z.string(), path: z.string(), ok: z.boolean(), problems: z.array(z.string()), flow: z.record(z.string(), z.unknown()).nullable(), from: z.string().nullable().optional() })), truncated: z.boolean() }),
	),
} as const;
