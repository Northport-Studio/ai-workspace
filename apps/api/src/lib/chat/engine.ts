import { compareVersions, newId, RequestError } from "@yard/shared";
import { docIds, SPEC_FRAGMENT } from "@yard/shared/canvas";
import { type ChatQuestion, chatTitle, gitEventText, parseChatActions, parseChatQuestions } from "@yard/shared/chat";
import { type AgentChoice, type AgentEvent, type AgentLimits, type AgentLimitWindow, type AgentTodo, type Chat, type ChatActivity, type ChatDelta, type ChatGitEvent, type ChatLive, type ChatLoadNotice, type ChatMessage, type ChatQueueItem, type ChatStatus, type ChatSubagent, type ChatSummary, type ChatUsage, type QueueReason, TOOL_TEXT_MAX } from "@yard/shared/contract";
import { fragmentToMarkdown } from "@yard/shared/doc";
import type { AgentTurnParams, LoadPolicy } from "@yard/shared/protocol";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { agentLimitSnapshot, agentUsage, agentUsageLimit, chat, chatMessage, type ChatMessageMeta, chatQueue, container, containerRepo, repo, runner, type TurnMode, user, workspace, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { ResolvedAgent } from "../agents.ts";
import { BOX_SESSION_TTL } from "../box-session.ts";
import type { RunnerStreamHandle } from "../link-registry.ts";
import { redact } from "../redact.ts";
import { sheetPlace, resolveMirrors } from "../sheets.ts";
import { buildContext, wantedMirrors } from "./context.ts";
import { buildPrompt, type PromptRepo } from "./prompt.ts";

export type ChatRow = typeof chat.$inferSelect;
type MessageRow = typeof chatMessage.$inferSelect;
type QueueRow = typeof chatQueue.$inferSelect;
type UserRow = { id: string; name: string; email: string };

const PAGE = 60;
const HISTORY_MESSAGES = 12;
const HISTORY_CHARS = 1500;
const MAX_ACTIVITY = 300;
/** Characters of tool input and output one turn keeps, in all; past it, steps are kept without them. */
const MAX_TOOL_TEXT = 200_000;
/** Subagents one turn keeps track of. */
const MAX_SUBAGENTS = 50;
/** The agent CLIs that can stop one subagent without stopping the turn. */
const STOPS_SUBAGENTS: ReadonlySet<string> = new Set(["claude", "fake"]);
/** How long a turn whose runner dropped off waits for it to come back before it ends as interrupted. */
const TURN_RECONNECT_MS = 5 * 60_000;
/** Runners from this version keep a turn running through a dropped link and let a new stream attach to it. */
const MIN_REATTACH_VERSION = "0.10.0";
/** How many times in a row Yard carries on a chat's turn by itself after it was cut off. */
const MAX_AUTO_RESUMES = 2;
/** At most one rewrite of a turn's "queued for load" line per this long: its place changes with every turn that starts. */
const LOAD_NOTICE_MS = 3_000;
/** How often held turns are checked for an account whose usage reset. */
const USAGE_SWEEP_MS = 30_000;

/** The load gate's settings saved for a runner, as the runner takes them. */
export function loadPolicyOf(row: typeof runner.$inferSelect): LoadPolicy {
	return { cpuThreshold: row.cpuThreshold, memoryThreshold: row.memoryThreshold, hysteresis: row.loadHysteresis, maxQueueWaitMinutes: row.maxQueueWaitMinutes, autoPauseIdleBoxes: row.autoPauseIdleBoxes, busyIdleMinutes: row.busyIdleMinutes };
}

/** "CPU 94%, memory 61%": what the runner said when it held the turn. */
function loadText(cpu: number | null | undefined, mem: number | null | undefined): string {
	const parts = [cpu != null ? `CPU ${Math.round(cpu)}%` : null, mem != null ? `memory ${Math.round(mem)}%` : null].filter(Boolean);
	return parts.length ? ` (${parts.join(", ")})` : "";
}

/** The key an account's usage limit is kept under: its id, or person and agent for one without an account. */
const usageKey = (userId: string, agent: ResolvedAgent) => agent.accountId ?? `${userId}:${agent.provider}`;

function usageText(resetsAt: Date | null): string {
	const when = resetsAt ? ` It resets ${resetsAt.toISOString().slice(0, 16).replace("T", " ")} UTC, and waiting messages start again by themselves then.` : " Press Resume once usage is available again.";
	return `Your AI usage limit was reached. This message is waiting and will start when usage is available again.${when}`;
}

/** What the agent is told when it carries on a turn that was cut off. */
const RESUME_MESSAGE = "Your previous turn was cut off before it finished (the runner lost its connection, or the workspace moved to another runner). Carry on where you left off: check git status in the worktrees and your todo list, finish what is left, and do not redo finished work.";

interface LiveTurn {
	turnId: string;
	chat: ChatRow;
	mode: TurnMode;
	userId: string;
	agent: ResolvedAgent | null;
	stream: RunnerStreamHandle | null;
	/** Where the turn runs, that runner's version, and what it was started with: what a stream after a dropped link needs. */
	runnerId: string | null;
	runnerVersion: string | null;
	params: AgentTurnParams | null;
	/** Set while the link to the runner is down: gives up on the turn when it does not come back in time. */
	reconnect: ReturnType<typeof setTimeout> | null;
	/** The turn ended because its runner went away, not because the agent finished or was stopped. */
	interrupted: boolean;
	/** Finished blocks of the reply, and the block being written. */
	blocks: string[];
	partial: string;
	/** Everything published so far, exactly as a browser accumulating deltas has it. */
	text: string;
	activity: ChatActivity[];
	/** Subagents the agent handed work to; their steps are in `activity` with a `parent`, their text in their own `text`. */
	subagents: ChatSubagent[];
	/** Characters of tool input and output kept so far, against `MAX_TOOL_TEXT`. */
	toolText: number;
	todos: AgentTodo[];
	queuedPosition: number | null;
	queuedReason: QueueReason | null;
	queuedLoad: { cpuPercent: number | null; memPercent: number | null } | null;
	/** The queue item the turn came from: put back (held) when the account runs out of usage. */
	item: QueueRow | null;
	/** The "queued for load" system line, while there is one: rewritten in place as the turn moves up. */
	loadNotice: { id: string; chain: Promise<void>; at: number; timer: ReturnType<typeof setTimeout> | null; next: ChatLoadNotice | null } | null;
	/** Stopped while still waiting on the runner because its account ran out of usage: held, not failed. */
	holdForUsage: string | null;
	/** What the agent CLI reported it used, summed over the turn. */
	usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costUsd: number | null };
	/** The account's plan-limit windows, as the CLI last reported them in this turn. */
	limits: AgentLimitWindow[] | null;
	/** The model the agent CLI said it runs, when it says. */
	reportedModel: string | null;
	startedAt: number;
	error: { message: string; auth: boolean; usageLimit?: boolean; resetsAt?: string; interrupted?: boolean } | null;
	cancelled: boolean;
	/** Stopped because its workspace moves to another runner: it carries on there, so it is neither stopped nor failed. */
	pausedForMove: boolean;
	finished: boolean;
}

export interface TurnEnd {
	chat: ChatRow;
	mode: TurnMode;
	userId: string;
	/** The turn ran to the end without an error or a stop. */
	ok: boolean;
	cancelled: boolean;
	questions: ChatQuestion[];
	error: { message: string; auth: boolean } | null;
	todos: AgentTodo[];
	/** The turn was cut off, and Yard queued its continuation. */
	continues: boolean;
	/** The agent account ran out of AI usage: the turn waits (held) and runs again once usage is back. Not an error. */
	held: boolean;
	/** The turn's own id, the queued message it ran (the id `send` answered), and the turn it carried on, if it did. */
	turnId: string;
	itemId: string | null;
	resumesTurnId: string | null;
}

export interface SendInput extends AgentChoice {
	text: string;
	contextBlockIds?: string[];
	/** The sheet the message was sent from; its blocks (and pins) are the context. Null or absent: the workspace canvas. */
	sheetId?: string | null;
	attachments?: string[];
}

/**
 * Chats with agents. Every message is queued; the queue drains one turn at a
 * time per chat. A turn is one run of an agent CLI on the workspace's runner:
 * the API builds the prompt, relays what comes back to everyone watching, and
 * stores the result. Nothing of the agent runs here.
 */
export class ChatEngine {
	private readonly live = new Map<string, LiveTurn>();
	/** Turns Yard carried on by itself in a row, by chat: a turn that keeps getting cut off stops being carried on. */
	private readonly resumes = new Map<string, number>();
	/** Turns stopped while their runner was away: the runner is told to stop them too when it is back. */
	private readonly orphans = new Map<string, LiveTurn>();
	private readonly starting = new Set<string>();
	/** The workspace of each chat in `starting`. */
	private readonly startingWs = new Map<string, string>();
	/** The container of each chat in `starting`. */
	private readonly startingIn = new Map<string, string | null>();
	/** Called after a turn's result is stored (container stages hang off this). */
	readonly turnEnded: ((end: TurnEnd) => Promise<void>)[] = [];
	readonly planChanged: ((chat: ChatRow, todos: AgentTodo[]) => Promise<void>)[] = [];
	/** A step of a running turn started or finished. */
	readonly activityChanged: ((chat: ChatRow, step: ChatActivity) => void)[] = [];
	readonly statusChanged: ((chat: ChatRow, status: ChatStatus) => Promise<void>)[] = [];

	constructor(private readonly deps: AppDeps) {}

	/**
	 * After a restart nothing is running, whatever the rows say. Chats from
	 * before chats had owners get one: a project's chat is its creator's, the
	 * workspace chat the workspace creator's. What is still queued runs once
	 * the workspace's runner is back (see `resume`).
	 */
	async recover(): Promise<void> {
		const { db } = this.deps;
		// Turns the restart cut off are carried on once their runner is connected.
		const cut = await db.select().from(chat).where(and(eq(chat.status, "running"), isNull(chat.closedAt)));
		for (const row of cut) {
			if (!row.userId || !row.turnId) continue;
			// The message the turn started with says its kind and when it started (a git line may have come after it).
			const [first] = await db
				.select({ meta: chatMessage.meta, at: chatMessage.createdAt })
				.from(chatMessage)
				.where(and(eq(chatMessage.chatId, row.id), sql`${chatMessage.meta}->>'mode' IS NOT NULL`))
				.orderBy(desc(chatMessage.seq))
				.limit(1);
			const mode = first?.meta?.mode ?? "chat";
			// A project's spec draft cut off by the restart is carried on by its container (`Containers.recover`).
			if (mode === "spec-draft") continue;
			const queued = await this.queueResume(row, { userId: row.userId, mode, turnId: row.turnId, at: first?.at ?? new Date() }).catch(() => false);
			if (queued) await this.post(row, { role: "system", text: "Yard restarted while the agent was working. It carries on once the runner is connected." });
		}
		await db.update(chat).set({ status: "idle", turnId: null }).where(eq(chat.status, "running"));
		await db.execute(sql`
			UPDATE ${chat} SET user_id = COALESCE(
				(SELECT ${container.createdBy} FROM ${container} WHERE ${container.id} = ${chat.containerId}),
				(SELECT ${workspace.createdBy} FROM ${workspace} WHERE ${workspace.id} = ${chat.workspaceId})
			) WHERE ${chat.userId} IS NULL AND ${chat.forkedFromId} IS NULL`);
	}

	/** Runs what was left waiting in the chats of these workspaces (their runner just came back, or the API restarted), and follows turns whose link dropped again. */
	async resume(workspaceIds: string[]): Promise<void> {
		if (!workspaceIds.length) return;
		// Turns whose link dropped pick up where their agent is now.
		for (const turn of this.live.values()) if (turn.reconnect && workspaceIds.includes(turn.chat.workspaceId)) void this.reattach(turn);
		for (const [turnId, turn] of this.orphans) {
			if (!workspaceIds.includes(turn.chat.workspaceId) || !turn.runnerId || !turn.params) continue;
			this.orphans.delete(turnId);
			void this.deps.links
				.openStream(turn.runnerId, "agent.turn", { ...turn.params, reattach: true })
				.then((stream) => {
					stream.write({ type: "cancel" });
					stream.close();
				})
				.catch(() => {});
		}
		await this.autoResume(workspaceIds).catch((err) => console.error(JSON.stringify({ tag: "chat_auto_resume_failed", error: String(err) })));
		const rows = await this.deps.db.selectDistinct({ id: chatQueue.chatId }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).where(inArray(chat.workspaceId, workspaceIds));
		for (const r of rows) void this.drain(r.id);
	}

	/**
	 * Chats of these workspaces (with "carry on interrupted work" on) whose last turn was cut off by the runner going
	 * away and was not carried on: each is queued to carry on once more. One continuation per return of the runner: if it
	 * is cut off again, it waits for the next return (or for someone to press Resume).
	 */
	private async autoResume(workspaceIds: string[]): Promise<void> {
		const { db } = this.deps;
		const rows = await db
			.select({ chat })
			.from(chat)
			.innerJoin(workspace, eq(workspace.id, chat.workspaceId))
			.where(and(inArray(chat.workspaceId, workspaceIds), eq(workspace.autoResume, true), eq(chat.status, "error"), isNull(chat.closedAt), isNotNull(chat.userId)));
		for (const { chat: row } of rows) {
			if (this.isRunning(row.id)) continue;
			const cut = await this.interruptedTurn(row);
			if (!cut) continue;
			if (!(await this.queueResume(row, cut, true))) continue;
			await this.setStatus(row, "idle");
			// Spent: a continuation that is cut off again is not carried on before the runner's next return.
			this.resumes.set(row.id, MAX_AUTO_RESUMES);
		}
	}

	private scopeWhere(workspaceId: string, containerId: string | null) {
		return and(eq(chat.workspaceId, workspaceId), containerId ? eq(chat.containerId, containerId) : isNull(chat.containerId));
	}

	private readonly ensuring = new Map<string, Promise<ChatRow>>();

	/** This person's chat in the workspace (`containerId` null) or a container: their newest open one, made when they have none. */
	ensure(workspaceId: string, containerId: string | null, userId: string | null): Promise<ChatRow> {
		const key = `${workspaceId}/${containerId ?? ""}/${userId ?? ""}`;
		let pending = this.ensuring.get(key);
		if (!pending) {
			pending = (async () => {
				const { db } = this.deps;
				const where = and(this.scopeWhere(workspaceId, containerId), userId ? eq(chat.userId, userId) : isNull(chat.userId), isNull(chat.closedAt));
				const [existing] = await db.select().from(chat).where(where).orderBy(desc(chat.createdAt), desc(chat.id)).limit(1);
				if (existing) return existing;
				const [made] = await db.insert(chat).values({ workspaceId, containerId, userId }).returning();
				this.announceChat(made!);
				return made!;
			})().finally(() => this.ensuring.delete(key));
			this.ensuring.set(key, pending);
		}
		return pending;
	}

	/**
	 * Another chat of this person's own in the same place, beside the ones they
	 * have: a new tab. Their newest is given back instead while nothing was
	 * written in it, so asking twice does not pile up empty ones.
	 */
	async create(workspaceId: string, containerId: string | null, userId: string): Promise<ChatRow> {
		const { db } = this.deps;
		const [newest] = await db.select().from(chat).where(and(this.scopeWhere(workspaceId, containerId), eq(chat.userId, userId), isNull(chat.closedAt))).orderBy(desc(chat.createdAt), desc(chat.id)).limit(1);
		if (newest && newest.nextSeq === 1 && !this.isRunning(newest.id) && !(await this.queue(newest.id)).length) return newest;
		const [made] = await db.insert(chat).values({ workspaceId, containerId, userId }).returning();
		this.announceChat(made!);
		return made!;
	}

	/**
	 * Closes a chat: its tab goes away for everyone and nothing more is written
	 * in it. The messages stay (a project's chat log still has them). Refused
	 * while its agent works: that is stopped first.
	 */
	async shut(row: ChatRow): Promise<void> {
		if (row.closedAt) return;
		if (this.isRunning(row.id)) throw new RequestError(409, "agent_busy", "The agent is working in this chat. Stop it first.");
		const { db } = this.deps;
		await db.delete(chatQueue).where(eq(chatQueue.chatId, row.id));
		await db.update(chat).set({ closedAt: new Date() }).where(eq(chat.id, row.id));
		this.publish(row, "chat.closed", { chatId: row.id, containerId: row.containerId });
	}

	/** Clears a conversation: the chat is closed and an empty one of the same person takes its place. The agent starts fresh there. */
	async clear(row: ChatRow, userId: string): Promise<ChatRow> {
		await this.shut(row);
		return this.create(row.workspaceId, row.containerId, userId);
	}

	/** A container's first chat: the one the spec was drafted in. Made for the container's creator when there is none. */
	async primary(workspaceId: string, containerId: string, creatorId: string | null): Promise<ChatRow> {
		const [first] = await this.deps.db.select().from(chat).where(this.scopeWhere(workspaceId, containerId)).orderBy(asc(chat.createdAt), asc(chat.id)).limit(1);
		return first ?? this.ensure(workspaceId, containerId, creatorId);
	}

	/** Every chat of a container. */
	async ofContainer(containerId: string): Promise<ChatRow[]> {
		return this.deps.db.select().from(chat).where(eq(chat.containerId, containerId)).orderBy(asc(chat.createdAt), asc(chat.id));
	}

	/** A line about the project's branches in each of its open chats that has messages; in its first chat when none has. */
	async postGitEvent(workspaceId: string, containerId: string, event: ChatGitEvent): Promise<void> {
		const open = (await this.ofContainer(containerId)).filter((c) => !c.closedAt && c.nextSeq > 1);
		const targets = open.length ? open : [await this.primary(workspaceId, containerId, null)];
		for (const row of targets) if (!row.closedAt) await this.post(row, { role: "system", text: gitEventText(event), meta: { git: event } });
	}

	/** A turn of one of these kinds is running in one of the container's chats. Without `modes`, any turn. */
	busy(containerId: string, modes?: TurnMode[]): boolean {
		for (const turn of this.live.values()) if (turn.chat.containerId === containerId && !turn.finished && (!modes || modes.includes(turn.mode))) return true;
		for (const id of this.starting) if (this.startingIn.get(id) === containerId && !modes) return true;
		return false;
	}

	/** What a chat's turn would be running, if one runs. */
	runningMode(chatId: string): TurnMode | null {
		return this.live.get(chatId)?.mode ?? null;
	}

	/** Who a chat belongs to, where it was started from, and how far along it is. */
	private async summary(row: ChatRow): Promise<ChatSummary> {
		const { db } = this.deps;
		const source = row.forkedFromId ? await this.byId(row.forkedFromId) : null;
		const known = await this.names([row.userId, source?.userId ?? null]);
		const [last] = await db.select({ at: chatMessage.createdAt }).from(chatMessage).where(eq(chatMessage.chatId, row.id)).orderBy(desc(chatMessage.seq)).limit(1);
		const [first] = await db.select({ text: chatMessage.text }).from(chatMessage).where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "user"))).orderBy(asc(chatMessage.seq)).limit(1);
		return {
			id: row.id,
			workspaceId: row.workspaceId,
			containerId: row.containerId,
			owner: row.userId ? { id: row.userId, name: known.get(row.userId) ?? "Someone" } : null,
			forkedFrom: row.forkedFromId ? { chatId: row.forkedFromId, owner: source?.userId ? { id: source.userId, name: known.get(source.userId) ?? "Someone" } : null, seq: row.forkedSeq ?? 0 } : null,
			title: first ? chatTitle(first.text) : null,
			status: row.status,
			messages: row.nextSeq - 1,
			lastActivityAt: (last?.at ?? row.createdAt).toISOString(),
			createdAt: row.createdAt.toISOString(),
		};
	}

	/**
	 * The chats of the workspace (`containerId` null) or of a container that
	 * anyone has written in, and the caller's own even when empty. Closed ones
	 * are left out. Oldest first.
	 */
	async list(workspaceId: string, containerId: string | null, callerId: string): Promise<ChatSummary[]> {
		const rows = await this.deps.db.select().from(chat).where(and(this.scopeWhere(workspaceId, containerId), isNull(chat.closedAt))).orderBy(asc(chat.createdAt), asc(chat.id));
		const waiting = new Set((await this.deps.db.selectDistinct({ id: chatQueue.chatId }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).where(this.scopeWhere(workspaceId, containerId))).map((r) => r.id));
		const shown = rows.filter((r) => r.nextSeq > 1 || r.userId === callerId || waiting.has(r.id) || this.isRunning(r.id));
		return Promise.all(shown.map((r) => this.summary(r)));
	}

	/** Tells everyone in the workspace a chat exists or changed hands, so their tabs follow. */
	private announceChat(row: ChatRow): void {
		void this.summary(row)
			.then((summary) => this.deps.broker.publish(`ws:${row.workspaceId}`, "chat.created", summary))
			.catch(() => {});
	}

	/**
	 * Writing into someone else's chat: a new chat of the caller's own in the
	 * same place, which quotes that chat's messages so far to the agent as
	 * text. No agent session is shared: the new chat runs on the caller's
	 * account and starts fresh.
	 */
	async fork(source: ChatRow, sender: UserRow): Promise<ChatRow> {
		const { db } = this.deps;
		const [made] = await db.insert(chat).values({ workspaceId: source.workspaceId, containerId: source.containerId, userId: sender.id, forkedFromId: source.id, forkedSeq: source.nextSeq - 1 }).returning();
		const owner = source.userId ? ((await this.names([source.userId])).get(source.userId) ?? "someone") : "someone";
		await this.post(made!, { role: "system", text: `Started from ${owner}'s chat. Its messages are given to the agent as text, not as a shared session.` });
		const fresh = (await this.byId(made!.id))!;
		this.announceChat(fresh);
		return fresh;
	}

	/** The kind of turn the last agent reply in this chat came from, looking into the chat it was started from when it has none of its own. */
	async lastAgentMode(row: ChatRow): Promise<TurnMode | null> {
		const { db } = this.deps;
		const last = async (chatId: string, upTo?: number) =>
			(await db.select({ meta: chatMessage.meta }).from(chatMessage).where(and(eq(chatMessage.chatId, chatId), eq(chatMessage.role, "agent"), upTo !== undefined ? lte(chatMessage.seq, upTo) : undefined)).orderBy(desc(chatMessage.seq)).limit(1))[0];
		const own = await last(row.id);
		if (own) return own.meta.mode ?? "chat";
		if (row.forkedFromId) return (await last(row.forkedFromId, row.forkedSeq ?? 0))?.meta.mode ?? null;
		return null;
	}

	async byId(chatId: string): Promise<ChatRow | null> {
		return (await this.deps.db.select().from(chat).where(eq(chat.id, chatId)))[0] ?? null;
	}

	isRunning(chatId: string): boolean {
		return this.live.has(chatId) || this.starting.has(chatId);
	}

	private publish(row: ChatRow, name: "chat.delta" | "chat.message" | "chat.status" | "chat.queue" | "chat.created" | "chat.closed", payload: unknown): void {
		this.deps.broker.publish(`ws:${row.workspaceId}`, name, payload);
	}

	private async names(ids: (string | null)[]): Promise<Map<string, string>> {
		const wanted = [...new Set(ids.filter((i): i is string => !!i))];
		if (!wanted.length) return new Map();
		const rows = await this.deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, wanted));
		return new Map(rows.map((r) => [r.id, r.name]));
	}

	private toMessage(row: MessageRow, names: Map<string, string>): ChatMessage {
		const meta = row.meta ?? {};
		return {
			id: row.id,
			chatId: row.chatId,
			seq: row.seq,
			role: row.role,
			author: row.role === "user" && row.userId ? { id: row.userId, name: names.get(row.userId) ?? "Someone" } : null,
			text: row.text,
			context: meta.context ?? [],
			attachments: meta.attachments ?? [],
			activity: meta.activity ?? [],
			subagents: meta.subagents ?? [],
			questions: meta.questions ?? [],
			actions: meta.actions ?? [],
			feedbackSent: meta.feedbackSent ?? [],
			specsCreated: meta.specsCreated ?? [],
			error: meta.error ?? null,
			load: meta.load ?? null,
			usage: meta.usage ?? null,
			turnUsage: meta.turnUsage ?? null,
			cancelled: !!meta.cancelled,
			agent: meta.agent ?? null,
			git: meta.git ?? null,
			createdAt: row.createdAt.toISOString(),
		};
	}

	/** A page of messages, oldest first, ending just before `before`. */
	async messages(chatId: string, before?: number): Promise<{ messages: ChatMessage[]; hasMore: boolean }> {
		const rows = await this.deps.db
			.select()
			.from(chatMessage)
			.where(and(eq(chatMessage.chatId, chatId), before ? lt(chatMessage.seq, before) : undefined))
			.orderBy(desc(chatMessage.seq))
			.limit(PAGE + 1);
		const page = rows.slice(0, PAGE).reverse();
		const names = await this.names(page.map((r) => r.userId));
		return { messages: page.map((r) => this.toMessage(r, names)), hasMore: rows.length > PAGE };
	}

	private toLive(turn: LiveTurn): ChatLive {
		return { turnId: turn.turnId, text: turn.text, activity: turn.activity, subagents: turn.subagents, todos: turn.todos, queuedPosition: turn.queuedPosition, queuedReason: turn.queuedPosition === null ? null : turn.queuedReason, load: turn.queuedPosition === null ? null : turn.queuedLoad, startedBy: turn.userId };
	}

	async queue(chatId: string): Promise<ChatQueueItem[]> {
		const rows = await this.deps.db.select().from(chatQueue).where(eq(chatQueue.chatId, chatId)).orderBy(asc(chatQueue.createdAt), asc(chatQueue.id));
		const names = await this.names(rows.map((r) => r.userId));
		return rows.map((r) => ({ id: r.id, chatId: r.chatId, author: { id: r.userId, name: names.get(r.userId) ?? "Someone" }, text: r.resumesTurnId ? "Carry on after the interruption" : r.text || (r.mode === "implement" ? "Work on the spec" : r.mode === "spec-draft" ? "Write the spec" : ""), held: !!r.heldBy, createdAt: r.createdAt.toISOString() }));
	}

	async state(row: ChatRow): Promise<Chat> {
		const fresh = (await this.byId(row.id)) ?? row;
		const turn = this.live.get(row.id);
		const { owner, forkedFrom } = await this.summary(fresh);
		return { id: fresh.id, workspaceId: fresh.workspaceId, containerId: fresh.containerId, owner, forkedFrom, status: fresh.status, ...(await this.messages(row.id)), queue: await this.queue(row.id), live: turn ? this.toLive(turn) : null };
	}

	/** Appends a message and tells everyone watching. */
	async post(row: ChatRow, input: { role: MessageRow["role"]; text: string; userId?: string | null; meta?: ChatMessageMeta }): Promise<ChatMessage> {
		const { db } = this.deps;
		const [next] = await db
			.update(chat)
			.set({ nextSeq: sql`${chat.nextSeq} + 1` })
			.where(eq(chat.id, row.id))
			.returning({ nextSeq: chat.nextSeq });
		const [inserted] = await db
			.insert(chatMessage)
			.values({ chatId: row.id, seq: (next?.nextSeq ?? 2) - 1, role: input.role, userId: input.userId ?? null, text: input.text, meta: input.meta ?? {} })
			.returning();
		const message = this.toMessage(inserted!, await this.names([inserted!.userId]));
		this.publish(row, "chat.message", message);
		return message;
	}

	/** Rewrites a message in place and tells everyone watching (browsers replace the message with the same id). */
	async update(row: ChatRow, messageId: string, input: { text: string; meta?: ChatMessageMeta }): Promise<ChatMessage | null> {
		const [updated] = await this.deps.db
			.update(chatMessage)
			.set({ text: input.text, ...(input.meta ? { meta: input.meta } : {}) })
			.where(and(eq(chatMessage.id, messageId), eq(chatMessage.chatId, row.id)))
			.returning();
		if (!updated) return null;
		const message = this.toMessage(updated, await this.names([updated.userId]));
		this.publish(row, "chat.message", message);
		return message;
	}

	/**
	 * Records that a project was made from the spec action at `index` of a message, when that message is in a chat
	 * of this workspace and the action is a spec; anything else is ignored. Appended in one statement, so two
	 * people creating at once both stay on the list; then every open chat is told.
	 */
	async specCreated(workspaceId: string, from: { chatId: string; messageId: string; index: number }, containerId: string): Promise<void> {
		const row = await this.byId(from.chatId);
		if (!row || row.workspaceId !== workspaceId) return;
		const [found] = await this.deps.db.select({ meta: chatMessage.meta }).from(chatMessage).where(and(eq(chatMessage.id, from.messageId), eq(chatMessage.chatId, row.id)));
		if (found?.meta?.actions?.[from.index]?.kind !== "spec") return;
		const entry = JSON.stringify([{ index: from.index, containerId }]);
		const [updated] = await this.deps.db
			.update(chatMessage)
			.set({ meta: sql`jsonb_set(coalesce(${chatMessage.meta}, '{}'::jsonb), '{specsCreated}', coalesce(${chatMessage.meta}->'specsCreated', '[]'::jsonb) || ${entry}::jsonb)` })
			.where(eq(chatMessage.id, from.messageId))
			.returning();
		if (updated) this.publish(row, "chat.message", this.toMessage(updated, await this.names([updated.userId])));
	}

	private async setStatus(row: ChatRow, status: ChatStatus): Promise<void> {
		await this.deps.db
			.update(chat)
			.set({ status, turnId: status === "running" ? (this.live.get(row.id)?.turnId ?? null) : null })
			.where(eq(chat.id, row.id));
		this.publish(row, "chat.status", { chatId: row.id, containerId: row.containerId, status, ...(status === "running" ? { mode: this.live.get(row.id)?.mode ?? null } : {}) });
		for (const hook of this.statusChanged) await hook(row, status).catch((err) => console.error(JSON.stringify({ tag: "chat_status_hook_failed", error: String(err) })));
	}

	/** Queues a message. It starts at once when the agent is free. */
	async send(row: ChatRow, sender: UserRow, input: SendInput, mode: TurnMode = "chat"): Promise<ChatQueueItem> {
		const { db } = this.deps;
		const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(chatQueue).where(eq(chatQueue.chatId, row.id));
		if (n >= 20) throw new RequestError(409, "queue_full", "Too many messages are waiting. Let the agent catch up first.");
		const [item] = await db
			.insert(chatQueue)
			.values({ chatId: row.id, userId: sender.id, text: input.text, mode, contextBlockIds: input.contextBlockIds ?? [], sheetId: row.containerId ? null : (input.sheetId ?? null), attachments: input.attachments ?? [], provider: input.provider ?? null, model: input.model ?? null, effort: input.effort ?? null })
			.returning();
		this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		void this.drain(row.id);
		return { id: item!.id, chatId: row.id, author: { id: sender.id, name: sender.name }, text: item!.text, held: false, createdAt: item!.createdAt.toISOString() };
	}

	/** Takes a waiting message back. People remove their own; `anyone` lets an owner clear others'. */
	async unqueue(row: ChatRow, itemId: string, userId: string, anyone: boolean): Promise<void> {
		const [removed] = await this.deps.db
			.delete(chatQueue)
			.where(and(eq(chatQueue.id, itemId), eq(chatQueue.chatId, row.id), anyone ? undefined : eq(chatQueue.userId, userId)))
			.returning({ id: chatQueue.id });
		if (!removed) throw new RequestError(404, "queue_item_not_found");
		this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
	}

	/** Takes back every waiting message: the person's own, or all of them with `anyone`. Returns how many went. */
	async clearQueue(row: ChatRow, userId: string, anyone: boolean): Promise<number> {
		const removed = await this.deps.db
			.delete(chatQueue)
			.where(and(eq(chatQueue.chatId, row.id), anyone ? undefined : eq(chatQueue.userId, userId)))
			.returning({ id: chatQueue.id });
		if (removed.length) this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		return removed.length;
	}

	/**
	 * Queues the continuation of a turn that was cut off, ahead of what was sent meanwhile (it sorts by the cut-off
	 * turn's start). False when the chat is closed, or its turns were carried on too many times in a row.
	 */
	private async queueResume(row: ChatRow, input: { userId: string; mode: TurnMode; turnId: string; provider?: QueueRow["provider"]; model?: string | null; effort?: string | null; at: Date }, always = false): Promise<boolean> {
		const count = this.resumes.get(row.id) ?? 0;
		if ((count >= MAX_AUTO_RESUMES && !always) || row.closedAt) return false;
		const { db } = this.deps;
		await db.insert(chatQueue).values({ chatId: row.id, userId: input.userId, text: "", mode: input.mode, resumesTurnId: input.turnId, provider: input.provider ?? null, model: input.model ?? null, effort: input.effort ?? null, createdAt: input.at });
		this.resumes.set(row.id, count + 1);
		this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		return true;
	}

	/** The turn of this chat that waits in its runner's queue: its place there, or null when nothing waits. */
	queuedPosition(chatId: string): number | null {
		const turn = this.live.get(chatId);
		return turn && !turn.finished && !turn.cancelled ? turn.queuedPosition : null;
	}

	/** Has the runner start the waiting turn now, over its limit. Returns false when no turn of this chat was waiting. */
	startNow(chatId: string): boolean {
		const turn = this.live.get(chatId);
		if (!turn?.stream || this.queuedPosition(chatId) === null) return false;
		turn.stream.write({ type: "start" });
		return true;
	}

	/** Stops the running turn. Returns false when there was none. */
	cancel(chatId: string): boolean {
		const turn = this.live.get(chatId);
		if (!turn || turn.finished) return false;
		turn.cancelled = true;
		turn.stream?.write({ type: "cancel" });
		// A runner that never answers must not leave the chat stuck.
		setTimeout(() => void this.finish(turn, 130), 10_000).unref?.();
		return true;
	}

	/**
	 * Stops one subagent of the running turn (by the id of the tool call that launched it); the turn goes on. Returns
	 * false when there is no running turn, or the subagent is not one that runs and can be stopped.
	 */
	stopSubagent(chatId: string, id: string): boolean {
		const turn = this.live.get(chatId);
		if (!turn || turn.finished || turn.cancelled || !turn.stream) return false;
		const subagent = turn.subagents.find((s) => s.id === id);
		if (!subagent?.canStop) return false;
		turn.stream.write({ type: "stop_task", id });
		return true;
	}

	private async drain(chatId: string): Promise<void> {
		if (this.isRunning(chatId)) return;
		this.starting.add(chatId);
		this.startingIn.set(chatId, null);
		try {
			const { db, links } = this.deps;
			const row = await this.byId(chatId);
			if (!row) return;
			this.startingIn.set(chatId, row.containerId);
			this.startingWs.set(chatId, row.workspaceId);
			// Messages wait for an offline runner rather than failing: `resume` runs them when it is back.
			const [ws] = await db.select({ runnerId: workspace.runnerId, status: workspace.status }).from(workspace).where(eq(workspace.id, row.workspaceId));
			if (!ws?.runnerId || ws.status !== "ready" || !links.isOnline(ws.runnerId)) return;
			const [item] = await db.select().from(chatQueue).where(eq(chatQueue.chatId, chatId)).orderBy(asc(chatQueue.createdAt), asc(chatQueue.id)).limit(1);
			// Waiting for its account's usage to come back: nothing after it runs either, in order.
			if (!item || item.heldBy) return;
			await db.delete(chatQueue).where(eq(chatQueue.id, item.id));
			this.publish(row, "chat.queue", { chatId, queue: await this.queue(chatId) });
			await this.startTurn(row, item);
		} catch (err) {
			console.error(JSON.stringify({ tag: "chat_drain_failed", chatId, error: String(err) }));
		} finally {
			this.starting.delete(chatId);
			this.startingIn.delete(chatId);
			this.startingWs.delete(chatId);
		}
	}

	private async startTurn(row: ChatRow, item: QueueRow): Promise<void> {
		const { db, links, rooms, agents, githubUsers } = this.deps;
		const turn: LiveTurn = { turnId: newId("evc"), chat: row, mode: item.mode, userId: item.userId, agent: null, stream: null, runnerId: null, runnerVersion: null, params: null, reconnect: null, interrupted: false, blocks: [], partial: "", text: "", activity: [], subagents: [], toolText: 0, todos: [], queuedPosition: null, queuedReason: null, queuedLoad: null, item, loadNotice: null, holdForUsage: null, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: null }, limits: null, reportedModel: null, startedAt: Date.now(), error: null, cancelled: false, pausedForMove: false, finished: false };
		const [sender] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, item.userId));
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		const [ctr] = row.containerId ? await db.select().from(container).where(eq(container.id, row.containerId)) : [];
		if (!sender || !ws) return;

		let posted = false;
		const postUser = async (context: ChatMessageMeta["context"] = []) => {
			if (posted) return;
			posted = true;
			if (item.resumesTurnId) await this.post(row, { role: "system", text: "The agent was interrupted and carries on where it left off.", meta: { mode: item.mode } });
			else if (item.text.trim()) await this.post(row, { role: "user", userId: sender.id, text: item.text, meta: { context, attachments: item.attachments, mode: item.mode } });
			else if (item.mode === "implement") await this.post(row, { role: "system", text: `${sender.name} started work on the spec.`, meta: { mode: item.mode } });
		};

		try {
			if (ws.status !== "ready" || !ws.runnerId || !links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The runner for this workspace is offline.");
			if (row.containerId && (!ctr || ctr.deletedAt)) throw new RequestError(404, "container_not_found", "This project no longer exists.");
			if (ctr?.closedAt) throw new RequestError(409, "container_closed", "This project is closed. Reopen it to keep working.");
			turn.agent = await agents.resolve(sender.id, { provider: item.provider ?? undefined, model: item.model ?? undefined, effort: item.effort ?? undefined }, await agents.defaultsFor(ws, ctr));
			// Out of AI usage: it waits for the account rather than failing (and the runner never sees it).
			if (await this.holdIfLimited(row, item, usageKey(sender.id, turn.agent))) return;

			// What the agent is told about: repositories, the selected blocks, the spec, and the conversation so far.
			let repos: PromptRepo[];
			if (ctr) {
				const rows = await db
					.select({ slug: repo.slug, fullName: repo.fullName, branch: containerRepo.branch, base: containerRepo.base, mode: containerRepo.mode, readOnly: workspaceRepo.readOnly })
					.from(containerRepo)
					.innerJoin(repo, eq(repo.id, containerRepo.repoId))
					.leftJoin(workspaceRepo, and(eq(workspaceRepo.repoId, containerRepo.repoId), eq(workspaceRepo.workspaceId, ws.id)))
					.where(eq(containerRepo.containerId, ctr.id));
				// Files are linked on GitHub at the base branch: the project's own branch may not be pushed yet.
				repos = rows.map(({ base, readOnly, ...r }) => ({ ...r, readOnly: !!readOnly, linkBranch: base.replace(/^origin\//, "") }));
			} else {
				const rows = await db.select({ slug: repo.slug, fullName: repo.fullName, branch: repo.defaultBranch, readOnly: workspaceRepo.readOnly }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.status, "ready")));
				repos = rows;
			}
			// A workspace message takes its context from the sheet it was sent from (the first sheet when that one is gone or no longer theirs).
			const place = ctr ? null : ((item.sheetId ? await sheetPlace(db, sender.id, ws.id, item.sheetId) : null) ?? (await sheetPlace(db, sender.id, ws.id, null)));
			const docId = ctr ? docIds.container(ws.id, ctr.slug) : (place?.docId ?? docIds.workspace(ws.id));
			const runnerId = ws.runnerId;
			// Mirrors stand for blocks of other sheets: those are read from their own sheets, if this person may open them.
			const mirrors = ctr ? new Map() : await resolveMirrors(db, rooms, runnerId, sender.id, ws.id, await rooms.read(docId, runnerId, (doc) => wantedMirrors(doc, item.contextBlockIds)));
			const { context, spec } = await rooms.read(docId, runnerId, (doc) => ({
				context: buildContext(doc, item.contextBlockIds, (slug) => (ctr ? (repos.some((r) => r.slug === slug) ? slug : null) : `repos/${slug}`), !!ctr, { prefix: place?.prefix ?? "", mirrors }),
				spec: ctr ? fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)) : "",
			}));
			// Git lines (a push, a merged pull request) are told to the agent too; other system lines are not.
			let earlier = (await db.select().from(chatMessage).where(and(eq(chatMessage.chatId, row.id), inArray(chatMessage.role, ["user", "agent", "system"]))).orderBy(desc(chatMessage.seq)).limit(HISTORY_MESSAGES))
				.reverse()
				.filter((m) => m.role !== "system" || m.meta?.git);
			// A chat started from someone else's carries theirs as quoted text, before its own.
			if (row.forkedFromId && earlier.length < HISTORY_MESSAGES) {
				const quoted = await db
					.select()
					.from(chatMessage)
					.where(and(eq(chatMessage.chatId, row.forkedFromId), inArray(chatMessage.role, ["user", "agent"]), lte(chatMessage.seq, row.forkedSeq ?? 0)))
					.orderBy(desc(chatMessage.seq))
					.limit(HISTORY_MESSAGES - earlier.length);
				earlier = [...quoted.reverse(), ...earlier];
			}
			const names = await this.names(earlier.map((m) => m.userId));
			const history = earlier.filter((m) => m.text.trim()).map((m) => ({ who: m.role === "agent" ? "Agent" : m.role === "system" ? "Yard" : (names.get(m.userId ?? "") ?? "Someone"), text: m.text.length > HISTORY_CHARS ? `${m.text.slice(0, HISTORY_CHARS)}…` : m.text }));

			const prompt = buildPrompt({
				mode: item.mode,
				workspaceName: ws.name,
				container: ctr ? { slug: ctr.slug, title: ctr.title, status: ctr.status, instructions: ctr.instructions, spec, autoPush: ws.autoPush, autoOpenPr: ws.autoPush && ws.autoOpenPr } : undefined,
				repos,
				sheet: place?.sheetId ? { name: place.name, dir: place.prefix } : undefined,
				context,
				attachments: item.attachments,
				history,
				sender: item.resumesTurnId ? "Yard" : sender.name,
				message: item.resumesTurnId ? RESUME_MESSAGE : item.text,
			});

			await postUser(context.refs);
			this.live.set(row.id, turn);
			await this.setStatus(row, "running");

			const author = await githubUsers.author(sender);
			// Another turn of the same account that just started may be refreshing its tokens: this one starts from those.
			turn.agent = await agents.beginTurn(turn.turnId, sender.id, turn.agent);
			// The limit saved for the runner goes with every turn: a runner that restarted, or was offline when it changed, has it again.
			const [limit] = await db.select().from(runner).where(eq(runner.id, ws.runnerId));
			// `git fetch` and `gh` in the turn: the sender's GitHub, in the process's environment only.
			const github = await this.deps.repos.boxGithub(ws.orgId, sender.id, ws.id).catch(() => undefined);
			const params: AgentTurnParams = { github, workspaceId: ws.id, container: ctr?.slug, turnId: turn.turnId, provider: turn.agent.provider, model: turn.agent.model ?? undefined, effort: turn.agent.effort ?? undefined, prompt, credentials: turn.agent.credentials, apiKey: turn.agent.apiKey, accountId: turn.agent.credentials ? (turn.agent.accountId ?? undefined) : undefined, author, boxSession: this.deps.boxSessions.issue({ userId: turn.userId, workspaceId: ws.id, container: ctr?.slug ?? null, kind: "turn", ref: turn.turnId, ttlMs: BOX_SESSION_TTL.turn }), concurrency: limit?.agentConcurrency ?? undefined, loadPolicy: limit ? loadPolicyOf(limit) : undefined, mode: item.mode, supersedes: item.resumesTurnId ?? undefined };
			Object.assign(turn, { runnerId: ws.runnerId, runnerVersion: links.version(ws.runnerId), params });
			const stream = await links.openStream(ws.runnerId, "agent.turn", params, { timeoutMs: 60_000 });
			turn.stream = stream;
			this.wire(turn, stream);
			if (turn.cancelled) stream.write({ type: "cancel" });
		} catch (err) {
			await postUser();
			const code = (err as { code?: string }).code;
			turn.error = { message: err instanceof Error ? err.message : "The agent could not be started.", auth: code === "agent_not_connected" };
			if (!(err instanceof RequestError)) console.error(JSON.stringify({ tag: "turn_start_failed", chatId: row.id, error: String(err) }));
			this.live.set(row.id, turn);
			await this.finish(turn, 1);
		}
	}

	/** Follows a turn's stream. A link that drops under it is waited out, on runners that keep the turn running meanwhile. */
	private wire(turn: LiveTurn, stream: RunnerStreamHandle): void {
		stream.onData((chunk) => void this.onEvent(turn, chunk as AgentEvent));
		stream.onEnd((info) => {
			if (turn.finished || turn.stream !== stream) return;
			turn.stream = null;
			const offline = info.error === "runner_offline" || info.error === "superseded";
			if (offline && !turn.cancelled && turn.runnerId && turn.runnerVersion && compareVersions(turn.runnerVersion, MIN_REATTACH_VERSION) >= 0) {
				console.warn(JSON.stringify({ tag: "chat_turn_link_lost", chatId: turn.chat.id, turnId: turn.turnId, reason: info.error }));
				if (turn.reconnect) clearTimeout(turn.reconnect);
				turn.reconnect = setTimeout(() => {
					turn.interrupted = true;
					turn.error ??= { message: "The runner went offline while the agent was working and did not come back in time.", auth: false };
					void this.finish(turn, 1);
				}, TURN_RECONNECT_MS);
				turn.reconnect.unref?.();
				if (this.deps.links.isOnline(turn.runnerId)) void this.reattach(turn);
				return;
			}
			if (offline || info.error === "turn_gone") turn.interrupted = true;
			if (!turn.error) turn.error = { message: offline || info.error === "turn_gone" ? "The runner went offline while the agent was working." : "The agent stopped unexpectedly.", auth: false };
			void this.finish(turn, 1);
		});
	}

	/** A new stream for a turn whose link dropped, now that its runner is back. Failing, it waits for the next time. */
	private async reattach(turn: LiveTurn): Promise<void> {
		if (!turn.reconnect || turn.stream || turn.finished || !turn.runnerId || !turn.params) return;
		try {
			const stream = await this.deps.links.openStream(turn.runnerId, "agent.turn", { ...turn.params, reattach: true }, { timeoutMs: 60_000 });
			if (turn.finished || turn.stream) {
				stream.write({ type: "cancel" });
				stream.close();
				return;
			}
			if (turn.reconnect) clearTimeout(turn.reconnect);
			turn.reconnect = null;
			turn.stream = stream;
			this.wire(turn, stream);
			if (turn.cancelled) stream.write({ type: "cancel" });
		} catch (err) {
			console.warn(JSON.stringify({ tag: "chat_turn_reattach_failed", chatId: turn.chat.id, turnId: turn.turnId, error: String(err) }));
		}
	}

	private delta(turn: LiveTurn, payload: ChatDelta): void {
		this.publish(turn.chat, "chat.delta", payload);
	}

	private appendText(turn: LiveTurn, text: string): void {
		turn.text += text;
		this.delta(turn, { chatId: turn.chat.id, turnId: turn.turnId, kind: "text", text });
	}

	private async onEvent(turn: LiveTurn, event: AgentEvent): Promise<void> {
		if (turn.finished) return;
		const ids = { chatId: turn.chat.id, turnId: turn.turnId };
		switch (event.type) {
			case "session":
				if (event.model) turn.reportedModel = event.model;
				return;
			case "queued": {
				turn.queuedPosition = event.position;
				turn.queuedReason = event.reason ?? "concurrency";
				turn.queuedLoad = turn.queuedReason === "load" ? { cpuPercent: event.cpuPercent ?? null, memPercent: event.memPercent ?? null } : null;
				this.delta(turn, { ...ids, kind: "queued", position: event.position, reason: turn.queuedReason, cpuPercent: turn.queuedLoad?.cpuPercent ?? null, memPercent: turn.queuedLoad?.memPercent ?? null });
				if (turn.queuedReason === "load" || turn.loadNotice) this.noteLoad(turn, { state: "queued", position: event.position, cpuPercent: turn.queuedLoad?.cpuPercent ?? null, memPercent: turn.queuedLoad?.memPercent ?? null });
				return;
			}
			case "started":
				turn.queuedPosition = null;
				turn.queuedReason = null;
				if (turn.loadNotice) this.noteLoad(turn, { state: "started" }, true);
				return this.delta(turn, { ...ids, kind: "started" });
			case "text.delta":
				// A subagent's text is its own, not part of the reply: it arrives whole as `message`.
				if (event.parent) return;
				// A new block of the reply starts on its own paragraph.
				if (!turn.partial && turn.blocks.length) this.appendText(turn, "\n\n");
				turn.partial += event.text;
				return this.appendText(turn, event.text);
			case "message":
				if (event.parent) return this.subagentText(turn, event.parent, event.text);
				// When the block was streamed, its text is already out; the finished block is the authoritative copy.
				if (!turn.partial) this.appendText(turn, `${turn.blocks.length ? "\n\n" : ""}${event.text}`);
				turn.blocks.push(event.text);
				turn.partial = "";
				return;
			case "tool": {
				// What the step is opened to show, while the turn has room for it.
				const kept = (text: string | undefined) => {
					if (!text || turn.toolText + text.length > MAX_TOOL_TEXT) return undefined;
					turn.toolText += text.length;
					return text;
				};
				let entry = turn.activity.find((a) => a.id === event.id);
				if (!entry) {
					if (turn.activity.length >= MAX_ACTIVITY) return;
					entry = { id: event.id, kind: event.kind, label: event.label, detail: event.detail, done: false, ...(event.parent ? { parent: event.parent } : {}) };
					const input = kept(event.input);
					if (input) entry.input = input;
					turn.activity.push(entry);
				}
				if (event.phase === "end") {
					Object.assign(entry, { done: true, ok: event.ok ?? true, label: event.label || entry.label });
					const output = kept(event.output);
					if (output) entry.output = output;
				}
				for (const hook of this.activityChanged) hook(turn.chat, entry);
				return this.delta(turn, { ...ids, kind: "tool", activity: entry });
			}
			case "subagent": {
				const { type: _, ...fields } = event;
				let entry = turn.subagents.find((s) => s.id === event.id);
				if (!entry) {
					if (turn.subagents.length >= MAX_SUBAGENTS) return;
					entry = { ...fields, startedAt: new Date().toISOString(), canStop: false };
					turn.subagents.push(entry);
				} else Object.assign(entry, fields);
				if (entry.summary) entry.summary = redact(entry.summary);
				if (entry.status !== "running") entry.endedAt ??= new Date().toISOString();
				entry.canStop = entry.status === "running" && !!entry.taskId && STOPS_SUBAGENTS.has(turn.agent?.provider ?? "");
				return this.delta(turn, { ...ids, kind: "subagent", subagent: entry });
			}
			case "todos":
				turn.todos = event.items;
				this.delta(turn, { ...ids, kind: "todos", todos: event.items });
				for (const hook of this.planChanged) await hook(turn.chat, event.items).catch(() => {});
				return;
			case "error":
				turn.error = { message: redact(event.message).slice(0, 600), auth: !!event.auth, ...(event.usageLimit ? { usageLimit: true, ...(event.resetsAt ? { resetsAt: event.resetsAt } : {}) } : {}) };
				return;
			case "credentials":
				// Tokens the CLI refreshed mid-turn: the next turn must start from these.
				if (turn.agent) await this.deps.agents.takeTurnCredentials(turn.turnId, turn.agent, turn.userId, event.bundle);
				return;
			case "usage":
				turn.usage.inputTokens += event.inputTokens ?? 0;
				turn.usage.outputTokens += event.outputTokens ?? 0;
				turn.usage.cacheReadTokens += event.cacheReadTokens ?? 0;
				turn.usage.cacheWriteTokens += event.cacheWriteTokens ?? 0;
				if (event.costUsd !== undefined) turn.usage.costUsd = (turn.usage.costUsd ?? 0) + event.costUsd;
				return;
			case "limits":
				return this.noteLimits(turn, event.windows);
			case "done":
				return this.finish(turn, event.code, event.cancelled);
			default:
				return;
		}
	}

	/** A block a subagent wrote: kept with it (its last `TOOL_TEXT_MAX` characters), never in the reply. */
	private subagentText(turn: LiveTurn, id: string, text: string): void {
		const subagent = turn.subagents.find((s) => s.id === id);
		if (!subagent) return;
		const joined = redact(subagent.text ? `${subagent.text}\n\n${text}` : text);
		subagent.text = joined.length > TOOL_TEXT_MAX ? `…${joined.slice(-(TOOL_TEXT_MAX - 1))}` : joined;
		this.delta(turn, { chatId: turn.chat.id, turnId: turn.turnId, kind: "subagent", subagent });
	}

	/** Subagents still running when the turn ends ended with it. */
	private endSubagents(turn: LiveTurn, failed: boolean): void {
		const now = new Date().toISOString();
		for (const s of turn.subagents) {
			if (s.status === "running") Object.assign(s, { status: failed ? "failed" : "stopped", endedAt: now });
			s.canStop = false;
		}
	}

	private async finish(turn: LiveTurn, code: number, cancelledByRunner?: boolean): Promise<void> {
		if (turn.finished) return;
		turn.finished = true;
		if (turn.reconnect) {
			clearTimeout(turn.reconnect);
			if (turn.cancelled) this.orphans.set(turn.turnId, turn);
		}
		turn.reconnect = null;
		turn.stream?.close();
		const { agents } = this.deps;
		const row = turn.chat;
		const paused = turn.pausedForMove;
		const cancelled = !paused && (turn.cancelled || !!cancelledByRunner);
		if (turn.loadNotice?.timer) clearTimeout(turn.loadNotice.timer);
		// Ended before it ever started: its "queued for load" line says so rather than still counting places.
		if (turn.loadNotice && turn.queuedPosition !== null && !turn.holdForUsage) this.noteLoad(turn, { state: "expired" }, true);
		const limited = turn.holdForUsage ?? (turn.error?.usageLimit && turn.agent ? usageKey(turn.userId, turn.agent) : null);
		if (limited) {
			await this.held(turn, limited).catch((err) => console.error(JSON.stringify({ tag: "turn_hold_failed", chatId: row.id, error: String(err) })));
			agents.endTurn(turn.turnId);
			setTimeout(() => void this.drain(row.id), 0);
			return;
		}
		try {
			if (turn.partial) turn.blocks.push(turn.partial);
			const text = redact(turn.blocks.join("\n\n")).trim();
			const questions = cancelled ? [] : parseChatQuestions(text);
			const actions = cancelled ? [] : parseChatActions(text);
			let error = cancelled ? null : paused ? { message: "Paused for the move to another runner.", auth: false } : (turn.error ?? (code !== 0 ? { message: code === 137 ? "The agent was killed (exit 137). Its box most likely ran out of memory or was stopped; try again, or raise the workspace's memory limit." : `The agent exited with code ${code}.`, auth: false } : null));
			// Cut off by its runner going away (not stopped): it carries on by itself, unless that keeps happening.
			const continues =
				!!error &&
				(turn.interrupted || paused) &&
				(await this.queueResume(row, { userId: turn.userId, mode: turn.mode, turnId: turn.turnId, provider: turn.agent?.provider, model: turn.agent?.model, effort: turn.agent?.effort, at: new Date(turn.startedAt) }, paused).catch(() => false));
			if (continues && paused) error = { message: "Paused while the workspace moves to another runner. The agent carries on where it left off once the move is done.", auth: false };
			else if (continues) error = { message: "The runner lost its connection while the agent was working. It carries on where it left off once the runner is back.", auth: false };
			else if (!turn.interrupted) this.resumes.delete(row.id);
			// Cut off and not carried on: Resume (or the runner coming back) continues it.
			else if (error && !paused) error = { ...error, interrupted: true };
			if (turn.agent?.accountId) {
				await agents.touch(turn.agent.accountId);
				// Signed out, unless another turn refreshed the tokens while this one ran with the old ones.
				if (error?.auth) await agents.rejected(turn.turnId, turn.agent, turn.userId);
			}
			for (const a of turn.activity) if (!a.done) Object.assign(a, { done: true, ok: false });
			this.endSubagents(turn, !!error);

			await this.post(row, {
				role: "agent",
				text,
				meta: {
					activity: turn.activity,
					...(turn.subagents.length ? { subagents: turn.subagents } : {}),
					questions,
					...(actions.length ? { actions } : {}),
					...(error ? { error } : {}),
					...(cancelled ? { cancelled: true } : {}),
					...(turn.agent ? { agent: { provider: turn.agent.provider, model: turn.agent.model }, turnUsage: { ...turn.usage }, limitsKey: usageKey(turn.userId, turn.agent) } : {}),
					mode: turn.mode,
					turnId: turn.turnId,
				},
			});
			this.live.delete(row.id);
			await this.setStatus(row, error && !continues ? "error" : questions.length ? "awaiting_input" : "idle");

			if (turn.agent) await this.recordUsage(turn, error ? "error" : cancelled ? "cancelled" : "ok").catch((err) => console.error(JSON.stringify({ tag: "usage_record_failed", chatId: row.id, error: String(err) })));
			const end: TurnEnd = { chat: row, mode: turn.mode, userId: turn.userId, ok: !error && !cancelled, cancelled, questions, error, todos: turn.todos, continues, held: false, ...this.turnRef(turn) };
			for (const hook of this.turnEnded) await hook(end).catch((err) => console.error(JSON.stringify({ tag: "turn_end_hook_failed", chatId: row.id, error: String(err) })));
		} catch (err) {
			console.error(JSON.stringify({ tag: "turn_finish_failed", chatId: row.id, error: String(err) }));
			this.live.delete(row.id);
		}
		agents.endTurn(turn.turnId);
		// Whatever was sent in the meantime runs next.
		setTimeout(() => void this.drain(row.id), 0);
	}

	// ---- runner load -------------------------------------------------------------------

	/**
	 * Posts, or rewrites in place, the line that says why a turn waits for the runner's load. Rewrites go out at most
	 * every `LOAD_NOTICE_MS` (the last one always does); `now` skips the wait, for the line's final state.
	 */
	private noteLoad(turn: LiveTurn, next: ChatLoadNotice, now = false): void {
		const notice = (turn.loadNotice ??= { id: "", chain: Promise.resolve(), at: 0, timer: null, next: null });
		notice.next = next;
		const write = () => {
			notice.chain = notice.chain
				.then(async () => {
					const load = notice.next;
					if (!load) return;
					notice.next = null;
					notice.at = Date.now();
					const text =
						load.state === "queued"
							? turn.queuedReason === "load"
								? `The runner is under heavy load${loadText(load.cpuPercent, load.memPercent)}. Your message is queued (position ${load.position}) and will start automatically.`
								: `Runner load is back to normal. Your message waits for a free slot (position ${load.position}).`
							: load.state === "started"
								? "Runner load is back to normal. Your message has started."
								: "This message did not start: it was stopped while it waited for the runner.";
					if (!notice.id) notice.id = (await this.post(turn.chat, { role: "system", text, meta: { load, mode: turn.mode } })).id;
					else await this.update(turn.chat, notice.id, { text, meta: { load, mode: turn.mode } });
				})
				.catch((err) => console.error(JSON.stringify({ tag: "chat_load_notice_failed", chatId: turn.chat.id, error: String(err) })));
		};
		if (notice.timer) {
			if (!now) return;
			clearTimeout(notice.timer);
			notice.timer = null;
		}
		const wait = notice.at + LOAD_NOTICE_MS - Date.now();
		if (now || !notice.id || wait <= 0) return write();
		notice.timer = setTimeout(() => {
			notice.timer = null;
			write();
		}, wait);
		notice.timer.unref?.();
	}

	/** Wires the chats to what runners report. Called once at boot. */
	install(): void {
		this.deps.links.on("box.status", (runnerId, p) => this.onBoxStatus(runnerId, p).catch((err) => console.error(JSON.stringify({ tag: "chat_box_status_failed", error: String(err) }))));
		this.usageSweep = setInterval(() => void this.resumeDue().catch((err) => console.error(JSON.stringify({ tag: "usage_sweep_failed", error: String(err) }))), USAGE_SWEEP_MS);
		this.usageSweep.unref?.();
	}

	private usageSweep: ReturnType<typeof setInterval> | null = null;

	/** Drops pending work at shutdown. */
	shutdown(): void {
		if (this.usageSweep) clearInterval(this.usageSweep);
		this.usageSweep = null;
		for (const timer of this.resumeTimers.values()) clearTimeout(timer);
		this.resumeTimers.clear();
	}

	/** A box the runner paused under load, or started again: its chats say so. A box a person stopped says nothing. */
	private async onBoxStatus(runnerId: string, p: { workspaceId: string; container: string | null; running: boolean; paused?: boolean; restarted?: boolean }): Promise<void> {
		const state = !p.running && p.paused ? "paused" : p.running && p.restarted ? "restarted" : null;
		if (!state) return;
		const { db } = this.deps;
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, p.workspaceId));
		if (ws?.runnerId !== runnerId) return;
		let containerId: string | null = null;
		if (p.container) {
			const [ctr] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, p.workspaceId), eq(container.slug, p.container)));
			if (!ctr) return;
			containerId = ctr.id;
		}
		// The chats someone wrote in, newest first: a line in each of a project's few chats, not in every empty one.
		const rows = await db.select().from(chat).where(and(this.scopeWhere(p.workspaceId, containerId), isNull(chat.closedAt), gt(chat.nextSeq, 1))).orderBy(desc(chat.createdAt)).limit(5);
		const text = state === "paused" ? "The workspace was paused because the runner was overloaded. It will restart automatically." : "Workspace restarted.";
		for (const row of rows) await this.post(row, { role: "system", text, meta: { load: { state } } });
	}

	// ---- AI usage limits ---------------------------------------------------------------

	/** The usage limit kept under `key`, while it holds (a reset time that passed counts as lifted). */
	private async limitOf(key: string): Promise<typeof agentUsageLimit.$inferSelect | null> {
		const [row] = await this.deps.db.select().from(agentUsageLimit).where(eq(agentUsageLimit.key, key));
		if (!row) return null;
		if (row.resetsAt && row.resetsAt.getTime() <= Date.now()) {
			void this.resumeUsage(key).catch(() => {});
			return null;
		}
		return row;
	}

	/** Puts a queue item back, waiting for `key`'s usage. Says so in the chat once, not for every message that waits. */
	private async holdItem(row: ChatRow, item: QueueRow, key: string, resetsAt: Date | null): Promise<void> {
		const { db } = this.deps;
		await db.insert(chatQueue).values({ ...item, heldBy: key }).onConflictDoUpdate({ target: chatQueue.id, set: { heldBy: key } });
		this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		const [last] = await db.select({ meta: chatMessage.meta }).from(chatMessage).where(eq(chatMessage.chatId, row.id)).orderBy(desc(chatMessage.seq)).limit(1);
		if (last?.meta?.usage?.held) return;
		await this.post(row, { role: "system", text: usageText(resetsAt), meta: { usage: { resetsAt: resetsAt?.toISOString() ?? null, held: true }, mode: item.mode } });
	}

	/** True (and the item held) when the account the turn would run with is out of usage. */
	private async holdIfLimited(row: ChatRow, item: QueueRow, key: string): Promise<boolean> {
		const limit = await this.limitOf(key);
		if (!limit) return false;
		await this.holdItem(row, item, key, limit.resetsAt);
		return true;
	}

	/**
	 * A turn ended on its account's usage limit (or was stopped while waiting on the runner because of it): the account
	 * is marked limited, the turn's message waits for it, and the account's other turns still waiting on a runner are
	 * taken back to wait too. Turns of other accounts carry on.
	 */
	private turnRef(turn: LiveTurn): Pick<TurnEnd, "turnId" | "itemId" | "resumesTurnId"> {
		return { turnId: turn.turnId, itemId: turn.item?.id ?? null, resumesTurnId: turn.item?.resumesTurnId ?? null };
	}

	private async held(turn: LiveTurn, key: string): Promise<void> {
		const { db } = this.deps;
		const row = turn.chat;
		let resetsAt: Date | null = null;
		if (turn.error?.usageLimit) {
			// The error text may not say when usage is back; a window the CLI reported as rejected does.
			const rejected = turn.limits?.filter((w) => w.status === "rejected" && w.resetsAt).map((w) => w.resetsAt!).sort().at(-1);
			const when = turn.error.resetsAt ?? rejected;
			resetsAt = when ? new Date(when) : null;
			await db
				.insert(agentUsageLimit)
				.values({ key, userId: turn.userId, provider: turn.agent?.provider ?? "fake", resetsAt })
				.onConflictDoUpdate({ target: agentUsageLimit.key, set: { resetsAt } });
			this.scheduleResume(key, resetsAt);
			for (const other of this.live.values()) {
				if (other === turn || other.finished || other.queuedPosition === null || !other.agent || usageKey(other.userId, other.agent) !== key) continue;
				other.holdForUsage = key;
				other.cancelled = true;
				other.stream?.write({ type: "cancel" });
			}
		} else resetsAt = (await this.limitOf(key))?.resetsAt ?? null;

		if (turn.partial) turn.blocks.push(turn.partial);
		const text = redact(turn.blocks.join("\n\n")).trim();
		for (const a of turn.activity) if (!a.done) Object.assign(a, { done: true, ok: false });
		this.endSubagents(turn, true);
		// What the agent did get done before the limit is kept; the limit itself is not shown as its error.
		if (text || turn.activity.length) await this.post(row, { role: "agent", text, meta: { activity: turn.activity, ...(turn.subagents.length ? { subagents: turn.subagents } : {}), questions: [], ...(turn.agent ? { agent: { provider: turn.agent.provider, model: turn.agent.model }, turnUsage: { ...turn.usage } } : {}), mode: turn.mode, turnId: turn.turnId } });
		if (turn.item) await this.holdItem(row, turn.item, key, resetsAt);
		this.live.delete(row.id);
		await this.setStatus(row, "idle");
		if (turn.agent && turn.error?.usageLimit) await this.recordUsage(turn, "error").catch(() => {});
		const end: TurnEnd = { chat: row, mode: turn.mode, userId: turn.userId, ok: false, cancelled: false, questions: [], error: null, todos: turn.todos, continues: false, held: true, ...this.turnRef(turn) };
		for (const hook of this.turnEnded) await hook(end).catch((err) => console.error(JSON.stringify({ tag: "turn_end_hook_failed", chatId: row.id, error: String(err) })));
	}

	private readonly resumeTimers = new Map<string, ReturnType<typeof setTimeout>>();

	/** Resumes at the reset time when it is near; the sweep catches the rest (and what another process or a restart left). */
	private scheduleResume(key: string, resetsAt: Date | null): void {
		const ms = resetsAt ? resetsAt.getTime() - Date.now() : null;
		if (ms === null || ms > 6 * 3_600_000) return;
		clearTimeout(this.resumeTimers.get(key));
		const timer = setTimeout(() => {
			this.resumeTimers.delete(key);
			void this.resumeUsage(key).catch(() => {});
		}, Math.max(0, ms) + 1_000);
		timer.unref?.();
		this.resumeTimers.set(key, timer);
	}

	/** Every account whose reset time passed. */
	async resumeDue(): Promise<void> {
		const due = await this.deps.db.select({ key: agentUsageLimit.key }).from(agentUsageLimit).where(and(isNotNull(agentUsageLimit.resetsAt), lte(agentUsageLimit.resetsAt, new Date())));
		for (const { key } of due) await this.resumeUsage(key);
	}

	/** Usage is back for `key`: its held messages go back into the queue, in order, and their chats say so. */
	async resumeUsage(key: string): Promise<number> {
		const { db } = this.deps;
		await db.delete(agentUsageLimit).where(eq(agentUsageLimit.key, key));
		const freed = await db.update(chatQueue).set({ heldBy: null }).where(eq(chatQueue.heldBy, key)).returning({ chatId: chatQueue.chatId });
		const chatIds = [...new Set(freed.map((f) => f.chatId))];
		for (const chatId of chatIds) {
			const row = await this.byId(chatId);
			if (!row) continue;
			// The line that offered Resume no longer does.
			const notices = await db.select().from(chatMessage).where(and(eq(chatMessage.chatId, chatId), sql`${chatMessage.meta}->'usage'->>'held' = 'true'`));
			for (const m of notices) await this.update(row, m.id, { text: "Your AI usage limit was reached. Usage is available again: the waiting messages are back in the queue.", meta: { ...m.meta, usage: { resetsAt: m.meta?.usage?.resetsAt ?? null, held: false } } });
			this.publish(row, "chat.queue", { chatId, queue: await this.queue(chatId) });
			void this.drain(chatId);
		}
		return chatIds.length;
	}

	/** The usage limit holding this chat's messages, if any: Resume in the chat lifts that one. */
	async heldKey(chatId: string): Promise<string | null> {
		const [item] = await this.deps.db.select({ heldBy: chatQueue.heldBy }).from(chatQueue).where(and(eq(chatQueue.chatId, chatId), isNotNull(chatQueue.heldBy))).limit(1);
		return item?.heldBy ?? null;
	}

	// ---- retry and resume --------------------------------------------------------------

	/**
	 * The turn a chat's last agent message came from, when that turn was cut off by its runner going away and not
	 * carried on (`error.interrupted`): what its continuation is queued with. Null otherwise.
	 */
	private async interruptedTurn(row: ChatRow): Promise<{ userId: string; mode: TurnMode; turnId: string; provider?: QueueRow["provider"]; model?: string | null; at: Date } | null> {
		if (row.status !== "error" || !row.userId) return null;
		const [last] = await this.deps.db.select().from(chatMessage).where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "agent"))).orderBy(desc(chatMessage.seq)).limit(1);
		if (!last?.meta?.error?.interrupted) return null;
		// Messages from before turns kept their id: the message's own id stands in (the runner has no such turn to stop).
		return { userId: row.userId, mode: last.meta.mode ?? "chat", turnId: last.meta.turnId ?? last.id, provider: last.meta.agent?.provider, model: last.meta.agent?.model ?? null, at: last.createdAt };
	}

	/**
	 * Carries on the chat's last turn after it was cut off by its runner going away: the agent is told to pick up where
	 * it left off, not sent the message again. Queued like any message, so it waits for an offline runner.
	 */
	async resumeInterrupted(row: ChatRow): Promise<ChatQueueItem[]> {
		if (row.closedAt) throw new RequestError(409, "chat_closed", "This chat was closed. Write in another one.");
		if (this.isRunning(row.id)) throw new RequestError(409, "agent_busy", "The agent is already working.");
		const cut = await this.interruptedTurn(row);
		if (!cut) throw new RequestError(409, "nothing_to_resume", "The agent's last turn was not cut off.");
		await this.queueResume(row, cut, true);
		// The chat is no longer one that failed: it waits for its turn (set before it drains: the turn may start at once).
		await this.setStatus(row, "idle");
		void this.drain(row.id);
		return this.queue(row.id);
	}

	/** The chat's last turn was cut off by its runner going away and not carried on: Resume continues it. */
	async interrupted(row: ChatRow): Promise<boolean> {
		return !this.isRunning(row.id) && !!(await this.interruptedTurn(row));
	}

	/**
	 * Tests only (`POST /v1/test/chats/lose-turns`): every turn of the workspace ends as one its runner lost, after Yard
	 * already carried it on as often as it does by itself, without the five minutes a lost runner is waited for.
	 */
	async loseTurns(workspaceId: string): Promise<number> {
		let lost = 0;
		for (const turn of [...this.live.values()]) {
			if (turn.chat.workspaceId !== workspaceId || turn.finished) continue;
			lost++;
			this.resumes.set(turn.chat.id, MAX_AUTO_RESUMES);
			turn.interrupted = true;
			turn.error ??= { message: "The runner went offline while the agent was working.", auth: false };
			turn.stream?.write({ type: "cancel" });
			await this.finish(turn, 1);
		}
		return lost;
	}

	/** A continuation of a cut-off turn waits in this chat's queue. */
	async resuming(chatId: string): Promise<boolean> {
		const [item] = await this.deps.db.select({ id: chatQueue.id }).from(chatQueue).where(and(eq(chatQueue.chatId, chatId), isNotNull(chatQueue.resumesTurnId))).limit(1);
		return !!item;
	}

	// ---- retry -----------------------------------------------------------------------

	/**
	 * Sends again what the chat's last turn was asked, after it ended in an error: the same message, kind and context.
	 * The agent carries on from the conversation so far. It goes through the queue like any message.
	 */
	async retry(row: ChatRow, sender: UserRow): Promise<ChatQueueItem> {
		const { db } = this.deps;
		if (row.status !== "error") throw new RequestError(409, "nothing_to_retry", "The agent's last turn did not fail.");
		if (row.closedAt) throw new RequestError(409, "chat_closed", "This chat was closed. Write in another one.");
		if (this.isRunning(row.id)) throw new RequestError(409, "agent_busy", "The agent is already working.");
		const [failed] = await db.select().from(chatMessage).where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "agent"))).orderBy(desc(chatMessage.seq)).limit(1);
		if (!failed) throw new RequestError(409, "nothing_to_retry", "There is no turn to retry.");
		// The message the turn answered: the person's own, or the line that started work on the spec.
		const [asked] = await db
			.select()
			.from(chatMessage)
			.where(and(eq(chatMessage.chatId, row.id), lt(chatMessage.seq, failed.seq), sql`(${chatMessage.role} = 'user' OR ${chatMessage.meta}->>'mode' IS NOT NULL)`, sql`${chatMessage.meta}->'load' IS NULL`, sql`${chatMessage.meta}->'usage' IS NULL`))
			.orderBy(desc(chatMessage.seq))
			.limit(1);
		const mode = (failed.meta?.mode ?? asked?.meta?.mode ?? "chat") as TurnMode;
		const text = asked?.role === "user" ? asked.text : "";
		if (!text && mode === "chat") throw new RequestError(409, "nothing_to_retry", "There is no message to send again.");
		const contextBlockIds = (asked?.role === "user" ? (asked.meta?.context ?? []) : []).map((c) => c.id);
		const choice = failed.meta?.agent ? { provider: failed.meta.agent.provider, ...(failed.meta.agent.model ? { model: failed.meta.agent.model } : {}) } : {};
		// The chat is no longer one that failed: it waits for its turn (set first: the turn may start at once).
		await this.setStatus(row, "idle");
		return this.send(row, sender, { text, contextBlockIds, attachments: asked?.role === "user" ? (asked.meta?.attachments ?? []) : [], ...choice }, mode);
	}

	/** Chats on these workspaces whose last turn failed, for "Retry all failed". */
	async failedChats(workspaceIds: string[]): Promise<ChatRow[]> {
		if (!workspaceIds.length) return [];
		return this.deps.db.select().from(chat).where(and(inArray(chat.workspaceId, workspaceIds), eq(chat.status, "error"), isNull(chat.closedAt), isNotNull(chat.userId)));
	}

	/** What the queue view shows of a turn: running or waiting here, with why and where. */
	liveState(chatId: string): { state: "running" | "queued"; reason: QueueReason | null; position: number | null; mode: TurnMode; since: Date } | null {
		const turn = this.live.get(chatId);
		if (!turn || turn.finished) return null;
		const queued = turn.queuedPosition !== null;
		return { state: queued ? "queued" : "running", reason: queued ? turn.queuedReason : null, position: turn.queuedPosition, mode: turn.mode, since: new Date(turn.startedAt) };
	}

	/** Has the runner start the waiting turn now; `confirmLoad` is required when it waits for load (the person saw the warning). */
	queuedReason(chatId: string): QueueReason | null {
		const turn = this.live.get(chatId);
		return turn && this.queuedPosition(chatId) !== null ? turn.queuedReason : null;
	}

	// ---- usage and plan limits ---------------------------------------------------------

	/** The account's plan-limit windows the CLI just reported: kept on the turn and for the account, and told to its owner. */
	private async noteLimits(turn: LiveTurn, windows: AgentLimitWindow[]): Promise<void> {
		if (!turn.agent || !windows.length) return;
		turn.limits = windows;
		const observedAt = new Date();
		const key = usageKey(turn.userId, turn.agent);
		await this.deps.db
			.insert(agentLimitSnapshot)
			.values({ key, userId: turn.userId, provider: turn.agent.provider, windows, observedAt })
			.onConflictDoUpdate({ target: agentLimitSnapshot.key, set: { windows, observedAt, provider: turn.agent.provider } })
			.catch((err) => console.error(JSON.stringify({ tag: "limit_snapshot_failed", chatId: turn.chat.id, error: String(err) })));
		const limits: AgentLimits = { provider: turn.agent.provider, accountId: turn.agent.accountId ?? null, windows, observedAt: observedAt.toISOString() };
		// The person's own channel: someone else's plan limits are not theirs to see.
		this.deps.broker.publish(`user:${turn.userId}`, "agent.limits", { chatId: turn.chat.id, limits });
	}

	/**
	 * A chat's AI usage: its turns' tokens and cost, summed. `limits` (the latest plan-limit windows of the account the
	 * chat's owner runs with) only when `viewerId` is that owner.
	 */
	async usage(row: ChatRow, viewerId: string): Promise<ChatUsage> {
		const { db } = this.deps;
		const [sum] = await db
			.select({
				inputTokens: sql<number>`coalesce(sum(${agentUsage.inputTokens}), 0)::float8`,
				outputTokens: sql<number>`coalesce(sum(${agentUsage.outputTokens}), 0)::float8`,
				cacheReadTokens: sql<number>`coalesce(sum(${agentUsage.cacheReadTokens}), 0)::float8`,
				cacheWriteTokens: sql<number>`coalesce(sum(${agentUsage.cacheWriteTokens}), 0)::float8`,
				costUsd: sql<number | null>`sum(${agentUsage.costUsd})::float8`,
				turns: sql<number>`count(*)::int`,
			})
			.from(agentUsage)
			.where(eq(agentUsage.chatId, row.id));
		const totals = { inputTokens: Number(sum?.inputTokens ?? 0), outputTokens: Number(sum?.outputTokens ?? 0), cacheReadTokens: Number(sum?.cacheReadTokens ?? 0), cacheWriteTokens: Number(sum?.cacheWriteTokens ?? 0), costUsd: sum?.costUsd == null ? null : Number(sum.costUsd), turns: sum?.turns ?? 0 };
		let limits: AgentLimits | null = null;
		if (row.userId && row.userId === viewerId) {
			// The account the chat's last turn ran with.
			const [last] = await db.select({ meta: chatMessage.meta }).from(chatMessage).where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "agent"), sql`${chatMessage.meta}->>'limitsKey' IS NOT NULL`)).orderBy(desc(chatMessage.seq)).limit(1);
			const key = last?.meta.limitsKey;
			const [snap] = key ? await db.select().from(agentLimitSnapshot).where(and(eq(agentLimitSnapshot.key, key), eq(agentLimitSnapshot.userId, row.userId))) : [];
			if (snap?.windows.length) limits = { provider: snap.provider, accountId: key!.includes(":") ? null : key!, windows: snap.windows, observedAt: snap.observedAt.toISOString() };
		}
		return { chatId: row.id, totals, limits };
	}

	/** One row per turn that ran an agent, for the admin panel's AI usage. */
	private async recordUsage(turn: LiveTurn, ok: "ok" | "error" | "cancelled"): Promise<void> {
		const { db } = this.deps;
		const [ws] = await db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, turn.chat.workspaceId));
		if (!ws || !turn.agent) return;
		await db.insert(agentUsage).values({
			orgId: ws.orgId,
			workspaceId: turn.chat.workspaceId,
			userId: turn.userId,
			chatId: turn.chat.id,
			provider: turn.agent.provider,
			// "auto"/"default" say nothing; otherwise what the CLI ran beats the alias it was given (or none, for the default).
			model: (turn.reportedModel && !/^(auto|default)$/i.test(turn.reportedModel) ? turn.reportedModel : null) ?? turn.agent.model ?? turn.reportedModel ?? null,
			accountKind: turn.agent.apiKey ? "key" : "signin",
			inputTokens: Math.round(turn.usage.inputTokens),
			outputTokens: Math.round(turn.usage.outputTokens),
			cacheReadTokens: Math.round(turn.usage.cacheReadTokens),
			cacheWriteTokens: Math.round(turn.usage.cacheWriteTokens),
			costUsd: turn.usage.costUsd,
			durationMs: Date.now() - turn.startedAt,
			ok,
		});
	}

	/**
	 * Pauses the chats of a workspace that is about to move to another runner: running turns stop, and each is queued to
	 * carry on where it left off once the workspace is ready on its new runner; what was queued waits for that too.
	 * The workspace must already be out of "ready", so nothing new starts. Resolves once nothing of it runs any more.
	 */
	async pauseWorkspace(workspaceId: string, waitMs = 20_000): Promise<number> {
		const paused = new Set<string>();
		const deadline = Date.now() + waitMs;
		for (;;) {
			let busy = false;
			for (const turn of this.live.values()) {
				if (turn.chat.workspaceId !== workspaceId || turn.finished) continue;
				busy = true;
				if (paused.has(turn.turnId)) continue;
				paused.add(turn.turnId);
				turn.pausedForMove = true;
				this.cancel(turn.chat.id);
			}
			for (const ws of this.startingWs.values()) if (ws === workspaceId) busy = true;
			if (!busy || Date.now() >= deadline) break;
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		return paused.size;
	}

	/** Stops every chat of a workspace that is being archived. */
	async closeWorkspace(workspaceId: string): Promise<void> {
		for (const r of await this.deps.db.select({ id: chat.id }).from(chat).where(eq(chat.workspaceId, workspaceId))) await this.close(r.id);
	}

	/** Stops everything for a workspace or container that is going away. */
	async close(chatId: string): Promise<void> {
		await this.deps.db.delete(chatQueue).where(eq(chatQueue.chatId, chatId));
		this.cancel(chatId);
	}
}
