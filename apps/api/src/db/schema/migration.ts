import { index, integer, jsonb, pgTable, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { org } from "./org.ts";

export type DataMigrationState = "pending" | "running" | "done" | "failed" | "rolled_back";
export type DataMigrationScope = "global" | "org" | "project";

/**
 * One data migration job for one scope (plan D, DM1): `lib/migrate/run.ts` claims the row, runs the job and writes
 * where it got to. A job that is `done` is never run again for that scope; one that failed resumes at `progress.done`.
 * `leaseUntil` is the claim of the API process running it: another process takes the row only once it has lapsed.
 */
export const dataMigration = pgTable(
	"data_migration",
	{
		id: id("dmg"),
		/** The job's name in `lib/migrate/registry.ts`, e.g. `project-key`, `item-merge`, `layout-v2`. */
		name: text("name").notNull(),
		scopeKind: text("scope_kind", { enum: ["global", "org", "project"] }).notNull(),
		/** The org or project id; null for a global job. */
		scopeId: text("scope_id"),
		state: text("state", { enum: ["pending", "running", "done", "failed", "rolled_back"] }).notNull().default("pending"),
		attempt: integer("attempt").notNull().default(0),
		/** Where the job got to: rows (or units) done of the total, saved as it goes so a rerun resumes. */
		progress: jsonb("progress").$type<{ done: number; total: number }>(),
		/** The last error, short and without values. */
		error: text("error"),
		/** Which API process holds the row while it runs, and until when. */
		leaseOwner: text("lease_owner"),
		leaseUntil: ts("lease_until"),
		startedAt: ts("started_at"),
		finishedAt: ts("finished_at"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [unique("data_migration_name_scope").on(t.name, t.scopeKind, t.scopeId).nullsNotDistinct(), index("data_migration_state_idx").on(t.state)],
);

/**
 * A legacy or dead row set aside by the `legacy-archive` job (plan D, DM43): a copy of the row as it was and where its
 * export was written (`.yard/archive/legacy/<file>.json` in the project's home). The row itself stays where it is;
 * this is its mark. Nothing here is deleted before DM44, and no foreign key ties it to the row, so the copy outlives it.
 */
export const legacyArchive = pgTable(
	"legacy_archive",
	{
		id: id("lga"),
		orgId: text("org_id"),
		projectId: text("project_id"),
		/** `goal`, `cycle_goal`, `canvas_sheet`, `review_digest`, `review_read`, or a DM3 scan shape (`container.plan`). */
		tableName: text("table_name").notNull(),
		/** The row's id (for `review_read`, its key columns joined by `:`). */
		rowId: text("row_id").notNull(),
		reason: text("reason", { enum: ["dead", "leftover", "unreadable"] }).notNull(),
		/** The file in the project's home its export went to; null while the home was not reachable. */
		exportPath: text("export_path"),
		data: jsonb("data").notNull(),
		archivedAt: createdAt(),
	},
	(t) => [unique("legacy_archive_row").on(t.tableName, t.rowId), index("legacy_archive_project_idx").on(t.projectId)],
);

/**
 * The model change's rollout for one org (plan D, DM44): staged per org. `on` moves the org's project folders to
 * layout v2 even while the instance only rehearses (`LAYOUT_V2_MOVE=rehearse`); `off` keeps them on layout 1 (only
 * rehearsed) even when the instance moves everyone (`on`). No row: the instance's setting applies. A rollback sets
 * `off`. `liveAt` is the first time it was turned on and is kept through later changes.
 */
export const orgMigration = pgTable("org_migration", {
	orgId: text("org_id")
		.primaryKey()
		.references(() => org.id, { onDelete: "cascade" }),
	state: text("state", { enum: ["on", "off"] }).notNull(),
	liveAt: ts("live_at"),
	/** Who changed it last (a user id); null: Yard itself. */
	updatedBy: text("updated_by"),
	updatedAt: updatedAt(),
});

/**
 * The soak record of the rollout (DM44): every org turned on or off, every project that went live on layout v2, every
 * rollback (an admin's, or a move that rolled itself back) and every cleanup step applied. The cleanup gate counts the
 * days since the last rollback from here. No foreign keys, so the record outlives what it names; never deleted.
 */
export const migrationEvent = pgTable(
	"migration_event",
	{
		id: id("mge"),
		orgId: text("org_id"),
		projectId: text("project_id"),
		kind: text("kind", { enum: ["enabled", "disabled", "project_live", "rollback", "move_rolled_back", "cleanup"] }).notNull(),
		/** The user who did it; null: Yard itself. */
		actor: text("actor"),
		/** A reason, the cleanup step's id, or what a rollback did; short and without values. */
		detail: text("detail"),
		at: createdAt(),
	},
	(t) => [index("migration_event_kind_at_idx").on(t.kind, t.at), index("migration_event_org_idx").on(t.orgId)],
);
