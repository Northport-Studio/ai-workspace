import { and, eq, isNotNull, lt } from "drizzle-orm";
import { boxOomKill, container, org, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { keys } from "./storage.ts";

const HOUR = 3600_000;
const DAY = 24 * HOUR;

export interface SweepResult {
	workspaces: number;
	containers: number;
	objects: number;
}

/**
 * Removes what an organization chose not to keep: archived workspaces and
 * deleted containers older than its retention period, together with their
 * files in the bucket. A retention of 0 days means "keep forever".
 */
export class Retention {
	private timer: ReturnType<typeof setInterval> | null = null;

	constructor(private readonly deps: AppDeps) {}

	async sweep(now = new Date()): Promise<SweepResult> {
		const { db, storage, workspaces, limiter } = this.deps;
		const result: SweepResult = { workspaces: 0, containers: 0, objects: 0 };
		const orgs = await db.select({ id: org.id, retentionDays: org.retentionDays }).from(org);

		for (const o of orgs) {
			if (o.retentionDays <= 0) continue;
			const cutoff = new Date(now.getTime() - o.retentionDays * DAY);

			const expired = await db
				.select({ id: workspace.id })
				.from(workspace)
				.where(and(eq(workspace.orgId, o.id), eq(workspace.status, "archived"), isNotNull(workspace.archivedAt), lt(workspace.archivedAt, cutoff)));
			for (const ws of expired) {
				try {
					// Files first: if that fails the row stays, and the next sweep tries again.
					result.objects += await storage.deletePrefix({ orgId: o.id, workspaceId: ws.id }, keys.workspacePrefix(o.id, ws.id));
					await db.delete(workspace).where(eq(workspace.id, ws.id));
					workspaces.forget(ws.id);
					result.workspaces++;
				} catch (err) {
					console.error(JSON.stringify({ tag: "retention_workspace_failed", workspaceId: ws.id, error: String(err) }));
				}
			}

			// Deleted containers keep their chat log until now. Their files left the bucket with the next sync after deletion.
			const gone = await db
				.select({ id: container.id })
				.from(container)
				.innerJoin(workspace, eq(workspace.id, container.workspaceId))
				.where(and(eq(workspace.orgId, o.id), isNotNull(container.deletedAt), lt(container.deletedAt, cutoff)));
			for (const c of gone) {
				await db.delete(container).where(eq(container.id, c.id));
				result.containers++;
			}
		}
		// Memory kills are kept a week: Settings → Resources counts the last day's.
		await db.delete(boxOomKill).where(lt(boxOomKill.at, new Date(now.getTime() - 7 * DAY)));
		await limiter.prune();
		// Monitor run history past each workspace's own retention (30 days unless set).
		await this.deps.monitors.flows.sweep(now);
		await this.deps.monitors.cron.sweep(now);
		if ((result.workspaces || result.containers) && this.deps.env.NODE_ENV !== "test") console.log(JSON.stringify({ tag: "retention_sweep", ...result }));
		return result;
	}

	/** Sweeps now and then hourly. With several API processes, one of them does it (`leader`). */
	start(leader: (name: string, job: () => Promise<void>) => Promise<void> = (_name, job) => job()): void {
		if (this.timer) return;
		const run = () => void leader("retention", async () => void (await this.sweep())).catch((err) => console.error(JSON.stringify({ tag: "retention_sweep_failed", error: String(err) })));
		this.timer = setInterval(run, HOUR);
		this.timer.unref?.();
		setTimeout(run, 30_000).unref?.();
	}

	stop(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}
}
