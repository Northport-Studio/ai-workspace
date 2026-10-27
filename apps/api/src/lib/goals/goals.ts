import { newId, RequestError } from "@yard/shared";
import { addBlock, addDoc, DEFAULT_WIDTH, deleteBlocks, deleteDoc, docIds, docSlugs, getDoc, heightOf, pageFragment, placeNew, readBlocks, readDocs, readSettings, type Block } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown, keepLimits, type LimitRow } from "@yard/shared/doc";
import type { CreateGoalBody, Goal, GoalChange, GoalIteration, GoalPlan, GoalStage, GoalWaiting, GoalWaitingFor, UpdateGoalBody } from "@yard/shared/contract";
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import { agentUsage, chat, chatMessage, container, containerCheck, containerRepo, goal, goalChange, goalIteration, goalStage, mergeQueueItem, repo, user, workspace, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { ACTIVE as QUEUE_ACTIVE } from "../merge-queue.ts";
import type { ChatEngine, ChatRow, TurnEnd } from "../chat/engine.ts";
import type { PromptGoal } from "../chat/prompt.ts";
import type { WorkspaceRow } from "../workspace-scope.ts";
import { GoalDriver } from "./driver.ts";
import { autopilotApps } from "./goal-apps.ts";
import { Stages } from "./stages.ts";
import { countDecisions, goalFingerprint, type GoalSnapshot, goalPage, MAX_STALLS, goalSlug, goalTitle, type NextStep, nextStep, normalizePlan, planDiff, removeSection } from "./model.ts";
import { placeFieldsOf } from "../chat/entities/of-body.ts";
import { criteriaHolding } from "@yard/shared/ui/app/container-status.ts";

export type GoalRow = typeof goal.$inferSelect;
type StageRow = typeof goalStage.$inferSelect;
type ChangeRow = typeof goalChange.$inferSelect;
type IterationRow = typeof goalIteration.$inferSelect;
type UserRef = { id: string; name: string; email: string };

/** How long a new goal waits for the runner to write goal.md's file before its first message is sent. */
const DOC_FILE_WAIT_MS = 10_000;
/** Changes older than this are not listed on the goal (their rows stay). */
const CHANGES_SHOWN_MS = 14 * 24 * 3_600_000;

/** A goal's agent is a block chat whose block id is the goal's id. */
export const isGoalChat = (row: Pick<ChatRow, "blockId" | "containerId">): boolean => !row.containerId && !!row.blockId?.startsWith("gol_");

/**
 * Goals: a sentence an agent carries to the end. The goal's chat is its agent (a block chat whose block is the goal),
 * goal.md is a doc of the workspace, and each stage is an ordinary project (`container.goalId`). Every change is told as
 * `goals.changed` on the workspace channel.
 */
export class Goals {
	readonly stages: Stages;
	/** What carries every open goal on between turns. */
	readonly driver: GoalDriver;
	/** goal.md's Limits as each goal chat's running turn found them (by chat id): what the turn may not change. */
	readonly #limitsAtStart = new Map<string, LimitRow[]>();

	constructor(
		private readonly deps: AppDeps,
		private readonly chats: ChatEngine,
	) {
		this.stages = new Stages(deps, this);
		this.driver = new GoalDriver(deps, this);
	}

	install(): void {
		this.stages.install();
		this.driver.install();
		// Autopilot saves the turn's app changes first, so the goal's state below sees what still waits.
		this.chats.turnEnded.push((end) => autopilotApps(this.deps, this, end));
		this.chats.turnEnded.push((end) => this.onTurnEnd(end));
		this.chats.statusChanged.push(async (row, status) => {
			if (!isGoalChat(row) || status !== "running") return;
			const [before] = await this.deps.db.select().from(goal).where(eq(goal.id, row.blockId!));
			await this.deps.db
				.update(goal)
				.set({ state: "running" })
				.where(and(eq(goal.id, row.blockId!), inArray(goal.state, ["waiting", "error"])));
			// A turn the driver did not start (the person answered, or wrote a note): an iteration of its own.
			if (before && !before.closedAt && !(await this.openIteration(before.id))) await this.openIterationFor(before, before.state === "waiting" ? "answered" : "note", null);
			this.changedById(row.blockId!);
		});
	}

	changed(workspaceId: string, goalId?: string): void {
		this.deps.broker.publish(`ws:${workspaceId}`, "goals.changed", { workspaceId, ...(goalId ? { goalId } : {}) });
	}

	private changedById(goalId: string): void {
		void this.deps.db
			.select({ workspaceId: goal.workspaceId })
			.from(goal)
			.where(eq(goal.id, goalId))
			.then(([row]) => row && this.changed(row.workspaceId, goalId))
			.catch(() => {});
	}

	/** A goal of the workspace, or 404. */
	async row(goalId: string): Promise<GoalRow> {
		const [row] = await this.deps.db.select().from(goal).where(eq(goal.id, goalId));
		if (!row) throw new RequestError(404, "goal_not_found");
		return row;
	}

	/** The goal a chat is the agent of; null for any other chat. */
	async ofChat(row: Pick<ChatRow, "blockId" | "containerId">): Promise<GoalRow | null> {
		if (!isGoalChat(row)) return null;
		return (await this.deps.db.select().from(goal).where(eq(goal.id, row.blockId!)))[0] ?? null;
	}

	/** The goal a project builds a stage of; null for any other project. */
	async ofContainer(containerId: string): Promise<{ goal: GoalRow; stage: StageRow } | null> {
		const [row] = await this.deps.db.select({ goal, stage: goalStage }).from(goalStage).innerJoin(goal, eq(goal.id, goalStage.goalId)).where(eq(goalStage.containerId, containerId));
		return row ?? null;
	}

	private async runnerOf(workspaceId: string): Promise<string | null> {
		const [ws] = await this.deps.db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, workspaceId));
		return ws?.runnerId && this.deps.links.isOnline(ws.runnerId) ? ws.runnerId : null;
	}

	/** Where goal.md is: the workspace's document, its page id, and its file from the workspace home. Null when it is gone or the runner is away. */
	async docPlace(row: GoalRow): Promise<{ homeDocId: string; docId: string; title: string; file: string; runnerId: string } | null> {
		if (!row.docId) return null;
		const runnerId = await this.runnerOf(row.workspaceId);
		if (!runnerId) return null;
		const docId = row.docId;
		const homeDocId = docIds.workspace(row.workspaceId);
		return this.deps.rooms
			.read(homeDocId, runnerId, (doc) => {
				const meta = getDoc(doc, docId);
				if (!meta) return null;
				return { homeDocId, docId, title: meta.title || "goal", file: `docs/${docSlugs(readDocs(doc)).get(docId)}.md`, runnerId };
			})
			.catch(() => null);
	}

	/** goal.md as Markdown, as the API's replica has it; null when it cannot be read. */
	async readDoc(row: GoalRow): Promise<string | null> {
		const place = await this.docPlace(row);
		if (!place) return null;
		return this.deps.rooms.read(place.homeDocId, place.runnerId, (doc) => fragmentToMarkdown(pageFragment(doc, place.docId))).catch(() => null);
	}

	// ---- reading ----------------------------------------------------------------------------------

	/** Agent time and cost over the goal's chat and the chats of every project of its stages. */
	async usage(row: GoalRow): Promise<Goal["usage"]> {
		const projects = await this.deps.db.select({ id: container.id }).from(container).where(eq(container.goalId, row.id));
		const chats = projects.length ? await this.deps.db.select({ id: chat.id }).from(chat).where(inArray(chat.containerId, projects.map((p) => p.id))) : [];
		const ids = [...(row.chatId ? [row.chatId] : []), ...chats.map((c) => c.id)];
		if (!ids.length) return { agentMs: 0, costUsd: 0, turns: 0 };
		const [sum] = await this.deps.db
			.select({ ms: sql<number>`coalesce(sum(${agentUsage.durationMs}), 0)::float8`, cost: sql<number>`coalesce(sum(${agentUsage.costUsd}), 0)::float8`, n: sql<number>`count(*)::int` })
			.from(agentUsage)
			.where(inArray(agentUsage.chatId, ids));
		return { agentMs: Number(sum?.ms ?? 0), costUsd: Math.round(Number(sum?.cost ?? 0) * 100) / 100, turns: sum?.n ?? 0 };
	}

	private async stagesOf(goalId: string): Promise<GoalStage[]> {
		const rows = await this.deps.db
			.select({ stage: goalStage, ctr: { id: container.id, slug: container.slug, title: container.title, progress: container.progress, criteriaDone: container.criteriaDone } })
			.from(goalStage)
			.leftJoin(container, eq(container.id, goalStage.containerId))
			.where(eq(goalStage.goalId, goalId))
			.orderBy(goalStage.index);
		const ids = rows.flatMap((r) => (r.ctr?.id ? [r.ctr.id] : []));
		const branches = ids.length ? await this.deps.db.select({ containerId: containerRepo.containerId, branch: containerRepo.branch }).from(containerRepo).where(inArray(containerRepo.containerId, ids)) : [];
		return rows.map(({ stage, ctr }) => {
			const steps = ctr?.progress?.phases.flatMap((p) => p.steps) ?? [];
			const current = steps.find((s) => s.status === "in_progress") ?? steps.find((s) => s.status === "pending");
			return {
				id: stage.id,
				index: stage.index,
				title: stage.title,
				state: stage.state,
				criteria: stage.criteria,
				criteriaDone: stage.state === "done" ? stage.criteria.length : Math.min(ctr?.criteriaDone ?? 0, stage.criteria.length),
				containerId: ctr?.id ?? null,
				containerSlug: ctr?.slug ?? null,
				containerTitle: ctr?.title ?? null,
				branch: branches.find((b) => b.containerId === ctr?.id)?.branch ?? null,
				tag: stage.tag,
				commit: stage.commit,
				doneAt: stage.doneAt?.toISOString() ?? null,
				pausedAtStep: stage.pausedAtStep,
				stepsDone: ctr?.progress ? steps.filter((s) => s.status === "done").length : null,
				stepsTotal: ctr?.progress ? steps.length : null,
				currentStep: current?.text ?? null,
			};
		});
	}

	private changeDto(row: ChangeRow): GoalChange {
		return { id: row.id, kind: row.kind, summary: row.summary, diff: row.diff, heading: row.undo.heading ?? null, chatMessageId: row.chatMessageId, createdAt: row.createdAt.toISOString(), undoneAt: row.undoneAt?.toISOString() ?? null };
	}

	/** App changes proposed in the goal's chat and its stages' chats that nobody saved or skipped yet. */
	async pendingApps(row: GoalRow): Promise<{ chatId: string; messageId: string; index: number; containerId: string | null }[]> {
		const projects = await this.deps.db.select({ id: container.id }).from(container).where(eq(container.goalId, row.id));
		const chats = projects.length ? await this.deps.db.select({ id: chat.id, containerId: chat.containerId }).from(chat).where(inArray(chat.containerId, projects.map((p) => p.id))) : [];
		const all = [...(row.chatId ? [{ id: row.chatId, containerId: null as string | null }] : []), ...chats];
		if (!all.length) return [];
		const messages = await this.deps.db
			.select({ id: chatMessage.id, chatId: chatMessage.chatId, meta: chatMessage.meta })
			.from(chatMessage)
			.where(and(inArray(chatMessage.chatId, all.map((c) => c.id)), eq(chatMessage.role, "agent"), sql`${chatMessage.meta}->'actions' @> '[{"kind":"app"}]'::jsonb`))
			.orderBy(desc(chatMessage.seq))
			.limit(50);
		const out: { chatId: string; messageId: string; index: number; containerId: string | null }[] = [];
		for (const m of messages) {
			const saved = new Set((m.meta?.appsSaved ?? []).map((s) => s.index));
			const skipped = new Set(m.meta?.appsSkipped ?? []);
			(m.meta?.actions ?? []).forEach((action, index) => {
				if (action.kind === "app" && !saved.has(index) && !skipped.has(index)) out.push({ chatId: m.chatId, messageId: m.id, index, containerId: all.find((c) => c.id === m.chatId)?.containerId ?? null });
			});
		}
		return out;
	}

	/** The goal as the page and the canvas block show it. `full`: also read goal.md (for one goal, not a list). */
	async describe(row: GoalRow, full = true): Promise<Goal> {
		const { db } = this.deps;
		const people = await this.names([row.createdBy, row.pausedBy]);
		const repoRows = row.repos.length ? await db.select({ id: repo.id, slug: repo.slug }).from(repo).where(inArray(repo.id, row.repos.map((r) => r.repoId))) : [];
		const stages = await this.stagesOf(row.id);
		const changes = await db
			.select()
			.from(goalChange)
			.where(and(eq(goalChange.goalId, row.id), gt(goalChange.createdAt, new Date(Date.now() - CHANGES_SHOWN_MS))))
			.orderBy(desc(goalChange.createdAt))
			.limit(50);
		const questions = row.chatId ? await this.chats.openQuestions(row.chatId) : [];
		const apps = await this.pendingApps(row);
		const decisions = full ? await this.readDoc(row).then((page) => (page === null ? null : countDecisions(page))) : null;
		const iterations = await this.iterationsOf(row.id, full ? 20 : 1);
		const step = nextStep(await this.snapshot(row, { questions: questions.length, appChanges: apps.length, decisions, last: iterations[0] ?? null }));
		const waiting: GoalWaiting[] = [];
		for (const q of questions) waiting.push({ kind: "question", title: q.question, detail: "The goal agent waits for your answer" });
		if (apps.length) waiting.push({ kind: "apps", title: `${apps.length} app change${apps.length === 1 ? "" : "s"} to approve`, detail: "Apps · waits for your OK" });
		if (row.phase === "design" && row.designRound > 0 && !row.designKeptAt) waiting.push({ kind: "design", title: "Review the design", detail: `Design · round ${row.designRound} is ready to comment on` });
		const readyToMerge = step.kind === "wait" && step.for === "merge" ? (stages.find((s) => s.state === "building")?.index ?? null) : null;
		if (readyToMerge !== null) waiting.push({ kind: "merge", title: `Stage ${readyToMerge} is ready to merge`, detail: "Stages · its project is done; Merge queues it" });
		const building = stages.find((s) => s.state === "building" || s.state === "paused");
		const lastStage = building ?? [...stages].reverse().find((s) => s.containerId);
		const [check] = lastStage?.containerId ? await db.select().from(containerCheck).where(eq(containerCheck.containerId, lastStage.containerId)).orderBy(desc(containerCheck.createdAt)).limit(1) : [];
		const met = stages.filter((s) => s.state !== "rolled-back").reduce((n, s) => n + s.criteriaDone, 0);
		const total = stages.filter((s) => s.state !== "rolled-back").reduce((n, s) => n + s.criteria.length, 0);
		return {
			id: row.id,
			workspaceId: row.workspaceId,
			slug: row.slug,
			title: row.title,
			statement: row.statement,
			autonomy: row.autonomy,
			alwaysAsk: row.alwaysAsk,
			phase: row.phase,
			state: row.state,
			pausedAt: row.pausedAt?.toISOString() ?? null,
			pausedBy: row.pausedBy ? (people.get(row.pausedBy) ?? null) : null,
			chatId: row.chatId,
			docId: row.docId,
			repos: row.repos.map((r) => ({ repoId: r.repoId, slug: repoRows.find((x) => x.id === r.repoId)?.slug ?? r.repoId, branch: r.branch })),
			health: row.health,
			healthText: row.healthText,
			healthAt: row.healthAt?.toISOString() ?? null,
			designRound: row.designRound,
			designKeptAt: row.designKeptAt?.toISOString() ?? null,
			createdBy: row.createdBy ? (people.get(row.createdBy) ?? null) : null,
			createdAt: row.createdAt.toISOString(),
			updatedAt: row.updatedAt.toISOString(),
			closedAt: row.closedAt?.toISOString() ?? null,
			stages,
			changes: changes.map((c) => this.changeDto(c)),
			usage: await this.usage(row),
			criteria: { met, total },
			openQuestion: questions[0]?.question ?? null,
			needsYou: row.state !== "paused" && waiting.length > 0,
			appChanges: apps.length,
			decisions,
			waiting,
			lastCheck: check ? { branch: lastStage?.branch ?? null, command: check.command, ok: check.ok, at: check.createdAt.toISOString() } : null,
			iteration: iterations[0] ? this.iterationDto(iterations[0]) : null,
			iterations: full ? iterations.map((i) => this.iterationDto(i)) : [],
			waitingFor: waitingFor(row, step),
			stalls: row.stalls,
			readyToMerge,
		};
	}

	// ---- iterations and the driver's view ---------------------------------------------------------

	private iterationDto(row: IterationRow): GoalIteration {
		return { id: row.id, index: row.index, reason: row.reason, detail: row.detail, phase: row.phase, summary: row.summary, startedAt: row.startedAt.toISOString(), endedAt: row.endedAt?.toISOString() ?? null, outcome: row.outcome, running: !row.endedAt };
	}

	/** The goal's last iterations, newest first. */
	async iterationsOf(goalId: string, limit: number): Promise<IterationRow[]> {
		return this.deps.db.select().from(goalIteration).where(eq(goalIteration.goalId, goalId)).orderBy(desc(goalIteration.index)).limit(limit);
	}

	/** The iteration not ended yet, if any. */
	async openIteration(goalId: string): Promise<IterationRow | null> {
		const [row] = await this.deps.db.select().from(goalIteration).where(and(eq(goalIteration.goalId, goalId), isNull(goalIteration.endedAt))).orderBy(desc(goalIteration.index)).limit(1);
		return row ?? null;
	}

	/**
	 * Opens an iteration: its number, why it started, and the goal as it stands (to tell at its end whether it changed
	 * anything). An iteration still open is ended first, as superseded by this one.
	 */
	async openIterationFor(row: GoalRow, reason: GoalIteration["reason"], detail: string | null, turnId: string | null = null): Promise<IterationRow> {
		const { db } = this.deps;
		const open = await this.openIteration(row.id);
		if (open) await db.update(goalIteration).set({ endedAt: new Date(), outcome: open.outcome ?? "progress" }).where(eq(goalIteration.id, open.id));
		const [last] = await this.iterationsOf(row.id, 1);
		const [made] = await db
			.insert(goalIteration)
			.values({ goalId: row.id, index: (last?.index ?? 0) + 1, reason, detail: detail?.slice(0, 300) ?? null, phase: row.phase, turnId, fingerprint: await this.fingerprint(row) })
			.returning();
		this.changed(row.workspaceId, row.id);
		return made!;
	}

	/** Ends an iteration: what its turn did, and how it ended. */
	async endIteration(iteration: IterationRow, outcome: NonNullable<IterationRow["outcome"]>, summary: string | null): Promise<void> {
		await this.deps.db.update(goalIteration).set({ endedAt: new Date(), outcome, summary: summary?.slice(0, 300) ?? null }).where(eq(goalIteration.id, iteration.id));
	}

	/** The goal as it stands, in one string: an iteration that ends where it started changed nothing. */
	async fingerprint(row: GoalRow): Promise<string> {
		const [fresh] = await this.deps.db.select().from(goal).where(eq(goal.id, row.id));
		const g = fresh ?? row;
		const page = await this.readDoc(g);
		const d = page === null ? null : countDecisions(page);
		const stages = await this.deps.db.select({ index: goalStage.index, title: goalStage.title, state: goalStage.state, criteria: goalStage.criteria }).from(goalStage).where(eq(goalStage.goalId, g.id)).orderBy(goalStage.index);
		const [changes] = await this.deps.db.select({ n: sql<number>`count(*)::int` }).from(goalChange).where(eq(goalChange.goalId, g.id));
		return goalFingerprint({
			phase: g.phase,
			designRound: g.designRound,
			designKept: !!g.designKeptAt,
			decisions: d ? { decided: d.decided, open: d.open, total: d.total } : null,
			stages: stages.map((s) => ({ index: s.index, title: s.title, state: s.state, criteria: s.criteria.length })),
			changes: changes?.n ?? 0,
			health: g.health,
			healthText: g.healthText,
			repos: g.repos.length,
			appChanges: (await this.pendingApps(g)).length,
		});
	}

	/**
	 * What the driver decides from (see `nextStep`): the goal, its chat, goal.md's counts, and each live stage with its
	 * project's agent state, criteria, pull requests and place in the merge queue. What the caller read already is
	 * passed in.
	 */
	async snapshot(row: GoalRow, known: { questions?: number; appChanges?: number; decisions?: ReturnType<typeof countDecisions> | null; last?: IterationRow | null } = {}): Promise<GoalSnapshot> {
		const { db } = this.deps;
		const stageRows = await db.select({ stage: goalStage, ctr: container }).from(goalStage).leftJoin(container, eq(container.id, goalStage.containerId)).where(eq(goalStage.goalId, row.id)).orderBy(goalStage.index);
		const ids = stageRows.flatMap((r) => (r.ctr ? [r.ctr.id] : []));
		const links = ids.length ? await db.select({ containerId: containerRepo.containerId, prState: containerRepo.prState, mode: containerRepo.mode }).from(containerRepo).where(inArray(containerRepo.containerId, ids)) : [];
		const queued = ids.length ? await db.select({ containerId: mergeQueueItem.containerId }).from(mergeQueueItem).where(and(inArray(mergeQueueItem.containerId, ids), inArray(mergeQueueItem.state, QUEUE_ACTIVE))) : [];
		const stages: GoalSnapshot["stages"] = stageRows.map(({ stage, ctr }) => ({
			index: stage.index,
			state: stage.state,
			project:
				ctr && !ctr.closedAt
					? {
							agentState: ctr.agentState,
							done: ctr.status === "done",
							criteriaLeft: ctr.criteriaAcceptedAt ? 0 : criteriaHolding({ done: ctr.criteriaDone, total: ctr.criteriaTotal, skipped: ctr.criteriaSkipped.length, breakdown: ctr.criteriaBreakdown }),
							criteriaTotal: ctr.criteriaTotal,
							prs: links.filter((l) => l.containerId === ctr.id && l.mode === "worktree").map((l) => l.prState ?? null),
							queued: queued.some((q) => q.containerId === ctr.id),
							idleSince: ctr.updatedAt.getTime(),
						}
					: null,
		}));
		const decisions = known.decisions !== undefined ? known.decisions : await this.readDoc(row).then((page) => (page === null ? null : countDecisions(page)));
		const last = known.last !== undefined ? known.last : ((await this.iterationsOf(row.id, 1))[0] ?? null);
		const liveStages = stageRows.filter((r) => r.stage.state !== "rolled-back");
		return {
			autonomy: row.autonomy,
			phase: row.phase,
			state: row.state,
			closed: !!row.closedAt,
			alwaysAsk: row.alwaysAsk.map((a) => a.kind),
			hasRepo: row.repos.length > 0,
			designRound: row.designRound,
			designKept: !!row.designKeptAt,
			designRoundAt: row.designRoundAt?.getTime() ?? null,
			openDecisions: decisions ? decisions.open : null,
			questions: known.questions ?? (row.chatId ? (await this.chats.openQuestions(row.chatId)).length : 0),
			appChanges: known.appChanges ?? (await this.pendingApps(row)).length,
			chatBusy: !!row.chatId && this.chats.liveState(row.chatId) !== null,
			stages,
			criteria: { met: liveStages.reduce((n, r) => n + (r.stage.state === "done" ? r.stage.criteria.length : Math.min(r.ctr?.criteriaDone ?? 0, r.stage.criteria.length)), 0), total: liveStages.reduce((n, r) => n + r.stage.criteria.length, 0) },
			stalls: row.stalls,
			last: last ? { reason: last.reason, startedAt: last.startedAt.getTime(), ended: !!last.endedAt } : null,
			now: Date.now(),
		};
	}

	async get(goalId: string): Promise<Goal> {
		return this.describe(await this.row(goalId));
	}

	/** The open goals of a workspace, newest first, without goal.md's counts. */
	async list(workspaceId: string): Promise<Goal[]> {
		const rows = await this.deps.db.select().from(goal).where(and(eq(goal.workspaceId, workspaceId), isNull(goal.closedAt))).orderBy(desc(goal.createdAt));
		return Promise.all(rows.map((row) => this.describe(row, false)));
	}

	private async names(ids: (string | null)[]): Promise<Map<string, { id: string; name: string }>> {
		const wanted = [...new Set(ids.filter((id): id is string => !!id))];
		const rows = wanted.length ? await this.deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, wanted)) : [];
		return new Map(rows.map((r) => [r.id, r]));
	}

	// ---- making and changing ----------------------------------------------------------------------

	/**
	 * Sets a goal: its row, goal.md (a doc of the workspace, holding the sentence and one section per area with an empty
	 * Decisions block), its block on the workspace's Main canvas (unless `placeBlock` is false: the composer places it on
	 * the canvas it was opened from), its chat (a block chat whose block is the goal), and the sentence as the chat's first message,
	 * with the context the composer gave. The caller has checked edit rights and that `runnerId` is live.
	 *
	 * A failure partway leaves no half-made goal. When goal.md, the block or the chat cannot be made, what was made is
	 * taken out again (`undoCreate`) and the error says which step failed, so the person can try again. The goal stands
	 * without its first iteration (the driver opens one). Once the first message is sent the agent works on the goal, so
	 * it is kept: a failed send marks it `error`, and a failed read-back answers what can still be read (`readBack`).
	 */
	async create(ws: WorkspaceRow, runnerId: string, creator: UserRef, given: z.infer<typeof CreateGoalBody>): Promise<Goal> {
		// Blocks, docs and canvases given as things are sent with the goal's first message as it reads them.
		const body = placeFieldsOf(given, { own: false });
		const { db, rooms, agents } = this.deps;
		// Told now, rather than as a failed first turn of a goal that already exists.
		await agents.resolve(creator.id, body, await agents.defaultsFor(ws));
		const homeDocId = docIds.workspace(ws.id);
		const mounted = await db.select({ repoId: workspaceRepo.repoId }).from(workspaceRepo).where(eq(workspaceRepo.workspaceId, ws.id));
		for (const r of body.repos ?? []) if (!mounted.some((m) => m.repoId === r.repoId)) throw new RequestError(404, "repo_not_found", "That repository is not mounted in this workspace.");

		const statement = body.statement.trim();
		const title = body.title?.trim() || goalTitle(statement);
		const taken = new Set((await db.select({ slug: goal.slug }).from(goal).where(eq(goal.workspaceId, ws.id))).map((r) => r.slug));
		const slug = goalSlug(title, (s) => taken.has(s));
		const [made] = await db
			.insert(goal)
			.values({ workspaceId: ws.id, slug, title, statement, autonomy: body.autonomy, alwaysAsk: body.alwaysAsk, phase: "decisions", state: "running", repos: [...new Map((body.repos ?? []).map((r) => [r.repoId, { repoId: r.repoId, branch: r.branch ?? null }])).values()], createdBy: creator.id })
			.returning();
		// Everything after the row is undone when a step fails, so a failed goal leaves no goal.md, block or chat behind.
		// The ids are picked here, so the undo finds goal.md and the block even when an edit landed and then threw.
		const docId = newId("doc");
		const blockId = body.placeBlock !== false ? newId("blk") : null;
		let step = "goal.md";
		let doc: { id: string; file: string } | null = null;
		let chatRow: ChatRow | null = null;
		let row: GoalRow | undefined;
		try {
			// Made apart from goal.md: a Yjs edit is not undone when its callback throws, so a failed block leaves no goal.md behind.
			doc = await rooms.edit(homeDocId, runnerId, (ydoc) => {
				const meta = addDoc(ydoc, { id: docId, title: `${title}: goal`, by: creator.name, byId: creator.id });
				applyMarkdownToFragment(pageFragment(ydoc, meta.id), goalPage(statement), "api");
				return { id: meta.id, file: `docs/${docSlugs(readDocs(ydoc)).get(meta.id)}.md` };
			});
			// The Main canvas shows the goal as itself (status, stages, Open the goal), not only as its doc.
			if (blockId) {
				step = "block";
				await rooms.edit(homeDocId, runnerId, (ydoc) => {
					const w = DEFAULT_WIDTH.goal;
					const spot = placeNew(readBlocks(ydoc), w, heightOf({ type: "goal", x: 0, y: 0, w } as Block), readSettings(ydoc).layout);
					addBlock(ydoc, { id: blockId, type: "goal", x: spot.x, y: spot.y, w, goalId: made!.id, title: title.slice(0, 200), by: creator.name.trim().split(/\s+/)[0] || "You", byId: creator.id }, "api");
				});
			}
			step = "chat";
			chatRow = await this.chats.ensureBlock(ws.id, null, made!.id, creator.id, title);
			[row] = await db.update(goal).set({ chatId: chatRow.id, docId: doc.id }).where(eq(goal.id, made!.id)).returning();
		} catch (err) {
			console.error(JSON.stringify({ tag: "goal_create_failed", workspaceId: ws.id, goalId: made!.id, step, error: String(err), stack: (err as Error).stack }));
			await this.undoCreate(ws.id, made!.id, runnerId, homeDocId, docId, blockId);
			if (err instanceof RequestError) throw err;
			throw new RequestError(500, "goal_not_created", `The goal could not be set (${step === "goal.md" ? "goal.md could not be written" : step === "block" ? "its block could not be placed on the canvas" : "its chat could not be made"}). Nothing was kept; try again.`);
		}
		this.changed(ws.id, row!.id);
		await this.waitForFile(runnerId, ws.id, doc.file);
		// The goal stands without it: the driver opens an iteration on its next look.
		await this.openIterationFor(row!, "first", "The goal was set").catch((err) => console.error(JSON.stringify({ tag: "goal_iteration_failed", goalId: row!.id, error: String(err) })));
		try {
			await this.chats.send(chatRow!, creator, {
				text: statement,
				contextBlocks: body.blocks ?? [],
				attachments: body.attachments ?? [],
				...(body.contextDocs?.length ? { contextDocs: body.contextDocs } : {}),
				...(body.contextCanvases?.length ? { contextCanvases: body.contextCanvases } : {}),
				...(body.context?.length ? { context: body.context } : {}),
				...(body.contextPaths?.length ? { contextPaths: body.contextPaths } : {}),
				provider: body.provider,
				model: body.model,
				effort: body.effort,
			});
		} catch (err) {
			await db.update(goal).set({ state: "error" }).where(eq(goal.id, row!.id));
			console.error(JSON.stringify({ tag: "goal_first_message_failed", goalId: row!.id, error: String(err) }));
		}
		return this.readBack(row!);
	}

	/**
	 * The goal just set, once its first message went out: the agent works on it, so it is kept whatever happens here.
	 * When the full read fails, the goal as the list shows it; when that fails too, an error that says the goal is there.
	 */
	private async readBack(row: GoalRow): Promise<Goal> {
		try {
			return await this.get(row.id);
		} catch (err) {
			console.error(JSON.stringify({ tag: "goal_read_back_failed", goalId: row.id, error: String(err) }));
		}
		try {
			return await this.describe(await this.row(row.id).catch(() => row), false);
		} catch (err) {
			console.error(JSON.stringify({ tag: "goal_read_back_failed", goalId: row.id, error: String(err) }));
			throw new RequestError(500, "goal_not_read", "The goal was set and is listed under Goals, but it could not be opened here. Open it from Goals.", { goalId: row.id });
		}
	}

	/**
	 * Takes back what a goal that could not be set had made: its row, goal.md, its block on the Main canvas and its chat
	 * (found by the goal, so a chat `ensureBlock` made before it threw goes too). Each part on its own, logged when it fails.
	 */
	private async undoCreate(workspaceId: string, goalId: string, runnerId: string, homeDocId: string, docId: string, blockId: string | null): Promise<void> {
		const { db, rooms } = this.deps;
		const log = (part: string) => (err: unknown) => console.error(JSON.stringify({ tag: "goal_create_undo_failed", goalId, part, error: String(err) }));
		await rooms
			.edit(homeDocId, runnerId, (ydoc) => {
				if (blockId) deleteBlocks(ydoc, [blockId], "api");
				deleteDoc(ydoc, docId, "api");
			})
			.catch(log("home"));
		await db.delete(chat).where(and(eq(chat.workspaceId, workspaceId), eq(chat.blockId, goalId))).catch(log("chat"));
		await db.delete(goal).where(eq(goal.id, goalId)).catch(log("row"));
		this.changed(workspaceId, goalId);
	}

	async update(row: GoalRow, body: z.infer<typeof UpdateGoalBody>): Promise<Goal> {
		const patch: Partial<GoalRow> = {};
		if (body.title) patch.title = body.title;
		if (body.autonomy) patch.autonomy = body.autonomy;
		if (body.alwaysAsk) patch.alwaysAsk = body.alwaysAsk;
		if (Object.keys(patch).length) await this.deps.db.update(goal).set(patch).where(eq(goal.id, row.id));
		this.changed(row.workspaceId, row.id);
		return this.get(row.id);
	}

	/** Sets fields of a goal the agent changes (`yard goal phase`, `update`). */
	async set(goalId: string, patch: Partial<Pick<GoalRow, "phase" | "state" | "health" | "healthText" | "healthAt" | "designRound" | "designKeptAt" | "designRoundAt" | "repos" | "stalls">>): Promise<GoalRow> {
		const [row] = await this.deps.db.update(goal).set(patch).where(eq(goal.id, goalId)).returning();
		if (!row) throw new RequestError(404, "goal_not_found");
		this.changed(row.workspaceId, row.id);
		return row;
	}

	async close(row: GoalRow, actor: UserRef): Promise<Goal> {
		if (row.state !== "paused") await this.pause(row, actor);
		await this.deps.db.update(goal).set({ closedAt: new Date(), state: "done" }).where(eq(goal.id, row.id));
		this.changed(row.workspaceId, row.id);
		return this.get(row.id);
	}

	/**
	 * Deletes a goal: it is paused, its turn stopped, and its block on the Main canvas, goal.md, its files under
	 * `goals/<slug>/` in the workspace home, its chat and its row go. The projects of its stages stay, as ordinary projects.
	 */
	async delete(row: GoalRow, actor: UserRef): Promise<void> {
		const { db, rooms } = this.deps;
		const runnerId = await this.runnerOf(row.workspaceId);
		if (!runnerId) throw new RequestError(409, "runner_offline", "The workspace's runner is away, so goal.md cannot be deleted. Try again once it is back.");
		if (row.state !== "paused") await this.pause(row, actor);
		if (row.chatId) this.chats.cancel(row.chatId);
		await rooms.edit(docIds.workspace(row.workspaceId), runnerId, (ydoc) => {
			const blocks = readBlocks(ydoc)
				.filter((b) => b.type === "goal" && b.goalId === row.id)
				.map((b) => b.id);
			if (blocks.length) deleteBlocks(ydoc, blocks, "api");
			if (row.docId && getDoc(ydoc, row.docId)) deleteDoc(ydoc, row.docId, "api");
		});
		// Its folder is the agent's own (plan, design); a failed removal leaves files behind, not a half-deleted goal.
		await this.deps.links
			.call(runnerId, "fs.remove", { root: { workspaceId: row.workspaceId, scope: "workspace" }, path: `goals/${row.slug}` })
			.catch((err) => console.error(JSON.stringify({ tag: "goal_files_remove_failed", goalId: row.id, error: String(err) })));
		// The pause's wait on a running stage ends by itself once the row is gone.
		await db.update(container).set({ goalId: null, goalStageId: null }).where(eq(container.goalId, row.id));
		await db.delete(chat).where(and(eq(chat.workspaceId, row.workspaceId), eq(chat.blockId, row.id)));
		await db.delete(goal).where(eq(goal.id, row.id));
		this.changed(row.workspaceId, row.id);
	}

	/**
	 * Pauses a goal: its chat takes no new turn (what is written waits in its queue), and the stage being built stops
	 * after the step it is on (`Stages.pause`). Its apps keep running.
	 */
	async pause(row: GoalRow, actor: UserRef): Promise<Goal> {
		if (row.state === "paused") return this.get(row.id);
		await this.deps.db.update(goal).set({ state: "paused", pausedAt: new Date(), pausedBy: actor.id }).where(eq(goal.id, row.id));
		for (const hook of this.paused) await hook(row, actor).catch((err) => console.error(JSON.stringify({ tag: "goal_pause_hook_failed", goalId: row.id, error: String(err) })));
		this.changed(row.workspaceId, row.id);
		return this.get(row.id);
	}

	async resume(row: GoalRow, actor: UserRef): Promise<Goal> {
		if (row.state !== "paused") return this.get(row.id);
		await this.deps.db.update(goal).set({ state: "running", pausedAt: null, pausedBy: null }).where(eq(goal.id, row.id));
		for (const hook of this.resumed) await hook(row, actor).catch((err) => console.error(JSON.stringify({ tag: "goal_resume_hook_failed", goalId: row.id, error: String(err) })));
		this.changed(row.workspaceId, row.id);
		return this.get(row.id);
	}

	/** Called after a goal is paused or resumed: the stages and the chat follow (`Stages`). */
	readonly paused: ((row: GoalRow, actor: UserRef) => Promise<void>)[] = [];
	readonly resumed: ((row: GoalRow, actor: UserRef) => Promise<void>)[] = [];

	/** Try again: the stalls are counted afresh, an error is behind it, and the driver carries the goal on. */
	async retry(row: GoalRow): Promise<Goal> {
		await this.deps.db.update(goal).set({ stalls: 0, ...(row.state === "error" ? { state: "running" as const } : {}) }).where(eq(goal.id, row.id));
		this.changed(row.workspaceId, row.id);
		this.driver.kick(row.id, { reason: "retry", detail: null });
		return this.get(row.id);
	}

	/** Sends a message to the goal's agent as `sender` (Decide all for me, stage feedback). */
	async tell(row: GoalRow, sender: UserRef, text: string): Promise<void> {
		if (!row.chatId) throw new RequestError(409, "goal_has_no_chat");
		const [chatRow] = await this.deps.db.select().from(chat).where(eq(chat.id, row.chatId));
		if (!chatRow || chatRow.closedAt) throw new RequestError(409, "goal_has_no_chat");
		const [person] = await this.deps.db.select().from(user).where(eq(user.id, sender.id));
		await this.chats.send(chatRow, person!, { text });
	}

	// ---- the plan and its changes ------------------------------------------------------------------

	private async currentPlan(goalId: string): Promise<{ title: string; criteria: StageRow["criteria"] }[]> {
		const rows = await this.deps.db.select().from(goalStage).where(and(eq(goalStage.goalId, goalId), sql`${goalStage.state} <> 'rolled-back'`)).orderBy(goalStage.index);
		return rows.map((r) => ({ title: r.title, criteria: r.criteria }));
	}

	/**
	 * Writes a plan: stages that exist keep their row (and project) by their place, new ones are added, ones past the
	 * end that never started go. Criteria new to a stage are stamped with when they came in. The change is recorded
	 * (with its diff and the plan before) so the person can undo it; the first plan is recorded too.
	 */
	async setPlan(row: GoalRow, plan: GoalPlan, from: { turnId?: string | null; note?: string | null } = {}): Promise<GoalChange | null> {
		const { db } = this.deps;
		const before = await this.currentPlan(row.id);
		const after = normalizePlan(plan);
		const diff = planDiff(before, after);
		if (!diff.length && before.length) return null;
		await this.applyPlan(row.id, after, before.length > 0 ? from.note ?? "Added from your note" : null);
		const [change] = await db
			.insert(goalChange)
			.values({ goalId: row.id, turnId: from.turnId ?? null, kind: "plan", summary: plan.summary?.trim() || (before.length ? "Plan change" : "First plan"), diff, undo: { plan: { stages: before } } })
			.returning();
		this.changed(row.workspaceId, row.id);
		return this.changeDto(change!);
	}

	private async applyPlan(goalId: string, stages: { title: string; criteria: StageRow["criteria"] }[], note: string | null): Promise<void> {
		const { db } = this.deps;
		const rows = await db.select().from(goalStage).where(and(eq(goalStage.goalId, goalId), sql`${goalStage.state} <> 'rolled-back'`)).orderBy(goalStage.index);
		const now = new Date().toISOString();
		for (let i = 0; i < stages.length; i++) {
			const want = stages[i]!;
			const have = rows[i];
			if (have) {
				const known = new Set(have.criteria.map((c) => c.text));
				const criteria = want.criteria.map((c) => (known.has(c.text) ? (have.criteria.find((h) => h.text === c.text) ?? c) : note ? { ...c, addedAt: c.addedAt ?? now, note: c.note ?? note } : c));
				await db.update(goalStage).set({ title: want.title, criteria }).where(eq(goalStage.id, have.id));
			} else {
				const offset = (await db.select({ n: sql<number>`coalesce(max(${goalStage.index}), 0)::int` }).from(goalStage).where(eq(goalStage.goalId, goalId)))[0]?.n ?? 0;
				const index = Math.max(offset + 1, i + 1);
				await db.insert(goalStage).values({ goalId, index, title: want.title, criteria: want.criteria });
			}
		}
		// Stages past the end of the new plan go when they never started; one that did stays as it was.
		for (const extra of rows.slice(stages.length)) if (!extra.containerId) await db.delete(goalStage).where(eq(goalStage.id, extra.id));
	}

	/** Records a section the agent added to goal.md from the person's message (`yard goal section`). */
	async addedSection(row: GoalRow, heading: string, turnId: string | null): Promise<GoalChange> {
		const [change] = await this.deps.db
			.insert(goalChange)
			.values({ goalId: row.id, turnId, kind: "section", summary: `Added ${heading} to goal.md`, diff: [{ op: "+", text: heading }], undo: { heading } })
			.returning();
		this.changed(row.workspaceId, row.id);
		return this.changeDto(change!);
	}

	/** Takes a change back: a plan goes back to the one before, a section is taken out of goal.md. */
	async undo(row: GoalRow, changeId: string): Promise<Goal> {
		const { db, rooms } = this.deps;
		const [change] = await db.select().from(goalChange).where(and(eq(goalChange.id, changeId), eq(goalChange.goalId, row.id)));
		if (!change) throw new RequestError(404, "change_not_found");
		if (change.undoneAt) return this.get(row.id);
		if (change.kind === "plan") {
			const plan = change.undo.plan?.stages ?? [];
			await this.applyPlan(row.id, plan.map((s) => ({ title: s.title, criteria: s.criteria.map((c) => (typeof c === "string" ? { text: c } : c)) })), null);
		} else if (change.undo.heading) {
			const place = await this.docPlace(row);
			if (!place) throw new RequestError(409, "runner_offline", "goal.md cannot be changed while the runner is away.");
			await rooms.edit(place.homeDocId, place.runnerId, (ydoc) => {
				const page = pageFragment(ydoc, place.docId);
				const { text, removed } = removeSection(fragmentToMarkdown(page), change.undo.heading!);
				if (removed) applyMarkdownToFragment(page, text, "api");
			});
		}
		await db.update(goalChange).set({ undoneAt: new Date() }).where(eq(goalChange.id, change.id));
		this.changed(row.workspaceId, row.id);
		return this.get(row.id);
	}

	// ---- turns ------------------------------------------------------------------------------------

	/** What a turn of a goal's chat is told about its goal. */
	async promptFor(chatRow: ChatRow): Promise<PromptGoal | undefined> {
		const row = await this.ofChat(chatRow);
		if (!row) return undefined;
		const stages = await this.stagesOf(row.id);
		const repoRows = row.repos.length ? await this.deps.db.select({ id: repo.id, slug: repo.slug }).from(repo).where(inArray(repo.id, row.repos.map((r) => r.repoId))) : [];
		const doc = await this.docPlace(row);
		const page = doc ? await this.deps.rooms.read(doc.homeDocId, doc.runnerId, (ydoc) => fragmentToMarkdown(pageFragment(ydoc, doc.docId))).catch(() => null) : null;
		if (page !== null) this.#limitsAtStart.set(chatRow.id, countDecisions(page).limitRows.map((r) => ({ ...r, state: "limit" as const })));
		return {
			id: row.id,
			slug: row.slug,
			title: row.title,
			statement: row.statement,
			autonomy: row.autonomy,
			alwaysAsk: row.alwaysAsk.map((a) => a.label),
			phase: row.phase,
			paused: row.state === "paused",
			doc: doc ? { file: doc.file, title: doc.title } : null,
			repos: row.repos.flatMap((r) => {
				const slug = repoRows.find((x) => x.id === r.repoId)?.slug;
				return slug ? [`${slug}${r.branch ? `@${r.branch}` : ""}`] : [];
			}),
			stages: stages.map((s) => `${s.index}. ${s.title}: ${s.state}${s.containerSlug ? `, project ${s.containerSlug}` : ""}${s.tag ? `, tag ${s.tag}` : ""} (${s.criteriaDone} of ${s.criteria.length} criteria)`),
			design: { round: row.designRound, kept: !!row.designKeptAt },
			followUp: chatRow.nextSeq > 2,
			iteration: await this.openIteration(row.id).then((it) => (it ? { index: it.index, reason: it.reason, detail: it.detail } : null)),
		};
	}

	/**
	 * The end of a turn of a goal's chat: changes recorded during it get the turn's agent message (the card shows under
	 * it), and the state follows: `waiting` when it ended with a question, `error` when it failed, else `running`.
	 * A paused goal stays paused.
	 */
	private async onTurnEnd(end: TurnEnd): Promise<void> {
		if (!isGoalChat(end.chat) || end.continues || end.held) return;
		const row = await this.ofChat(end.chat);
		if (!row) return;
		const { db } = this.deps;
		const [message] = await db.select({ id: chatMessage.id }).from(chatMessage).where(and(eq(chatMessage.chatId, end.chat.id), eq(chatMessage.role, "agent"), sql`${chatMessage.meta}->>'turnId' = ${end.turnId}`)).orderBy(desc(chatMessage.seq)).limit(1);
		if (message) await db.update(goalChange).set({ chatMessageId: message.id }).where(and(eq(goalChange.goalId, row.id), eq(goalChange.turnId, end.turnId), isNull(goalChange.chatMessageId)));
		await this.keepLimits(end.chat, row);
		const waiting = end.questions.length > 0 || (await this.pendingApps(row)).length > 0;
		const failed = !end.ok && !end.cancelled;
		const stalls = await this.closeIteration(row, end, message?.id ?? null, failed ? "error" : waiting ? "waiting" : null);
		if (row.state !== "paused" && row.state !== "done") {
			const state = failed || stalls >= MAX_STALLS ? "error" : waiting ? "waiting" : "running";
			await db.update(goal).set({ state }).where(eq(goal.id, row.id));
		}
		if (stalls === MAX_STALLS) await this.chats.post(end.chat, { role: "system", text: `The goal driver stopped: the last ${MAX_STALLS} iterations changed nothing in goal.md, the plan or the stages. Write what should happen next, or press Try again.` });
		this.changed(row.workspaceId, row.id);
		this.driver.kick(row.id);
	}

	/**
	 * Ends the turn's iteration: its summary (the agent's reply), and its outcome: as given (an error, a question or
	 * app changes waiting), else progress when the goal changed since it started and no-change when it did not. Three
	 * no-change iterations in a row are the stalls that stop the driver. Answers the stalls now.
	 */
	private async closeIteration(row: GoalRow, end: TurnEnd, messageId: string | null, given: "error" | "waiting" | null): Promise<number> {
		const { db } = this.deps;
		const [byTurn] = await db.select().from(goalIteration).where(and(eq(goalIteration.goalId, row.id), eq(goalIteration.turnId, end.turnId)));
		const iteration = byTurn ?? (await this.openIteration(row.id));
		if (!iteration || iteration.endedAt) return row.stalls;
		const [reply] = messageId ? await db.select({ text: chatMessage.text }).from(chatMessage).where(eq(chatMessage.id, messageId)) : [];
		const outcome = given ?? ((await this.fingerprint(row)) === iteration.fingerprint ? "no-change" : "progress");
		await db.update(goalIteration).set({ turnId: end.turnId }).where(eq(goalIteration.id, iteration.id));
		await this.endIteration(iteration, outcome, reply ? summaryOf(reply.text) : null);
		const stalls = outcome === "no-change" ? row.stalls + 1 : outcome === "error" ? row.stalls : 0;
		await db.update(goal).set({ stalls }).where(eq(goal.id, row.id));
		return stalls;
	}

	/**
	 * A Limit is the person's: whatever the turn did to goal.md, the Limits it started with are put back as they were
	 * (on Ask me and on Autopilot alike), and the chat says which. A Limit the person changes between turns is the new one.
	 */
	private async keepLimits(chatRow: ChatRow, row: GoalRow): Promise<void> {
		const before = this.#limitsAtStart.get(chatRow.id);
		this.#limitsAtStart.delete(chatRow.id);
		if (!before?.length) return;
		const place = await this.docPlace(row);
		if (!place) return;
		let restored: string[] = [];
		await this.deps.rooms.edit(place.homeDocId, place.runnerId, (ydoc) => {
			const page = pageFragment(ydoc, place.docId);
			const kept = keepLimits(fragmentToMarkdown(page), before);
			restored = kept.restored;
			if (restored.length) applyMarkdownToFragment(page, kept.text, "api");
		});
		if (!restored.length) return;
		console.error(JSON.stringify({ tag: "goal_limit_restored", goalId: row.id, keys: restored }));
		const names = restored.map((k) => `“${k}”`).join(", ");
		await this.chats.post(chatRow, { role: "system", text: `The goal agent changed ${restored.length === 1 ? "a Limit" : `${restored.length} Limits`} in goal.md (${names}). Limits are yours, so ${restored.length === 1 ? "it was" : "they were"} put back. Change a Limit in goal.md yourself to move it.` });
	}

	/** Waits until the runner has written a file of the workspace home (at most `DOC_FILE_WAIT_MS`). */
	private async waitForFile(runnerId: string, workspaceId: string, path: string): Promise<boolean> {
		const until = Date.now() + DOC_FILE_WAIT_MS;
		while (Date.now() < until) {
			const there = await this.deps.links.call(runnerId, "fs.read", { root: { workspaceId, scope: "workspace" }, path }).then(
				() => true,
				() => false,
			);
			if (there) return true;
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
		console.error(JSON.stringify({ tag: "goal_doc_late", workspaceId, path }));
		return false;
	}
}

/** What keeps a goal from its next iteration, as its page, block and sidebar name it. */
function waitingFor(row: GoalRow, step: NextStep): GoalWaitingFor | null {
	if (row.state === "done" || row.phase === "met") return "met";
	return step.kind === "wait" ? step.for : null;
}

/** An agent reply in a line or two: its first paragraph of prose, without code blocks or chat-questions. */
export function summaryOf(text: string): string | null {
	const prose = text
		.replace(/```[\s\S]*?```/g, "")
		.split(/\n\s*\n/)
		.map((p) => p.replace(/\s+/g, " ").trim())
		.find((p) => p.length > 0);
	if (!prose) return null;
	return prose.length > 300 ? `${prose.slice(0, 299).replace(/\s+\S*$/, "")}…` : prose;
}
