import { index, integer, jsonb, pgTable, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";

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
