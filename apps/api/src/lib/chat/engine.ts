import { compareVersions, newId, RequestError } from "@yard/shared";
import { docIds, SPEC_FRAGMENT } from "@yard/shared/canvas";
import { type ChatQuestion, chatTitle, gitEventText, parseChatActions, parseChatQuestions } from "@yard/shared/chat";
import type { AgentChoice, AgentEvent, AgentTodo, Chat, ChatActivity, ChatDelta, ChatGitEvent, ChatLive, ChatMessage, ChatQueueItem, ChatStatus, ChatSummary } from "@yard/shared/contract";
import { fragmentToMarkdown } from "@yard/shared/doc";
import type { AgentTurnParams } from "@yard/shared/protocol";
import { and, asc, desc, eq, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { agentUsage, chat, chatMessage, type ChatMessageMeta, chatQueue, container, containerRepo, repo, runner, type TurnMode, user, workspace, workspaceRepo } from "../../db/schema/index.ts";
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
/** How long a turn whose runner dropped off waits for it to come back before it ends as interrupted. */
const TURN_RECONNECT_MS = 5 * 60_000;
/** Runners from this version keep a turn running through a dropped link and let a new stream attach to it. */
const MIN_REATTACH_VERSION = "0.10.0";
/** How many times in a row Yard carries on a chat's turn by itself after it was cut off. */
const MAX_AUTO_RESUMES = 2;
/** What the agent is told when it carries on a turn that was cut off. */
const RESUME_MESSAGE = "Your previous turn was cut off before it finished (the runner lost its connection). Carry on where you left off: check git status in the worktrees and your todo list, finish what is left, and do not redo finished work.";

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
	/** Characters of tool input and output kept so far, against `MAX_TOOL_TEXT`. */
	toolText: number;
	todos: AgentTodo[];
	queuedPosition: number | null;
	/** What the agent CLI reported it used, summed over the turn. */
	usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costUsd: number | null };
	/** The model the agent CLI said it runs, when it says. */
	reportedModel: string | null;
	startedAt: number;
	error: { message: string; auth: boolean } | null;
	cancelled: boolean;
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
		const rows = await this.deps.db.selectDistinct({ id: chatQueue.chatId }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).where(inArray(chat.workspaceId, workspaceIds));
		for (const r of rows) void this.drain(r.id);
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
			questions: meta.questions ?? [],
			actions: meta.actions ?? [],
			feedbackSent: meta.feedbackSent ?? [],
			error: meta.error ?? null,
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
		return { turnId: turn.turnId, text: turn.text, activity: turn.activity, todos: turn.todos, queuedPosition: turn.queuedPosition, startedBy: turn.userId };
	}

	async queue(chatId: string): Promise<ChatQueueItem[]> {
		const rows = await this.deps.db.select().from(chatQueue).where(eq(chatQueue.chatId, chatId)).orderBy(asc(chatQueue.createdAt), asc(chatQueue.id));
		const names = await this.names(rows.map((r) => r.userId));
		return rows.map((r) => ({ id: r.id, chatId: r.chatId, author: { id: r.userId, name: names.get(r.userId) ?? "Someone" }, text: r.resumesTurnId ? "Carry on after the interruption" : r.text, createdAt: r.createdAt.toISOString() }));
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
		return { id: item!.id, chatId: row.id, author: { id: sender.id, name: sender.name }, text: item!.text, createdAt: item!.createdAt.toISOString() };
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

	/**
	 * Queues the continuation of a turn that was cut off, ahead of what was sent meanwhile (it sorts by the cut-off
	 * turn's start). False when the chat is closed, or its turns were carried on too many times in a row.
	 */
	private async queueResume(row: ChatRow, input: { userId: string; mode: TurnMode; turnId: string; provider?: QueueRow["provider"]; model?: string | null; effort?: string | null; at: Date }): Promise<boolean> {
		const count = this.resumes.get(row.id) ?? 0;
		if (count >= MAX_AUTO_RESUMES || row.closedAt) return false;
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

	private async drain(chatId: string): Promise<void> {
		if (this.isRunning(chatId)) return;
		this.starting.add(chatId);
		this.startingIn.set(chatId, null);
		try {
			const { db, links } = this.deps;
			const row = await this.byId(chatId);
			if (!row) return;
			this.startingIn.set(chatId, row.containerId);
			// Messages wait for an offline runner rather than failing: `resume` runs them when it is back.
			const [ws] = await db.select({ runnerId: workspace.runnerId, status: workspace.status }).from(workspace).where(eq(workspace.id, row.workspaceId));
			if (!ws?.runnerId || ws.status !== "ready" || !links.isOnline(ws.runnerId)) return;
			const [item] = await db.select().from(chatQueue).where(eq(chatQueue.chatId, chatId)).orderBy(asc(chatQueue.createdAt), asc(chatQueue.id)).limit(1);
			if (!item) return;
			await db.delete(chatQueue).where(eq(chatQueue.id, item.id));
			this.publish(row, "chat.queue", { chatId, queue: await this.queue(chatId) });
			await this.startTurn(row, item);
		} catch (err) {
			console.error(JSON.stringify({ tag: "chat_drain_failed", chatId, error: String(err) }));
		} finally {
			this.starting.delete(chatId);
			this.startingIn.delete(chatId);
		}
	}

	private async startTurn(row: ChatRow, item: QueueRow): Promise<void> {
		const { db, links, rooms, agents, githubUsers } = this.deps;
		const turn: LiveTurn = { turnId: newId("evc"), chat: row, mode: item.mode, userId: item.userId, agent: null, stream: null, runnerId: null, runnerVersion: null, params: null, reconnect: null, interrupted: false, blocks: [], partial: "", text: "", activity: [], toolText: 0, todos: [], queuedPosition: null, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: null }, reportedModel: null, startedAt: Date.now(), error: null, cancelled: false, finished: false };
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
			const [limit] = await db.select({ agentConcurrency: runner.agentConcurrency }).from(runner).where(eq(runner.id, ws.runnerId));
			// `git fetch` and `gh` in the turn: the sender's GitHub, in the process's environment only.
			const github = await this.deps.repos.boxGithub(ws.orgId, sender.id, ws.id).catch(() => undefined);
			const params: AgentTurnParams = { github, workspaceId: ws.id, container: ctr?.slug, turnId: turn.turnId, provider: turn.agent.provider, model: turn.agent.model ?? undefined, effort: turn.agent.effort ?? undefined, prompt, credentials: turn.agent.credentials, apiKey: turn.agent.apiKey, accountId: turn.agent.credentials ? (turn.agent.accountId ?? undefined) : undefined, author, boxSession: this.deps.boxSessions.issue({ userId: turn.userId, workspaceId: ws.id, container: ctr?.slug ?? null, kind: "turn", ref: turn.turnId, ttlMs: BOX_SESSION_TTL.turn }), concurrency: limit?.agentConcurrency ?? undefined, supersedes: item.resumesTurnId ?? undefined };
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
			case "queued":
				turn.queuedPosition = event.position;
				return this.delta(turn, { ...ids, kind: "queued", position: event.position });
			case "started":
				turn.queuedPosition = null;
				return this.delta(turn, { ...ids, kind: "started" });
			case "text.delta":
				// A new block of the reply starts on its own paragraph.
				if (!turn.partial && turn.blocks.length) this.appendText(turn, "\n\n");
				turn.partial += event.text;
				return this.appendText(turn, event.text);
			case "message":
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
					entry = { id: event.id, kind: event.kind, label: event.label, detail: event.detail, done: false };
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
			case "todos":
				turn.todos = event.items;
				this.delta(turn, { ...ids, kind: "todos", todos: event.items });
				for (const hook of this.planChanged) await hook(turn.chat, event.items).catch(() => {});
				return;
			case "error":
				turn.error = { message: redact(event.message).slice(0, 600), auth: !!event.auth };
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
			case "done":
				return this.finish(turn, event.code, event.cancelled);
			default:
				return;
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
		const cancelled = turn.cancelled || !!cancelledByRunner;
		try {
			if (turn.partial) turn.blocks.push(turn.partial);
			const text = redact(turn.blocks.join("\n\n")).trim();
			const questions = cancelled ? [] : parseChatQuestions(text);
			const actions = cancelled ? [] : parseChatActions(text);
			let error = cancelled ? null : (turn.error ?? (code !== 0 ? { message: code === 137 ? "The agent was killed (exit 137). Its box most likely ran out of memory or was stopped; try again, or raise the workspace's memory limit." : `The agent exited with code ${code}.`, auth: false } : null));
			// Cut off by its runner going away (not stopped): it carries on by itself, unless that keeps happening.
			const continues =
				!!error &&
				turn.interrupted &&
				(await this.queueResume(row, { userId: turn.userId, mode: turn.mode, turnId: turn.turnId, provider: turn.agent?.provider, model: turn.agent?.model, effort: turn.agent?.effort, at: new Date(turn.startedAt) }).catch(() => false));
			if (continues) error = { message: "The runner lost its connection while the agent was working. It carries on where it left off once the runner is back.", auth: false };
			else if (!turn.interrupted) this.resumes.delete(row.id);
			if (turn.agent?.accountId) {
				await agents.touch(turn.agent.accountId);
				// Signed out, unless another turn refreshed the tokens while this one ran with the old ones.
				if (error?.auth) await agents.rejected(turn.turnId, turn.agent, turn.userId);
			}
			for (const a of turn.activity) if (!a.done) Object.assign(a, { done: true, ok: false });

			await this.post(row, {
				role: "agent",
				text,
				meta: { activity: turn.activity, questions, ...(actions.length ? { actions } : {}), ...(error ? { error } : {}), ...(cancelled ? { cancelled: true } : {}), ...(turn.agent ? { agent: { provider: turn.agent.provider, model: turn.agent.model } } : {}), mode: turn.mode },
			});
			this.live.delete(row.id);
			await this.setStatus(row, error && !continues ? "error" : questions.length ? "awaiting_input" : "idle");

			if (turn.agent) await this.recordUsage(turn, error ? "error" : cancelled ? "cancelled" : "ok").catch((err) => console.error(JSON.stringify({ tag: "usage_record_failed", chatId: row.id, error: String(err) })));
			const end: TurnEnd = { chat: row, mode: turn.mode, userId: turn.userId, ok: !error && !cancelled, cancelled, questions, error, todos: turn.todos, continues };
			for (const hook of this.turnEnded) await hook(end).catch((err) => console.error(JSON.stringify({ tag: "turn_end_hook_failed", chatId: row.id, error: String(err) })));
		} catch (err) {
			console.error(JSON.stringify({ tag: "turn_finish_failed", chatId: row.id, error: String(err) }));
			this.live.delete(row.id);
		}
		agents.endTurn(turn.turnId);
		// Whatever was sent in the meantime runs next.
		setTimeout(() => void this.drain(row.id), 0);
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
