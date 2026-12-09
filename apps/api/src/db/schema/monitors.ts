import type { FlowStep, InsightMapping, InsightProposal, InsightResult, MonitorAlertSettings, StepResult } from "@yard/shared/contract";
import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { container } from "./agent.ts";
import { user } from "./auth.ts";
import { repo } from "./github.ts";
import { org } from "./org.ts";
import { runner } from "./runner.ts";
import { canvasSheet, workspace } from "./workspace.ts";

/**
 * Monitors (docs/monitors.md): flows, environments, cron monitors, insights
 * and their alerts. All belong to a workspace and run on its runner.
 */

/**
 * What makes a flow, a cron monitor or an environment a draft, and where a draft sits. A row is live from `liveAt`
 * on: the column defaults to now, so a monitor made by hand (or by any code that does not say otherwise) runs at
 * once, and only a row written with `liveAt: null` is a draft. A draft never runs on a schedule, never alerts and
 * has no ping or webhook URL.
 */
const draftColumns = () => ({
	liveAt: ts("live_at").defaultNow(),
	/** The project whose agent made it, until it is merged into the workspace. Deleting the project deletes what it never merged. */
	containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
	/** The document its block was put in (the workspace's own, or a canvas: `ws:<id>` or `sheet:<ws>:<id>`); null when it is in none. Kept when it is turned on. */
	docId: text("doc_id"),
});

/** A named set of variables flows resolve `{{env.X}}` from (`production`, `staging`). */
export const monitorEnvironment = pgTable(
	"monitor_environment",
	{
		id: id("menv"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		/** Flows without an environment of their own use the workspace's default one. */
		isDefault: boolean("is_default").notNull().default(false),
		...draftColumns(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("monitor_environment_name_uniq").on(t.workspaceId, t.name), index("monitor_environment_workspace_idx").on(t.workspaceId)],
);

/** One variable. A secret's value is sealed in `secret` (`monitor-env:<id>`, org scope) and `value` is null. */
export const monitorEnvVar = pgTable(
	"monitor_env_var",
	{
		id: id("mvar"),
		environmentId: text("environment_id")
			.notNull()
			.references(() => monitorEnvironment.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		value: text("value"),
		secret: boolean("secret").notNull().default(false),
		/** Named, but nobody gave it a value yet (a draft's secret is always made this way: an agent never writes one). */
		empty: boolean("empty").notNull().default(false),
		updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("monitor_env_var_name_uniq").on(t.environmentId, t.name)],
);

/** Where a monitor's alert state stands; kept on the monitor row so the evaluator needs one read. */
export type AlertState = {
	/** Consecutive failed (not inconclusive) runs, or missed/failed cron events. */
	failStreak: number;
	/** Set once the threshold was crossed and an alert went out; cleared by the recovery alert. */
	alerting: boolean;
	lastAlertAt: string | null;
	/** Flows: when the first run of the current fail streak started. Absent on rows written before it was kept. */
	failingSince?: string | null;
};
export const EMPTY_ALERT_STATE: AlertState = { failStreak: 0, alerting: false, lastAlertAt: null };

export const flow = pgTable(
	"flow",
	{
		id: id("flw"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		steps: jsonb("steps").$type<FlowStep[]>().notNull().default([]),
		/** `30s`, `5m`, `1h` or 5-field cron; null: only on demand. */
		schedule: text("schedule"),
		timezone: text("timezone").notNull().default("UTC"),
		active: boolean("active").notNull().default(false),
		environmentId: text("environment_id").references(() => monitorEnvironment.id, { onDelete: "set null" }),
		/** `POST /v1/hooks/flows/<token>` runs the flow. */
		webhookToken: text("webhook_token").notNull().unique(),
		/** When the scheduler runs it next; null while inactive or unscheduled. */
		nextRunAt: ts("next_run_at"),
		alerts: jsonb("alerts").$type<MonitorAlertSettings>().notNull(),
		alertState: jsonb("alert_state").$type<AlertState>().notNull(),
		...draftColumns(),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [index("flow_workspace_idx").on(t.workspaceId), index("flow_due_idx").on(t.active, t.nextRunAt)],
);

export const flowRun = pgTable(
	"flow_run",
	{
		id: id("frn"),
		flowId: text("flow_id")
			.notNull()
			.references(() => flow.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		status: text("status", { enum: ["running", "passed", "failed", "timeout", "error", "inconclusive"] }).notNull(),
		triggeredBy: text("triggered_by", { enum: ["schedule", "manual", "webhook", "agent"] }).notNull(),
		/** Who asked for a manual or agent run. */
		triggeredByUser: text("triggered_by_user").references(() => user.id, { onDelete: "set null" }),
		environmentId: text("environment_id").references(() => monitorEnvironment.id, { onDelete: "set null" }),
		runnerId: text("runner_id").references(() => runner.id, { onDelete: "set null" }),
		/** `runner_offline`, `runner_outdated`, `runner_error`: why a run has no verdict about the target. */
		reason: text("reason"),
		/** The schedule slot this run is for: two API processes never start the same slot twice. */
		slot: ts("slot"),
		durationMs: integer("duration_ms"),
		responseTimeMs: integer("response_time_ms"),
		failedStep: integer("failed_step"),
		stepCount: integer("step_count").notNull().default(0),
		startedAt: ts("started_at").notNull().defaultNow(),
		finishedAt: ts("finished_at"),
	},
	(t) => [index("flow_run_flow_idx").on(t.flowId, t.startedAt), index("flow_run_workspace_idx").on(t.workspaceId, t.startedAt), uniqueIndex("flow_run_slot_uniq").on(t.flowId, t.slot)],
);

/** A step's result: body capped at 50 KB, censored for sensitive steps, secrets masked by the engine. */
export const flowStepResult = pgTable(
	"flow_step_result",
	{
		runId: text("run_id")
			.notNull()
			.references(() => flowRun.id, { onDelete: "cascade" }),
		index: integer("index").notNull(),
		result: jsonb("result").$type<StepResult>().notNull(),
	},
	(t) => [uniqueIndex("flow_step_result_uniq").on(t.runId, t.index)],
);

export const cronMonitor = pgTable(
	"cron_monitor",
	{
		id: id("cmon"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		/** Unguessable: `/v1/ping/<token>` is public. */
		pingToken: text("ping_token").notNull().unique(),
		schedule: text("schedule").notNull(),
		timezone: text("timezone").notNull().default("UTC"),
		graceSeconds: integer("grace_seconds").notNull().default(300),
		maxRuntimeSeconds: integer("max_runtime_seconds"),
		active: boolean("active").notNull().default(true),
		status: text("status", { enum: ["new", "healthy", "late", "stuck", "failed", "paused"] }).notNull().default("new"),
		lastPingAt: ts("last_ping_at"),
		/** When the next ping is due (schedule after the last success, or after creation). */
		nextExpectedAt: ts("next_expected_at"),
		alerts: jsonb("alerts").$type<MonitorAlertSettings>().notNull(),
		alertState: jsonb("alert_state").$type<AlertState>().notNull(),
		...draftColumns(),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [index("cron_monitor_workspace_idx").on(t.workspaceId), index("cron_monitor_due_idx").on(t.active, t.nextExpectedAt)],
);

export const cronPing = pgTable(
	"cron_ping",
	{
		id: id("cpg"),
		monitorId: text("monitor_id")
			.notNull()
			.references(() => cronMonitor.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: ["start", "success", "fail"] }).notNull(),
		durationMs: integer("duration_ms"),
		payload: text("payload"),
		sourceIp: text("source_ip"),
		executionId: text("execution_id"),
		receivedAt: ts("received_at").notNull().defaultNow(),
	},
	(t) => [index("cron_ping_monitor_idx").on(t.monitorId, t.receivedAt)],
);

/** A start paired with its terminal ping (`pairing.ts`), or a terminal ping alone. */
export const cronExecution = pgTable(
	"cron_execution",
	{
		id: id("cex"),
		monitorId: text("monitor_id")
			.notNull()
			.references(() => cronMonitor.id, { onDelete: "cascade" }),
		status: text("status", { enum: ["running", "succeeded", "failed", "stuck"] }).notNull(),
		startedAt: ts("started_at"),
		finishedAt: ts("finished_at"),
		durationMs: integer("duration_ms"),
		slow: boolean("slow").notNull().default(false),
		createdAt: createdAt(),
	},
	(t) => [index("cron_execution_monitor_idx").on(t.monitorId, t.createdAt)],
);

/**
 * A repository file a monitor was written from ("Linked files"). `linkedBlob` is the file's blob id on the
 * workspace's copy when the monitor was written or last confirmed; `currentBlob` is what the last check found. They
 * differ when the file changed, and `gone` says it was deleted or moved. A change is only ever a notice: it never
 * touches the monitor's status, its schedule or its alerts. No foreign key to the monitor (three tables): the rows
 * are removed with it in code.
 */
export const monitorSource = pgTable(
	"monitor_source",
	{
		id: id("msrc"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		monitorKind: text("monitor_kind", { enum: ["flow", "cron", "environment"] }).notNull(),
		monitorId: text("monitor_id").notNull(),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		/** From the repository's root. */
		path: text("path").notNull(),
		/** Null until the file was first seen on the workspace's copy (a file a project has not merged yet). */
		linkedBlob: text("linked_blob"),
		currentBlob: text("current_blob"),
		/** The file was there when it was linked and is not any more. */
		gone: boolean("gone").notNull().default(false),
		/** The last commit that touched the file, when it differs from the linked one. */
		commitSha: text("commit_sha"),
		commitAuthor: text("commit_author"),
		commitAt: ts("commit_at"),
		/** When the runner was last asked; null: never (it was offline or too old when the file was linked). */
		checkedAt: ts("checked_at"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex("monitor_source_uniq").on(t.monitorKind, t.monitorId, t.repoId, t.path), index("monitor_source_workspace_idx").on(t.workspaceId), index("monitor_source_repo_idx").on(t.workspaceId, t.repoId)],
);

/**
 * A source's table as it is stored. Rows from before field access have `visible` only, per table and per column; a
 * column's `access` is there once it was decided (at introspection, or by a person). Read through `normalizeTables`.
 */
export interface StoredInsightTable {
	schema: string;
	name: string;
	visible?: boolean;
	columns: { name: string; type: string; nullable: boolean; visible?: boolean; access?: "ai" | "people"; detected?: "personal" | null }[];
}

/** A Postgres database insights ask questions of. The URL is sealed in `secret` (`insight-source:<id>`). */
export const insightSource = pgTable(
	"insight_source",
	{
		id: id("isrc"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		/** Host, port and database, for display; never credentials. */
		display: text("display").notNull(),
		sslMode: text("ssl_mode", { enum: ["disable", "require", "verify-full"] }).notNull().default("require"),
		allowSelfSigned: boolean("allow_self_signed").notNull().default(false),
		/** The tables and columns introspected, each with who gets its values (`access`). Rows from before field access have only `visible`: read them through `normalizeTables`. */
		tableStructure: jsonb("table_structure").$type<StoredInsightTable[]>().notNull().default([]),
		introspectedAt: ts("introspected_at"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("insight_source_workspace_idx").on(t.workspaceId)],
);

export const insightBoard = pgTable(
	"insight_board",
	{
		id: id("ibrd"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		sourceId: text("source_id")
			.notNull()
			.references(() => insightSource.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		/**
		 * The hidden holder of a tab's stats on this source: its cards are the tab's `stat` blocks. `sheetId` is the tab
		 * (null: the workspace's own document). An insight board from before stats is not a holder (it is no longer
		 * moved to a canvas of its own: extra canvases were removed).
		 */
		holder: boolean("holder").notNull().default(false),
		sheetId: text("sheet_id").references(() => canvasSheet.id, { onDelete: "cascade" }),
		/** Null: refreshed only on demand. A holder's cards have their own interval instead. */
		refreshMinutes: integer("refresh_minutes"),
		lastRefreshedAt: ts("last_refreshed_at"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("insight_board_workspace_idx").on(t.workspaceId)],
);

export const insightCard = pgTable(
	"insight_card",
	{
		id: id("icrd"),
		boardId: text("board_id")
			.notNull()
			.references(() => insightBoard.id, { onDelete: "cascade" }),
		question: text("question").notNull(),
		title: text("title").notNull(),
		/** The approved query: the only one that ever runs. Empty while `status` is `proposed`. */
		sql: text("sql").notNull(),
		viz: text("viz", { enum: ["stat", "table", "line", "bar"] }).notNull(),
		mapping: jsonb("mapping").$type<InsightMapping>().notNull().default({}),
		/** `proposed`: no query of this card was approved by a person yet, so nothing runs. Cards from before approval ran already: approved. */
		status: text("status", { enum: ["proposed", "approved"] }).notNull().default("approved"),
		/** A query an agent wrote from a question, waiting for a person to approve it. The approved query and its last result stay served meanwhile. */
		proposal: jsonb("proposal").$type<InsightProposal>(),
		/** The question the block's agent was last asked, until its query arrives as `proposal`. */
		askedQuestion: text("asked_question"),
		/** The stat block that shows this card, in its holder's document. */
		blockId: text("block_id"),
		/** Why the last run failed; null after a run that worked. */
		error: text("error"),
		/** Minutes between runs by itself (60: every hour, 1440: every day). Null: only when a person runs it. */
		refreshMinutes: integer("refresh_minutes"),
		lastRunAt: ts("last_run_at"),
		position: integer("position").notNull().default(0),
		/** Field access, this stat's own choice per result column (name to `ai` or `people`); a column without one follows its source column. */
		columnAccess: jsonb("column_access").$type<Record<string, "ai" | "people">>().notNull().default({}),
		/** Which agent and model wrote the SQL. */
		agent: text("agent"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("insight_card_board_idx").on(t.boardId)],
);

/** One refresh of one card; the last 50 per card are kept. */
export const insightSnapshot = pgTable(
	"insight_snapshot",
	{
		id: id("isnp"),
		cardId: text("card_id")
			.notNull()
			.references(() => insightCard.id, { onDelete: "cascade" }),
		result: jsonb("result").$type<InsightResult>(),
		error: text("error"),
		takenAt: createdAt(),
	},
	(t) => [index("insight_snapshot_card_idx").on(t.cardId, t.takenAt)],
);

/** Where a workspace's monitor alerts go besides in-app notifications. A webhook URL is sealed in `secret` (`alert-channel:<id>`). */
export const monitorAlertChannel = pgTable(
	"monitor_alert_channel",
	{
		id: id("mach"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: ["email", "webhook", "slack", "discord"] }).notNull(),
		name: text("name").notNull(),
		/** The webhook's host, for display. */
		target: text("target"),
		enabled: boolean("enabled").notNull().default(true),
		createdAt: createdAt(),
	},
	(t) => [index("monitor_alert_channel_workspace_idx").on(t.workspaceId)],
);

/** The alert log: every alert sent, for the Alerts section and cooldowns. */
export const monitorAlert = pgTable(
	"monitor_alert",
	{
		id: id("malr"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		monitorKind: text("monitor_kind", { enum: ["flow", "cron", "runner"] }).notNull(),
		monitorId: text("monitor_id").notNull(),
		monitorName: text("monitor_name").notNull(),
		event: text("event", { enum: ["failing", "recovered", "late", "failed", "stuck", "slow", "runner_offline", "runner_online"] }).notNull(),
		message: text("message").notNull(),
		createdAt: createdAt(),
	},
	(t) => [index("monitor_alert_workspace_idx").on(t.workspaceId, t.createdAt), index("monitor_alert_monitor_idx").on(t.monitorId, t.createdAt)],
);

/** Per-workspace monitor settings; a workspace without a row has the defaults. */
export const monitorSettings = pgTable("monitor_settings", {
	workspaceId: text("workspace_id")
		.primaryKey()
		.references(() => workspace.id, { onDelete: "cascade" }),
	runRetentionDays: integer("run_retention_days").notNull().default(30),
	/** A runner-offline alert went out for this outage; cleared when the runner is back. */
	runnerOfflineSince: ts("runner_offline_since"),
	runnerOfflineAlerted: boolean("runner_offline_alerted").notNull().default(false),
});
