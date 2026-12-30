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
export const JOBS: readonly MigrationJob[] = [projectKeyJob, dmMergeJob, secretNamesJob, agentsNamedJob, normalizeScanJob, itemMergeJob, modsRekeyJob, objectBackfillJob, flowsToAutomationsJob];

export const jobByName = (name: string): MigrationJob | undefined => JOBS.find((j) => j.name === name);
