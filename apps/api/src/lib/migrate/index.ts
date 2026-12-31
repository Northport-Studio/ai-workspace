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

/** How soon a kicked pass runs (a pass that moved something kicks the next, for the jobs that wait on it). */
export const KICK_MS = 5_000;

export class DataMigrations {
	private running: Promise<PassReport> | null = null;
	private timer: (() => void) | null = null;
	private kicked: ReturnType<typeof setTimeout> | null = null;

	constructor(
		private readonly deps: Pick<AppDeps, "db" | "cluster" | "scheduler">,
		private readonly jobs: readonly MigrationJob[] = JOBS,
	) {}

	start(): void {
		if (this.timer) return;
		this.timer = this.deps.scheduler.every("data-migrate", 10 * 60_000, () => this.run(), { firstMs: 5_000, leader: false }); // run() takes the lock itself
	}

	stop(): void {
		this.timer?.();
		this.timer = null;
		if (this.kicked) clearTimeout(this.kicked);
		this.kicked = null;
	}

	/**
	 * Another pass soon, without waiting for the 10-minute timer: when a computer connects (the jobs that write files
	 * were waiting for it), when a project lands on layout v2, and after a pass that finished something (the next job
	 * may have waited on it). Only once started (never in tests that did not start it); kicks close together are one.
	 */
	kick(): void {
		if (!this.timer || this.kicked) return;
		this.kicked = setTimeout(() => {
			this.kicked = null;
			void this.run().catch((err) => console.error(JSON.stringify({ tag: "job_failed", job: "data-migrate", error: String(err) })));
		}, KICK_MS);
		this.kicked.unref?.();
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
		void this.running.then((r) => r.done > 0 && this.kick(), () => {});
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
