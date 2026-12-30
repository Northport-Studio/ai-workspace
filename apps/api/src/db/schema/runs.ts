import { date, index, integer, jsonb, pgTable, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { agentAccount } from "./agent.ts";
import { user } from "./auth.ts";
import { item } from "./item.ts";
import { machine } from "./machine.ts";
import { org } from "./org.ts";
import { project } from "./project.ts";

export const RUN_KINDS = ["agent", "test", "deploy", "automation", "check", "remote", "merge"] as const;
export const RUN_STATUSES = ["queued", "running", "succeeded", "failed", "warning", "cancelled", "moved"] as const;
export const RUN_LOCATIONS = ["local", "remote", "web"] as const;

/** Why a run failed and what would fix it (W40): `{v:1, cause, text, fixes}`. */
export type RunDiagnosisRow = { v: 1; cause: string; text: string; fixes: { kind: "wake" | "retry_on" | "retry"; machineId?: string | null }[] };

/**
 * One index row per run of any kind (sub-plan W 3.2, W40): agent turns, tests, deploys, automations, checks, remote
 * runs and merges. The Runs app reads only this; each row points back at its own table by `(source_table, source_id)`.
 */
export const run = pgTable(
	"run",
	{
		id: id("run"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		projectId: text("project_id").references(() => project.id, { onDelete: "cascade" }),
		/** "Run #1201": per org. */
		number: integer("number").notNull(),
		kind: text("kind", { enum: RUN_KINDS }).notNull(),
		/** The row it indexes: `chat_turn` (`<chat>:<turn>`), `action_run`, `flow_run`, `test_run`, `remote_run`, … */
		sourceTable: text("source_table").notNull(),
		sourceId: text("source_id").notNull(),
		itemId: text("item_id").references(() => item.id, { onDelete: "set null" }),
		title: text("title").notNull().default(""),
		status: text("status", { enum: RUN_STATUSES }).notNull().default("queued"),
		agentAccountId: text("agent_account_id").references(() => agentAccount.id, { onDelete: "set null" }),
		startedBy: text("started_by").references(() => user.id, { onDelete: "set null" }),
		/** Where it ran last. */
		machineId: text("machine_id").references(() => machine.id, { onDelete: "set null" }),
		location: text("location", { enum: RUN_LOCATIONS }),
		queuedAt: ts("queued_at"),
		startedAt: ts("started_at"),
		endedAt: ts("ended_at"),
		durationMs: integer("duration_ms"),
		testsPassed: integer("tests_passed"),
		testsFailed: integer("tests_failed"),
		costCents: integer("cost_cents"),
		tokensIn: integer("tokens_in"),
		tokensOut: integer("tokens_out"),
		diagnosis: jsonb("diagnosis").$type<RunDiagnosisRow>(),
		/** Set on rows the `w-runs-backfill` job wrote: the source it read. */
		migratedFrom: text("migrated_from"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [
		unique("run_org_number").on(t.orgId, t.number),
		unique("run_source").on(t.sourceTable, t.sourceId),
		index("run_org_started_idx").on(t.orgId, t.startedAt),
		index("run_project_started_idx").on(t.projectId, t.startedAt),
		index("run_item_idx").on(t.itemId),
	],
);

/** A note on a day of the runs chart (W40). */
export const runAnnotation = pgTable(
	"run_annotation",
	{
		id: id("ran"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		projectId: text("project_id").references(() => project.id, { onDelete: "cascade" }),
		onDate: date("on_date").notNull(),
		text: text("text").notNull(),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("run_annotation_org_date_idx").on(t.orgId, t.onDate)],
);
