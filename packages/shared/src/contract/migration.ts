import { z } from "zod";

/** Where a data migration job is in its run (plan D, DM1). */
export const DataMigrationState = z.enum(["pending", "running", "done", "failed", "rolled_back"]).meta({ id: "DataMigrationState" });
export type DataMigrationState = z.infer<typeof DataMigrationState>;

/** One run of a data migration job over one scope: the whole instance, an org, or a project. */
export const DataMigration = z
	.object({
		id: z.string(),
		/** The job, e.g. `project-key`, `dm-merge`, `secret-names`. */
		name: z.string(),
		scopeKind: z.enum(["global", "org", "project"]),
		scopeId: z.string().nullable(),
		state: DataMigrationState,
		attempt: z.number().int(),
		progress: z.object({ done: z.number().int(), total: z.number().int() }).nullable(),
		/** Why it failed, in words; never a value it read. */
		error: z.string().nullable(),
		startedAt: z.string().nullable(),
		finishedAt: z.string().nullable(),
	})
	.meta({ id: "DataMigration" });
export type DataMigration = z.infer<typeof DataMigration>;

export const DataMigrationList = z.object({ migrations: z.array(DataMigration) }).meta({ id: "DataMigrationList" });
export type DataMigrationList = z.infer<typeof DataMigrationList>;

/** A project's folder layout and its move to layout v2 (DM24). While `migrationState` is not `live` it is read-only. */
export const ProjectLayout = z
	.object({
		layoutVersion: z.number().int(),
		migrationState: z.enum(["live", "pausing", "paused", "moving", "failed"]),
		/** Items with a folder that has no bundle yet: what the next (incremental) move takes. */
		pendingItems: z.number().int(),
		/** Why the move cannot start now (the computer is offline or too old); null when it can. */
		blocker: z.string().nullable(),
	})
	.meta({ id: "ProjectLayout" });
export type ProjectLayout = z.infer<typeof ProjectLayout>;

export const ProjectLayoutMoveInput = z
	.object({
		/** Only rehearse: try the move on a copy of the folder's shape; the folder is not touched. */
		rehearse: z.boolean().default(false),
	})
	.meta({ id: "ProjectLayoutMoveInput" });
export type ProjectLayoutMoveInput = z.infer<typeof ProjectLayoutMoveInput>;
