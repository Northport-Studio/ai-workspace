import { entityChanged, entityRemoved } from "../entities/systems.ts";
import { noteProjectState } from "../subscriptions.ts";
import { mainWorktreeSlug, isValidContainerSlug, projectHref, RequestError, slugify } from "@yard/shared";
import { attachmentsOf } from "../container-attachments.ts";
import { deleteBlocks, docIds, getBlock, updateBlock } from "@yard/shared/canvas";
import { nextActivity, resetSteps, type AgentActivity } from "@yard/shared/chat";
import { type AgentTodo, type ChatActivity, type ChatBackgroundProcess, type Container, type ContainerStatusEvent } from "@yard/shared/contract";
import { and, asc, count, eq, inArray, isNull, isNotNull, desc, sql } from "drizzle-orm";
import { appConfig, container, containerCheck, containerCriterion, containerRepo, org, repo, user, workspace, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { type ChatRow } from "../chat/engine.ts";
import { settle, subjects } from "../notify.ts";
import { childCountsOf } from "../sub-projects.ts";
import { itemFollows } from "../items/index.ts";
import { normalizeContainerPlan, normalizeProgress, normalizeReview } from "@yard/shared/normalize";
import { readStored } from "../normalized.ts";
import type { WorkspaceRow } from "../workspace-scope.ts";
import { type ContainerRow, withCriterionDefaults } from "./helpers.ts";

/** The live line reaches the pages at most this often. */
const ACTIVITY_MS = 1_000;

/** The rows of `Containers`: reading and storing them, what they show, and telling everyone they changed. */
export abstract class ContainersBase {
	protected readonly refreshing = new Map<string, ReturnType<typeof setTimeout>>();
	/** Runners that answered that they cannot scan a project's checkouts (an older build); said once each. */
	protected readonly scanUnsupported = new Set<string>();
	/** `<containerId>:<repoId>` checkouts of read-only repositories already reported as not adopted. */
	protected readonly adoptRefused = new Set<string>();
	/** `<runnerId>:<workspaceId>` pairs already reported as missing on their runner. */
	protected readonly missingOnRunner = new Set<string>();
	protected prSweep: (() => void) | null = null;
	protected retentionSweep: (() => void) | null = null;
	protected deletingSweep: (() => void) | null = null;
	/** Projects whose files this process is removing now (`remove`), by id: the background half of a delete. */
	protected readonly removals = new Map<string, Promise<void>>();
	/** A pull request of a project changed state (opened, merged, closed). */
	readonly prChanged: ((row: ContainerRow) => void)[] = [];
	/** Container documents edited a moment ago, waiting for the edits to pause (`startOnSpecEdit`). */
	protected readonly specEdits = new Map<string, ReturnType<typeof setTimeout>>();
	/** spec.md of a container document as it was when Yard itself added to its canvas (`yard project note|message`): that edit starts nothing. */
	protected readonly specAtOwnEdit = new Map<string, string>();
	/** What each running agent is doing right now. Live only: gone when the turn ends, never stored. */
	private readonly activity = new Map<string, { now: AgentActivity; sentAt: number; timer: ReturnType<typeof setTimeout> | null }>();
	/** What each project being set up is doing now (`provision`), and the clone it waits for. Live only: gone once it is set up, never stored. */
	protected readonly setupSteps = new Map<string, { text: string; workspaceId: string; clone?: string }>();
	/** Background work still running per project, as last told by its chats: what `container.status` carries. */
	protected readonly backgrounds = new Map<string, ChatBackgroundProcess[]>();
	/** The task of each running agent's plan that is in progress (its working step), to see when the next one begins. Gone with the activity. */
	private readonly workingStep = new Map<string, string | null>();
	/** Who pushed a project's branch from Yard just now (`<container>:<repo>`), so the push line the next measure finds names them. */
	protected readonly pushers = new Map<string, { name: string; at: number }>();
	/** Each project is measured by one refresh at a time (`refresh`). */
	protected readonly measures = new Map<string, Promise<unknown>>();
	/** Per project, how many times in a row its agent was asked to carry on, and the criteria ticked when last asked. */
	protected readonly carryOns = new Map<string, { count: number; done: number }>();
	/** Each project's spec criteria are read by one refresh at a time (`readCriteria`). */
	protected readonly criteriaReads = new Map<string, Promise<unknown>>();
	/** Each project's pull request descriptions are rewritten one run at a time (`syncCriteriaPulls`, `syncTestPulls`). */
	protected readonly criteriaPulls = new Map<string, Promise<void>>();

	constructor(protected readonly deps: AppDeps) {}

	async byId(id: string): Promise<ContainerRow | null> {
		return (await this.deps.db.select().from(container).where(and(eq(container.id, id), isNull(container.deletedAt))))[0] ?? null;
	}

	async bySlug(workspaceId: string, slug: string): Promise<ContainerRow | null> {
		return (await this.deps.db.select().from(container).where(and(eq(container.workspaceId, workspaceId), eq(container.slug, slug), isNull(container.deletedAt))))[0] ?? null;
	}

	/** Open containers. Closed ones are listed separately. */
	async list(workspaceId: string): Promise<ContainerRow[]> {
		const rows = await this.deps.db.select().from(container).where(and(eq(container.workspaceId, workspaceId), isNull(container.deletedAt), isNull(container.closedAt))).orderBy(container.createdAt);
		return Promise.all(rows.map((row) => this.withoutFrame(row)));
	}

	async listClosed(workspaceId: string): Promise<ContainerRow[]> {
		return this.deps.db.select().from(container).where(and(eq(container.workspaceId, workspaceId), isNull(container.deletedAt), isNotNull(container.closedAt))).orderBy(desc(container.closedAt));
	}

	/**
	 * The project's repositories with their branch and pull request rows: its worktrees in the order they deploy (those
	 * with no number after, by name; a follow-up after what it follows). `repo.slug` is the checkout's directory: a follow-up's differs from the repository's (`mainWorktreeSlug`).
	 */
	async reposOf(containerId: string) {
		return (await this.repoRowsOf([containerId])).get(containerId) ?? [];
	}

	/** `reposOf` of many projects in one query, by project. */
	private async repoRowsOf(containerIds: readonly string[]) {
		const byContainer = new Map<string, { link: typeof containerRepo.$inferSelect; repo: typeof repo.$inferSelect }[]>();
		if (!containerIds.length) return byContainer;
		const rows = await this.deps.db.select({ link: containerRepo, repo }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(inArray(containerRepo.containerId, [...containerIds])).orderBy(sql`${containerRepo.deployOrder} nulls last`, repo.slug, sql`${containerRepo.part} nulls first`);
		for (const { link, repo: r } of rows) {
			const list = byContainer.get(link.containerId) ?? [];
			list.push({ link, repo: link.dir ? { ...r, slug: link.dir } : r });
			byContainer.set(link.containerId, list);
		}
		return byContainer;
	}

	async toDto(row: ContainerRow): Promise<Container> {
		return (await this.toDtos([row]))[0]!;
	}

	/**
	 * The `Container` of each row, in order. Each thing a project shows beside its row is read for all of them in one
	 * query, not one per project: listing a workspace's hundreds of projects stays a dozen queries.
	 */
	async toDtos(rows: readonly ContainerRow[]): Promise<Container[]> {
		if (!rows.length) return [];
		const { db, chats } = this.deps;
		const ids = rows.map((r) => r.id);
		const creatorIds = [...new Set(rows.flatMap((r) => (r.createdBy ? [r.createdBy] : [])))];
		const [reposOf, creators, backgrounds, criteria, childCounts, places, apps, attachments] = await Promise.all([
			this.repoRowsOf(ids),
			creatorIds.length ? db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, creatorIds)) : [],
			chats.containerBackgrounds(ids),
			this.storedCriteriaOf(ids),
			childCountsOf(db, ids),
			this.deps.mergeQueue.placesOf(rows),
			db.select({ containerId: appConfig.containerId, n: count() }).from(appConfig).where(and(eq(appConfig.scope, "container"), inArray(appConfig.containerId, ids), eq(appConfig.disabled, false))).groupBy(appConfig.containerId),
			attachmentsOf(db, ids),
		]);
		const primaries = new Map<string, ChatRow>();
		for (const workspaceId of new Set(rows.map((r) => r.workspaceId))) for (const [id, c] of await chats.primaries(workspaceId, rows.filter((r) => r.workspaceId === workspaceId))) primaries.set(id, c);
		const appCounts = new Map(apps.map((a) => [a.containerId, a.n]));
		const creatorOf = new Map(creators.map((u) => [u.id, u]));
		return Promise.all(rows.map((row) => this.dtoOf(row, { repos: reposOf.get(row.id) ?? [], creator: row.createdBy ? creatorOf.get(row.createdBy) : undefined, background: backgrounds.get(row.id) ?? [], criteria: criteria.get(row.id) ?? { ticks: [], lastCheck: null }, chatId: primaries.get(row.id)!.id, childCount: childCounts.get(row.id) ?? { open: 0, total: 0 }, mergeQueue: places.get(row.id) ?? null, projectApps: appCounts.get(row.id) ?? 0, attachments: attachments.get(row.id) ?? [] })));
	}

	private async dtoOf(
		row: ContainerRow,
		read: { repos: Awaited<ReturnType<ContainersBase["reposOf"]>>; creator: { id: string; name: string } | undefined; background: ChatBackgroundProcess[]; criteria: Pick<Container["criteria"], "ticks" | "lastCheck">; chatId: string; childCount: Container["childCount"]; mergeQueue: Container["mergeQueue"]; projectApps: number; attachments: Container["attachments"] },
	): Promise<Container> {
		const { repos, creator } = read;
		return {
			id: row.id,
			workspaceId: row.workspaceId,
			slug: row.slug,
			title: row.title,
			instructions: row.instructions,
			flow: row.flow,
			checkoutMode: row.checkoutMode ?? null,
			status: row.status,
			agentState: row.agentState,
			error: row.error,
			errorAuth: row.errorAuth,
			errorDetail: row.errorDetail ?? null,
			activity: this.activityOf(row),
			setup: this.setupOf(row),
			plan: readStored(normalizeContainerPlan, row.plan)?.todos ?? row.plan,
			background: read.background,
			testRuns: await this.deps.testRuns.forContainer(row.workspaceId, row.id),
			progress: ((p) => (p === undefined ? (row.progress ?? null) : p))(readStored(normalizeProgress, row.progress)),
			reportAt: row.report ? (row.reportAt?.toISOString() ?? null) : null,
			unmanagedWorktrees: row.unmanagedWorktrees ?? [],
			criteria: { done: row.criteriaDone, total: row.criteriaTotal, open: row.criteriaOpen.map(withCriterionDefaults), skipped: row.criteriaSkipped ?? [], breakdown: row.criteriaBreakdown ?? null, acceptedAt: row.criteriaAcceptedAt?.toISOString() ?? null, ...read.criteria },
			chatId: read.chatId,
			blockId: row.blockId,
			links: row.links,
			chatLogBlockId: row.chatLogBlockId,
			specBlockId: row.specBlockId,
			sourceSheetId: row.sourceSheetId,
			sourceDocId: row.sourceDocId,
			linkedItems: row.linkedItems ?? [],
			context: row.context ?? [],
			closedAt: row.closedAt?.toISOString() ?? null,
			deletingAt: row.deletingAt?.toISOString() ?? null,
			readyToMergeAt: row.readyToMergeAt?.toISOString() ?? null,
			parentId: row.parentId ?? null,
			childCount: read.childCount,
			unstarted: row.unstarted,
			convertedAt: row.convertedAt?.toISOString() ?? null,
			agent: { provider: row.provider, model: row.model, effort: row.effort },
			limits: { cpus: row.limitCpus, memoryMb: row.limitMemoryMb, shmMb: row.shmMb },
			verificationDepth: row.verificationDepth ?? null,
			mergeQueue: read.mergeQueue,
			review: row.review ? (({ fingerprint: _read, ...shown }) => shown)((readStored(normalizeReview, row.review) as typeof row.review | null | undefined) ?? row.review) : null,
			repos: repos.map(({ link, repo: r }) => ({
				repoId: r.id,
				slug: r.slug,
				linkId: link.id,
				repoSlug: mainWorktreeSlug(r.slug),
				deployOrder: link.deployOrder,
				followsId: link.followsId,
				part: link.part,
				autoRebase: link.autoRebase,
				fullName: r.fullName,
				mode: link.mode,
				directBranch: link.directBranch ?? null,
				branch: link.branch,
				base: link.base,
				additions: link.stats?.additions ?? 0,
				deletions: link.stats?.deletions ?? 0,
				commits: link.stats?.commits ?? 0,
				dirty: link.stats?.dirty ?? 0,
				pushed: link.stats?.pushed ?? false,
				unpushed: link.stats?.unpushed ?? 0,
				aheadBase: link.stats?.aheadBase ?? 0,
				behindBase: link.stats?.behindBase ?? 0,
				upstreamBehind: link.stats?.upstreamBehind ?? 0,
				operation: link.stats?.operation ?? null,
				conflicted: link.stats?.conflicted ?? [],
				worktreeRemoved: !!link.stats?.removed,
				checkedOut: !!link.stats && !link.stats.removed,
				pr: link.prNumber && link.prUrl && link.prState ? { number: link.prNumber, url: link.prUrl, state: link.prState, mergeable: link.prState === "open" ? (link.prMergeable ?? "unknown") : "unknown", draft: link.prState === "open" && link.prDraft } : null,
			})),
			additions: row.additions,
			deletions: row.deletions,
			projectApps: read.projectApps,
			attachments: read.attachments,
			createdBy: creator ?? null,
			createdAt: row.createdAt.toISOString(),
			updatedAt: row.updatedAt.toISOString(),
		};
	}

	/** Tells everyone in the workspace to read the project again (its place in the merge queue changed). */
	announceRow(row: ContainerRow): void {
		this.announce(row);
	}

	protected announce(row: ContainerRow, deleted = false, tick = false): void {
		const background = this.backgrounds.get(row.id);
		const payload: ContainerStatusEvent = { workspaceId: row.workspaceId, containerId: row.id, slug: row.slug, status: row.status, agentState: row.agentState, error: row.error, errorAuth: row.errorAuth, errorDetail: row.errorDetail ?? null, activity: this.activityOf(row), setup: this.setupOf(row), ...(background ? { background } : {}), ...(tick ? { tick: true } : {}), ...(deleted ? { deleted: true } : {}), ...(row.closedAt ? { closed: true } : {}), ...(row.deletingAt && !deleted ? { deleting: true } : {}) };
		this.deps.broker.publish(`ws:${row.workspaceId}`, "container.status", payload);
		// The project entity changed (renamed, its state): search finds it by its title and slug, open tabs hear
		// `entity.changed`; a tick changes nothing they read. A deleted project also leaves every link it was on.
		if (!tick)
			void (
				deleted
					? entityRemoved(this.deps, row.workspaceId, `project:${row.id}`)
					: entityChanged(this.deps, { workspaceId: row.workspaceId, id: `project:${row.id}`, event: "component.set", search: { title: row.title, body: row.slug, updatedAt: row.updatedAt } })
			).catch(() => {});
		// The project settling into a state is news for its owner and contributors (their unread dots).
		if (!tick && !deleted)
			void noteProjectState(this.deps.db, row)
				.then((news) => news && this.deps.broker.publish(`ws:${row.workspaceId}`, "unread.changed", { workspaceId: row.workspaceId, keys: [`project:${row.id}`] }))
				.catch(() => {});
	}

	/** The step setup is at, while the project is set up: a clone it waits for says how far it is ("Cloning acme/web (42%)"). */
	private setupOf(row: ContainerRow): string | null {
		const step = row.status === "creating" ? this.setupSteps.get(row.id) : undefined;
		if (!step) return null;
		const clone = step.clone ? this.deps.repos.progressOf(row.workspaceId, step.clone) : null;
		return clone ? `${step.text} (${clone.phase === "lfs" ? "LFS files, " : clone.phase === "checkout" ? "checking out, " : ""}${clone.percent}%)` : step.text;
	}

	/** Setup moved on to `text` (null: it is over): everyone looking at the project hears it at once. */
	protected async setupAt(row: ContainerRow, text: string | null, clone?: string): Promise<void> {
		if (text) this.setupSteps.set(row.id, { text, workspaceId: row.workspaceId, ...(clone ? { clone } : {}) });
		else if (!this.setupSteps.delete(row.id)) return;
		const now = await this.byId(row.id).catch(() => null);
		// Only the step moved: a tick. Past setup (draft, ready) the event that moved it on said there is no step already.
		if (now?.status === "creating") this.announce(now, false, true);
	}

	/** The live line of a project whose agent runs. */
	private activityOf(row: ContainerRow): AgentActivity | null {
		return row.agentState === "running" ? (this.activity.get(row.id)?.now ?? null) : null;
	}

	/** A step of the project's turn started or finished: everyone looking at the project hears it, at most once per `ACTIVITY_MS`. */
	protected onActivity(containerId: string, step: ChatActivity): void {
		const entry = this.activity.get(containerId) ?? { now: nextActivity(null, step), sentAt: 0, timer: null };
		entry.now = nextActivity(this.activity.has(containerId) ? entry.now : null, step);
		this.activity.set(containerId, entry);
		this.tickActivity(containerId, entry);
	}

	/** Announces the project's activity, at most once per `ACTIVITY_MS`. */
	private tickActivity(containerId: string, entry: { now: AgentActivity; sentAt: number; timer: ReturnType<typeof setTimeout> | null }): void {
		if (entry.timer) return;
		const send = () => {
			entry.timer = null;
			entry.sentAt = Date.now();
			void this.byId(containerId)
				.then((row) => {
					if (row && row.agentState === "running" && this.activity.get(containerId) === entry) this.announce(row, false, true);
				})
				.catch(() => {});
		};
		const wait = entry.sentAt + ACTIVITY_MS - Date.now();
		if (wait <= 0) send();
		else entry.timer = setTimeout(send, wait);
	}

	protected clearActivity(containerId: string): void {
		const entry = this.activity.get(containerId);
		if (entry?.timer) clearTimeout(entry.timer);
		this.activity.delete(containerId);
		this.workingStep.delete(containerId);
	}

	/** The plan changed: when another task is now in progress, the steps listed so far belonged to the one before and are dropped. */
	protected onPlan(containerId: string, todos: AgentTodo[]): void {
		const task = todos.find((todo) => todo.status === "in_progress")?.text.trim() || null;
		const before = this.workingStep.get(containerId);
		this.workingStep.set(containerId, task);
		if (before === undefined || before === task) return;
		const entry = this.activity.get(containerId);
		if (!entry || entry.now.steps.length === 0) return;
		entry.now = resetSteps(entry.now)!;
		this.tickActivity(containerId, entry);
	}

	protected async set(id: string, values: Partial<ContainerRow>, options: { quiet?: boolean } = {}): Promise<ContainerRow> {
		// A new error (or none) is not a sign-in problem unless it says so.
		if ("error" in values && !("errorAuth" in values)) values = { ...values, errorAuth: false };
		// The detail belongs to the error it came with: a new error (or none) without one clears it.
		if ("error" in values && !("errorDetail" in values)) values = { ...values, errorDetail: null };
		// Ready to merge holds for the work as it was: once its agent works again, it is back among the active projects.
		if (values.agentState === "running" && !("readyToMergeAt" in values)) values = { ...values, readyToMergeAt: null };
		const before = values.status ? (await this.deps.db.select({ status: container.status }).from(container).where(eq(container.id, id)))[0]?.status : undefined;
		const [row] = await this.deps.db.update(container).set(values).where(eq(container.id, id)).returning();
		if (!row) throw new RequestError(404, "container_not_found");
		await this.followItem(row.id);
		if (!options.quiet) this.announce(row);
		if (values.status && before !== row.status) {
			for (const hook of this.statusHooks) void hook(row, before ?? null).catch((err) => console.error(JSON.stringify({ tag: "project_status_hook_failed", containerId: row.id, error: String(err) })));
		}
		return row;
	}

	/** The project's item follows a write to it (dual-write, DM12): its fields, its status, the project topic. Never throws. */
	protected async followItem(containerId: string): Promise<void> {
		await itemFollows(this.deps, { containerId });
	}

	/** Called when a project's status changes (mods' `on: [project.ready]` actions, `lib/mods/project-events.ts`). Never awaited by the change. */
	readonly statusHooks: ((row: ContainerRow, before: ContainerRow["status"] | null) => Promise<void>)[] = [];

	/** The workspace's reviewer on the project's diff (`DiffReviewer`): stored and told to everyone with the project open. */
	setReview(id: string, review: ContainerRow["review"]): Promise<ContainerRow> {
		return this.set(id, { review });
	}

	protected async workspaceOf(row: ContainerRow): Promise<WorkspaceRow> {
		return (await this.deps.db.select().from(workspace).where(eq(workspace.id, row.workspaceId)))[0]!;
	}

	/** The workspace's runner, or a 409 when it cannot be reached. */
	protected runnerOf(ws: WorkspaceRow): string {
		if (ws.status !== "ready" || !ws.runnerId || !this.deps.links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline, so it is read-only.");
		return ws.runnerId;
	}

	protected async freeSlug(workspaceId: string, title: string): Promise<string> {
		const base = slugify(title, 24) || "task";
		for (let i = 0; i < 50; i++) {
			const candidate = i === 0 ? base : `${base}-${i + 1}`;
			if (isValidContainerSlug(candidate) && !(await this.bySlug(workspaceId, candidate))) return candidate;
		}
		return `task-${Date.now().toString(36)}`;
	}

	/** Where in the web app a container is, for notifications. */
	async href(row: ContainerRow): Promise<string> {
		const [place] = await this.deps.db.select({ ws: workspace.slug, org: org.slug }).from(workspace).innerJoin(org, eq(org.id, workspace.orgId)).where(eq(workspace.id, row.workspaceId));
		return place ? projectHref(place.org, place.ws, row.slug) : "/app";
	}

	// ---- direct checkouts --------------------------------------------------------------

	/** The open project holding a workspace's clone directly (`workspace_repo.direct_container_id`); a closed or deleted holder holds nothing. */
	async directHolder(workspaceId: string, repoId: string): Promise<{ id: string; title: string; slug: string } | null> {
		const [held] = await this.deps.db
			.select({ id: container.id, title: container.title, slug: container.slug, closedAt: container.closedAt, deletedAt: container.deletedAt })
			.from(workspaceRepo)
			.innerJoin(container, eq(container.id, workspaceRepo.directContainerId))
			.where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(workspaceRepo.repoId, repoId)));
		return held && !held.closedAt && !held.deletedAt ? { id: held.id, title: held.title, slug: held.slug } : null;
	}

	/** Takes a clone for a project: true when it is now this project's (it was free, held by it already, or held by one that is gone). */
	async claimDirect(workspaceId: string, repoId: string, containerId: string): Promise<boolean> {
		const holder = await this.directHolder(workspaceId, repoId);
		if (holder && holder.id !== containerId) return false;
		const [current] = await this.deps.db.select({ id: workspaceRepo.directContainerId }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(workspaceRepo.repoId, repoId)));
		// Compare-and-set on what was read, so two projects taking a free clone at once cannot both have it.
		const taken = await this.deps.db
			.update(workspaceRepo)
			.set({ directContainerId: containerId })
			.where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(workspaceRepo.repoId, repoId), current?.id ? eq(workspaceRepo.directContainerId, current.id) : isNull(workspaceRepo.directContainerId)))
			.returning({ id: workspaceRepo.repoId });
		return taken.length > 0;
	}

	/** A project lets go of every clone it holds directly (closing, deleting, or a failed create). */
	async releaseDirect(containerId: string): Promise<void> {
		await this.deps.db.update(workspaceRepo).set({ directContainerId: null }).where(eq(workspaceRepo.directContainerId, containerId));
	}
	/** `storedCriteria` of many projects in two queries; a project with neither ticks nor a check is left out. */
	protected async storedCriteriaOf(containerIds: readonly string[]): Promise<Map<string, Pick<Container["criteria"], "ticks" | "lastCheck">>> {
		const { db } = this.deps;
		const byContainer = new Map<string, Pick<Container["criteria"], "ticks" | "lastCheck">>();
		if (!containerIds.length) return byContainer;
		const of = (id: string) => byContainer.get(id) ?? byContainer.set(id, { ticks: [], lastCheck: null }).get(id)!;
		const ticks = await db.select().from(containerCriterion).where(and(inArray(containerCriterion.containerId, [...containerIds]), isNull(containerCriterion.revokedAt))).orderBy(asc(containerCriterion.tickedAt));
		for (const t of ticks) of(t.containerId).ticks!.push({ text: t.text, tickedAt: t.tickedAt.toISOString(), commits: t.commits });
		const lasts = await db.selectDistinctOn([containerCheck.containerId]).from(containerCheck).where(inArray(containerCheck.containerId, [...containerIds])).orderBy(containerCheck.containerId, desc(containerCheck.createdAt));
		for (const last of lasts) of(last.containerId).lastCheck = { command: last.command, ok: last.ok, exitCode: last.exitCode, at: last.createdAt.toISOString(), commits: last.commits };
		return byContainer;
	}

	/** The project's "needs your input", "stopped with an error" and "ready for review" notifications no longer need anyone. */
	protected async settleAsks(containerId: string): Promise<void> {
		await settle(this.deps, subjects.containerInput(containerId));
		await settle(this.deps, subjects.containerError(containerId));
		await settle(this.deps, subjects.containerDone(containerId));
	}

	/** Keeps the canvas block's title in step with the row. */
	protected async syncBlock(row: ContainerRow): Promise<void> {
		const ws = await this.workspaceOf(row);
		if (!row.blockId || !ws.runnerId || !this.deps.links.isOnline(ws.runnerId)) return;
		await this.deps.rooms
			.edit(docIds.workspace(ws.id), ws.runnerId, (doc) => {
				const block = getBlock(doc, row.blockId!);
				if (block?.type === "container" && block.title !== row.title) updateBlock(doc, block.id, { title: row.title });
				if (row.chatLogBlockId) {
					const log = getBlock(doc, row.chatLogBlockId);
					if (log?.type === "chatlog" && log.title !== row.title) updateBlock(doc, log.id, { title: row.title });
				}
			})
			.catch(() => {});
	}

	/** The repositories marked read-only in a workspace: never checked out as a worktree, written to or pushed. */
	async readOnlyRepos(workspaceId: string): Promise<Set<string>> {
		const rows = await this.deps.db.select({ repoId: workspaceRepo.repoId }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(workspaceRepo.readOnly, true)));
		return new Set(rows.map((r) => r.repoId));
	}

	/**
	 * Projects used to have a frame block on the workspace canvas that also held
	 * the list of linked blocks. The first time such a project is touched with
	 * its runner online, the list moves to the row and the frame is deleted.
	 */
	async withoutFrame(row: ContainerRow): Promise<ContainerRow> {
		if (!row.blockId) return row;
		const ws = await this.workspaceOf(row);
		if (!ws.runnerId || !this.deps.links.isOnline(ws.runnerId)) return row;
		try {
			const links = await this.deps.rooms.edit(docIds.workspace(ws.id), ws.runnerId, (doc) => {
				const frame = getBlock(doc, row.blockId!) as { type?: string; links?: string[] } | null;
				if (frame?.type === "container") deleteBlocks(doc, [row.blockId!]);
				return frame?.links ?? [];
			});
			return await this.set(row.id, { blockId: null, links: [...new Set([...row.links, ...links])] }, { quiet: true });
		} catch {
			return row;
		}
	}


	/** Measures the project again (`ContainersMeasure`). */
	abstract refresh(row: ContainerRow): Promise<ContainerRow>;
}
