import type { AppDeps } from "../deps.ts";
import { ensureCycles, scheduledWorkspaces } from "./plan-schedule.ts";

const HOUR = 3600_000;

/**
 * Keeps scheduled cycles going when nobody opens the Plan page: every hour, each workspace with a schedule gets its
 * next cycles made and the cycles that ended rolled over. With several API processes, one of them does it.
 */
export class PlanJobs {
	private timer: ReturnType<typeof setInterval> | null = null;

	constructor(private readonly deps: AppDeps) {}

	/** Returns the workspaces that changed. */
	async tick(now = new Date()): Promise<string[]> {
		const changed: string[] = [];
		for (const workspaceId of await scheduledWorkspaces(this.deps.db)) {
			try {
				if (await ensureCycles(this.deps.db, workspaceId, now.toISOString().slice(0, 10))) {
					changed.push(workspaceId);
					this.deps.broker.publish(`ws:${workspaceId}`, "plan.changed", {});
				}
			} catch (err) {
				console.error(JSON.stringify({ tag: "plan_cycles_failed", workspaceId, error: String(err) }));
			}
		}
		return changed;
	}

	start(leader: (name: string, job: () => Promise<void>) => Promise<void> = (_name, job) => job()): void {
		if (this.timer) return;
		const run = () => void leader("plan-cycles", async () => void (await this.tick())).catch((err) => console.error(JSON.stringify({ tag: "plan_cycles_failed", error: String(err) })));
		this.timer = setInterval(run, HOUR);
		this.timer.unref?.();
		setTimeout(run, 45_000).unref?.();
	}

	stop(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}
}
