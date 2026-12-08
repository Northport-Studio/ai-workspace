import { newId, RequestError, slugify } from "@yard/shared";
import { buildConflictPrompt } from "@yard/shared/chat";
import { CreateContainerBody, type MergeQueue as MergeQueueDto, type MergeQueueItem as MergeQueueItemDto, type MergeQueueState } from "@yard/shared/contract";
import { and, asc, desc, eq, inArray, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { chatMessage, container, containerRepo, mergeQueueItem, repo, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { TurnEnd } from "./chat/engine.ts";
import { type ContainerRow, isBlockedCriterion } from "./containers.ts";
import { criteriaHolding, criteriaRanked, holdingWords } from "@yard/shared/ui/app/container-status.ts";
import { ensureBranch, type Mergeable, pullChecks, pullState, type PullState, updatePull } from "./github/pulls.ts";
import { budgetOf, GithubRateLimitError } from "./github/rate-limit.ts";
import { notify } from "./notify.ts";
import { pullsRepo } from "./repos.ts";
import type { WorkspaceRow } from "./workspace-scope.ts";

type ItemRow = typeof mergeQueueItem.$inferSelect;
type UserRef = { id: string; name: string; email: string };
type Method = ItemRow["method"];

/** Items the queue still works on, in `position` order. Only the first is worked on at a time. */
/** The workspace's "Ask before" has Merging to main: only a person's Merge queues a project, never an agent or autopilot. */
export async function mergeNeedsPerson(db: AppDeps["db"], workspaceId: string): Promise<boolean> {
	const [ws] = await db.select({ askBefore: workspace.askBefore }).from(workspace).where(eq(workspace.id, workspaceId));
	return !!ws?.askBefore.some((a) => a.kind === "merge");
}

export const ACTIVE: MergeQueueState[] =["queued", "preparing", "resolving", "waiting", "checks", "merging"];
/** Items that still hold their project: it cannot be queued a second time (a failed one is retried instead). */
const HELD: MergeQueueState[] = [...ACTIVE, "failed"];

type QueuePlace = { state: MergeQueueState; position: number; error: string | null; paused: boolean; into: string | null };
/** Turns the agent gets to resolve one project's conflicts. */
const MAX_ATTEMPTS = 2;
/** Errors in a row (GitHub or the runner not answering) before an item is given up. */
const MAX_ERRORS = 3;
/** Secondary rate limits in a row on one item (no step getting through between them) before it is given up. */
const MAX_SECONDARY_LIMITS = 5;
/** Below this many requests left of the hour, the queue waits for the reset: page loads and merges by hand keep the rest. */
const RESERVE = 100;
/** A wait for GitHub's rate limit is at most this long; the step then finds out again. */
const MAX_LIMIT_WAIT_MS = 60 * 60_000;
/** How many finished items `list` shows. */
const HISTORY = 10;

/** What one step of the front item did: it finished (the next one can start), or it waits for something to wake it. */
type Step = "next" | "again" | "wait";

/**
 * The merge queue: Done projects whose pull requests Yard merges one project at a time, in the order they were
 * queued, as the person who queued them. A project that conflicts with its base gets the base merged in (on the
 * runner), and when that conflicts too, a conflict-resolution turn of its agent. All of it runs here, on the
 * server: nobody has to keep a page open.
 *
 * Each workspace's queue is advanced by `advance`, on one API process at a time (`cluster.leader`). It is woken by
 * whatever can move it on: queuing, a turn ending in a queued project, a pull request webhook, a timer while GitHub
 * computes, a runner coming back, start-up, and a sweep every minute for what another process heard.
 */
export class MergeQueue {
	/** Workspaces whose `advance` runs in this process, and those asked to run again once it is done. */
	private readonly running = new Set<string>();
	private readonly again = new Set<string>();
	private readonly timers = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>();
	/** Per item, in memory: how many times it waited in a row (for the backoff), and how many errors in a row. */
	private readonly waits = new Map<string, number>();
	private readonly errors = new Map<string, number>();
	/** Merges GitHub refused in a row (branch protection, a review still required): the item fails after `MAX_ERRORS`. */
	private readonly refusals = new Map<string, number>();
	/** How the queue's own resolving turn ended, by item, until its next step reads it. */
	private readonly ended = new Map<string, TurnEnd>();
	/** Agent turns that belong to the item's resolving message: cut off and carried on, the continuation is still its turn. */
	private readonly turns = new Map<string, Set<string>>();
	/** Why the agent's last attempt did not resolve the conflicts, for the message when the attempts run out. */
	private readonly why = new Map<string, string>();
	/** Secondary rate limits in a row, by item; and until when the item's chat was told the queue waits for GitHub. */
	private readonly secondaryLimits = new Map<string, number>();
	private readonly limitSaid = new Map<string, number>();
	/** The head commits of the item's open pull requests, as last read: GitHub's CI events name the commit. */
	private readonly heads = new Map<string, Set<string>>();
	/** Per workspace: when a webhook last brought a wake forward (at most once a minute). */
	private readonly shortened = new Map<string, number>();
	/** Per workspace: no wake before this (GitHub's rate limit holds until then). */
	private readonly holds = new Map<string, number>();
	private sweep: (() => void) | null = null;
	private stopped = false;

	/** Waits while GitHub computes whether a pull request can merge, or while CI runs. Tests shorten them. */
	backoffMs = [5_000, 15_000, 30_000, 60_000, 120_000];
	/** CI checks still running after this long fail the item. */
	checksTimeoutMs = 60 * 60_000;
	/** A webhook wakes the queue this long after it arrives, so a burst of them (one CI run sends many) is one step. */
	webhookDelayMs = 10_000;
	/** Added to a rate-limit wait, so queues do not all call again in the same second. */
	limitJitterMs = 5_000;

	constructor(private readonly deps: AppDeps) {}

	// ---- reading ---------------------------------------------------------------------

	private async item(workspaceId: string, containerId: string, states: MergeQueueState[] = HELD): Promise<ItemRow | null> {
		const [row] = await this.deps.db
			.select()
			.from(mergeQueueItem)
			.where(and(eq(mergeQueueItem.workspaceId, workspaceId), eq(mergeQueueItem.containerId, containerId), inArray(mergeQueueItem.state, states)))
			.limit(1);
		return row ?? null;
	}

	private active(workspaceId: string): Promise<ItemRow[]> {
		return this.deps.db.select().from(mergeQueueItem).where(and(eq(mergeQueueItem.workspaceId, workspaceId), inArray(mergeQueueItem.state, ACTIVE))).orderBy(asc(mergeQueueItem.position));
	}

	/**
	 * Where each project is in its queue, for its `Container`; a project not in it (or no longer) is left out. A few
	 * queries whatever the number of projects: a list of hundreds reads it so.
	 */
	async placesOf(rows: readonly ContainerRow[]): Promise<Map<string, QueuePlace>> {
		const places = new Map<string, QueuePlace>();
		for (const workspaceId of new Set(rows.map((r) => r.workspaceId))) {
			const ids = rows.filter((r) => r.workspaceId === workspaceId).map((r) => r.id);
			const items = await this.deps.db
				.select()
				.from(mergeQueueItem)
				.where(and(eq(mergeQueueItem.workspaceId, workspaceId), inArray(mergeQueueItem.containerId, ids), inArray(mergeQueueItem.state, HELD)));
			if (!items.length) continue;
			const paused = !!(await this.pausedAt(workspaceId));
			const active = (await this.active(workspaceId)).map((i) => i.position);
			for (const item of items) {
				if (places.has(item.containerId)) continue;
				if (item.state === "failed") places.set(item.containerId, { state: "failed", position: 0, error: item.error, paused, into: item.into });
				else places.set(item.containerId, { state: item.state, position: active.filter((p) => p < item.position).length + 1, error: item.error, paused, into: item.into });
			}
		}
		return places;
	}

	private async pausedAt(workspaceId: string): Promise<Date | null> {
		const [ws] = await this.deps.db.select({ at: workspace.mergeQueuePausedAt }).from(workspace).where(eq(workspace.id, workspaceId));
		return ws?.at ?? null;
	}

	/** The active items in order, then the failed ones, then the most recently finished. */
	async list(workspaceId: string): Promise<MergeQueueDto> {
		const { db } = this.deps;
		const columns = { item: mergeQueueItem, slug: container.slug, title: container.title, by: { id: user.id, name: user.name } };
		const base = () => db.select(columns).from(mergeQueueItem).innerJoin(container, eq(container.id, mergeQueueItem.containerId)).leftJoin(user, eq(user.id, mergeQueueItem.queuedBy));
		const held = await base()
			.where(and(eq(mergeQueueItem.workspaceId, workspaceId), inArray(mergeQueueItem.state, HELD)))
			.orderBy(asc(mergeQueueItem.position));
		const done = await base()
			.where(and(eq(mergeQueueItem.workspaceId, workspaceId), notInArray(mergeQueueItem.state, HELD)))
			.orderBy(desc(mergeQueueItem.finishedAt))
			.limit(HISTORY);
		const [ws] = await db
			.select({ wait: workspace.mergeQueueWaitForChecks, pausedAt: workspace.mergeQueuePausedAt, by: { id: user.id, name: user.name } })
			.from(workspace)
			.leftJoin(user, eq(user.id, workspace.mergeQueuePausedBy))
			.where(eq(workspace.id, workspaceId));
		let place = 0;
		const dto = (r: (typeof held)[number]): MergeQueueItemDto => ({
			id: r.item.id,
			containerId: r.item.containerId,
			slug: r.slug,
			title: r.title,
			state: r.item.state,
			position: ACTIVE.includes(r.item.state) ? ++place : null,
			method: r.item.method,
			closeAfter: r.item.closeAfter,
			into: r.item.into,
			attempts: r.item.attempts,
			error: r.item.error,
			queuedBy: r.by?.id ? { id: r.by.id, name: r.by.name } : null,
			createdAt: r.item.createdAt.toISOString(),
			updatedAt: r.item.updatedAt.toISOString(),
			finishedAt: r.item.finishedAt?.toISOString() ?? null,
		});
		const active = held.filter((r) => ACTIVE.includes(r.item.state)).map(dto);
		const failed = held.filter((r) => r.item.state === "failed").map(dto);
		const paused = ws?.pausedAt ? { at: ws.pausedAt.toISOString(), by: ws.by?.id ? { id: ws.by.id, name: ws.by.name } : null } : null;
		return { items: [...active, ...failed, ...done.map(dto)], waitForChecks: !!ws?.wait, paused };
	}

	// ---- changing ----------------------------------------------------------------------

	/**
	 * Adds Done projects to the end of the queue, in the given order, acting as `actor`. Ids of another workspace (or
	 * of nothing) are 404; projects that cannot be merged (not done, closed, nothing to merge, already queued) are
	 * skipped with the reason. A failed one is retried: it moves to the end. A Done project whose spec still has open
	 * criteria (other than those blocked by the base branch, and unless someone accepted it as it is) is refused, as the
	 * Done bar holds it back, unless `force`. `autopilot`: nobody pressed Merge (a goal's autopilot); refused with 409
	 * `merge_needs_person` while the workspace asks before merging ("Ask before": Merging to main).
	 */
	async enqueue(
		ws: WorkspaceRow,
		containerIds: string[],
		actor: UserRef,
		options: { method: Method; closeAfter: boolean; force?: boolean; by?: "person" | "autopilot"; into?: string | null; newProject?: { title?: string } },
	): Promise<{ skipped: { containerId: string; reason: string }[]; project?: { id: string; slug: string; title: string; branch: string } }> {
		const { db, containers } = this.deps;
		if (options.by === "autopilot" && (await mergeNeedsPerson(db, ws.id))) throw new RequestError(409, "merge_needs_person", "This workspace asks before merging: a person presses Merge.");
		const ids = [...new Set(containerIds)];
		const rows = await db.select().from(container).where(and(eq(container.workspaceId, ws.id), inArray(container.id, ids), isNull(container.deletedAt)));
		if (rows.length !== ids.length) throw new RequestError(404, "container_not_found");
		if (!options.force) {
			const unfinished = rows.filter((row) => !row.closedAt && row.status === "done" && openUnblocked(row) > 0);
			if (unfinished.length) {
				const named = unfinished.map((row) => `“${row.title}” (${criteriaRanked({ done: row.criteriaDone, total: row.criteriaTotal, breakdown: row.criteriaBreakdown }) ? holdingWords(openUnblocked(row), { done: row.criteriaDone, total: row.criteriaTotal, breakdown: row.criteriaBreakdown }) : `${openUnblocked(row)} of ${row.criteriaTotal}`} open)`).join(", ");
				throw new RequestError(409, "criteria_open", `${named} still ${unfinished.length === 1 ? "has" : "have"} open acceptance criteria that hold up the merge. See ${unfinished.length === 1 ? "its Plan tab" : "their Plan tabs"} to continue working, or accept ${unfinished.length === 1 ? "it" : "them"} as ${unfinished.length === 1 ? "it is" : "they are"}.`);
			}
		}
		if (options.into && options.newProject) throw new RequestError(400, "merge_target_both", "Merge into a branch or a new project, not both.");
		const ready = ids.map((id) => rows.find((r) => r.id === id)!).filter((row) => !row.closedAt && row.status === "done");
		const project = options.newProject && ready.length ? await this.projectToMergeInto(ws, ready, actor, options.newProject.title) : undefined;
		const into = project?.branch ?? (options.into?.trim() || null);
		const skipped: { containerId: string; reason: string }[] = [];
		for (const id of ids) {
			const row = rows.find((r) => r.id === id)!;
			const reason = row.closedAt
				? "It is closed."
				: row.status !== "done"
					? "It is not done."
					: !(await containers.reposOf(row.id)).some(({ link }) => link.mode === "worktree" && ((link.stats?.commits ?? 0) > 0 || (link.stats?.dirty ?? 0) > 0 || !!link.prNumber))
						? "It has no changes to merge."
						: null;
			if (reason) {
				skipped.push({ containerId: id, reason });
				continue;
			}
			const held = await this.item(ws.id, id);
			if (held && held.state !== "failed") {
				skipped.push({ containerId: id, reason: "It is already queued." });
				continue;
			}
			const position = await this.nextPosition(ws.id);
			if (held) await this.update(held, { state: "queued", position, error: null, attempts: 0, chatId: null, turnId: null, checksSince: null, method: options.method, closeAfter: options.closeAfter, into, queuedBy: actor.id, finishedAt: null });
			else {
				const inserted = await db
					.insert(mergeQueueItem)
					.values({ workspaceId: ws.id, containerId: id, position, method: options.method, closeAfter: options.closeAfter, into, queuedBy: actor.id })
					.onConflictDoNothing()
					.returning();
				if (!inserted.length) {
					skipped.push({ containerId: id, reason: "It is already queued." });
					continue;
				}
			}
			await this.say(row, `${actor.name} queued this project for merge${project ? ` into the project “${project.title}” (${into})` : into ? ` into ${into}` : ""}.`);
		}
		await this.announceAll(ws.id);
		this.kick(ws.id);
		return { skipped, ...(project ? { project } : {}) };
	}

	/**
	 * A project to merge queued projects into: a new branch `merge/<slug>` is made on GitHub from each repository's base,
	 * and a project (not started) works on it. Its spec draft lists the projects with their pull requests and the summary
	 * of each report, and asks its agent to check they work together and summarize the combined changes. Its pull
	 * request then takes them all to the base together; a person merges it.
	 */
	private async projectToMergeInto(ws: WorkspaceRow, rows: ContainerRow[], actor: UserRef, title?: string): Promise<{ id: string; slug: string; title: string; branch: string }> {
		const { containers, githubUsers, env } = this.deps;
		const name = title?.trim() || `Merge ${rows.length} ${rows.length === 1 ? "project" : "projects"} (${new Date().toISOString().slice(0, 10)})`;
		const branch = `merge/${slugify(name, 40) || "projects"}-${Math.random().toString(36).slice(2, 6)}`;
		const listed: { row: ContainerRow; pulls: string[] }[] = [];
		const repos = new Map<string, { repo: Awaited<ReturnType<typeof containers.reposOf>>[number]["repo"]; from: string }>();
		for (const row of rows) {
			const trees = (await containers.reposOf(row.id)).filter(({ link }) => link.mode === "worktree");
			listed.push({ row, pulls: trees.flatMap(({ link }) => (link.prUrl ? [link.prUrl] : [])) });
			for (const { repo: r, link } of trees) if (!repos.has(r.id)) repos.set(r.id, { repo: r, from: link.base.replace(/^origin\//, "") || r.defaultBranch });
		}
		if (!repos.size) throw new RequestError(409, "merge_project_no_repos", "None of these projects has a repository to merge.");
		const { token } = await githubUsers.actor(actor);
		for (const { repo: r, from } of repos.values()) {
			if (!(await ensureBranch(env, token, pullsRepo(r), branch, from))) throw new RequestError(409, "merge_branch_exists", `${pullsRepo(r)} already has a branch called ${branch}. Try again.`);
		}
		const bases = [...new Set([...repos.values()].map((r) => r.from))].join(", ");
		const instructions = [
			`# ${name}`,
			"",
			`These projects are queued to merge into \`${branch}\` instead of ${bases}, so they reach ${bases} together through this project's pull request.`,
			"",
			...listed.flatMap(({ row, pulls }, at) => {
				const summary = reportSummary(row.report);
				return [`${at + 1}. **${row.title}**${pulls.length ? ` — ${pulls.join(", ")}` : ""}`, ...(summary ? [summary.replace(/^/gm, "   ")] : []), ""];
			}),
			"## What to do",
			`The merge queue merges each pull request above into \`${branch}\` one by one (the Merge queue on the Projects page shows how far it is). Once they have all merged:`,
			"- Pull the branch in each worktree so it has them all.",
			"- Check that they work together: the repository's type checks, and the tests of the areas they touch. Fix what breaks between them on this branch.",
			"- Write `.yard/report.md` summarizing all the changes together: what each project changed for the people who use it, then what changed between them.",
			`- This project's pull request takes them all to ${bases}; a person merges it.`,
		].join("\n");
		const body = CreateContainerBody.parse({
			title: name,
			instructions: instructions.slice(0, 20_000),
			start: false,
			repos: [...repos.values()].map(({ repo: r, from }) => ({ repoId: r.id, mode: "worktree", branch, base: from })),
			linkedItems: rows.slice(0, 100).map((row) => ({ kind: "project", id: row.id, label: row.title.slice(0, 200) })),
		});
		const made = await containers.create(ws, actor, body, { instructionsAsSpec: true });
		return { id: made.id, slug: made.slug, title: made.title, branch };
	}

	private async nextPosition(workspaceId: string): Promise<number> {
		const [last] = await this.deps.db.select({ n: sql<number>`coalesce(max(${mergeQueueItem.position}), 0)::int` }).from(mergeQueueItem).where(eq(mergeQueueItem.workspaceId, workspaceId));
		return (last?.n ?? 0) + 1;
	}

	/**
	 * Takes a project out of the queue. An item whose agent is resolving conflicts, or that is being merged, stops
	 * after that step: the agent's turn is not stopped, and a merge already sent to GitHub stands.
	 */
	async remove(ws: WorkspaceRow, containerId: string, actor: UserRef): Promise<void> {
		const row = await this.containerOf(ws.id, containerId);
		const item = await this.item(ws.id, row.id);
		if (!item) throw new RequestError(409, "merge_queue_not_queued", "This project is not in the merge queue.");
		await this.finish(item, row, "removed", `Removed from the merge queue by ${actor.name}.`);
		this.kick(ws.id);
	}

	/** A failed item goes to the end of the queue again, with its attempts counted afresh. */
	async retry(ws: WorkspaceRow, containerId: string, actor: UserRef): Promise<void> {
		const row = await this.containerOf(ws.id, containerId);
		const item = await this.item(ws.id, row.id, ["failed"]);
		if (!item) throw new RequestError(409, "merge_queue_not_failed", "Only a project whose merge failed can be retried.");
		if (row.closedAt || row.status !== "done") throw new RequestError(409, "container_not_done", "Only a Done project can be merged by the queue.");
		await this.update(item, { state: "queued", position: await this.nextPosition(ws.id), error: null, attempts: 0, chatId: null, turnId: null, checksSince: null, queuedBy: actor.id, finishedAt: null });
		await this.say(row, `${actor.name} put this project back in the merge queue.`);
		await this.announceAll(ws.id);
		this.kick(ws.id);
	}

	/** The project left Done (reopened), was stopped, closed or deleted: it leaves the queue, saying why. Never throws. */
	async drop(row: ContainerRow, reason: string): Promise<void> {
		try {
			const item = await this.item(row.workspaceId, row.id);
			if (!item) return;
			await this.finish(item, row, "removed", reason);
			this.kick(row.workspaceId);
		} catch (err) {
			console.error(JSON.stringify({ tag: "merge_queue_drop_failed", containerId: row.id, error: String(err) }));
		}
	}

	/**
	 * Stops the queue: nothing in it moves on until `resume`, also after a restart. A step already under way (a push,
	 * a merge sent to GitHub) finishes; the queue's own conflict-resolution turn is stopped, and that attempt does not
	 * count. Merging by hand keeps working. Queuing more projects is allowed: they wait.
	 */
	async pause(ws: WorkspaceRow, actor: UserRef): Promise<void> {
		const { db, chats } = this.deps;
		const [paused] = await db
			.update(workspace)
			.set({ mergeQueuePausedAt: new Date(), mergeQueuePausedBy: actor.id })
			.where(and(eq(workspace.id, ws.id), isNull(workspace.mergeQueuePausedAt)))
			.returning({ id: workspace.id });
		if (!paused) return;
		for (const item of await this.active(ws.id)) {
			const row = await this.deps.containers.byId(item.containerId);
			if (!row) continue;
			if (item.state === "resolving") {
				await this.update(item, { state: "queued", attempts: Math.max(0, item.attempts - 1), chatId: null, turnId: null });
				this.ended.delete(item.id);
				const chatRow = item.chatId ? await chats.byId(item.chatId) : null;
				if (chatRow) {
					if (item.turnId) await chats.unqueue(chatRow, item.turnId, item.queuedBy, true).catch(() => {});
					chats.cancel(chatRow.id);
				}
			}
			await this.say(row, `${actor.name} paused the merge queue.`);
		}
		await this.announceAll(ws.id);
	}

	/** Lets a paused queue carry on where it stopped. */
	async resume(ws: WorkspaceRow, actor: UserRef): Promise<void> {
		const { db } = this.deps;
		const [resumed] = await db
			.update(workspace)
			.set({ mergeQueuePausedAt: null, mergeQueuePausedBy: null })
			.where(and(eq(workspace.id, ws.id), sql`${workspace.mergeQueuePausedAt} is not null`))
			.returning({ id: workspace.id });
		if (!resumed) return;
		for (const item of await this.active(ws.id)) {
			// Time spent paused does not count against the CI checks' time limit.
			if (item.state === "checks") await this.update(item, { checksSince: new Date() });
			const row = await this.deps.containers.byId(item.containerId);
			if (row) await this.say(row, `${actor.name} resumed the merge queue.`);
		}
		await this.announceAll(ws.id);
		this.kick(ws.id);
	}

	private async containerOf(workspaceId: string, containerId: string): Promise<ContainerRow> {
		const row = await this.deps.containers.byId(containerId);
		if (!row || row.workspaceId !== workspaceId) throw new RequestError(404, "container_not_found");
		return row;
	}

	private async update(item: ItemRow, values: Partial<ItemRow>): Promise<ItemRow> {
		if (values.state && values.state !== item.state) this.waits.delete(item.id);
		// Removed meanwhile (by a person, while a step ran): it stays removed.
		const [next] = await this.deps.db
			.update(mergeQueueItem)
			.set(values)
			.where(and(eq(mergeQueueItem.id, item.id), ne(mergeQueueItem.state, "removed")))
			.returning();
		return next ?? { ...item, state: "removed" };
	}

	/** Moves an item to a state that is shown, telling everyone in the workspace. */
	private async move(item: ItemRow, row: ContainerRow, state: MergeQueueState, line?: string): Promise<ItemRow> {
		if (item.state === state) return item;
		const next = await this.update(item, { state });
		if (line) await this.say(row, line);
		await this.announceAll(row.workspaceId);
		return next;
	}

	/** Ends an item: merged, failed (it stays listed until retried or removed) or removed. */
	private async finish(item: ItemRow, row: ContainerRow, state: "merged" | "failed" | "removed", line: string): Promise<void> {
		this.waits.delete(item.id);
		this.errors.delete(item.id);
		this.refusals.delete(item.id);
		this.ended.delete(item.id);
		this.turns.delete(item.id);
		this.why.delete(item.id);
		this.secondaryLimits.delete(item.id);
		this.limitSaid.delete(item.id);
		this.heads.delete(item.id);
		await this.update(item, { state, error: state === "merged" ? null : line, finishedAt: new Date(), chatId: null, turnId: null });
		await this.say(row, state === "failed" ? `Merge queue: ${line}` : line);
		if (state === "failed") {
			const href = await this.deps.containers.href(row).catch(() => "/app");
			await notify(this.deps, { userId: item.queuedBy, workspaceId: row.workspaceId, kind: "error", title: `“${row.title}” could not be merged`, body: line, href }).catch(() => {});
		}
		await this.announceAll(row.workspaceId);
	}

	/** Every open project of the workspace that is (or just was) in the queue reads its place again: positions moved. */
	private async announceAll(workspaceId: string): Promise<void> {
		const { db, containers } = this.deps;
		const touched = await db
			.selectDistinct({ id: mergeQueueItem.containerId })
			.from(mergeQueueItem)
			.where(and(eq(mergeQueueItem.workspaceId, workspaceId), sql`(${inArray(mergeQueueItem.state, HELD)} or ${mergeQueueItem.updatedAt} > now() - interval '1 minute')`));
		for (const { id } of touched) {
			const row = await containers.byId(id);
			if (row) containers.announceRow(row);
		}
	}

	/** A line in the project's chats: the open ones that have messages, or its first chat. */
	private async say(row: ContainerRow, text: string): Promise<void> {
		const { chats } = this.deps;
		try {
			const open = (await chats.ofContainer(row.id)).filter((c) => c.kind === "main" && !c.closedAt && c.nextSeq > 1);
			const targets = open.length ? open : [await chats.primary(row.workspaceId, row.id, row.createdBy)];
			for (const chatRow of targets) if (!chatRow.closedAt) await chats.post(chatRow, { role: "system", text });
		} catch (err) {
			console.warn(JSON.stringify({ tag: "merge_queue_say_failed", containerId: row.id, error: String(err) }));
		}
	}

	// ---- advancing ---------------------------------------------------------------------

	/**
	 * Advances the workspace's queue after `delayMs` (at once by default). A sooner wake replaces a later one, but
	 * none comes before a rate-limit hold ends.
	 */
	kick(workspaceId: string, delayMs = 0): void {
		if (this.stopped) return;
		const hold = this.holds.get(workspaceId) ?? 0;
		if (hold <= Date.now()) this.holds.delete(workspaceId);
		const at = Math.max(Date.now() + delayMs, hold);
		delayMs = at - Date.now();
		const existing = this.timers.get(workspaceId);
		if (existing && existing.at <= at && existing.at >= hold) return;
		if (existing) clearTimeout(existing.timer);
		const timer = setTimeout(() => {
			this.timers.delete(workspaceId);
			void this.advance(workspaceId);
		}, delayMs);
		timer.unref?.();
		this.timers.set(workspaceId, { at, timer });
	}

	/** Works through the front of the workspace's queue until it has to wait. One run per workspace at a time. */
	async advance(workspaceId: string): Promise<void> {
		if (this.stopped) return;
		if (this.running.has(workspaceId)) {
			this.again.add(workspaceId);
			return;
		}
		this.running.add(workspaceId);
		try {
			do {
				this.again.delete(workspaceId);
				await this.deps.cluster.leader(`merge-queue:${workspaceId}`, () => this.run(workspaceId));
			} while (this.again.has(workspaceId) && !this.stopped);
		} catch (err) {
			console.error(JSON.stringify({ tag: "merge_queue_advance_failed", workspaceId, error: String(err) }));
		} finally {
			this.running.delete(workspaceId);
		}
	}

	private async run(workspaceId: string): Promise<void> {
		for (let guard = 0; guard < 100 && !this.stopped; guard++) {
			// Paused: `resume` wakes it.
			if (await this.pausedAt(workspaceId)) return;
			const [item] = await this.active(workspaceId);
			if (!item) return;
			let step: Step;
			try {
				step = await this.step(item);
				this.errors.delete(item.id);
				this.secondaryLimits.delete(item.id);
			} catch (err) {
				step = await this.failed(item, err);
			}
			if (step === "wait") return;
		}
	}

	/**
	 * An unexpected error in a step: a refusal fails the item at once, a hiccup (GitHub) is tried again a few times.
	 * The runner going away (restarting, updating) is no fault of the item: it waits for the runner, however long.
	 */
	private async failed(item: ItemRow, err: unknown): Promise<Step> {
		const { containers, db, links } = this.deps;
		const row = await containers.byId(item.containerId);
		const message = (err instanceof Error ? err.message : String(err)).slice(0, 400);
		const code = err instanceof RequestError ? err.code : null;
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, item.workspaceId));
		if (code === "runner_offline" || code === "runner_elsewhere" || !ws?.runnerId || !links.isOnline(ws.runnerId)) {
			console.warn(JSON.stringify({ tag: "merge_queue_runner_away", itemId: item.id, state: item.state, error: message }));
			// Its return wakes the queue (`install`); the timer is for a runner that came back while this step failed.
			this.kick(item.workspaceId, this.backoff(item));
			return "wait";
		}
		if (err instanceof GithubRateLimitError) return this.rateLimited(item, row, err);
		const refused = err instanceof RequestError && err.status >= 400 && err.status < 500;
		const count = (this.errors.get(item.id) ?? 0) + 1;
		this.errors.set(item.id, count);
		console.warn(JSON.stringify({ tag: "merge_queue_step_failed", itemId: item.id, state: item.state, error: message, refused, count }));
		if (row && (refused || count >= MAX_ERRORS)) {
			await this.finish(item, row, "failed", message);
			return "next";
		}
		this.kick(item.workspaceId, this.backoff(item));
		return "wait";
	}

	/**
	 * GitHub's rate limit for the token of the person who queued it: not the item's fault, so it is not counted as an
	 * error. The queue waits until the reset GitHub gave (and calls nothing meanwhile), saying so once in the chat.
	 * GitHub asks for a cap on retries after secondary limits: after `MAX_SECONDARY_LIMITS` in a row the item fails.
	 */
	private async rateLimited(item: ItemRow, row: ContainerRow | null, err: GithubRateLimitError): Promise<Step> {
		const now = Date.now();
		const secondary = err.kind === "secondary" ? (this.secondaryLimits.get(item.id) ?? 0) + 1 : (this.secondaryLimits.get(item.id) ?? 0);
		this.secondaryLimits.set(item.id, secondary);
		console.warn(JSON.stringify({ tag: "merge_queue_rate_limited", itemId: item.id, state: item.state, kind: err.kind, resetAt: new Date(err.resetAt).toISOString(), secondary }));
		if (row && secondary >= MAX_SECONDARY_LIMITS) {
			await this.finish(item, row, "failed", `GitHub kept refusing with its secondary rate limit (${secondary} times in a row): ${err.message.slice(0, 200)} Retry in a few minutes.`);
			return "next";
		}
		const waitMs = Math.min(Math.max(err.resetAt - now, 0) + Math.round(Math.random() * this.limitJitterMs), MAX_LIMIT_WAIT_MS);
		this.holds.set(item.workspaceId, now + waitMs);
		if (row && (this.limitSaid.get(item.id) ?? 0) <= now) {
			this.limitSaid.set(item.id, err.resetAt);
			const at = new Date(now + waitMs).toISOString().slice(11, 16);
			await this.say(row, `Merge queue: GitHub's API limit is reached; it carries on at ${at} UTC.`);
		}
		this.kick(item.workspaceId, waitMs);
		return "wait";
	}

	/** Few of the hour's GitHub requests left for the token: the queue waits for the reset, as for the limit itself. */
	private spare(token: string): void {
		const budget = budgetOf(token);
		if (budget && budget.remaining < RESERVE) throw new GithubRateLimitError(budget.resetAt, "primary", `Only ${budget.remaining} GitHub API requests are left until the limit resets.`);
	}

	private backoff(item: ItemRow): number {
		const n = this.waits.get(item.id) ?? 0;
		this.waits.set(item.id, n + 1);
		return this.backoffMs[Math.min(n, this.backoffMs.length - 1)]!;
	}

	/**
	 * GitHub said something about the front item's pull request: the queue looks again soon. A wake already coming
	 * sooner is kept, so a burst of events is one step; a longer backoff is cut short at most once a minute.
	 */
	private nudge(workspaceId: string): void {
		const now = Date.now();
		const existing = this.timers.get(workspaceId);
		if (existing && existing.at <= now + this.webhookDelayMs) return;
		if (existing) {
			if (now - (this.shortened.get(workspaceId) ?? 0) < 60_000) return;
			this.shortened.set(workspaceId, now);
		}
		this.kick(workspaceId, this.webhookDelayMs);
	}

	/** Waits a little longer each time, then looks again. */
	private wait(item: ItemRow): Step {
		this.kick(item.workspaceId, this.backoff(item));
		return "wait";
	}

	/** One step of the item at the front of the queue. */
	private async step(item: ItemRow): Promise<Step> {
		const { db, containers, chats, links, githubUsers, env } = this.deps;
		const row = await containers.byId(item.containerId);
		if (!row) {
			await this.update(item, { state: "removed", error: "The project was deleted.", finishedAt: new Date() });
			return "next";
		}
		if (row.closedAt) {
			await this.finish(item, row, "removed", "Merge queue: the project was closed, so it left the queue.");
			return "next";
		}
		if (row.status !== "done") {
			await this.finish(item, row, "removed", "Merge queue: the project is no longer done, so it left the queue.");
			return "next";
		}
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		// The runner comes back by itself, and its return wakes the queue.
		if (!ws || ws.status !== "ready" || !ws.runnerId || !links.isOnline(ws.runnerId)) return "wait";
		const [actor] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, item.queuedBy));
		if (!actor) {
			await this.finish(item, row, "failed", "The person who queued it is no longer here. Queue it again.");
			return "next";
		}

		if (item.state === "resolving") return this.whileResolving(item, row, this.ended.get(item.id) ?? null);
		// An agent at work in the project (someone's chat, or Work): its turn ending wakes the queue.
		if (chats.busy(row.id)) return "wait";

		// 1. Refresh: every open pull request is read from GitHub once, and that answer serves the whole step. Merged by
		// hand (here or on GitHub) means there is nothing left to do.
		const { token, author } = await githubUsers.actor(actor);
		this.spare(token);
		const locked = await containers.readOnlyRepos(ws.id);
		const pulls = new Map<string, PullState>();
		const read = async (r: { id: string; fullName: string; parent: string | null; pullsToParent: boolean }, number: number) => {
			const pr = await pullState(env, token, pullsRepo(r), number);
			pulls.set(`${r.id}:${number}`, pr);
			const heads = this.heads.get(item.id) ?? new Set();
			heads.add(pr.headSha);
			this.heads.set(item.id, heads);
			return pr;
		};
		for (const { link, repo: r } of await containers.reposOf(row.id)) {
			if (link.mode !== "worktree" || locked.has(r.id) || link.prState !== "open" || !link.prNumber) continue;
			const pr = await read(r, link.prNumber);
			if (pr.state !== link.prState || pr.number !== link.prNumber || pr.mergeable !== (link.prMergeable ?? null))
				await containers.recordPr(row.workspaceId, row.slug, r.id, { number: pr.number, url: pr.url, state: pr.state, mergeable: pr.mergeable, baseSha: pr.baseSha }, { name: null, onGitHub: true });
		}
		await containers.refresh(row).catch(() => row);
		const trees = async () => (await containers.reposOf(row.id)).filter(({ link, repo: r }) => link.mode === "worktree" && !locked.has(r.id) && ((link.stats?.commits ?? 0) > 0 || (link.stats?.dirty ?? 0) > 0 || !!link.prNumber));
		let repos = await trees();
		const unpushed = (l: (typeof repos)[number]["link"]) => !!l.stats && !l.stats.removed && l.stats.commits > 0 && !(l.stats.pushed && l.stats.unpushed === 0);
		const needsWork = (l: (typeof repos)[number]["link"]) => l.prState !== "merged" && (unpushed(l) || l.prState !== "open");
		if (repos.some((r) => r.link.prState === "merged") && !repos.some((r) => r.link.prState === "open") && !repos.some((r) => needsWork(r.link) && r.link.stats?.commits)) {
			return this.merged(item, row, "Merged by hand; the merge queue moves on.");
		}

		// 2. Prepare: everything pushed, every branch with a pull request. A merge left half done (the runner or Yard
		// restarted under it) is finished by the agent, not thrown away.
		const half = repos.find((r) => r.link.stats?.operation === "merge" && !r.link.stats.removed);
		if (half) return this.resolve(item, row, actor, { slug: half.repo.slug, branch: half.link.branch, base: half.link.base, files: half.link.stats!.conflicted ?? [] }, true);
		const dirty = repos.filter((r) => (r.link.stats?.dirty ?? 0) > 0 && !r.link.stats?.removed);
		if (dirty.length) {
			await this.finish(item, row, "failed", `${dirty.map((r) => r.repo.slug).join(", ")} ${dirty.length === 1 ? "has" : "have"} uncommitted changes. Commit or discard them, then Retry.`);
			return "next";
		}
		// Branches pushed in this step: GitHub works out again whether they merge, so what was read before is stale.
		const pushed = new Set<string>();
		if (repos.some((r) => unpushed(r.link)) || repos.some((r) => r.link.stats?.pushed && !r.link.prState)) {
			item = await this.move(item, row, "preparing");
			for (const r of repos) if (unpushed(r.link)) pushed.add(r.link.id);
			if (pushed.size) await containers.push(row, actor);
			repos = await trees();
			if (repos.some((r) => r.link.stats?.pushed && r.link.prState !== "open" && r.link.prState !== "merged")) await containers.openPrs(row, actor, {});
			repos = await trees();
		}
		const open = repos.filter((r) => r.link.prState === "open" && r.link.prNumber);
		if (!open.length) {
			if (repos.some((r) => r.link.prState === "merged")) return this.merged(item, row, "Merged by hand; the merge queue moves on.");
			await this.finish(item, row, "failed", "There is no open pull request to merge.");
			return "next";
		}

		// 2b. Target: queued to merge into another branch (a staging branch) than its base. The branch is made from the
		// base on GitHub when it is missing, and each pull request is retargeted to it; from then on it is the worktree's
		// base too, so conflicts are merged in from it. GitHub works out again whether they merge.
		if (item.into) {
			const into = item.into;
			const moving = open.filter((r) => r.link.base.replace(/^origin\//, "") !== into);
			if (moving.length) {
				item = await this.move(item, row, "preparing");
				const made: string[] = [];
				for (const r of moving) {
					const fullName = pullsRepo(r.repo);
					const from = r.link.base.replace(/^origin\//, "") || r.repo.defaultBranch;
					if (await ensureBranch(env, token, fullName, into, from)) made.push(`${into} was made from ${from} on ${fullName}`);
					await updatePull(env, token, fullName, r.link.prNumber!, { base: into });
					await db.update(containerRepo).set({ base: `origin/${into}` }).where(eq(containerRepo.id, r.link.id));
				}
				const slugs = moving.map((r) => r.repo.slug).join(", ");
				await this.say(row, `Merge queue: ${slugs} ${moving.length === 1 ? "now merges" : "now merge"} into ${into} instead of ${moving[0]!.link.base.replace(/^origin\//, "")}${made.length ? ` (${made.join("; ")})` : ""}.`);
				this.deps.broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: row.slug, repo: moving[0]!.repo.slug });
				await this.move(item, row, "waiting");
				return this.wait(item);
			}
		}

		// 3. Check: can GitHub merge every one of them? A pull request opened just now is read here, for the first time.
		const states: ((typeof open)[number] & { mergeable: Mergeable })[] = [];
		for (const r of open) {
			const known = pulls.get(`${r.repo.id}:${r.link.prNumber}`);
			const pr = known && known.number === r.link.prNumber ? known : await read(r.repo, r.link.prNumber!);
			states.push({ ...r, mergeable: pushed.has(r.link.id) && known ? "unknown" : (pr.mergeable ?? "unknown") });
		}
		const conflicting = states.filter((s) => s.mergeable === "conflicting");

		// 4. Conflicts: the base is merged in on the runner; what git cannot merge goes to the agent.
		if (conflicting.length) {
			// The chat already says "PR #N … has conflicts" for each of them: the queue does not say it a second time.
			let said = true;
			for (const s of conflicting) said &&= await containers.conflictSaid(row, s.repo.slug, s.link.prNumber!);
			const line = said ? undefined : `Merge queue: ${conflicting.map((s) => s.repo.slug).join(", ")} ${conflicting.length === 1 ? "conflicts" : "conflict"} with the base. Merging the base in.`;
			item = await this.move(item, row, "preparing", line);
			if (conflicting.some((s) => s.link.stats?.removed)) await containers.restoreWorktrees(row);
			const stuck: { slug: string; branch: string; base: string; files: string[] }[] = [];
			let merged = false;
			for (const s of conflicting) {
				const root = { workspaceId: ws.id, scope: "worktree" as const, container: row.slug, repo: s.repo.slug };
				const result = await links.call(ws.runnerId, "git.updateFromBase", { root, base: s.link.base, author, auth: { token, url: s.repo.cloneUrl } }, { timeoutMs: 15 * 60_000 });
				if (result.result === "conflict") stuck.push({ slug: s.repo.slug, branch: s.link.branch, base: s.link.base, files: result.files });
				else merged ||= result.result === "merged";
				if (result.renumbered?.length) await this.say(row, `Merge queue: ${renumberedLine(s.repo.slug, result.renumbered)}`);
			}
			if (merged) await containers.push(await containers.refresh(row).catch(() => row), actor);
			if (!stuck.length) {
				// Pushed: GitHub works out again whether it merges.
				await this.move(item, row, "waiting");
				return this.wait(item);
			}
			return this.resolve(item, row, actor, stuck[0]!, false);
		}
		if (states.some((s) => s.mergeable === "unknown")) {
			item = await this.move(item, row, "waiting");
			return this.wait(item);
		}

		// 4b. CI checks, when the workspace waits for them.
		if (ws.mergeQueueWaitForChecks) {
			if (item.state !== "checks") item = await this.update(item, { checksSince: new Date() });
			item = await this.move(item, row, "checks", item.state === "checks" ? undefined : "Merge queue: waiting for CI checks.");
			const failing: string[] = [];
			let pending = false;
			for (const s of open) {
				const checks = await pullChecks(env, token, pullsRepo(s.repo), pulls.get(`${s.repo.id}:${s.link.prNumber}`)!.headSha);
				if (checks.state === "failed") failing.push(`${s.repo.slug}: ${checks.failing.join(", ")}`);
				pending ||= checks.state === "pending";
			}
			if (failing.length) {
				await this.finish(item, row, "failed", `CI failed in ${failing.join("; ")}.`);
				return "next";
			}
			if (pending) {
				if (Date.now() - (item.checksSince ?? new Date()).getTime() > this.checksTimeoutMs) {
					await this.finish(item, row, "failed", `CI checks did not finish in ${Math.round(this.checksTimeoutMs / 60_000)} minutes.`);
					return "next";
				}
				return this.wait(item);
			}
		}

		// 5. Merge.
		item = await this.move(item, row, "merging");
		try {
			await containers.mergePrs(row, actor, item.method, new Map(states.map((s) => [s.repo.slug, s.mergeable])));
		} catch (err) {
			const code = err instanceof RequestError ? err.code : null;
			// The base moved between asking and merging (someone merged by hand): looked at again.
			if (code === "pr_conflicts" || code === "pr_checking" || code === "pr_not_mergeable") {
				const refusals = (this.refusals.get(item.id) ?? 0) + 1;
				if (code === "pr_not_mergeable" && refusals >= MAX_ERRORS) {
					await this.finish(item, row, "failed", `GitHub refused to merge: ${(err as Error).message.slice(0, 300)}`);
					return "next";
				}
				this.refusals.set(item.id, refusals);
				await this.move(item, row, "waiting");
				this.kick(item.workspaceId, this.backoff(item));
				return "wait";
			}
			throw err;
		}
		return this.merged(item, row, "Merged by the merge queue.");
	}

	/** The project's pull requests are merged: the item is done, and the project closed when that was asked. */
	private async merged(item: ItemRow, row: ContainerRow, line: string): Promise<Step> {
		await this.finish(item, row, "merged", line);
		if (item.closeAfter) {
			const fresh = (await this.deps.containers.byId(row.id)) ?? row;
			await this.deps.containers.close(fresh, { force: false }).catch(async (err) => {
				await this.say(fresh, `Merge queue: the project could not be closed: ${(err instanceof Error ? err.message : String(err)).slice(0, 300)}`);
			});
		}
		return "next";
	}

	/** Gives the agent a turn to resolve the conflicts of one worktree, in the project's first chat, as the person who queued it. */
	private async resolve(item: ItemRow, row: ContainerRow, actor: UserRef, stuck: { slug: string; branch: string; base: string; files: string[] }, inProgress: boolean): Promise<Step> {
		const { chats } = this.deps;
		if (item.attempts >= MAX_ATTEMPTS) {
			const why = this.why.get(item.id);
			const files = stuck.files.length ? ` (${stuck.files.slice(0, 5).join(", ")}${stuck.files.length > 5 ? ", …" : ""})` : "";
			await this.finish(item, row, "failed", `Conflicts in ${stuck.slug}${files} could not be resolved after ${MAX_ATTEMPTS} attempts${why ? `: ${why.replace(/[.\s]+$/, "")}` : ""}. Resolve them in the project, then Retry.`);
			return "next";
		}
		let chatRow = await chats.primary(row.workspaceId, row.id, row.createdBy);
		if (chatRow.closedAt) chatRow = await chats.ensure(row.workspaceId, row.id, actor.id);
		// What conflicts is read again as the request is written: the list the step saw may be from before a push or a fetch.
		const files = await this.conflictsNow(row, stuck, inProgress).catch(() => stuck.files);
		const text = `${buildConflictPrompt({ dir: stuck.slug, branch: stuck.branch, base: stuck.base, files, inProgress })}\n\nThis turn was started by Yard's merge queue, for ${actor.name}. Commit the merge when it is resolved: Yard pushes it and merges the pull request.`;
		// Recorded before the message is sent: a turn that starts and ends before `send` returns is still the queue's.
		const turnId = newId("que");
		this.ended.delete(item.id);
		this.turns.delete(item.id);
		const before = item;
		item = await this.update(item, { state: "resolving", attempts: item.attempts + 1, chatId: chatRow.id, turnId });
		try {
			await chats.send(chatRow, actor, { text, id: turnId }, "chat");
		} catch (err) {
			await this.update(item, { state: before.state, attempts: before.attempts, chatId: before.chatId, turnId: before.turnId });
			throw err;
		}
		await this.say(row, `Merge queue: resolving conflicts in ${stuck.slug} (attempt ${item.attempts} of ${MAX_ATTEMPTS}).`);
		await this.announceAll(row.workspaceId);
		return "wait";
	}

	/** The files of a worktree that conflict now: those of the merge half done in it, or what merging its base would conflict on. */
	private async conflictsNow(row: ContainerRow, stuck: { slug: string; base: string }, inProgress: boolean): Promise<string[]> {
		const { db, links } = this.deps;
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, row.workspaceId));
		if (!ws?.runnerId) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline.");
		const root = { workspaceId: row.workspaceId, scope: "worktree" as const, container: row.slug, repo: stuck.slug };
		if (inProgress) return (await links.call(ws.runnerId, "git.status", { root }, { timeoutMs: 60_000 })).conflicted;
		return (await links.call(ws.runnerId, "git.conflictPreview", { root, base: stuck.base }, { timeoutMs: 60_000 })).files;
	}

	/**
	 * The item's agent was resolving conflicts. Once its chat has nothing running or waiting, the worktrees are
	 * looked at: no merge left half done and nothing uncommitted means it worked, and the item goes on (its fix is
	 * pushed at the next step). `end` is the turn that just ended, when it is the queue's own.
	 */
	private async whileResolving(item: ItemRow, row: ContainerRow, end: TurnEnd | null): Promise<Step> {
		const { chats, containers, db } = this.deps;
		if (item.chatId) {
			if (chats.isRunning(item.chatId) || (await chats.queue(item.chatId)).length) return "wait";
			// The agent's background work still runs: its result comes back as a turn of its own.
			if ((await chats.byId(item.chatId))?.status === "background") return "wait";
		}
		this.ended.delete(item.id);
		const fresh = await containers.refresh(row).catch(() => row);
		const trees = (await containers.reposOf(fresh.id)).filter(({ link }) => link.mode === "worktree" && link.stats && !link.stats.removed);
		const half = trees.find(({ link }) => link.stats!.operation);
		const dirty = trees.find(({ link }) => link.stats!.dirty > 0);
		const question = end ? (end.questions[0]?.question ?? null) : await this.askedSince(item);
		if (question) {
			await this.finish(item, row, "failed", `The agent asked a question while resolving conflicts: ${question.slice(0, 200)} Answer it in the chat, then Retry.`);
			return "next";
		}
		if (!half && !dirty && (!end || end.ok)) {
			await this.update(item, { state: "preparing", chatId: null, turnId: null });
			await this.say(row, "Merge queue: the conflicts are resolved. Pushing and merging.");
			await this.announceAll(row.workspaceId);
			return "again";
		}
		const why = end?.error?.message ?? (half ? `the agent stopped without resolving the conflicts: a ${half.link.stats!.operation} is still half done in ${half.repo.slug}` : dirty ? `the agent stopped without resolving the conflicts: ${dirty.repo.slug} has uncommitted changes` : "the agent stopped without resolving the conflicts");
		this.why.set(item.id, why);
		if (half || dirty) {
			const where = (half ?? dirty)!;
			// Once more, while attempts are left: a merge the agent left half done is finished, not started again.
			if (item.attempts < MAX_ATTEMPTS && half?.link.stats!.operation === "merge") {
				const [actor] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, item.queuedBy));
				if (actor) return this.resolve(item, row, actor, { slug: half.repo.slug, branch: half.link.branch, base: half.link.base, files: half.link.stats!.conflicted ?? [] }, true);
			}
			await this.finish(item, row, "failed", `Conflicts in ${where.repo.slug} could not be resolved: ${why.replace(/[.\s]+$/, "")}. Resolve them in the project, then Retry.`);
			return "next";
		}
		// The tree is clean: whether the conflict is gone is for GitHub to say. Still conflicting, the next step tries
		// again (or, with no attempts left, fails naming the repository and this reason).
		await this.update(item, { state: "preparing", chatId: null, turnId: null });
		return "again";
	}

	/**
	 * The question the agent asked in the item's chat since the queue's resolve message was sent, when its latest
	 * reply asks one. The chat's status is not trusted for this: an earlier turn's unanswered question leaves it at
	 * `awaiting_input`. The item's row was last written when that message was sent.
	 */
	private async askedSince(item: ItemRow): Promise<string | null> {
		if (!item.chatId) return null;
		const [last] = await this.deps.db
			.select({ meta: chatMessage.meta, createdAt: chatMessage.createdAt })
			.from(chatMessage)
			.where(and(eq(chatMessage.chatId, item.chatId), eq(chatMessage.role, "agent")))
			.orderBy(desc(chatMessage.seq))
			.limit(1);
		if (!last || last.createdAt < item.updatedAt) return null;
		return last.meta.questions?.[0]?.question ?? null;
	}

	/** Whether a turn that ended is the item's resolving turn: its message, steered into another turn, or carried on. */
	private isOurs(item: ItemRow, end: TurnEnd): boolean {
		if (item.chatId !== end.chat.id || !item.turnId) return false;
		if (end.itemId === item.turnId || end.steered.includes(item.turnId)) return true;
		return !!end.resumesTurnId && !!this.turns.get(item.id)?.has(end.resumesTurnId);
	}

	/**
	 * A turn ended in a project. The end of the queue's own resolving turn is kept for the item's next step (which
	 * runs in `advance`, never beside it); any turn ending may free the front item, so the queue looks again.
	 */
	private async onTurnEnd(end: TurnEnd): Promise<void> {
		if (!end.chat.containerId) return;
		if (!end.held) {
			const item = await this.item(end.chat.workspaceId, end.chat.containerId, ["resolving"]);
			if (item && this.isOurs(item, end)) {
				const turns = this.turns.get(item.id) ?? new Set();
				turns.add(end.turnId);
				this.turns.set(item.id, turns);
				// Cut off by the runner going away: the engine carries the turn on, and its continuation is the one to wait for.
				if (!end.continues) this.ended.set(item.id, end);
			}
		}
		this.kick(end.chat.workspaceId);
	}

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

/**
 * Must-haves a project's spec still has open that are not blocked by the base branch: 0 once someone accepted it as it
 * is. Open shoulds and nice-to-haves never hold the queue; without priorities every open criterion is a must-have.
 */
export function openUnblocked(row: Pick<ContainerRow, "criteriaAcceptedAt" | "criteriaTotal" | "criteriaDone" | "criteriaSkipped" | "criteriaOpen" | "criteriaBreakdown">): number {
	if (row.criteriaAcceptedAt) return 0;
	const open = criteriaHolding({ done: row.criteriaDone, total: row.criteriaTotal, skipped: row.criteriaSkipped.length, breakdown: row.criteriaBreakdown });
	return Math.max(0, open - row.criteriaOpen.filter((item) => (item.priority ?? "must") === "must" && isBlockedCriterion(item)).length);
}

interface PullRef {
	number?: number;
}

/**
 * What a GitHub webhook is about, for matching it to a queued pull request: its repository, the pull request numbers,
 * branches and commits it names, and whether it says something finished (a check completed, a status that is not
 * pending). Null for events the queue does not follow.
 */
/** A webhook's repository is a connected one, or the parent a connected fork opens its pull requests on. */
const onRepo = (fullName: string) => or(eq(repo.fullName, fullName), and(eq(repo.parent, fullName), eq(repo.pullsToParent, true)));

export function aboutOf(event: string, payload: unknown): { fullName: string; numbers: number[]; branches: string[]; shas: string[]; finished: boolean } | null {
	const p = payload as {
		action?: string;
		repository?: { full_name?: string };
		pull_request?: { number?: number; head?: { ref?: string; sha?: string } };
		check_run?: { status?: string; head_sha?: string; pull_requests?: PullRef[]; check_suite?: { head_branch?: string | null } };
		check_suite?: { status?: string; head_sha?: string; head_branch?: string | null; pull_requests?: PullRef[] };
		sha?: string;
		state?: string;
		branches?: { name?: string }[];
	};
	const fullName = p.repository?.full_name;
	if (!fullName) return null;
	const list = <T>(...values: (T | null | undefined)[]): T[] => values.filter((v): v is T => v !== null && v !== undefined);
	const numbers = (prs: PullRef[] | undefined) => list(...(prs ?? []).map((pr) => pr.number));
	switch (event) {
		case "pull_request":
			return { fullName, numbers: list(p.pull_request?.number), branches: list(p.pull_request?.head?.ref), shas: list(p.pull_request?.head?.sha), finished: true };
		case "check_run":
			return { fullName, numbers: numbers(p.check_run?.pull_requests), branches: list(p.check_run?.check_suite?.head_branch), shas: list(p.check_run?.head_sha), finished: p.action === "completed" || p.check_run?.status === "completed" };
		case "check_suite":
			return { fullName, numbers: numbers(p.check_suite?.pull_requests), branches: list(p.check_suite?.head_branch), shas: list(p.check_suite?.head_sha), finished: p.action === "completed" || p.check_suite?.status === "completed" };
		case "status":
			return { fullName, numbers: [], branches: list(...(p.branches ?? []).map((b) => b.name)), shas: list(p.sha), finished: p.state !== "pending" };
		default:
			return null;
	}
}

/** `renumbered migrations in atlas: 0042_a → 0043_a`: what renumbering after a merge moved, in one line. */
export function renumberedLine(slug: string, moved: { from: string; to: string }[]): string {
	const name = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.sql$/, "");
	return `renumbered ${moved.length === 1 ? "a migration" : "migrations"} in ${slug} after merging the base: ${moved.map((m) => `${name(m.from)} → ${name(m.to)}`).join(", ")}.`;
}

/** The "## Summary" section of a project's report, at most about 1200 characters; null without one. */
export function reportSummary(report: string | null | undefined): string | null {
	const match = report?.match(/^##\s+Summary\s*\n([\s\S]*?)(?=^##?\s|(?![\s\S]))/m);
	const text = match?.[1]?.trim();
	if (!text) return null;
	return text.length > 1200 ? `${text.slice(0, 1200).replace(/\s+\S*$/, "")} …` : text;
}
