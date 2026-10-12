/**
 * Monitors (docs/public/features/monitors.md): flows (multi-step HTTP
 * checks), environments, cron monitors, insights and their alerts. The step
 * and result shapes mirror `@yard/monitors` (the engine that runs them in the
 * workspace box); `monitors.test.ts` keeps the two assignable.
 */
import { z } from "zod";
import { AgentProvider } from "./agent-events.ts";
import { SealedSecret } from "./vault.ts";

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

/** `note`: why the files could not be checked just now (the runner is offline, or older than 0.23.0). */
export const MonitorSourceList = z.object({ sources: z.array(MonitorSource), changedCount: z.number().int(), note: z.string().nullable() }).meta({ id: "MonitorSourceList" });
export type MonitorSourceList = z.infer<typeof MonitorSourceList>;
export const AddMonitorSourceBody = z.object({ repoId: z.string(), path: SourcePath }).meta({ id: "AddMonitorSourceBody" });

/**
 * What every monitor says about being a draft. `liveAt` null: a draft, which never runs on a schedule, never alerts
 * and has no ping or webhook URL. `missing` (drafts only): the values a person still has to give; `ready` when
 * there are none. `containerId`: the project that made it and has not merged it yet. `docId`: the document of the
 * board tab its block is on (a `Sheet`'s `docId`), null when it is on none.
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

/** Turns drafts on: every ready one of a tab (`sheetId`, null for the first tab), or the ones named. */
export const TurnOnMonitorsBody = z
	.object({ sheetId: z.string().nullable().optional(), ids: z.array(z.string().max(64)).max(200).optional() })
	.meta({ id: "TurnOnMonitorsBody" });
export const TurnOnMonitorsResult = z.object({ turnedOn: z.array(MonitorOutput), waiting: z.array(MonitorOutput) }).meta({ id: "TurnOnMonitorsResult" });

/** What waits for a person: drafts on board tabs and monitors a project has not merged. `count` is all of them. */
export const MonitorsWaiting = z
	.object({
		boards: z.array(z.object({ sheetId: z.string().nullable(), docId: z.string(), boardId: z.string().nullable(), boardName: z.string(), tabName: z.string(), count: z.number().int(), ready: z.number().int() })),
		projects: z.array(z.object({ id: z.string(), slug: z.string(), title: z.string(), count: z.number().int(), ready: z.number().int() })),
		count: z.number().int(),
	})
	.meta({ id: "MonitorsWaiting" });
export type MonitorsWaiting = z.infer<typeof MonitorsWaiting>;

/** The board tab a project's monitors are merged onto unless another is picked. */
export const OutputTarget = z.object({ sheetId: z.string().nullable(), docId: z.string(), boardName: z.string(), tabName: z.string() }).meta({ id: "OutputTarget" });
/** The monitors a project made and has not merged into the workspace. */
export const ContainerOutputs = z.object({ outputs: z.array(MonitorOutput), target: OutputTarget }).meta({ id: "ContainerOutputs" });
export type ContainerOutputs = z.infer<typeof ContainerOutputs>;
/** Merges the ready ones, or the ones named, onto `sheetId` (null: the first tab; left out: the tab the project was made from). */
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
// Insights
// ---------------------------------------------------------------------------

export const InsightSslMode = z.enum(["disable", "require", "verify-full"]).meta({ id: "InsightSslMode" });

/** Who gets a column's values: `ai` ("AI can read"), or `people` ("Only people": shown in the app, never sent to a model). */
export const InsightAccess = z.enum(["ai", "people"]).meta({ id: "InsightAccess" });
export type InsightAccess = z.infer<typeof InsightAccess>;
/** What the column's name and type look like (`packages/monitors/src/personal.ts`); a detected column starts as `people`. */
export const InsightDetected = z.enum(["personal"]).nullable().meta({ id: "InsightDetected" });
export type InsightDetected = z.infer<typeof InsightDetected>;

/** `visible` is the flag from before field access and follows `access`: true when the AI can read the column. */
export const InsightColumn = z.object({ name: z.string(), type: z.string(), nullable: z.boolean(), visible: z.boolean(), access: InsightAccess, detected: InsightDetected }).meta({ id: "InsightColumn" });
export type InsightColumn = z.infer<typeof InsightColumn>;
export const InsightTable = z
	.object({ schema: z.string(), name: z.string(), visible: z.boolean(), columns: z.array(InsightColumn) })
	.meta({ id: "InsightTable" });
export type InsightTable = z.infer<typeof InsightTable>;

export const InsightSource = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		name: z.string(),
		/** Host, port and database only; the URL with its credentials is sealed. */
		display: z.string(),
		sslMode: InsightSslMode,
		allowSelfSigned: z.boolean(),
		tables: z.array(InsightTable),
		introspectedAt: z.string().nullable(),
		/** How many stats ask this database: they go with it when it is removed. */
		stats: z.number().int(),
		createdAt: z.string(),
	})
	.meta({ id: "InsightSource" });
export type InsightSource = z.infer<typeof InsightSource>;
export const InsightSourceList = z.object({ sources: z.array(InsightSource) }).meta({ id: "InsightSourceList" });

/**
 * Where an insight source's URL points, without its credentials: what the app shows, and what the runner checks the
 * sealed URL against before it connects (decision 22), so the label people see cannot lie about where queries go.
 */
export const InsightTarget = z
	.object({ host: z.string().min(1).max(500), port: z.number().int().min(1).max(65535).nullable(), database: z.string().max(500) })
	.meta({ id: "InsightTarget" });
export type InsightTarget = z.infer<typeof InsightTarget>;

/** The target of a postgres:// URL; null when it is not one. */
export function insightTargetOf(url: string): InsightTarget | null {
	try {
		const u = new URL(url);
		if (!/^postgres(ql)?:$/i.test(u.protocol) || !u.hostname) return null;
		return { host: u.hostname, port: u.port ? Number(u.port) : null, database: decodeURIComponent(u.pathname.replace(/^\//, "")) };
	} catch {
		return null;
	}
}

/** How a target is shown: `host:port/database`. */
export const insightDisplay = (t: InsightTarget): string => `${t.host}${t.port ? `:${t.port}` : ""}${t.database ? `/${encodeURIComponent(t.database)}` : ""}`;

/** The target a stored `display` names (the inverse of `insightDisplay`, and of what sources showed before). */
export function parseInsightDisplay(display: string): InsightTarget | null {
	return insightTargetOf(`postgres://${display}`);
}

/** The connection URL comes `sealedUrl`, sealed in the browser to the org vault with its `target` beside it; `url` is from a client older than the vault. */
export const CreateInsightSourceBody = z
	.object({
		name: z.string().trim().min(1).max(100),
		url: z.string().regex(/^postgres(ql)?:\/\//i, "Use a postgres:// URL").max(2000).optional(),
		sealedUrl: SealedSecret.optional(),
		target: InsightTarget.optional(),
		sslMode: InsightSslMode.default("require"),
		allowSelfSigned: z.boolean().default(false),
	})
	.meta({ id: "CreateInsightSourceBody" });
export const PatchInsightSourceBody = z
	.object({
		name: z.string().trim().min(1).max(100).optional(),
		url: z.string().regex(/^postgres(ql)?:\/\//i).max(2000).optional(),
		sealedUrl: SealedSecret.optional(),
		target: InsightTarget.optional(),
		sslMode: InsightSslMode.optional(),
		allowSelfSigned: z.boolean().optional(),
		/**
		 * Field access: a table's own switch (`visible`) and, per column, `access`. Only the tables and columns sent
		 * change. A column sent with `visible` alone (the flag from before field access) sets `people` for false.
		 */
		tables: z.array(z.object({ schema: z.string().max(200), name: z.string().max(200), visible: z.boolean().optional(), columns: z.array(z.object({ name: z.string().max(200), access: InsightAccess.optional(), visible: z.boolean().optional() })).max(2000).default([]) })).max(2000).optional(),
	})
	.meta({ id: "PatchInsightSourceBody" });
/** A stat's own choice per result column; null takes the choice away, so the column follows its table again. */
export const PatchCardColumnsBody = z.object({ columns: z.record(z.string().min(1).max(200), InsightAccess.nullable()) }).meta({ id: "PatchCardColumnsBody" });

export const InsightViz = z.enum(["stat", "table", "line", "bar"]).meta({ id: "InsightViz" });
export type InsightViz = z.infer<typeof InsightViz>;

/** Which columns a chart draws. `horizontal`: a `bar` chart's bars lie on their side, one row per bar in the query's order (steps one after another, or long names). */
export const InsightMapping = z
	.object({ x: z.string().optional(), y: z.array(z.string()).optional(), value: z.string().optional(), label: z.string().optional(), horizontal: z.boolean().optional() })
	.meta({ id: "InsightMapping" });
export type InsightMapping = z.infer<typeof InsightMapping>;

/** What a model's answer to "ask" must parse as. */
export const InsightQuery = z
	.object({ sql: z.string().min(1).max(20_000), title: z.string().min(1).max(200), viz: InsightViz, mapping: InsightMapping })
	.meta({ id: "InsightQuery" });
export type InsightQuery = z.infer<typeof InsightQuery>;

export const InsightResult = z
	.object({
		columns: z.array(z.string()),
		rows: z.array(z.record(z.string(), z.unknown())),
		truncated: z.boolean(),
		durationMs: z.number().int(),
	})
	.meta({ id: "InsightResult" });
export type InsightResult = z.infer<typeof InsightResult>;

/**
 * A column of a stat's result and who gets its values. `access` is what applies: the stat's own choice (`own`), else
 * the choice of the source column of that name, else `people` when the name looks personal or the query reads from
 * what the AI may not read (`derived`), else `ai`.
 */
export const InsightResultColumn = z
	.object({
		name: z.string(),
		/** The source column's type, else what the values look like; empty when neither is known. */
		type: z.string(),
		access: InsightAccess,
		detected: InsightDetected,
		/** The access is this stat's own choice, not the table's. */
		own: z.boolean(),
		/** Not a column of the source by name, in a query that names an "Only people" column or a table turned off: held back until a person decides. */
		derived: z.boolean(),
	})
	.meta({ id: "InsightResultColumn" });
export type InsightResultColumn = z.infer<typeof InsightResultColumn>;

export const InsightSnapshot = z
	.object({ id: z.string(), result: InsightResult.nullable(), error: z.string().nullable(), takenAt: z.string() })
	.meta({ id: "InsightSnapshot" });
export type InsightSnapshot = z.infer<typeof InsightSnapshot>;

/** `proposed`: no query of the card was approved by a person yet, so it never ran. */
export const InsightCardStatus = z.enum(["proposed", "approved"]).meta({ id: "InsightCardStatus" });
export type InsightCardStatus = z.infer<typeof InsightCardStatus>;

/** A query an agent wrote from a question, waiting for a person: it does not run before it is approved. */
export const InsightProposal = z
	.object({ question: z.string(), sql: z.string(), title: z.string(), viz: InsightViz, mapping: InsightMapping, at: z.string() })
	.meta({ id: "InsightProposal" });
export type InsightProposal = z.infer<typeof InsightProposal>;

/** Minutes between a stat's runs by itself: every hour or every day. Null: only when a person runs it. */
export const StatRefresh = z.union([z.literal(60), z.literal(1440)]).nullable().meta({ id: "StatRefresh" });

export const InsightCard = z
	.object({
		id: z.string(),
		boardId: z.string(),
		/** The database it asks, and the tab and stat block that show it (`sheetId` null: the first tab; `blockId` null: a card from before stats). */
		sourceId: z.string(),
		sheetId: z.string().nullable(),
		blockId: z.string().nullable(),
		question: z.string(),
		title: z.string(),
		/** The approved query, the only one that runs. Empty while `status` is `proposed`. */
		sql: z.string(),
		viz: InsightViz,
		mapping: InsightMapping,
		status: InsightCardStatus,
		/** The query waiting for approval. Beside an approved query, that one and its last result stay shown until this is approved. */
		proposal: InsightProposal.nullable(),
		/** The question the block's agent is working on, until its query arrives as `proposal`. */
		askedQuestion: z.string().nullable(),
		/** Why the last run failed; null after one that worked. */
		error: z.string().nullable(),
		refreshMinutes: z.number().int().nullable(),
		lastRunAt: z.string().nullable(),
		position: z.number().int(),
		latest: InsightSnapshot.nullable(),
		/** The single value of the last snapshots, oldest first, for `stat` cards. */
		trend: z.array(z.number()),
		/** The columns of the last result, each with who gets its values. Empty before the first result. */
		columns: z.array(InsightResultColumn),
		/** The database's name, and the tables the approved query reads from ("users, projects"), for the line under a stat. */
		sourceName: z.string(),
		tables: z.array(z.string()),
		createdAt: z.string(),
	})
	.meta({ id: "InsightCard" });
export type InsightCard = z.infer<typeof InsightCard>;

export const InsightBoard = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		sourceId: z.string(),
		name: z.string(),
		/** The hidden holder of a tab's stats: `sheetId` is the tab (null: the first tab). A board that is not a holder has not been moved to a tab yet. */
		holder: z.boolean(),
		sheetId: z.string().nullable(),
		refreshMinutes: z.number().int().nullable(),
		lastRefreshedAt: z.string().nullable(),
		cards: z.array(InsightCard),
		createdAt: z.string(),
	})
	.meta({ id: "InsightBoard" });
export type InsightBoard = z.infer<typeof InsightBoard>;
export const InsightBoardList = z.object({ boards: z.array(InsightBoard.omit({ cards: true }).extend({ cardCount: z.number().int() })) }).meta({ id: "InsightBoardList" });

export const CreateInsightBoardBody = z
	.object({ name: z.string().trim().min(1).max(100), sourceId: z.string(), refreshMinutes: z.number().int().min(5).max(1440).nullable().default(60) })
	.meta({ id: "CreateInsightBoardBody" });
export const PatchInsightBoardBody = z
	.object({ name: z.string().trim().min(1).max(100).optional(), refreshMinutes: z.number().int().min(5).max(1440).nullable().optional() })
	.meta({ id: "PatchInsightBoardBody" });

export const AskInsightBody = z.object({ question: z.string().trim().min(3).max(1000) }).meta({ id: "AskInsightBody" });
export const PatchInsightCardBody = z
	.object({
		title: z.string().trim().min(1).max(200).optional(),
		/** Only redraws: nothing runs. */
		viz: InsightViz.optional(),
		mapping: InsightMapping.optional(),
		position: z.number().int().min(0).optional(),
		/** A query a person wrote or changed: saving it approves it, and it runs. */
		sql: z.string().trim().min(1).max(20_000).optional(),
		refreshMinutes: StatRefresh.optional(),
	})
	.meta({ id: "PatchInsightCardBody" });

/** Which agent writes the query; absent: the workspace's default (`AgentChoice`). */
const StatAgent = { provider: AgentProvider.optional(), model: z.string().max(80).optional(), effort: z.string().max(20).optional() };

/** "Add stat": the question goes to the block's own chat, and comes back as a query to approve. */
export const CreateStatBody = z
	.object({
		/** The tab the stat is on; null or absent: the first tab. */
		sheetId: z.string().max(40).nullable().optional(),
		/** Asked on the Insights page: the stat goes on the first tab of the board "Stats" when there is one (`sheetId` is ignored then), else on the first tab. */
		place: z.enum(["insights"]).optional(),
		/** The stat block the browser already drew. Absent: the API adds the block to the tab. */
		blockId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
		sourceId: z.string().max(64),
		question: z.string().trim().min(3).max(1000),
		/** "Show as"; absent lets the result decide. */
		viz: InsightViz.optional(),
		...StatAgent,
	})
	.meta({ id: "CreateStatBody" });
/** A stat with the chat its agent works in. */
export const StatAsked = z.object({ card: InsightCard, chatId: z.string(), blockId: z.string() }).meta({ id: "StatAsked" });
/** `scope` (only with `place=insights`): `stats-board` when the workspace has a board named "Stats" and these are its stats, else `all`. */
export const StatList = z.object({ stats: z.array(InsightCard), scope: z.enum(["stats-board", "all"]).optional() }).meta({ id: "StatList" });
export const ApproveStatBody = z.object({ /** The query as the person edited it; absent approves the proposed one as written. */ sql: z.string().trim().min(1).max(20_000).optional() }).meta({ id: "ApproveStatBody" });
export const AskStatBody = z.object({ question: z.string().trim().min(3).max(1000), ...StatAgent }).meta({ id: "AskStatBody" });
export const FixStatBody = z.object({ ...StatAgent }).meta({ id: "FixStatBody" });
export const RunStatsBody = z.object({ /** The tab; null or absent: the first tab. */ sheetId: z.string().max(40).nullable().optional() }).meta({ id: "RunStatsBody" });

// ---------------------------------------------------------------------------
// Alert channels and the alert log
// ---------------------------------------------------------------------------

export const AlertChannelKind = z.enum(["email", "webhook", "slack", "discord"]).meta({ id: "AlertChannelKind" });
export type AlertChannelKind = z.infer<typeof AlertChannelKind>;

export const AlertChannel = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		kind: AlertChannelKind,
		name: z.string(),
		/** Host of the webhook, or the email address; a webhook's URL is sealed. */
		target: z.string().nullable(),
		enabled: z.boolean(),
		createdAt: z.string(),
	})
	.meta({ id: "AlertChannel" });
export type AlertChannel = z.infer<typeof AlertChannel>;
export const AlertChannelList = z.object({ channels: z.array(AlertChannel) }).meta({ id: "AlertChannelList" });

/** Slack and Discord get their own payload; anything else gets Yard's JSON. */
export function detectChannelKind(url: string): AlertChannelKind {
	try {
		const host = new URL(url).hostname.toLowerCase();
		if (host === "hooks.slack.com" || host.endsWith(".slack.com")) return "slack";
		if (host === "discord.com" || host.endsWith(".discord.com") || host === "discordapp.com" || host.endsWith(".discordapp.com")) return "discord";
	} catch {
		// not a URL: the route refuses it
	}
	return "webhook";
}

export const CreateAlertChannelBody = z
	.object({
		name: z.string().trim().min(1).max(100),
		kind: AlertChannelKind.optional(),
		/** For webhook, Slack and Discord, from a client older than the vault; the kind is detected from the URL when not given. */
		url: z.string().url().max(2000).optional(),
		/** The webhook URL sealed in the browser to the org vault (decision 22), with `kind` and its `host` beside it. */
		sealedUrl: SealedSecret.optional(),
		/** The webhook's host (what the channel shows); a runner refuses a sealed URL that points elsewhere. */
		host: z.string().trim().min(1).max(300).optional(),
		/** For email: one address that gets every alert (people with access get them in-app and by email anyway). */
		address: z.string().email().max(320).optional(),
	})
	.meta({ id: "CreateAlertChannelBody" });
export const PatchAlertChannelBody = z.object({ name: z.string().trim().min(1).max(100).optional(), enabled: z.boolean().optional() }).meta({ id: "PatchAlertChannelBody" });

export const MonitorAlertEvent = z
	.enum(["failing", "recovered", "late", "failed", "stuck", "slow", "runner_offline", "runner_online"])
	.meta({ id: "MonitorAlertEvent" });
export type MonitorAlertEvent = z.infer<typeof MonitorAlertEvent>;

export const MonitorAlert = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		monitorKind: z.enum(["flow", "cron", "runner"]),
		monitorId: z.string(),
		monitorName: z.string(),
		event: MonitorAlertEvent,
		message: z.string(),
		createdAt: z.string(),
	})
	.meta({ id: "MonitorAlert" });
export type MonitorAlert = z.infer<typeof MonitorAlert>;
export const MonitorAlertList = z.object({ alerts: z.array(MonitorAlert) }).meta({ id: "MonitorAlertList" });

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
