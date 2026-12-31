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

/** An org's place in the staged rollout (DM44): `default` follows the instance's `LAYOUT_V2_MOVE`. */
export const OrgMigrationFlagState = z.enum(["default", "on", "off"]).meta({ id: "OrgMigrationFlagState" });
export type OrgMigrationFlagState = z.infer<typeof OrgMigrationFlagState>;

export const OrgMigrationFlag = z
	.object({
		orgId: z.string(),
		state: OrgMigrationFlagState,
		/** What the background pass does with its projects now: nothing, rehearse on a copy, or move. */
		mode: z.enum(["off", "rehearse", "on"]),
		/** The first time it was turned on; null: never. */
		liveAt: z.string().nullable(),
	})
	.meta({ id: "OrgMigrationFlag" });
export type OrgMigrationFlag = z.infer<typeof OrgMigrationFlag>;

export const OrgMigrationFlagInput = z.object({ state: z.enum(["on", "off"]), reason: z.string().max(300).optional() }).meta({ id: "OrgMigrationFlagInput" });
export type OrgMigrationFlagInput = z.infer<typeof OrgMigrationFlagInput>;

/** One project in a dry run: what its move would do and what stands in its way. */
export const MigrationDryRunProject = z
	.object({
		id: z.string(),
		key: z.string().nullable(),
		name: z.string(),
		layoutVersion: z.number().int(),
		migrationState: z.string(),
		archived: z.boolean(),
		/** Its folder would be moved (layout 1) or brought up to date (items without a bundle). */
		wouldMove: z.boolean(),
		pendingItems: z.number().int(),
		/** Tasks and containers that have no item yet. */
		unmergedItems: z.number().int(),
		blocker: z.string().nullable(),
	})
	.meta({ id: "MigrationDryRunProject" });

/** One org in a dry run (DM44): read only, nothing is changed. */
export const MigrationDryRunOrg = z
	.object({
		orgId: z.string(),
		slug: z.string(),
		flag: OrgMigrationFlag,
		/** Data migration jobs that would still run for the org or its projects, with the number of scopes each. */
		pendingJobs: z.array(z.object({ name: z.string(), scopes: z.number().int() })),
		failedJobs: z.array(z.object({ name: z.string(), scopeId: z.string().nullable(), error: z.string().nullable() })),
		projects: z.array(MigrationDryRunProject),
		/** Everything that would stop the org going live, in words. Empty: it can be turned on. */
		blockers: z.array(z.string()),
	})
	.meta({ id: "MigrationDryRunOrg" });
export type MigrationDryRunOrg = z.infer<typeof MigrationDryRunOrg>;

export const MigrationDryRun = z
	.object({
		instanceMode: z.enum(["off", "rehearse", "on"]),
		/** Global jobs that would still run. */
		pendingGlobalJobs: z.array(z.string()),
		orgs: z.array(MigrationDryRunOrg),
	})
	.meta({ id: "MigrationDryRun" });
export type MigrationDryRun = z.infer<typeof MigrationDryRun>;

export const OrgRollbackInput = z.object({ reason: z.string().min(1).max(300) }).meta({ id: "OrgRollbackInput" });
export type OrgRollbackInput = z.infer<typeof OrgRollbackInput>;

/** An org's rollback (DM44): the flag off, and each project's folder back on layout 1 where its computer is online. */
export const OrgRollbackResult = z
	.object({
		flag: OrgMigrationFlag,
		projects: z.array(
			z.object({
				id: z.string(),
				outcome: z.enum(["rolled_back", "already_v1", "offline", "failed"]),
				/** What to do by hand (offline: `yard runner layout rollback <id>` on its machine), or the error. */
				detail: z.string().nullable(),
			}),
		),
	})
	.meta({ id: "OrgRollbackResult" });
export type OrgRollbackResult = z.infer<typeof OrgRollbackResult>;

export const MigrationEvent = z
	.object({
		id: z.string(),
		orgId: z.string().nullable(),
		projectId: z.string().nullable(),
		kind: z.enum(["enabled", "disabled", "project_live", "rollback", "move_rolled_back", "cleanup"]),
		actor: z.string().nullable(),
		detail: z.string().nullable(),
		at: z.string(),
	})
	.meta({ id: "MigrationEvent" });
export type MigrationEvent = z.infer<typeof MigrationEvent>;

/** One condition of the cleanup gate. */
export const SoakCheck = z.object({ id: z.string(), ok: z.boolean(), detail: z.string() }).meta({ id: "SoakCheck" });
export type SoakCheck = z.infer<typeof SoakCheck>;

/** One prepared cleanup step (DM44). It runs only when the gate is open, an admin confirms it, and its code is ready. */
export const CleanupStep = z
	.object({
		id: z.string(),
		title: z.string(),
		/** sql: a file in `apps/api/drizzle/cleanup/` run by the gated job; code: a release removes it; runner: on each machine. */
		kind: z.enum(["sql", "code", "runner"]),
		file: z.string().nullable(),
		/** How it is done, for code and runner steps. */
		how: z.string(),
		applied: z.boolean(),
		appliedAt: z.string().nullable(),
		/** Why it would be refused now; empty when it may run. */
		refusals: z.array(z.string()),
	})
	.meta({ id: "CleanupStep" });
export type CleanupStep = z.infer<typeof CleanupStep>;

/** The soak (DM44): days since the last rollback and whether the cleanup may start. */
export const MigrationSoak = z
	.object({
		soakDays: z.number().int(),
		/** When the soak clock started: the later of the last org or project going live and the last rollback. */
		since: z.string().nullable(),
		daysSinceLastRollback: z.number().int().nullable(),
		lastRollbackAt: z.string().nullable(),
		rollbacks: z.number().int(),
		cleanupAllowed: z.boolean(),
		checks: z.array(SoakCheck),
		steps: z.array(CleanupStep),
		events: z.array(MigrationEvent),
	})
	.meta({ id: "MigrationSoak" });
export type MigrationSoak = z.infer<typeof MigrationSoak>;

export const CleanupRunInput = z.object({ confirm: z.string() }).meta({ id: "CleanupRunInput" });
export type CleanupRunInput = z.infer<typeof CleanupRunInput>;

/**
 * The check before (or during) the upgrade (`cli.ts check`, `GET /v1/admin/migrations/check`): for every table of the
 * old install, how many rows it holds and where they go; what the upgrade cannot place where the new model reads
 * it (each one is kept, in `legacy_archive`, never dropped); and the dry run. Read only.
 */
export const MigrationCheckTable = z
	.object({
		table: z.string(),
		how: z.enum(["kept", "renamed", "copied", "archived", "derived", "ephemeral"]),
		to: z.string(),
		job: z.string().nullable(),
		rows: z.number().int(),
		/** The job that carries it still has scopes to do. */
		pending: z.boolean(),
	})
	.meta({ id: "MigrationCheckTable" });

export const MigrationCheckUnplaced = z
	.object({
		/** `<table>.<column>` for a value no reader takes; `<table>` for a row whose parent is gone. */
		what: z.string(),
		rowId: z.string(),
		projectId: z.string().nullable(),
		reason: z.string(),
		/** Already copied to `legacy_archive`. */
		kept: z.boolean(),
	})
	.meta({ id: "MigrationCheckUnplaced" });

export const MigrationCheck = z
	.object({
		tables: z.array(MigrationCheckTable),
		/** Rows of old tables that would move (copied, renamed or archived tables). */
		rowsToMove: z.number().int(),
		unplaced: z.array(MigrationCheckUnplaced),
		dryRun: MigrationDryRun,
	})
	.meta({ id: "MigrationCheck" });
export type MigrationCheck = z.infer<typeof MigrationCheck>;
