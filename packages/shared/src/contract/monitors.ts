/**
 * Monitors (docs/public/features/monitors.md): flows (multi-step HTTP
 * checks), environments, cron monitors, insights and their alerts. The step
 * and result shapes mirror `@yard/monitors` (the engine that runs them in the
 * workspace box); `monitors.test.ts` keeps the two assignable. Insights live in `insights.ts` and alert channels in
 * `monitor-alerts.ts`; this file re-exports both, so import from it.
 */
import { z } from "zod";
import { SealedSecret } from "./vault.ts";

export * from "./insights.ts";
export * from "./monitor-alerts.ts";

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

export const ComparisonOperator = z
	.enum([
		"equals", "not_equals", "is_null", "is_not_null", "is_undefined", "is_defined", "is_nullish", "is_not_nullish",
		"gt", "gte", "lt", "lte", "contains", "not_contains", "starts_with", "ends_with", "matches_regex",
		"not_matches_regex", "is_truthy", "is_falsy", "is_empty", "is_not_empty", "type_is",
	])
	.meta({ id: "ComparisonOperator" });
export type ComparisonOperator = z.infer<typeof ComparisonOperator>;

/** A JSON-schema subset (type, properties, required, items, enum, …), checked by the engine. */
export const JsonSchemaSubset: z.ZodType<Record<string, unknown>> = z.record(z.string(), z.unknown());

export const Assertion = z
	.discriminatedUnion("type", [
		z.object({ type: z.literal("status_code"), expected: z.number().int() }),
		z.object({ type: z.literal("response_time"), maxMs: z.number().int().positive() }),
		z.object({ type: z.literal("condition"), left: z.string().max(2000), operator: ComparisonOperator, right: z.string().max(2000).optional() }),
		z.object({ type: z.literal("field_exists"), path: z.string().max(500) }),
		z.object({ type: z.literal("field_equals"), path: z.string().max(500), expected: z.unknown() }),
		z.object({ type: z.literal("response_schema"), schema: JsonSchemaSubset }),
	])
	.meta({ id: "Assertion" });
export type Assertion = z.infer<typeof Assertion>;

/** A value taken from a response, available to later steps as `{{captures.<name>}}`. */
export const Capture = z
	.object({
		name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).max(64),
		/** `body.token`, `status`, `headers.etag`, or a full `{{…}}` template. */
		path: z.string().min(1).max(500),
	})
	.meta({ id: "Capture" });
export type Capture = z.infer<typeof Capture>;

export const HttpMethod = z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]).meta({ id: "HttpMethod" });

export const FlowStep = z
	.object({
		id: z.string().max(64),
		name: z.string().max(200),
		method: HttpMethod,
		/** May hold templates: `{{env.HOST}}/health`. */
		url: z.string().min(1).max(4000),
		headers: z.record(z.string(), z.string().max(8000)).default({}),
		bodyType: z.enum(["json", "text", "form"]).default("json"),
		body: z.string().max(200_000).nullable().default(null),
		/** Wraps the body as `{"body": …}` (Internalize compatibility). */
		bodyWrapped: z.boolean().default(false),
		/** The response body is censored before it is stored. */
		sensitiveBody: z.boolean().default(false),
		assertions: z.array(Assertion).max(50).default([]),
		/** Template lines written to the step's log after it runs. */
		logs: z.array(z.string().max(2000)).max(20).default([]),
		timeoutMs: z.number().int().min(100).max(120_000).default(15_000),
		retries: z.number().int().min(0).max(10).default(0),
		retryDelayMs: z.number().int().min(0).max(60_000).default(0),
		/** Skips the step unless this expression is true (`{{steps.0.status}} equals 200`). */
		runIf: z.string().max(2000).nullable().default(null),
		/** Cleanup step: runs even after an earlier step failed. */
		alwaysRun: z.boolean().default(false),
		captures: z.array(Capture).max(20).default([]),
	})
	.meta({ id: "FlowStep" });
export type FlowStep = z.infer<typeof FlowStep>;
export type FlowStepInput = z.input<typeof FlowStep>;

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export const StepStatus = z.enum(["passed", "failed", "timeout", "error", "skipped"]).meta({ id: "StepStatus" });
export type StepStatus = z.infer<typeof StepStatus>;

/** `inconclusive`: only the runner was at fault (its network, or it was offline); never counted as downtime. */
export const FlowRunStatus = z.enum(["running", "passed", "failed", "timeout", "error", "inconclusive"]).meta({ id: "FlowRunStatus" });
export type FlowRunStatus = z.infer<typeof FlowRunStatus>;

export const RunTrigger = z.enum(["schedule", "manual", "webhook", "agent"]).meta({ id: "RunTrigger" });
export type RunTrigger = z.infer<typeof RunTrigger>;

export const AssertionResult = z
	.object({ type: z.string(), target: z.string().optional(), expected: z.unknown().optional(), actual: z.unknown(), passed: z.boolean() })
	.meta({ id: "AssertionResult" });
export type AssertionResult = z.infer<typeof AssertionResult>;

export const StepResult = z
	.object({
		index: z.number().int(),
		stepId: z.string().nullable(),
		name: z.string().nullable(),
		method: z.string(),
		url: z.string(),
		status: StepStatus,
		statusCode: z.number().int().nullable(),
		responseTimeMs: z.number().int().nullable(),
		/** Capped at 50 KB, censored for sensitive steps, secrets masked. */
		responseBody: z.string().nullable(),
		responseHeaders: z.record(z.string(), z.string()).nullable(),
		responseContentType: z.string().nullable(),
		assertionResults: z.array(AssertionResult),
		logOutput: z.array(z.string()),
		error: z.string().nullable(),
		attempts: z.number().int().optional(),
		skipReason: z.enum(["condition", "previous_failure"]).nullable().optional(),
		isCleanup: z.boolean().optional(),
		failureSource: z.enum(["target", "runner"]).nullable().optional(),
	})
	.meta({ id: "StepResult" });
export type StepResult = z.infer<typeof StepResult>;

/** What `monitor.run` returns: the engine's verdict for one run. */
export const FlowRunResult = z
	.object({
		status: FlowRunStatus.exclude(["running"]),
		startedAt: z.string(),
		durationMs: z.number().int(),
		steps: z.array(StepResult),
	})
	.meta({ id: "FlowRunResult" });
export type FlowRunResult = z.infer<typeof FlowRunResult>;

// ---------------------------------------------------------------------------
// Drafts and linked files (shared by flows, cron monitors and environments)
// ---------------------------------------------------------------------------

export const MonitorKind = z.enum(["flow", "cron", "environment"]).meta({ id: "MonitorKind" });
export type MonitorKind = z.infer<typeof MonitorKind>;

/** A path from a repository's root, as a linked file names it. */
export const SourcePath = z
	.string()
	.min(1)
	.max(500)
	.refine((p) => !p.startsWith("/") && !p.startsWith("-") && !p.includes("\0") && !p.includes("\n") && !p.split("/").some((part) => part === "" || part === "." || part === ".."), "Not a path inside the repository");

/**
 * A repository file a monitor was written from. `changed`: the file differs from the one the monitor was written
 * from or last confirmed against (`gone`: it was deleted or moved). A changed file is a notice only: it never
 * changes the monitor's status, schedule or alerts.
 */
export const MonitorSource = z
	.object({
		id: z.string(),
		repoId: z.string(),
		/** The repository's directory name, and `owner/name`. */
		repo: z.string(),
		repoFullName: z.string(),
		path: SourcePath,
		linkedBlob: z.string().nullable(),
		currentBlob: z.string().nullable(),
		changed: z.boolean(),
		gone: z.boolean(),
		/** The last commit that touched the file, when it changed. */
		commit: z.object({ sha: z.string(), author: z.string().nullable(), at: z.string().nullable(), url: z.string().nullable() }).nullable(),
		/** When the runner was last asked about it; null: not yet. */
		checkedAt: z.string().nullable(),
	})
	.meta({ id: "MonitorSource" });
export type MonitorSource = z.infer<typeof MonitorSource>;

/** `note`: why the files could not be checked just now (the runner is offline). */
export const MonitorSourceList = z.object({ sources: z.array(MonitorSource), changedCount: z.number().int(), note: z.string().nullable() }).meta({ id: "MonitorSourceList" });
export type MonitorSourceList = z.infer<typeof MonitorSourceList>;
export const AddMonitorSourceBody = z.object({ repoId: z.string(), path: SourcePath }).meta({ id: "AddMonitorSourceBody" });

/**
 * What every monitor says about being a draft. `liveAt` null: a draft, which never runs on a schedule, never alerts
 * and has no ping or webhook URL. `missing` (drafts only): the values a person still has to give; `ready` when
 * there are none. `containerId`: the project that made it and has not merged it yet. `docId`: the document
 * its block is in (a `Sheet`'s `docId`: the workspace's own, or a canvas), null when it is in none.
 */
const draftFields = {
	liveAt: z.string().nullable(),
	containerId: z.string().nullable(),
	docId: z.string().nullable(),
	missing: z.array(z.string()),
	ready: z.boolean(),
	sources: z.array(MonitorSource),
	changedCount: z.number().int(),
};

/** One monitor by kind and id, as lists of drafts and outputs name it. */
export const MonitorOutput = z
	.object({ kind: MonitorKind, id: z.string(), name: z.string(), liveAt: z.string().nullable(), ready: z.boolean(), missing: z.array(z.string()), sources: z.array(MonitorSource) })
	.meta({ id: "MonitorOutput" });
export type MonitorOutput = z.infer<typeof MonitorOutput>;

/** Turns drafts on: every ready one of a document (`sheetId`: a tab of docs kept apart, null for the workspace's own), or the ones named. */
export const TurnOnMonitorsBody = z
	.object({ sheetId: z.string().nullable().optional(), ids: z.array(z.string().max(64)).max(200).optional() })
	.meta({ id: "TurnOnMonitorsBody" });
export const TurnOnMonitorsResult = z.object({ turnedOn: z.array(MonitorOutput), waiting: z.array(MonitorOutput) }).meta({ id: "TurnOnMonitorsResult" });

/** What waits for a person: drafts in the workspace's documents (its own, its tabs of docs kept apart) and monitors a project has not merged. `count` is all of them. */
export const MonitorsWaiting = z
	.object({
		sheets: z.array(z.object({ sheetId: z.string().nullable(), docId: z.string(), name: z.string(), count: z.number().int(), ready: z.number().int() })),
		projects: z.array(z.object({ id: z.string(), slug: z.string(), title: z.string(), count: z.number().int(), ready: z.number().int() })),
		count: z.number().int(),
	})
	.meta({ id: "MonitorsWaiting" });
export type MonitorsWaiting = z.infer<typeof MonitorsWaiting>;

/** The document a project's monitors are merged into unless another is picked: a tab of docs kept apart, or (`sheetId` null) the workspace's own. */
export const OutputTarget = z.object({ sheetId: z.string().nullable(), docId: z.string(), name: z.string() }).meta({ id: "OutputTarget" });
/** The monitors a project made and has not merged into the workspace. */
export const ContainerOutputs = z.object({ outputs: z.array(MonitorOutput), target: OutputTarget }).meta({ id: "ContainerOutputs" });
export type ContainerOutputs = z.infer<typeof ContainerOutputs>;
/** Merges the ready ones, or the ones named, into `sheetId` (null: the workspace's own document; left out: the one the project was made from). */
export const MergeOutputsBody = z.object({ ids: z.array(z.string().max(64)).max(200).optional(), sheetId: z.string().nullable().optional() }).meta({ id: "MergeOutputsBody" });
export const MergeOutputsResult = z.object({ merged: z.array(MonitorOutput), stayed: z.array(MonitorOutput), target: OutputTarget }).meta({ id: "MergeOutputsResult" });
export type MergeOutputsResult = z.infer<typeof MergeOutputsResult>;

// ---------------------------------------------------------------------------
// Environments
// ---------------------------------------------------------------------------

export const EnvVarName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "Letters, digits and _ only").max(128);

/** A variable as the API shows it: a secret's value is never returned, only whether it is set. */
export const MonitorEnvVar = z
	.object({ name: EnvVarName, secret: z.boolean(), value: z.string().nullable(), /** Whether it has a value (a draft's secret has none until a person gives one). */ set: z.boolean(), updatedAt: z.string() })
	.meta({ id: "MonitorEnvVar" });
export type MonitorEnvVar = z.infer<typeof MonitorEnvVar>;

export const MonitorEnvironment = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		name: z.string(),
		isDefault: z.boolean(),
		vars: z.array(MonitorEnvVar),
		...draftFields,
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "MonitorEnvironment" });
export type MonitorEnvironment = z.infer<typeof MonitorEnvironment>;

export const MonitorEnvironmentList = z.object({ environments: z.array(MonitorEnvironment) }).meta({ id: "MonitorEnvironmentList" });

export const CreateMonitorEnvironmentBody = z
	.object({ name: z.string().trim().min(1).max(64), isDefault: z.boolean().optional() })
	.meta({ id: "CreateMonitorEnvironmentBody" });
export const PatchMonitorEnvironmentBody = z
	.object({ name: z.string().trim().min(1).max(64).optional(), isDefault: z.literal(true).optional() })
	.meta({ id: "PatchMonitorEnvironmentBody" });

/**
 * Sets one variable. A secret's value comes `sealed` to the org vault (decision 22), with `value: null`; `value: null`
 * and no `sealed` on a secret keeps the stored one.
 */
export const PutMonitorEnvVarBody = z
	.object({ value: z.string().max(10_000).nullable(), secret: z.boolean().default(false), sealed: SealedSecret.optional() })
	.meta({ id: "PutMonitorEnvVarBody" });

// ---------------------------------------------------------------------------
// Alerts on a monitor
// ---------------------------------------------------------------------------

export const MonitorAlertSettings = z
	.object({
		enabled: z.boolean().default(true),
		/** Consecutive failed runs before an alert. */
		failThreshold: z.number().int().min(1).max(20).default(3),
		/** Minutes before the same monitor alerts again. */
		cooldownMinutes: z.number().int().min(1).max(1440).default(30),
		notifyRecovery: z.boolean().default(true),
	})
	.meta({ id: "MonitorAlertSettings" });
export type MonitorAlertSettings = z.infer<typeof MonitorAlertSettings>;
export const DEFAULT_ALERT_SETTINGS: MonitorAlertSettings = { enabled: true, failThreshold: 3, cooldownMinutes: 30, notifyRecovery: true };

// ---------------------------------------------------------------------------
// Flows
// ---------------------------------------------------------------------------

export const MonitorHealth = z.enum(["new", "passing", "failing", "paused", "unknown"]).meta({ id: "MonitorHealth" });
export type MonitorHealth = z.infer<typeof MonitorHealth>;

export const FlowRunSummary = z
	.object({
		id: z.string(),
		flowId: z.string(),
		status: FlowRunStatus,
		triggeredBy: RunTrigger,
		environmentId: z.string().nullable(),
		runnerId: z.string().nullable(),
		/** Why a run is inconclusive or errored without step results (`runner_offline`, `runner_outdated`, …). */
		reason: z.string().nullable(),
		durationMs: z.number().int().nullable(),
		/** The slowest step's response time; what the sparkline draws. */
		responseTimeMs: z.number().int().nullable(),
		failedStep: z.number().int().nullable(),
		startedAt: z.string(),
		finishedAt: z.string().nullable(),
	})
	.meta({ id: "FlowRunSummary" });
export type FlowRunSummary = z.infer<typeof FlowRunSummary>;

export const FlowRunDetail = FlowRunSummary.extend({ steps: z.array(StepResult), stepCount: z.number().int() }).meta({ id: "FlowRunDetail" });
export type FlowRunDetail = z.infer<typeof FlowRunDetail>;

export const Flow = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		name: z.string(),
		steps: z.array(FlowStep),
		/** `30s`, `5m`, `1h` or a 5-field cron expression; null runs only on demand. */
		schedule: z.string().nullable(),
		timezone: z.string(),
		active: z.boolean(),
		environmentId: z.string().nullable(),
		/** Only for editors; null for viewers, and for a draft (which has no webhook URL). */
		webhookToken: z.string().nullable(),
		alerts: MonitorAlertSettings,
		health: MonitorHealth,
		nextRunAt: z.string().nullable(),
		/** The last run, by hand or scheduled: `startedAt` and `durationMs` are "Last run". */
		lastRun: FlowRunSummary.nullable(),
		...draftFields,
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "Flow" });
export type Flow = z.infer<typeof Flow>;

export const FlowListItem = Flow.omit({ steps: true }).extend({
	stepCount: z.number().int(),
	/** Response times of the last runs, oldest first, for the sparkline. */
	recent: z.array(z.object({ status: FlowRunStatus, responseTimeMs: z.number().int().nullable(), at: z.string() })),
	/** When the first of the failed runs in a row started; null while it is not failing. */
	failingSince: z.string().nullable(),
	/** How many runs in a row failed (inconclusive runs and runs with another environment do not count). */
	failStreak: z.number().int(),
}).meta({ id: "FlowListItem" });
export type FlowListItem = z.infer<typeof FlowListItem>;

export const FlowList = z.object({ flows: z.array(FlowListItem) }).meta({ id: "FlowList" });

export const CreateFlowBody = z
	.object({
		name: z.string().trim().min(1).max(200),
		steps: z.array(FlowStep).max(50).default([]),
		schedule: z.string().max(100).nullable().default(null),
		timezone: z.string().max(64).default("UTC"),
		active: z.boolean().default(false),
		environmentId: z.string().nullable().default(null),
		alerts: MonitorAlertSettings.partial().optional(),
	})
	.meta({ id: "CreateFlowBody" });
export type CreateFlowBody = z.input<typeof CreateFlowBody>;

export const PatchFlowBody = z
	.object({
		name: z.string().trim().min(1).max(200).optional(),
		steps: z.array(FlowStep).max(50).optional(),
		schedule: z.string().max(100).nullable().optional(),
		timezone: z.string().max(64).optional(),
		active: z.boolean().optional(),
		environmentId: z.string().nullable().optional(),
		alerts: MonitorAlertSettings.partial().optional(),
		/** Issue a new webhook token (the old URL stops working). */
		rotateWebhookToken: z.literal(true).optional(),
	})
	.meta({ id: "PatchFlowBody" });
export type PatchFlowBody = z.input<typeof PatchFlowBody>;

export const RunFlowBody = z
	.object({ environmentId: z.string().nullable().optional() })
	.meta({ id: "RunFlowBody" });

export const TestStepBody = z
	.object({
		step: FlowStep,
		/** Run the flow's earlier steps first so `{{steps.N…}}` and captures resolve. */
		withPrevious: z.boolean().default(true),
		index: z.number().int().min(0).max(50).optional(),
		environmentId: z.string().nullable().optional(),
	})
	.meta({ id: "TestStepBody" });

export const FlowRunList = z.object({ runs: z.array(FlowRunSummary), nextCursor: z.string().nullable() }).meta({ id: "FlowRunList" });

export const ImportFlowBody = z
	.object({ format: z.enum(["curl", "postman", "openapi"]), source: z.string().min(1).max(2_000_000), name: z.string().max(200).optional() })
	.meta({ id: "ImportFlowBody" });
export const ImportFlowResult = z
	.object({ name: z.string(), steps: z.array(FlowStep), warnings: z.array(z.string()) })
	.meta({ id: "ImportFlowResult" });
export type ImportFlowResult = z.infer<typeof ImportFlowResult>;

// ---------------------------------------------------------------------------
// Cron monitors
// ---------------------------------------------------------------------------

export const CronMonitorStatus = z.enum(["new", "healthy", "late", "stuck", "failed", "paused"]).meta({ id: "CronMonitorStatus" });
export type CronMonitorStatus = z.infer<typeof CronMonitorStatus>;

export const CronPingKind = z.enum(["start", "success", "fail"]).meta({ id: "CronPingKind" });
export type CronPingKind = z.infer<typeof CronPingKind>;

export const CronPing = z
	.object({
		id: z.string(),
		kind: CronPingKind,
		durationMs: z.number().int().nullable(),
		payload: z.string().nullable(),
		sourceIp: z.string().nullable(),
		receivedAt: z.string(),
	})
	.meta({ id: "CronPing" });
export type CronPing = z.infer<typeof CronPing>;

export const CronExecutionStatus = z.enum(["running", "succeeded", "failed", "stuck"]).meta({ id: "CronExecutionStatus" });
export const CronExecution = z
	.object({
		id: z.string(),
		status: CronExecutionStatus,
		startedAt: z.string().nullable(),
		finishedAt: z.string().nullable(),
		durationMs: z.number().int().nullable(),
		/** Flagged by the slow-run detector (well above the recent median). */
		slow: z.boolean(),
	})
	.meta({ id: "CronExecution" });
export type CronExecution = z.infer<typeof CronExecution>;

export const CronMonitor = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		name: z.string(),
		/** Only for editors; null for viewers, and for a draft (which has no ping URL). The ping URL is `<api>/v1/ping/<pingToken>`. */
		pingToken: z.string().nullable(),
		pingUrl: z.string().nullable(),
		schedule: z.string(),
		timezone: z.string(),
		graceSeconds: z.number().int(),
		maxRuntimeSeconds: z.number().int().nullable(),
		active: z.boolean(),
		status: CronMonitorStatus,
		alerts: MonitorAlertSettings,
		lastPingAt: z.string().nullable(),
		/** How long the job's last finished run took, when it said or a start ping was paired with its end. */
		lastDurationMs: z.number().int().nullable(),
		nextExpectedAt: z.string().nullable(),
		recent: z.array(CronExecution),
		...draftFields,
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "CronMonitor" });
export type CronMonitor = z.infer<typeof CronMonitor>;

export const CronMonitorList = z.object({ monitors: z.array(CronMonitor) }).meta({ id: "CronMonitorList" });

export const CreateCronMonitorBody = z
	.object({
		name: z.string().trim().min(1).max(200),
		schedule: z.string().min(1).max(100),
		timezone: z.string().max(64).default("UTC"),
		graceSeconds: z.number().int().min(0).max(86_400).default(300),
		maxRuntimeSeconds: z.number().int().min(1).max(7 * 86_400).nullable().default(null),
		active: z.boolean().default(true),
		alerts: MonitorAlertSettings.partial().optional(),
	})
	.meta({ id: "CreateCronMonitorBody" });
export type CreateCronMonitorBody = z.input<typeof CreateCronMonitorBody>;

export const PatchCronMonitorBody = z
	.object({
		name: z.string().trim().min(1).max(200).optional(),
		schedule: z.string().min(1).max(100).optional(),
		timezone: z.string().max(64).optional(),
		graceSeconds: z.number().int().min(0).max(86_400).optional(),
		maxRuntimeSeconds: z.number().int().min(1).max(7 * 86_400).nullable().optional(),
		active: z.boolean().optional(),
		alerts: MonitorAlertSettings.partial().optional(),
		rotatePingToken: z.literal(true).optional(),
	})
	.meta({ id: "PatchCronMonitorBody" });

export const CronPingList = z.object({ pings: z.array(CronPing) }).meta({ id: "CronPingList" });
export const CronExecutionList = z.object({ executions: z.array(CronExecution) }).meta({ id: "CronExecutionList" });

/** Optional body of a ping. */
export const CronPingBody = z
	.object({ durationMs: z.number().int().min(0).max(30 * 86_400_000).optional(), payload: z.string().max(10_000).optional() })
	.meta({ id: "CronPingBody" });

// ---------------------------------------------------------------------------
// Workspace monitor settings and live events
// ---------------------------------------------------------------------------

export const MonitorSettings = z
	.object({ runRetentionDays: z.number().int().min(1).max(365) })
	.meta({ id: "MonitorSettings" });
export type MonitorSettings = z.infer<typeof MonitorSettings>;

/** On the workspace channel while a flow runs. */
export const MonitorRunEvent = z.discriminatedUnion("type", [
	z.object({ type: z.literal("monitor.run.started"), flowId: z.string(), runId: z.string(), triggeredBy: RunTrigger }),
	z.object({ type: z.literal("monitor.run.step"), flowId: z.string(), runId: z.string(), step: StepResult }),
	z.object({ type: z.literal("monitor.run.finished"), flowId: z.string(), runId: z.string(), run: FlowRunSummary }),
	z.object({ type: z.literal("monitor.cron.changed"), cronId: z.string(), status: CronMonitorStatus }),
]);
export type MonitorRunEvent = z.infer<typeof MonitorRunEvent>;
