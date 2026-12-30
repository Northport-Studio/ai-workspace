/**
 * The data migrations of the model change (plan D, DM1), run in the background after boot like `VaultMigration`:
 * soon after start, then every 10 minutes, on one API instance at a time (`Cluster.leader`). Each job runs for each
 * of its scopes through `runJob`, which claims the job's `data_migration` row, so a job is never run twice at once
 * and never again once done. Logged by job and scope only.
 */
import type { AppDeps } from "../../deps.ts";
import { JOBS, type MigrationJob } from "./registry.ts";
import { type RunOutcome, runJob } from "./run.ts";

export { JOBS, jobByName } from "./registry.ts";
export { resetFailed, runJob } from "./run.ts";

export interface PassReport {
	done: number;
	failed: number;
	skipped: number;
}

export class DataMigrations {
	private running: Promise<PassReport> | null = null;
	private timer: (() => void) | null = null;

	constructor(
		private readonly deps: Pick<AppDeps, "db" | "cluster" | "scheduler">,
		private readonly jobs: readonly MigrationJob[] = JOBS,
	) {}

	start(): void {
		if (this.timer) return;
		this.timer = this.deps.scheduler.every("data-migrate", 10 * 60_000, () => this.run(), { firstMs: 20_000, leader: false }); // run() takes the lock itself
	}

	stop(): void {
		this.timer?.();
		this.timer = null;
	}

	/** One pass over every job and scope, under the cluster lock; a pass under way is joined, not doubled. */
	run(): Promise<PassReport> {
		this.running ??= (async () => {
			const report: PassReport = { done: 0, failed: 0, skipped: 0 };
			await this.deps.cluster.leader("data-migrate", async () => void Object.assign(report, await this.pass()));
			return report;
		})().finally(() => {
			this.running = null;
		});
		return this.running;
	}

	/** Every job in order; a job's failure in one scope does not stop the others. */
	async pass(): Promise<PassReport> {
		const report: PassReport = { done: 0, failed: 0, skipped: 0 };
		for (const job of this.jobs) {
			for (const scopeId of await job.scopes(this.deps)) {
				const outcome: RunOutcome = await runJob(this.deps, job, scopeId, this.deps.cluster.instanceId);
				report[outcome]++;
			}
		}
		return report;
	}
}
