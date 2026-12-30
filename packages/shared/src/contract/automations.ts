/** The `.flow` schema (A54) and the automation index's API shapes (DM20), from `@yard/shared/contract`. */
import { z } from "zod";
import { AutomationKind, FlowBundle, FlowTrigger, HealthStatus } from "../objects/flow.ts";

export * from "../objects/flow.ts";

/**
 * A health status or none yet. Not `HealthStatus.nullable()`: the OpenAPI output folds that `null` into the shared
 * `HealthStatus` component, and every field using it turns nullable.
 */
const MaybeHealth = z.enum(HealthStatus.options).nullable();

/**
 * One automation as the list shows it. Until cut-over it is read from two places (DM20 dual read): the index
 * (`automation`) and, for what the migration job has not indexed yet, the action, health-check flow or cron monitor
 * itself (`indexed: false`, `id` then the legacy id).
 */
export const AutomationSummary = z
	.object({
		id: z.string(),
		indexed: z.boolean(),
		slug: z.string(),
		title: z.string(),
		kind: AutomationKind,
		enabled: z.boolean(),
		triggers: z.array(FlowTrigger),
		/** `.yard/automations/<slug>.flow`. */
		path: z.string(),
		bundleState: z.enum(["pending", "written", "failed"]).nullable(),
		legacy: z.object({ action: z.string().optional(), flow: z.string().optional(), cron: z.string().optional() }),
		health: MaybeHealth,
		nextRunAt: z.string().nullable(),
	})
	.meta({ id: "AutomationSummary" });
export type AutomationSummary = z.infer<typeof AutomationSummary>;

export const AutomationList = z.object({ automations: z.array(AutomationSummary) }).meta({ id: "AutomationList" });
export type AutomationList = z.infer<typeof AutomationList>;

export const AutomationDetail = AutomationSummary.extend({ flow: FlowBundle }).meta({ id: "AutomationDetail" });
export type AutomationDetail = z.infer<typeof AutomationDetail>;

// ---------------------------------------------------------------------------
// Runs on the merged engine (A55), triggers (A56), health checks and heartbeats (A62), import
// ---------------------------------------------------------------------------

export const AutomationRunStatus = z.enum(["running", "passed", "failed", "waiting", "stopped", "error"]).meta({ id: "AutomationRunStatus" });
export type AutomationRunStatus = z.infer<typeof AutomationRunStatus>;

/** One step of a run as the API shows it (secrets masked on the runner). */
export const AutomationStepOutcome = z
	.object({
		id: z.string(),
		name: z.string(),
		type: z.string(),
		status: z.enum(["passed", "failed", "timeout", "error", "skipped"]),
		durationMs: z.number().nullable(),
		error: z.string().nullable(),
		health: HealthStatus.optional(),
		skipReason: z.string().optional(),
	})
	.meta({ id: "AutomationStepOutcome" });
export type AutomationStepOutcome = z.infer<typeof AutomationStepOutcome>;

export const AutomationRun = z
	.object({
		id: z.string(),
		automationId: z.string(),
		status: AutomationRunStatus,
		health: MaybeHealth,
		test: z.boolean(),
		trigger: z.string(),
		waitingFor: z.string().nullable(),
		error: z.string().nullable(),
		steps: z.array(AutomationStepOutcome),
		startedAt: z.string(),
		finishedAt: z.string().nullable(),
	})
	.meta({ id: "AutomationRun" });
export type AutomationRun = z.infer<typeof AutomationRun>;

export const AutomationRunList = z.object({ runs: z.array(AutomationRun) }).meta({ id: "AutomationRunList" });
export type AutomationRunList = z.infer<typeof AutomationRunList>;

export const RunAutomationBody = z
	.object({
		inputs: z.record(z.string(), z.unknown()).default({}),
		/** Notify steps post only to you; the bundle's state is not touched. */
		test: z.boolean().default(false),
	})
	.meta({ id: "RunAutomationBody" });
export type RunAutomationBody = z.infer<typeof RunAutomationBody>;

export const SetAutomationEnabledBody = z.object({ enabled: z.boolean() }).meta({ id: "SetAutomationEnabledBody" });
export type SetAutomationEnabledBody = z.infer<typeof SetAutomationEnabledBody>;

/** What triggers an automation has, with the URLs of its webhook and ping (the tokens are in the URLs). */
export const AutomationTriggers = z
	.object({
		triggers: z.array(FlowTrigger),
		webhookUrl: z.string().nullable(),
		pingUrl: z.string().nullable(),
		nextRunAt: z.string().nullable(),
		problems: z.array(z.string()),
	})
	.meta({ id: "AutomationTriggers" });
export type AutomationTriggers = z.infer<typeof AutomationTriggers>;

/** Where a check or heartbeat lives until cut-over: the merged engine's index, or the old health-check flow / cron monitor. */
export const HealthSource = z.enum(["automation", "flow", "cron"]).meta({ id: "HealthSource" });

/** A health check (decision 3: a flow with a `health` block) as the Checks view lists it. */
export const HealthCheckView = z
	.object({
		id: z.string(),
		source: HealthSource,
		title: z.string(),
		health: HealthStatus,
		enabled: z.boolean(),
		/** "every 5m", "0 * * * *", or null (manual or webhook only). */
		schedule: z.string().nullable(),
		lastRunAt: z.string().nullable(),
		nextRunAt: z.string().nullable(),
		/** Steps before the health block. */
		steps: z.number().int(),
		alerting: z.boolean(),
	})
	.meta({ id: "HealthCheckView" });
export type HealthCheckView = z.infer<typeof HealthCheckView>;

export const HeartbeatView = z
	.object({
		id: z.string(),
		source: HealthSource,
		title: z.string(),
		health: HealthStatus,
		state: z.enum(["new", "healthy", "late", "stuck", "failed", "paused"]),
		enabled: z.boolean(),
		schedule: z.string().nullable(),
		lastPingAt: z.string().nullable(),
		dueAt: z.string().nullable(),
		pingUrl: z.string().nullable(),
	})
	.meta({ id: "HeartbeatView" });
export type HeartbeatView = z.infer<typeof HeartbeatView>;

/** The project's checks and heartbeats, and what a status page made of them shows (the worst; a message when not up). */
export const HealthOverview = z
	.object({
		checks: z.array(HealthCheckView),
		heartbeats: z.array(HeartbeatView),
		overall: HealthStatus,
		message: z.string().nullable(),
	})
	.meta({ id: "HealthOverview" });
export type HealthOverview = z.infer<typeof HealthOverview>;

export const ImportAutomationsBody = z
	.object({
		format: z.enum(["curl", "postman", "openapi"]),
		source: z.string().min(1).max(2_000_000),
		name: z.string().max(200).optional(),
		/** "every 5m" or a cron line: the flow becomes a scheduled health check. */
		schedule: z.string().max(100).optional(),
		/** Just show the flow; nothing is saved. */
		dryRun: z.boolean().default(false),
	})
	.meta({ id: "ImportAutomationsBody" });
export type ImportAutomationsBody = z.infer<typeof ImportAutomationsBody>;

export const ImportAutomationsResult = z
	.object({ flow: FlowBundle, warnings: z.array(z.string()), automation: AutomationSummary.nullable() })
	.meta({ id: "ImportAutomationsResult" });
export type ImportAutomationsResult = z.infer<typeof ImportAutomationsResult>;
