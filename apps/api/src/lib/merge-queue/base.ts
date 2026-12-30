import { RequestError, slugify } from "@yard/shared";
import { CreateContainerBody, type MergeQueue as MergeQueueDto, type MergeQueueItem as MergeQueueItemDto, type MergeQueueState } from "@yard/shared/contract";
import { criteriaRanked, holdingWords } from "@yard/shared/ui/app/container-status.ts";
import { and, asc, desc, eq, inArray, isNull, ne, notInArray, sql } from "drizzle-orm";
import { container, containerRepo, mergeQueueItem, user, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { TurnEnd } from "../chat/engine.ts";
import type { ContainerRow } from "../containers.ts";
import { ensureBranch } from "../github/pulls.ts";
import { notify } from "../notify.ts";
import { pullsRepo } from "../repos.ts";
import type { WorkspaceRow } from "../workspace-scope.ts";
import { ACTIVE, HELD, HISTORY, type ItemRow, type Method, mergeNeedsPerson, openUnblocked, type QueuePlace, reportSummary, type UserRef } from "./helpers.ts";

/** The merge queue's state, its reading and its queue operations; advancing it is `steps.ts`, wiring `../merge-queue.ts`. */
export abstract class MergeQueueBase {
	/** Workspaces whose `advance` runs in this process, and those asked to run again once it is done. */
	protected readonly running = new Set<string>();
	protected readonly again = new Set<string>();
	protected readonly timers = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>();
	/** Per item, in memory: how many times it waited in a row (for the backoff), and how many errors in a row. */
	protected readonly waits = new Map<string, number>();
	protected readonly errors = new Map<string, number>();
	/** Merges GitHub refused in a row (branch protection, a review still required): the item fails after `MAX_ERRORS`. */
	protected readonly refusals = new Map<string, number>();
	/** What the item's current step is doing ("Pushing the branch"), for the message when it fails. */
	protected readonly doing = new Map<string, string>();
	/** How the queue's own resolving turn ended, by item, until its next step reads it. */
	protected readonly ended = new Map<string, TurnEnd>();
	/** Agent turns that belong to the item's resolving message: cut off and carried on, the continuation is still its turn. */
	protected readonly turns = new Map<string, Set<string>>();
	/** Why the agent's last attempt did not resolve the conflicts, for the message when the attempts run out. */
	protected readonly why = new Map<string, string>();
	/** Secondary rate limits in a row, by item; and until when the item's chat was told the queue waits for GitHub. */
	protected readonly secondaryLimits = new Map<string, number>();
	protected readonly limitSaid = new Map<string, number>();
	/** The head commits of the item's open pull requests, as last read: GitHub's CI events name the commit. */
	protected readonly heads = new Map<string, Set<string>>();
	/** Per workspace: when a webhook last brought a wake forward (at most once a minute). */
	protected readonly shortened = new Map<string, number>();
	/** Per workspace: no wake before this (GitHub's rate limit holds until then). */
	protected readonly holds = new Map<string, number>();
	protected sweep: (() => void) | null = null;
	protected stopped = false;

	/** Waits while GitHub computes whether a pull request can merge, or while CI runs. Tests shorten them. */
	backoffMs = [5_000, 15_000, 30_000, 60_000, 120_000];
	/** CI checks still running after this long fail the item. */
	checksTimeoutMs = 60 * 60_000;
	/** A webhook wakes the queue this long after it arrives, so a burst of them (one CI run sends many) is one step. */
	webhookDelayMs = 10_000;
	/** Added to a rate-limit wait, so queues do not all call again in the same second. */
	limitJitterMs = 5_000;

	constructor(protected readonly deps: AppDeps) {}

	/** Wakes the queue: `steps.ts`. */
	abstract kick(workspaceId: string, delayMs?: number): void;

	// ---- reading ---------------------------------------------------------------------

	protected async item(workspaceId: string, containerId: string, states: MergeQueueState[] = HELD): Promise<ItemRow | null> {
		const [row] = await this.deps.db
			.select()
			.from(mergeQueueItem)
			.where(and(eq(mergeQueueItem.workspaceId, workspaceId), eq(mergeQueueItem.containerId, containerId), inArray(mergeQueueItem.state, states)))
			.limit(1);
		return row ?? null;
	}

	protected active(workspaceId: string): Promise<ItemRow[]> {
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

	protected async pausedAt(workspaceId: string): Promise<Date | null> {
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
	protected async projectToMergeInto(ws: WorkspaceRow, rows: ContainerRow[], actor: UserRef, title?: string): Promise<{ id: string; slug: string; title: string; branch: string }> {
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

	protected async nextPosition(workspaceId: string): Promise<number> {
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

	/**
	 * Puts the waiting items of the queue in the given order (project ids). Only items still `queued` move: one being
	 * worked on (preparing, resolving, merging…) keeps its place, as its step is under way. The waiting items take the
	 * places they already held, the named ones first in the given order, the others after them as they were. An id
	 * that is not waiting in this workspace's queue is 409 `merge_queue_not_waiting`.
	 */
	async reorder(ws: WorkspaceRow, containerIds: string[], actor: UserRef): Promise<void> {
		const waiting = (await this.active(ws.id)).filter((i) => i.state === "queued");
		const ids = [...new Set(containerIds)];
		const unknown = ids.filter((id) => !waiting.some((i) => i.containerId === id));
		if (unknown.length) throw new RequestError(409, "merge_queue_not_waiting", "Only projects still waiting in the merge queue can be moved.");
		const places = waiting.map((i) => i.position);
		const ordered = [...ids.map((id) => waiting.find((i) => i.containerId === id)!), ...waiting.filter((i) => !ids.includes(i.containerId))];
		let moved = false;
		for (const [n, item] of ordered.entries()) {
			if (item.position === places[n]) continue;
			moved = true;
			await this.deps.db.update(mergeQueueItem).set({ position: places[n]!, updatedAt: new Date() }).where(eq(mergeQueueItem.id, item.id));
		}
		if (!moved) return;
		console.log(JSON.stringify({ tag: "merge_queue_reordered", workspaceId: ws.id, by: actor.id, count: ordered.length }));
		await this.announceAll(ws.id);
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

	protected async containerOf(workspaceId: string, containerId: string): Promise<ContainerRow> {
		const row = await this.deps.containers.byId(containerId);
		if (!row || row.workspaceId !== workspaceId) throw new RequestError(404, "container_not_found");
		return row;
	}

	protected async update(item: ItemRow, values: Partial<ItemRow>): Promise<ItemRow> {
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
	protected async move(item: ItemRow, row: ContainerRow, state: MergeQueueState, line?: string): Promise<ItemRow> {
		if (item.state === state) return item;
		const next = await this.update(item, { state });
		if (line) await this.say(row, line);
		await this.announceAll(row.workspaceId);
		return next;
	}

	/** Ends an item: merged, failed (it stays listed until retried or removed) or removed. */
	protected async finish(item: ItemRow, row: ContainerRow, state: "merged" | "failed" | "removed", line: string): Promise<void> {
		this.waits.delete(item.id);
		this.errors.delete(item.id);
		this.refusals.delete(item.id);
		this.doing.delete(item.id);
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
			if (item.into) for (const target of await this.projectsOn(row.workspaceId, item.into, row.id)) await this.say(target, `Merge queue: “${row.title}” could not be merged into ${item.into}, so this branch does not have it yet. ${line}`);
		}
		await this.announceAll(row.workspaceId);
	}

	/**
	 * The open projects that work on `branch` (other than `except`): a project made to merge queued projects into,
	 * whose chat hears when one of them fails, so it does not look as if they all arrived.
	 */
	protected async projectsOn(workspaceId: string, branch: string, except: string): Promise<ContainerRow[]> {
		try {
			const rows = await this.deps.db
				.selectDistinct({ id: container.id })
				.from(containerRepo)
				.innerJoin(container, eq(container.id, containerRepo.containerId))
				.where(and(eq(container.workspaceId, workspaceId), eq(containerRepo.mode, "worktree"), eq(containerRepo.branch, branch), ne(container.id, except), isNull(container.deletedAt), isNull(container.closedAt)));
			const found: ContainerRow[] = [];
			for (const { id } of rows.slice(0, 5)) {
				const target = await this.deps.containers.byId(id);
				if (target) found.push(target);
			}
			return found;
		} catch (err) {
			console.warn(JSON.stringify({ tag: "merge_queue_target_lookup_failed", workspaceId, branch, error: String(err) }));
			return [];
		}
	}

	/** Every open project of the workspace that is (or just was) in the queue reads its place again: positions moved. */
	protected async announceAll(workspaceId: string): Promise<void> {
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
	protected async say(row: ContainerRow, text: string): Promise<void> {
		const { chats } = this.deps;
		try {
			const open = (await chats.ofContainer(row.id)).filter((c) => c.kind === "main" && !c.closedAt && c.nextSeq > 1);
			const targets = open.length ? open : [await chats.primary(row.workspaceId, row.id, row.createdBy)];
			for (const chatRow of targets) if (!chatRow.closedAt) await chats.post(chatRow, { role: "system", text });
		} catch (err) {
			console.warn(JSON.stringify({ tag: "merge_queue_say_failed", containerId: row.id, error: String(err) }));
		}
	}
}
