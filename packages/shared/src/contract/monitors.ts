/**
 * Monitors (docs/public/features/monitors.md): flows (multi-step HTTP
 * checks), environments, cron monitors, insights and their alerts. The step
 * and result shapes mirror `@yard/monitors` (the engine that runs them in the
 * workspace box); `monitors.test.ts` keeps the two assignable.
 */
import { z } from "zod";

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
// Environments
// ---------------------------------------------------------------------------

export const EnvVarName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "Letters, digits and _ only").max(128);

/** A variable as the API shows it: a secret's value is never returned, only whether it is set. */
export const MonitorEnvVar = z
	.object({ name: EnvVarName, secret: z.boolean(), value: z.string().nullable(), updatedAt: z.string() })
	.meta({ id: "MonitorEnvVar" });
export type MonitorEnvVar = z.infer<typeof MonitorEnvVar>;

export const MonitorEnvironment = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		name: z.string(),
		isDefault: z.boolean(),
		vars: z.array(MonitorEnvVar),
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

/** Sets one variable. A secret's value is sealed; `value: null` on a secret keeps the stored one. */
export const PutMonitorEnvVarBody = z
	.object({ value: z.string().max(10_000).nullable(), secret: z.boolean().default(false) })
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
		/** Only for editors; null for viewers. */
		webhookToken: z.string().nullable(),
		alerts: MonitorAlertSettings,
		health: MonitorHealth,
		nextRunAt: z.string().nullable(),
		lastRun: FlowRunSummary.nullable(),
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "Flow" });
export type Flow = z.infer<typeof Flow>;

export const FlowListItem = Flow.omit({ steps: true }).extend({
	stepCount: z.number().int(),
	/** Response times of the last runs, oldest first, for the sparkline. */
	recent: z.array(z.object({ status: FlowRunStatus, responseTimeMs: z.number().int().nullable(), at: z.string() })),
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
		/** Only for editors; null for viewers. The ping URL is `<api>/v1/ping/<pingToken>`. */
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
		nextExpectedAt: z.string().nullable(),
		recent: z.array(CronExecution),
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

export const InsightColumn = z.object({ name: z.string(), type: z.string(), nullable: z.boolean(), visible: z.boolean() }).meta({ id: "InsightColumn" });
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
		createdAt: z.string(),
	})
	.meta({ id: "InsightSource" });
export type InsightSource = z.infer<typeof InsightSource>;
export const InsightSourceList = z.object({ sources: z.array(InsightSource) }).meta({ id: "InsightSourceList" });

export const CreateInsightSourceBody = z
	.object({
		name: z.string().trim().min(1).max(100),
		url: z.string().regex(/^postgres(ql)?:\/\//i, "Use a postgres:// URL").max(2000),
		sslMode: InsightSslMode.default("require"),
		allowSelfSigned: z.boolean().default(false),
	})
	.meta({ id: "CreateInsightSourceBody" });
export const PatchInsightSourceBody = z
	.object({
		name: z.string().trim().min(1).max(100).optional(),
		url: z.string().regex(/^postgres(ql)?:\/\//i).max(2000).optional(),
		sslMode: InsightSslMode.optional(),
		allowSelfSigned: z.boolean().optional(),
		/** Which tables and columns the model may see. */
		tables: z.array(InsightTable).optional(),
	})
	.meta({ id: "PatchInsightSourceBody" });

export const InsightViz = z.enum(["stat", "table", "line", "bar"]).meta({ id: "InsightViz" });
export type InsightViz = z.infer<typeof InsightViz>;

/** Which columns a chart draws. */
export const InsightMapping = z
	.object({ x: z.string().optional(), y: z.array(z.string()).optional(), value: z.string().optional(), label: z.string().optional() })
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

export const InsightSnapshot = z
	.object({ id: z.string(), result: InsightResult.nullable(), error: z.string().nullable(), takenAt: z.string() })
	.meta({ id: "InsightSnapshot" });
export type InsightSnapshot = z.infer<typeof InsightSnapshot>;

export const InsightCard = z
	.object({
		id: z.string(),
		boardId: z.string(),
		question: z.string(),
		title: z.string(),
		sql: z.string(),
		viz: InsightViz,
		mapping: InsightMapping,
		position: z.number().int(),
		latest: InsightSnapshot.nullable(),
		/** The single value of the last snapshots, oldest first, for `stat` cards. */
		trend: z.array(z.number()),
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
		viz: InsightViz.optional(),
		mapping: InsightMapping.optional(),
		position: z.number().int().min(0).optional(),
	})
	.meta({ id: "PatchInsightCardBody" });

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

export const CreateAlertChannelBody = z
	.object({
		name: z.string().trim().min(1).max(100),
		kind: AlertChannelKind.optional(),
		/** For webhook, Slack and Discord; the kind is detected from the URL when not given. */
		url: z.string().url().max(2000).optional(),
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
