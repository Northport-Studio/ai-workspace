import { RequestError } from "@yard/shared";
import type { GoalWakeReason } from "@yard/shared/contract";
import { and, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { agentUsage, chat, container, goal, user, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { TurnEnd } from "../chat/engine.ts";
import type { GoalRow, Goals } from "./goals.ts";
import { driverMessage, type GoalSnapshot, nextStep, type NextStep } from "./model.ts";

/** How long a wake waits for more events about the same goal before it runs (a turn's end, its PR, its apps). */
const KICK_DELAY_MS = 1_500;
/** Steps the driver takes for one goal in a row (queueing one project, starting others) before it lets go. */
const STEPS_PER_RUN = 25;
/** How often a pause looks at a project's progress while it waits for the step to end, and how long it waits at most. */
const PAUSE_POLL_MS = 5_000;
const PAUSE_WAIT_MS = 10 * 60_000;

type UserRow = typeof user.$inferSelect;

/** Why the driver woke the goal's agent, in the words its chat line uses. */
const REASON_LINE: Record<GoalWakeReason, string> = {
	first: "The goal was set",
	continue: "Carry the goal on",
	answered: "You answered",
	note: "A note from the chat",
	"project-finished": "A project finished",
	"project-stuck": "A project stopped with work left",
	"apps-applied": "App changes were settled",
	resumed: "The goal was resumed",
	verify: "Every project is done: checking the goal is met",
	retry: "Trying again",
};

/** The steps of a project's progress file that are done. */
const stepsDone = (progress: (typeof container.$inferSelect)["progress"]): number => progress?.phases.flatMap((p) => p.steps).filter((s) => s.status === "done").length ?? 0;

/**
 * The goal driver: what carries every open goal on between turns. It decides each goal's next step (`nextStep`) and
 * takes it: it wakes the goal's agent with a reason, starts approved projects up to the goal's `concurrency` and below
 * its `reviewCap`, and queues a finished project for merge. Each wake is an iteration (`goal_iteration`).
 *
 * Like the merge queue, it runs on one API process at a time per goal (`cluster.leader`) and is woken by what can move
 * a goal on: a turn ending in the goal's chat or a project, a pull request changing state, app changes saved or
 * skipped, an approval, Resume, Try again, start-up, and a sweep every minute for what another process heard.
 */
export class GoalDriver {
	/** Off: events and the sweep start nothing (API tests take steps with `advance`). */
	enabled: boolean;
	private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
	private readonly running = new Set<string>();
	private readonly again = new Set<string>();
	/** Why the goal was last woken from outside (Resume, Try again, …): the next wake of its agent says so. */
	private readonly hints = new Map<string, { reason: GoalWakeReason; detail: string | null }>();
	/** Pauses waiting for a step to end, by goal. */
	private readonly waiting = new Map<string, ReturnType<typeof setInterval>>();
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
		// A turn of one of its projects ended: it may be finished, stuck or asking.
		chats.turnEnded.push(async (end) => this.onProjectTurn(end));
		chats.appsRecorded.push((row) => void this.onApps(row).catch(() => {}));
		containers.prChanged.push((row) => {
			if (row.goalId) this.kick(row.goalId);
		});
		this.goals.paused.push((row) => this.pauseProjects(row));
		this.goals.resumed.push(async (row) => {
			this.stopWaiting(row.id);
			this.kick(row.id, { reason: "resumed", detail: null });
		});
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
		for (const goalId of [...this.waiting.keys()]) this.stopWaiting(goalId);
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
			// Its spend reached its budget (counted when any of its turns ends, which wakes it): it pauses and takes no step.
			if (await this.goals.enforceBudget(row)) return;
			const snapshot = await this.goals.snapshot(row);
			const step = nextStep(snapshot);
			if (!(await this.take(row, snapshot, step))) return;
		}
	}

	/** Takes one step; true when the next step can be taken at once. */
	private async take(row: GoalRow, snapshot: GoalSnapshot, step: NextStep): Promise<boolean> {
		switch (step.kind) {
			case "idle": {
				// Someone resumed it or asked to try again, with nothing else to do: its agent still hears so.
				const asked = this.hints.get(row.id);
				if (asked && !snapshot.closed && row.state !== "done" && !snapshot.chatBusy) {
					this.hints.delete(row.id);
					const told = this.instruction(snapshot, { kind: "wake", reason: "continue" }, asked.reason);
					await this.wake(row, snapshot, asked.reason, asked.detail ? `${asked.detail}. ${told.body}` : told.body, asked.detail ?? told.line);
					return false;
				}
				// Nothing waits for the person any more (the last question was answered elsewhere): it reads as working again.
				if (row.state === "waiting" && !snapshot.questions && !snapshot.appChanges) await this.goals.set(row.id, { state: "running" });
				return false;
			}
			case "wait":
				// The goal waits for the person: it reads as waiting (Needs you) until something moves it.
				if (row.state === "running" && step.for !== "paused" && step.for !== "stuck") await this.goals.set(row.id, { state: "waiting" });
				return false;
			case "merge":
				return this.mergeProject(row, step.project);
			case "start":
				return this.startProject(row, snapshot, step.project);
			case "wake": {
				const hint = this.hints.get(row.id);
				this.hints.delete(row.id);
				// What a person did says why, over the driver's own reason to carry on or check the goal.
				const general = step.reason === "continue" || step.reason === "verify";
				const reason: GoalWakeReason = general && hint ? hint.reason : step.reason;
				const detail = general && hint?.detail ? hint.detail : null;
				const told = this.instruction(snapshot, step, reason);
				await this.wake(row, snapshot, reason, detail ? `${detail}. ${told.body}` : told.body, detail ?? told.line, step.project ?? null);
				return false;
			}
		}
	}

	// ---- steps ------------------------------------------------------------------------------------

	/**
	 * Wakes the goal's agent: a new iteration, and a message in its chat that shows as one line ("Goal driver ·
	 * iteration 7: The project foundation finished") and tells the agent why it was woken and what to do. Never while a turn of the
	 * chat runs or waits, and not when the spend asked about was just passed (the goal is paused instead).
	 */
	private async wake(row: GoalRow, snapshot: GoalSnapshot, reason: GoalWakeReason, body: string, line: string, project: string | null = null): Promise<void> {
		if (snapshot.chatBusy || !row.chatId || (row.chatId && this.deps.chats.liveState(row.chatId))) return;
		if (await this.overSpend(row)) return;
		const [chatRow] = await this.deps.db.select().from(chat).where(eq(chat.id, row.chatId));
		const sender = await this.person(row.createdBy);
		if (!chatRow || chatRow.closedAt || !sender) {
			await this.goals.set(row.id, { state: "error" });
			return;
		}
		const iteration = await this.goals.openIterationFor(row, reason, line, null, project);
		if (row.state === "error" || row.state === "waiting") await this.goals.set(row.id, { state: "running" });
		await this.deps.chats.send(chatRow, sender, { text: driverMessage(`Goal driver · iteration ${iteration.index}: ${line}`, `${REASON_LINE[reason]}. ${body}`) });
	}

	/** Starts a project on the account of who approved it (see `Goals.startProject`). True when the next can be looked at. */
	private async startProject(row: GoalRow, snapshot: GoalSnapshot, projectId: string): Promise<boolean> {
		if (await this.overSpend(row)) return false;
		const ctr = await this.goals.project(row, projectId);
		try {
			await this.goals.startProject(row, ctr);
			return true;
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			// Not tried again by itself: the card shows the error, and the goal's agent is told once.
			await this.deps.db.update(container).set({ agentState: "error", error: message.slice(0, 300) }).where(eq(container.id, ctr.id));
			await this.wake(row, snapshot, "project-stuck", `The project ${ctr.slug} could not start: ${message} Settle that, or tell the person what it needs.`, `The project ${ctr.slug} could not start`, ctr.id);
			return false;
		}
	}

	/** A finished project goes into the merge queue, which pushes, opens its pull requests into the goal's branch and merges them. */
	private async mergeProject(row: GoalRow, projectId: string): Promise<boolean> {
		const { db, mergeQueue } = this.deps;
		const ctr = await this.goals.project(row, projectId);
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		const actor = (await this.person(ctr.approvedBy)) ?? (await this.person(row.createdBy));
		if (!ws || !actor) return false;
		const refused = await mergeQueue.enqueue(ws, [ctr.id], actor, { method: "squash", closeAfter: false, by: "autopilot" }).then(
			({ skipped }) => skipped[0]?.reason ?? null,
			(err) => (err instanceof RequestError || err instanceof Error ? err.message : String(err)),
		);
		if (!refused) return true;
		await this.wake(row, await this.goals.snapshot(row), "project-stuck", `The project ${ctr.slug} could not be queued for merge: ${refused} Look into it with its project (yard chat message project:${ctr.slug}).`, `The project ${ctr.slug} could not be queued for merge`, ctr.id);
		return false;
	}

	/**
	 * The goal was paused: each project at work stops after the step it is on. Progress is watched until one more step is
	 * done (or `PAUSE_WAIT_MS` passed), then its turn is stopped and it waits to be started again on Resume. Its apps and
	 * preview keep running. An API restart while it waits forgets the watch.
	 */
	private async pauseProjects(row: GoalRow): Promise<void> {
		const { db, containers } = this.deps;
		const rows = await db.select().from(container).where(and(eq(container.goalId, row.id), eq(container.agentState, "running"), isNull(container.closedAt), isNull(container.deletedAt)));
		if (!rows.length) return;
		const at = new Map(rows.map((r) => [r.id, stepsDone(r.progress)]));
		const until = Date.now() + PAUSE_WAIT_MS;
		this.stopWaiting(row.id);
		const timer = setInterval(() => {
			void (async () => {
				const [still] = await db.select({ state: goal.state }).from(goal).where(eq(goal.id, row.id));
				if (still?.state !== "paused") return this.stopWaiting(row.id);
				let left = 0;
				for (const [id, steps] of at) {
					const [now] = await db.select().from(container).where(eq(container.id, id));
					if (!now || now.agentState !== "running") {
						at.delete(id);
						continue;
					}
					if (stepsDone(now.progress) <= steps && Date.now() < until) {
						left++;
						continue;
					}
					at.delete(id);
					await containers.stop(now);
					// Started again on Resume, on the same account.
					await db.update(container).set({ unstarted: true, approvedBy: now.approvedBy ?? row.createdBy }).where(eq(container.id, id));
				}
				if (!left) this.stopWaiting(row.id);
				this.goals.changed(row.workspaceId, row.id);
			})().catch((err) => console.error(JSON.stringify({ tag: "goal_pause_watch_failed", goalId: row.id, error: String(err) })));
		}, PAUSE_POLL_MS);
		timer.unref?.();
		this.waiting.set(row.id, timer);
	}

	private stopWaiting(goalId: string): void {
		const timer = this.waiting.get(goalId);
		if (timer) clearInterval(timer);
		this.waiting.delete(goalId);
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

	/** Agent cost of the goal's chat and its projects' chats since the start of the month (up to `until`). */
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
		if (step.reason === "verify" && reason === "verify") return { line: "Every project is done: check the goal is met", body: "Check the goal's statement on the base branch (run what proves it). When it holds, run `yard goal met` and say so. If something is missing, add a project for it (yard goal project add)." };
		const project = g.projects.find((p) => p.id === step.project);
		if (step.reason === "project-finished") return { line: `The project ${project?.slug ?? ""} finished`.replace("  ", " "), body: `The project ${project?.slug ?? ""} (“${project?.title ?? ""}”) finished. Write a short update (yard goal update), then carry the goal on: add the projects that come next (yard goal project add), or, when nothing is left, check the goal.` };
		if (step.reason === "project-stuck") {
			const left = project?.criteriaLeft ?? 0;
			return { line: `The project ${project?.slug ?? ""} stopped with ${left} criteria open`, body: `The project ${project?.slug ?? ""} stopped with ${left} of its criteria open and asked nothing. Find out why (yard project list, yard chat message project:${project?.slug ?? "<slug>"}) and get it going again, or change what comes next. Do not do its work yourself.` };
		}
		if (reason === "apps-applied") return { line: "App changes were settled", body: "The app changes waiting for the person were applied or rejected. Carry the goal on." };
		if (reason === "resumed") return { line: "The goal was resumed", body: "The goal was resumed. Take in what was written while it was paused, then carry it on." };
		if (reason === "retry") return { line: "Trying again", body: "The person asked to try again after the last iterations changed nothing. Look at why (goal.md, its projects), and take a step that moves the goal on, or ask the one question that unblocks it." };
		const open = g.openDecisions ?? 0;
		if (open > 0)
			return g.autonomy === "autopilot"
				? { line: `Decide the ${open} open decision${open === 1 ? "" : "s"}`, body: `goal.md has ${open} open row${open === 1 ? "" : "s"}. Decide them yourself as \`assumed\`, with your reason, except Limits and what is always asked (ask those, one at a time).` }
				: { line: "Ask the next open decision", body: `goal.md has ${open} open row${open === 1 ? "" : "s"}. Ask the next one, one question with your recommendation.` };
		if (!g.projects.length) return { line: "Add the first projects", body: "Nothing is open in goal.md and the goal has no projects. Write each project's plan to a file and add it (yard goal project add \"<title>\" --plan <file>)." };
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
}
