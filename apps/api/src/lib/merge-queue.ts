import { and, eq, inArray } from "drizzle-orm";
import { containerRepo, mergeQueueItem, repo, workspace } from "../db/schema/index.ts";
import { aboutOf, ACTIVE, onRepo } from "./merge-queue/helpers.ts";
import { MergeQueueSteps } from "./merge-queue/steps.ts";

export { openUnblocked, reportSummary } from "./merge-queue/helpers.ts";

/**
 * The merge queue: Done projects whose pull requests Yard merges one project at a time, in the order they were
 * queued, as the person who queued them. A project that conflicts with its base gets the base merged in (on the
 * runner), and when that conflicts too, a conflict-resolution turn of its agent. All of it runs here, on the
 * server: nobody has to keep a page open.
 *
 * Each workspace's queue is advanced by `advance`, on one API process at a time (`cluster.leader`). It is woken by
 * whatever can move it on: queuing, a turn ending in a queued project, a pull request webhook, a timer while GitHub
 * computes, a runner coming back, start-up, and a sweep every minute for what another process heard.
 *
 * State, reading and queue operations are in `merge-queue/base.ts`, advancing in `merge-queue/steps.ts`; this file
 * wires it up.
 */
export class MergeQueue extends MergeQueueSteps {
	// ---- wiring ------------------------------------------------------------------------

	install(): void {
		const { chats, links, db, githubWebhook } = this.deps;
		chats.turnEnded.push((end) => this.onTurnEnd(end));
		this.deps.containerClosing.push((row) => this.drop(row, "Merge queue: the project was closed, so it left the queue."));
		this.deps.containerRemoving.push((row) => this.drop(row, "Merge queue: the project was deleted, so it left the queue."));
		// A runner coming back: the queues of its workspaces carry on.
		links.onStatus(async (runnerId, online) => {
			if (!online) return;
			const rows = await db
				.selectDistinct({ id: mergeQueueItem.workspaceId })
				.from(mergeQueueItem)
				.innerJoin(workspace, eq(workspace.id, mergeQueueItem.workspaceId))
				.where(and(eq(workspace.runnerId, runnerId), inArray(mergeQueueItem.state, ACTIVE)));
			for (const r of rows) this.kick(r.id, 1_000);
		});
		// GitHub says the front item's pull request changed, or its CI moved on: that queue looks again. Events about
		// anything else in the repository (other branches, pushes to the base and their CI) are not its business.
		githubWebhook.push(async (event, payload) => {
			const about = aboutOf(event, payload);
			if (!about) return;
			const rows = await db
				.selectDistinct({ id: mergeQueueItem.workspaceId })
				.from(mergeQueueItem)
				.innerJoin(containerRepo, eq(containerRepo.containerId, mergeQueueItem.containerId))
				.innerJoin(repo, eq(repo.id, containerRepo.repoId))
				.where(and(onRepo(about.fullName), inArray(mergeQueueItem.state, ACTIVE)));
			for (const r of rows) {
				const [front] = await this.active(r.id);
				if (!front) continue;
				const links = await db
					.select({ branch: containerRepo.branch, prNumber: containerRepo.prNumber })
					.from(containerRepo)
					.innerJoin(repo, eq(repo.id, containerRepo.repoId))
					.where(and(eq(containerRepo.containerId, front.containerId), onRepo(about.fullName)));
				const heads = this.heads.get(front.id);
				const ours = links.some((l) => (l.prNumber !== null && about.numbers.includes(l.prNumber)) || about.branches.includes(l.branch)) || about.shas.some((sha) => heads?.has(sha));
				if (!ours) continue;
				// Waiting for CI: only a check that finished can change the answer; polling covers the rest.
				if (front.state === "checks" && !about.finished) continue;
				this.nudge(r.id);
			}
		});
	}

	/** After `recover()` at start-up: every queue with active items picks up where it was. Then a sweep, for what another process heard. */
	async start(): Promise<void> {
		await this.resumeAll();
		if (this.deps.env.NODE_ENV !== "test") {
			// On every process: it resumes the queues this process is not running yet.
			this.sweep = this.deps.scheduler.every("merge-queue-resume", 60_000, () => this.resumeAll(), { leader: false });
		}
	}

	private async resumeAll(): Promise<void> {
		const rows = await this.deps.db.selectDistinct({ id: mergeQueueItem.workspaceId }).from(mergeQueueItem).where(inArray(mergeQueueItem.state, ACTIVE));
		for (const r of rows) if (!this.timers.has(r.id) && !this.running.has(r.id)) this.kick(r.id);
	}

	shutdown(): void {
		this.stopped = true;
		for (const { timer } of this.timers.values()) clearTimeout(timer);
		this.timers.clear();
		this.sweep?.();
		this.sweep = null;
	}
}
