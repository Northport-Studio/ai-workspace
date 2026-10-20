import { RequestError } from "@yard/shared";
import type { GoalWakeReason } from "@yard/shared/contract";
import { and, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { agentUsage, chat, container, goal, goalStage, user, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { TurnEnd } from "../chat/engine.ts";
import type { GoalRow, Goals } from "./goals.ts";
import { driverMessage, type GoalSnapshot, nextStep, type NextStep } from "./model.ts";
import { stageTag } from "./stages.ts";

/** How long a wake waits for more events about the same goal before it runs (a turn's end, its PR, its apps). */
const KICK_DELAY_MS = 1_500;
/** Steps the driver takes for one goal in a row (a checkpoint, then a start) before it lets go. */
const STEPS_PER_RUN = 5;

type UserRow = typeof user.$inferSelect;

/** Why the driver woke the goal's agent, in the words its chat line uses. */
const REASON_LINE: Record<GoalWakeReason, string> = {
	first: "The goal was set",
	continue: "Carry the goal on",
	answered: "You answered",
	note: "A note from the chat",
	"design-kept": "The design was kept",
	"design-timeout": "No comments on the design for a day, so it is kept",
	"stage-start": "A stage started",
	"stage-finished": "A stage is finished and queued for merge",
	"stage-merged": "A stage was merged",
	"stage-stuck": "A stage's project stopped with criteria open",
	"apps-applied": "App changes were settled",
	resumed: "The goal was resumed",
	verify: "Every stage is done: checking the goal is met",
	retry: "Trying again",
};

/**
 * The goal driver: what carries every open goal on between turns. It decides each goal's next step (`nextStep`) and
 * takes it: it wakes the goal's agent with a reason, starts the next stage, queues a finished stage for merge, makes a
 * merged stage's checkpoint, and marks the goal met. Each step is an iteration (`goal_iteration`).
 *
 * Like the merge queue, it runs on one API process at a time per goal (`cluster.leader`) and is woken by what can move
 * a goal on: a turn ending in the goal's chat or a stage's project, a pull request changing state, app changes saved
 * or skipped, Keep this design, Resume, Try again, start-up, and a sweep every minute for what another process heard.
 */
export class GoalDriver {
	/** Off: events and the sweep start nothing (API tests take steps with `advance`). */
	enabled: boolean;
	private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
	private readonly running = new Set<string>();
	private readonly again = new Set<string>();
	/** Why the goal was last woken from outside (Keep this design, Resume, …): the next wake of its agent says so. */
	private readonly hints = new Map<string, { reason: GoalWakeReason; detail: string | null }>();
	private sweep: ReturnType<typeof setInterval> | null = null;
	private stopped = false;
	/** This run follows a person's Resume or Try again: the spend they went on with does not pause it again. */
	private spendAccepted = false;

	constructor(
		private readonly deps: AppDeps,
		private readonly goals: Goals,
	) {
		this.enabled = deps.env.GOAL_DRIVER ? deps.env.GOAL_DRIVER === "on" : deps.env.NODE_ENV !== "test";
	}

	install(): void {
		const { chats, containers } = this.deps;
		// A turn of a stage's project ended: the stage may be finished, stuck or asking.
		chats.turnEnded.push(async (end) => this.onProjectTurn(end));
		chats.appsRecorded.push((row) => void this.onApps(row).catch(() => {}));
		containers.prChanged.push((row) => {
			if (row.goalId) this.kick(row.goalId);
		});
		this.goals.resumed.push(async (row) => this.kick(row.id, { reason: "resumed", detail: null }));
	}

	/** Wakes every open goal now, and every minute after (not under tests unless the driver is on). */
	async start(): Promise<void> {
		if (!this.enabled) return;
		await this.kickAll();
		this.sweep = setInterval(() => void this.kickAll().catch(() => {}), 60_000);
		this.sweep.unref?.();
	}

	shutdown(): void {
		this.stopped = true;
		for (const timer of this.timers.values()) clearTimeout(timer);
		this.timers.clear();
		if (this.sweep) clearInterval(this.sweep);
		this.sweep = null;
	}

	private async kickAll(): Promise<void> {
		const rows = await this.deps.db.select({ id: goal.id }).from(goal).where(and(isNull(goal.closedAt), inArray(goal.state, ["running", "waiting", "error"])));
		for (const r of rows) if (!this.timers.has(r.id) && !this.running.has(r.id)) this.kick(r.id);
	}

	/** Looks at the goal again in a moment. `hint`: why, when something outside the goal's chat woke it. */
	kick(goalId: string, hint?: { reason: GoalWakeReason; detail: string | null }): void {
		if (hint) this.hints.set(goalId, hint);
		if (!this.enabled || this.stopped || this.timers.has(goalId)) return;
		const timer = setTimeout(() => {
			this.timers.delete(goalId);
			void this.advance(goalId);
		}, KICK_DELAY_MS);
		timer.unref?.();
		this.timers.set(goalId, timer);
	}

	/** Takes the goal's next steps until it waits. One run per goal at a time; a wake during a run runs it again. */
	async advance(goalId: string): Promise<void> {
		if (this.stopped) return;
		if (this.running.has(goalId)) {
			this.again.add(goalId);
			return;
		}
		this.running.add(goalId);
		try {
			do {
				this.again.delete(goalId);
				await this.deps.cluster.leader(`goal-driver:${goalId}`, () => this.run(goalId));
			} while (this.again.has(goalId) && !this.stopped);
		} catch (err) {
			console.error(JSON.stringify({ tag: "goal_driver_failed", goalId, error: String(err) }));
		} finally {
			this.running.delete(goalId);
		}
	}

	private async run(goalId: string): Promise<void> {
		// Resumed or tried again by a person: the spend already passed is theirs to go on with.
		const reason = this.hints.get(goalId)?.reason;
		this.spendAccepted = reason === "resumed" || reason === "retry";
		for (let i = 0; i < STEPS_PER_RUN && !this.stopped; i++) {
			const [row] = await this.deps.db.select().from(goal).where(eq(goal.id, goalId));
			if (!row) return;
			const snapshot = await this.goals.snapshot(row);
			const step = nextStep(snapshot);
			if (!(await this.take(row, snapshot, step))) return;
		}
	}

	/** Takes one step; true when the next step can be taken at once. */
	private async take(row: GoalRow, snapshot: GoalSnapshot, step: NextStep): Promise<boolean> {
		switch (step.kind) {
			case "idle":
				return false;
			case "wait":
				// The goal waits for the person: it reads as waiting (Needs you) until something moves it.
				if (row.state === "running" && step.for !== "paused" && step.for !== "stuck") await this.goals.set(row.id, { state: "waiting" });
				return false;
			case "met":
				await this.met(row);
				return false;
			case "checkpoint": {
				const done = await this.goals.stages.done(row, step.index, null);
				const title = await this.stageTitle(row.id, step.index);
				const detail = `Stage ${step.index} (${title}) was merged${done.tag ? ` and tagged ${done.tag}` : ""}`;
				await this.record(row, "stage-merged", detail);
				// The agent writes the update and plans on from the checkpoint; on autopilot the next stage starts after its turn.
				await this.wake(row, snapshot, "stage-merged", `${detail}. Write a short update (yard goal update), then carry the goal on from this checkpoint.`, detail);
				return false;
			}
			case "finish-stage":
				return this.finishStage(row, step.index);
			case "start-stage":
				if (await this.overSpend(row)) return false;
				try {
					const made = await this.goals.stages.start(row, step.index, row.createdBy ?? "");
					await this.record(row, "stage-start", `Stage ${step.index} started: the project ${made.project} (“${made.title}”)`);
					return true;
				} catch (err) {
					const message = err instanceof Error ? err.message : String(err);
					await this.wake(row, snapshot, "continue", `Stage ${step.index} could not start: ${message} Settle that, then start it (yard goal stage start ${step.index}).`, `Stage ${step.index} could not start`);
					return false;
				}
			case "wake": {
				const hint = this.hints.get(row.id);
				this.hints.delete(row.id);
				if (step.reason === "design-timeout") await this.goals.set(row.id, { designKeptAt: new Date() });
				const reason: GoalWakeReason = step.reason === "continue" && hint ? hint.reason : step.reason;
				const detail = step.reason === "continue" && hint?.detail ? hint.detail : null;
				const told = this.instruction(snapshot, step, reason);
				await this.wake(row, snapshot, reason, detail ? `${detail}. ${told.body}` : told.body, detail ?? told.line);
				return false;
			}
		}
	}

	// ---- steps ------------------------------------------------------------------------------------

	/**
	 * Wakes the goal's agent: a new iteration, and a message in its chat that shows as one line ("Goal driver ·
	 * iteration 7: Stage 1 was merged") and tells the agent why it was woken and what to do. Never while a turn of the
	 * chat runs or waits, and not when the spend asked about was just passed (the goal is paused instead).
	 */
	private async wake(row: GoalRow, snapshot: GoalSnapshot, reason: GoalWakeReason, body: string, line: string): Promise<void> {
		if (snapshot.chatBusy || !row.chatId || (row.chatId && this.deps.chats.liveState(row.chatId))) return;
		if (await this.overSpend(row)) return;
		const [chatRow] = await this.deps.db.select().from(chat).where(eq(chat.id, row.chatId));
		const sender = await this.person(row.createdBy);
		if (!chatRow || chatRow.closedAt || !sender) {
			await this.goals.set(row.id, { state: "error" });
			return;
		}
		const iteration = await this.goals.openIterationFor(row, reason, line);
		if (row.state === "error" || row.state === "waiting") await this.goals.set(row.id, { state: "running" });
		await this.deps.chats.send(chatRow, sender, { text: driverMessage(`Goal driver · iteration ${iteration.index}: ${line}`, `${REASON_LINE[reason]}. ${body}`) });
	}

	/** A step the driver took itself (a stage started, a checkpoint): an iteration that ends at once. */
	private async record(row: GoalRow, reason: GoalWakeReason, detail: string): Promise<void> {
		const iteration = await this.goals.openIterationFor(row, reason, detail);
		await this.goals.endIteration(iteration, "progress", detail);
		await this.deps.db.update(goal).set({ stalls: 0 }).where(eq(goal.id, row.id));
	}

	/** A stage's project finished with every criterion ticked: queued for merge (the queue pushes and opens its pull requests). */
	private async finishStage(row: GoalRow, index: number): Promise<boolean> {
		const { db, mergeQueue } = this.deps;
		const [stage] = await db.select().from(goalStage).where(and(eq(goalStage.goalId, row.id), eq(goalStage.index, index)));
		const [ctr] = stage?.containerId ? await db.select().from(container).where(eq(container.id, stage.containerId)) : [];
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		const actor = await this.person(row.createdBy);
		if (!stage || !ctr || !ws || !actor) return false;
		try {
			const { skipped } = await mergeQueue.enqueue(ws, [ctr.id], actor, { method: "squash", closeAfter: false });
			if (skipped.length) {
				await this.wake(row, await this.goals.snapshot(row), "stage-stuck", `Stage ${index}'s project could not be queued for merge: ${skipped[0]!.reason} Look into it with its project (yard chat message project:${ctr.slug}).`, `Stage ${index} could not be queued for merge`);
				return false;
			}
		} catch (err) {
			const message = err instanceof RequestError || err instanceof Error ? err.message : String(err);
			await this.wake(row, await this.goals.snapshot(row), "stage-stuck", `Stage ${index}'s project could not be queued for merge: ${message}`, `Stage ${index} could not be queued for merge`);
			return false;
		}
		await this.record(row, "stage-finished", `Stage ${index} (${stage.title}) is finished and queued for merge as ${stageTag(index)}`);
		return false;
	}

	/** Every stage is done and the agent checked it: the goal is met, its state done. */
	private async met(row: GoalRow): Promise<void> {
		if (row.state === "done") return;
		const open = await this.goals.openIteration(row.id);
		if (open && !open.turnId && open.reason !== "verify") await this.goals.endIteration(open, "progress", null);
		await this.goals.set(row.id, { phase: "met", state: "done" });
		if (row.chatId) {
			const [chatRow] = await this.deps.db.select().from(chat).where(eq(chat.id, row.chatId));
			if (chatRow) await this.deps.chats.post(chatRow, { role: "system", text: "The goal is met: every stage is done and its criteria are checked." });
		}
	}

	/**
	 * The spend always asked about: when this month's agent cost of the goal passed its amount since the last
	 * iteration started, the goal pauses and the chat says why. Resumed, it goes on: the next iteration starts past the
	 * amount, so it is not passed again until the next month.
	 */
	private async overSpend(row: GoalRow): Promise<boolean> {
		if (this.spendAccepted) return false;
		const limit = row.alwaysAsk.find((a) => a.kind === "spend" && a.amount);
		if (!limit?.amount) return false;
		const month = new Date();
		month.setUTCDate(1);
		month.setUTCHours(0, 0, 0, 0);
		const [last] = await this.goals.iterationsOf(row.id, 1);
		const since = last && last.startedAt > month ? last.startedAt : month;
		const now = await this.monthCost(row, month, null);
		if (now < limit.amount) return false;
		const before = await this.monthCost(row, month, since);
		if (before >= limit.amount) return false;
		const actor = await this.person(row.createdBy);
		if (!actor) return false;
		await this.goals.pause(row, actor);
		if (row.chatId) {
			const [chatRow] = await this.deps.db.select().from(chat).where(eq(chat.id, row.chatId));
			if (chatRow) await this.deps.chats.post(chatRow, { role: "system", text: `Paused: this goal's agents cost €${Math.round(now)} this month, over the €${limit.amount} it always asks about. Resume to go on, or raise the amount under Always asks.` });
		}
		return true;
	}

	/** Agent cost of the goal's chat and its stages' chats since the start of the month (up to `until`). */
	private async monthCost(row: GoalRow, from: Date, until: Date | null): Promise<number> {
		const { db } = this.deps;
		const projects = await db.select({ id: container.id }).from(container).where(eq(container.goalId, row.id));
		const chats = projects.length ? await db.select({ id: chat.id }).from(chat).where(inArray(chat.containerId, projects.map((p) => p.id))) : [];
		const ids = [...(row.chatId ? [row.chatId] : []), ...chats.map((c) => c.id)];
		if (!ids.length) return 0;
		const [sum] = await db
			.select({ cost: sql<number>`coalesce(sum(${agentUsage.costUsd}), 0)::float8` })
			.from(agentUsage)
			.where(and(inArray(agentUsage.chatId, ids), gte(agentUsage.at, from), ...(until ? [lt(agentUsage.at, until)] : [])));
		return Number(sum?.cost ?? 0);
	}

	/** What a wake tells the agent, by where the goal stands, and the line its chat shows. */
	private instruction(g: GoalSnapshot, step: Extract<NextStep, { kind: "wake" }>, reason: GoalWakeReason): { line: string; body: string } {
		if (step.reason === "verify") return { line: "Every stage is done: check the goal is met", body: "Check every criterion of every stage on the base branch (run what proves it). When all hold, run `yard goal phase met` and say so. If one does not, add a stage for it to the plan (yard goal plan)." };
		if (step.reason === "design-timeout") return { line: `Design round ${g.designRound} is kept after a day without comments`, body: `Round ${g.designRound} of the design had no comments for a day, so it is kept. Plan the stages that build from it (yard goal plan), or carry on with the plan you have.` };
		if (step.reason === "stage-stuck") {
			const stage = g.stages.find((s) => s.index === step.index);
			const left = stage?.project?.criteriaLeft ?? 0;
			return { line: `Stage ${step.index}'s project stopped with ${left} criteria open`, body: `Stage ${step.index}'s project stopped with ${left} of its criteria open and asked nothing. Find out why (yard project list, yard chat message project:<slug>) and get it going again, or change the plan. Do not do the stage's work yourself.` };
		}
		if (reason === "design-kept") return { line: "The design was kept", body: "The person kept the design. Write the plan (yard goal plan) if there is none, and carry the goal on: the stages that build UI start from this design." };
		if (reason === "apps-applied") return { line: "App changes were settled", body: "The app changes waiting for the person were applied or rejected. Carry the goal on." };
		if (reason === "resumed") return { line: "The goal was resumed", body: "The goal was resumed. Take in what was written while it was paused, then carry it on." };
		if (reason === "retry") return { line: "Trying again", body: "The person asked to try again after the last iterations changed nothing. Look at why (goal.md, the plan, the stages), and take a step that moves the goal on, or ask the one question that unblocks it." };
		if (reason === "stage-merged") return { line: "A stage was merged", body: "Write a short update (yard goal update), then carry the goal on from this checkpoint." };
		// Carry on: what the phase it is in asks for.
		const open = g.openDecisions ?? 0;
		if ((g.phase === "goal" || g.phase === "decisions") && open > 0)
			return g.autonomy === "autopilot"
				? { line: `Decide the ${open} open decision${open === 1 ? "" : "s"}`, body: `goal.md has ${open} open row${open === 1 ? "" : "s"}. Decide them yourself as \`assumed\`, with your reason, except Limits and what is always asked (ask those, one at a time).` }
				: { line: "Ask the next open decision", body: `goal.md has ${open} open row${open === 1 ? "" : "s"}. Ask the next one, one question with your recommendation.` };
		if (!g.stages.length) {
			if (g.phase === "design" && g.designRound === 0) return { line: "Draw the first design round", body: "Research, write the rules and the design system, and draw the first round of preview screens (yard goal design 1)." };
			return { line: "Write the plan", body: "Nothing is open in goal.md. When the goal has a UI and no design yet, move to the design (yard goal phase design); otherwise write the plan of stages (yard goal plan)." };
		}
		if (g.phase === "design" && g.designRound === 0) return { line: "Draw the first design round", body: "Research, write the rules and the design system, and draw the first round of preview screens (yard goal design 1)." };
		const next = g.stages.find((s) => s.state === "planned");
		if (next && !g.hasRepo) return { line: "Ask which repository it builds in", body: `Stage ${next.index} is next, but the goal builds in no repository yet. Ask which one (or offer to start a monorepo) and record it with yard goal repo.` };
		if (next) return { line: `Ask to start stage ${next.index}`, body: `Stage ${next.index} is next. Ask the person whether to start it (one question); when they say yes, run yard goal stage start ${next.index}.` };
		return { line: "Carry the goal on", body: "Take the next step of the goal." };
	}

	// ---- events -----------------------------------------------------------------------------------

	private async onProjectTurn(end: TurnEnd): Promise<void> {
		if (!end.chat.containerId) return;
		const [ctr] = await this.deps.db.select({ goalId: container.goalId }).from(container).where(eq(container.id, end.chat.containerId));
		if (ctr?.goalId) this.kick(ctr.goalId);
	}

	private async onApps(row: { id: string; blockId: string | null; containerId: string | null }): Promise<void> {
		const own = !row.containerId && row.blockId?.startsWith("gol_") ? row.blockId : null;
		const [ctr] = !own && row.containerId ? await this.deps.db.select({ goalId: container.goalId }).from(container).where(eq(container.id, row.containerId)) : [];
		const goalId = own ?? ctr?.goalId ?? null;
		if (!goalId) return;
		const [g] = await this.deps.db.select({ id: goal.id }).from(goal).where(eq(goal.id, goalId));
		if (g && (await this.goals.pendingApps(await this.goals.row(goalId))).length === 0) this.kick(goalId, { reason: "apps-applied", detail: null });
	}

	private async person(id: string | null): Promise<UserRow | null> {
		if (!id) return null;
		const [row] = await this.deps.db.select().from(user).where(eq(user.id, id));
		return row ?? null;
	}

	private async stageTitle(goalId: string, index: number): Promise<string> {
		const [row] = await this.deps.db.select({ title: goalStage.title }).from(goalStage).where(and(eq(goalStage.goalId, goalId), eq(goalStage.index, index), ne(goalStage.state, "rolled-back")));
		return row?.title ?? `stage ${index}`;
	}
}
