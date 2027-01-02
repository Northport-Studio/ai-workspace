/** The `.flow` schema (A54) and the automation index's API shapes (DM20), from `@yard/shared/contract`. */
import { z } from "zod";
import { AutomationKind, FlowBundle, FlowButton, FlowTrigger, HealthStatus } from "../objects/flow.ts";
import { ActionInput } from "./actions.ts";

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
		/** What the list and the inspector show without the whole flow (A57). */
		description: z.string(),
		/** Not live yet: someone is still editing it ("Draft · off"). */
		draft: z.boolean(),
		/** The step strip: each step's id, name and type, in order. */
		steps: z.array(z.object({ id: z.string(), name: z.string(), type: z.string() })),
		/** What Run now asks for (A61). */
		inputs: z.array(ActionInput),
		/** Its button in ⌘K, on objects and as an agent tool (A61); null when it has none. */
		button: FlowButton.nullable(),
		ownerId: z.string().nullable(),
		/** The runner it is pinned to; null runs on the project's own computer. */
		runsOn: z.string().nullable(),
		lastRunAt: z.string().nullable(),
		/** What is wrong with it: its `flow.yaml` does not parse, or its folder could not be written or is gone. */
		problems: z.array(z.string()),
		/** Secrets its steps name that have no value yet: a step that needs one cannot run. */
		needs: z.array(z.string()),
		/** Why its last run failed; null when it passed or it never ran. */
		lastError: z.string().nullable(),
		/** The item it was made in. */
		madeBy: z.object({ id: z.string(), key: z.string(), title: z.string() }).nullable(),
	})
	.meta({ id: "AutomationSummary" });
export type AutomationSummary = z.infer<typeof AutomationSummary>;

export const AutomationList = z.object({ automations: z.array(AutomationSummary) }).meta({ id: "AutomationList" });
export type AutomationList = z.infer<typeof AutomationList>;

/** One automation with its flow; `version`: its newest saved version (0 before the first), what a save names as its base. */
export const AutomationDetail = AutomationSummary.extend({ flow: FlowBundle, version: z.number().int() }).meta({ id: "AutomationDetail" });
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
		/** Runs from this step (its id): the steps before it are skipped, as on a resume. */
		fromStep: z.string().max(64).optional(),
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
		/** The status page component its health block names (`component:` in flow.yaml), when it names one (A63). */
		component: z.string().optional(),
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

// ---------------------------------------------------------------------------
// The flow editor (A58): make an automation, save its flow
// ---------------------------------------------------------------------------

/** A new automation from the editor. Its folder name comes from `flow.name`, made free if taken. */
export const CreateAutomationBody = z.object({ flow: FlowBundle }).meta({ id: "CreateAutomationBody" });
export type CreateAutomationBody = z.infer<typeof CreateAutomationBody>;

/**
 * A save from the editor. `baseVersion`: the version it was opened at, so a save over someone else's newer one is
 * refused (409 `flow_changed`). The folder name stays the automation's (`flow.name` is set to it).
 */
export const SaveFlowBody = z.object({ flow: FlowBundle, baseVersion: z.number().int().min(0).optional() }).meta({ id: "SaveFlowBody" });
export type SaveFlowBody = z.infer<typeof SaveFlowBody>;

/**
 * What a save did. `bundle`: `written` (flow.yaml is on the project's computer), `pending` (the bundle is written when
 * the computer is next reachable), `offline` (saved in the index, but flow.yaml on the computer still has the old
 * flow until it is saved again), `failed` (`problem` says why).
 */
export const SaveFlowResult = z
	.object({ automation: AutomationDetail, version: z.number().int(), bundle: z.enum(["written", "pending", "offline", "failed"]), problem: z.string().nullable() })
	.meta({ id: "SaveFlowResult" });
export type SaveFlowResult = z.infer<typeof SaveFlowResult>;

// ---------------------------------------------------------------------------
// Buttons and agent tools (A61), moving to another runner (A57 ⋯ menu)
// ---------------------------------------------------------------------------

/**
 * An automation offered as an agent tool (its button has `agentTool`): the tool's name, what it does and its inputs as
 * a JSON Schema object, so an agent can call it (`POST /v1/automations/{id}/run` with the inputs).
 */
export const AutomationTool = z
	.object({
		automationId: z.string(),
		slug: z.string(),
		name: z.string(),
		description: z.string(),
		inputSchema: z.record(z.string(), z.unknown()),
	})
	.meta({ id: "AutomationTool" });
export type AutomationTool = z.infer<typeof AutomationTool>;

export const AutomationToolList = z.object({ tools: z.array(AutomationTool) }).meta({ id: "AutomationToolList" });
export type AutomationToolList = z.infer<typeof AutomationToolList>;

/** Pin an automation to one of the org's runners, or (null) back to the project's own computer. */
export const MoveAutomationBody = z.object({ runnerId: z.string().nullable() }).meta({ id: "MoveAutomationBody" });
export type MoveAutomationBody = z.infer<typeof MoveAutomationBody>;

/** A tool name for an automation: its button's `toolName`, else its slug in snake case. */
export function automationToolName(a: Pick<AutomationSummary, "slug" | "button">): string {
	return a.button?.toolName ?? a.slug.replace(/-/g, "_");
}

/** An automation's inputs as a JSON Schema object (what an agent tool takes). */
export function inputsJsonSchema(inputs: readonly ActionInput[]): Record<string, unknown> {
	const properties: Record<string, unknown> = {};
	for (const i of inputs) {
		const base: Record<string, unknown> = { description: i.description ?? i.label ?? i.name };
		if (i.type === "number") base.type = "number";
		else if (i.type === "bool") base.type = "boolean";
		else if (i.type === "choice") Object.assign(base, { type: "string", enum: i.options ?? [] });
		else if (i.type === "files") Object.assign(base, { type: "array", items: { type: "string", description: "A path in the project" } });
		else base.type = "string";
		if (i.default !== undefined) base.default = i.default;
		properties[i.name] = base;
	}
	return { type: "object", properties, required: inputs.filter((i) => i.required).map((i) => i.name), additionalProperties: false };
}
