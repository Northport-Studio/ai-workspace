/**
 * The data migration jobs of the model change (plan D), in the order they run. A job changes rows, never the schema
 * (drizzle migrations do that), and must be idempotent: a run that is cut off is resumed from `progress.done`, and
 * running a finished job again writes nothing.
 */
import type { DataMigrationScope } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { dmMergeJob } from "./jobs/dm-merge.ts";
import { modsRekeyJob } from "./jobs/mods-rekey.ts";
import { projectKeyJob } from "./jobs/project-key.ts";
import { agentsNamedJob } from "./jobs/agents-named.ts";
import { secretNamesJob } from "./jobs/secret-names.ts";
import { itemMergeJob } from "./jobs/item-merge.ts";
import { normalizeScanJob } from "./jobs/normalize-scan.ts";
import { objectBackfillJob } from "./jobs/object-backfill.ts";
import { flowsToAutomationsJob } from "./jobs/flows-to-automations.ts";
import { prototypesToYprotoJob } from "./jobs/prototypes-to-yproto.ts";
import { hostingToAppsJob } from "./jobs/hosting-to-apps.ts";
import { commentObjectsJob } from "./jobs/comment-objects.ts";
import { W_JOBS } from "./jobs/w-work.ts";
import { O_JOBS } from "./jobs/o-settings.ts";
import { docContinuityJob } from "./jobs/doc-continuity.ts";
import { legacyArchiveJob } from "./jobs/legacy-archive.ts";
import { orgPlanJob } from "./jobs/o-org-plan.ts";
import { oFoldModsJob } from "./jobs/o-fold-mods.ts";

export type MigrationDeps = Pick<AppDeps, "db">;

export interface JobContext {
	deps: MigrationDeps;
	/** The org or project it runs for; null for a global job. */
	scopeId: string | null;
	/** How much was done before (a resumed run): skip that much. */
	done: number;
	/** Record how far it got; also renews its lease. */
	progress(done: number, total: number): Promise<void>;
}

export interface MigrationJob {
	name: string;
	scope: DataMigrationScope;
	/** The scopes it still has to run for: org or project ids, or `[null]` for a global job. */
	scopes(deps: MigrationDeps): Promise<(string | null)[]>;
	run(ctx: JobContext): Promise<void>;
}

// The DM3 scan gates the item backfill (DM11), whose items `mods-rekey` (DM42) and `object-backfill` (DM14) read.
// Plan W's jobs (W47) after D's: items derive, relations, the item queue, the inbox, then the runs backfill.
export const JOBS: readonly MigrationJob[] = [projectKeyJob, dmMergeJob, secretNamesJob, agentsNamedJob, normalizeScanJob, itemMergeJob, modsRekeyJob, objectBackfillJob, flowsToAutomationsJob, prototypesToYprotoJob, hostingToAppsJob, commentObjectsJob, ...W_JOBS, docContinuityJob, orgPlanJob, ...O_JOBS, oFoldModsJob, legacyArchiveJob];

export const jobByName = (name: string): MigrationJob | undefined => JOBS.find((j) => j.name === name);
