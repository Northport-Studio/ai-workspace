import { newId } from "@yard/shared";

import { chatTitle } from "@yard/shared/chat";
import { type AgentChoice, capabilitiesOf, type AgentEvent, type AgentTodo, type ChatActivity, type ChatDelta, type ChatLive, type ChatMessage, type ChatQueueItem, type ChatStatus, type ChatSummary, TOOL_TEXT_MAX } from "@yard/shared/contract";
import { and, asc, desc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { chat, chatMessage, type ChatMessageMeta, chatQueue, type TurnMode, user } from "../../../db/schema/index.ts";
import type { AppDeps } from "../../../deps.ts";
import type { Agents, ResolvedAgent } from "../../agents.ts";
import type { CrewFallback } from "../../crew.ts";
import type { RunnerStreamHandle } from "../../link-registry.ts";
import { redact } from "@yard/shared/redact";
import { type ChatRow, type MessageRow, type QueueRow, type UserRow, PAGE, steerableItem, CARRY_ON_MARK, USAGE_CARRY_ON_MARK, type LiveTurn, type TurnEnd, isSheetChat, chatScopeOf, chatNotice } from "./helpers.ts";

/** The chat engine's state, and what every part of it reads and publishes chats with (see `ChatEngine`). */
export abstract class ChatEngineBase {
	abstract endTerminal(row: ChatRow): Promise<boolean>;

	protected readonly live = new Map<string, LiveTurn>();
	/** Turns Yard carried on by itself in a row, by chat: a turn that keeps getting cut off stops being carried on. */
	protected readonly resumes = new Map<string, number>();
	/** Chats whose turn an update someone asked for cuts off, by the runner: they carry on once it is back (`markForResume`). */
	protected readonly forcedResume = new Map<string, string>();
	/** Projects being set up: their chats' messages wait until `releaseSetup`. */
	protected readonly settingUp = new Set<string>();
	/** The "Retrying when the runner is back (attempt N of 3)" line of each chat whose turn is being carried on, rewritten in place. */
	protected readonly attemptLines = new Map<string, string>();
	/** Why each of those chats' turn was cut off, as its attempt line says it (`cutOffCause`). */
	protected readonly attemptCauses = new Map<string, string>();
	/** Turns stopped while their runner was away: the runner is told to stop them too when it is back. */
	protected readonly orphans = new Map<string, LiveTurn>();
	protected readonly starting = new Set<string>();
	/** The last fall-through each chat said (`noteFallthrough`). */
	protected readonly fellThrough = new Map<string, string>();
	/**
	 * "Open in terminal" asked while a headless turn runs: the turn goes on to its end (its reply is posted), then the
	 * terminal session opens on the owner's account, resuming the CLI session the turn wrote, before the queue goes on.
	 * Kept in memory: an API restart forgets it, and the person opens the terminal again.
	 */
	protected readonly terminalAfter = new Map<string, { owner: UserRow; agent: ResolvedAgent; size: { cols: number; rows: number } }>();
	/** The workspace of each chat in `starting`. */
	protected readonly startingWs = new Map<string, string>();
	/** The container of each chat in `starting`. */
	protected readonly startingIn = new Map<string, string | null>();
	/** Called after a turn's result is stored (container stages hang off this). */
	readonly turnEnded: ((end: TurnEnd) => Promise<void>)[] = [];
	readonly planChanged: ((chat: ChatRow, todos: AgentTodo[]) => Promise<void>)[] = [];
	/** A step of a running turn started or finished. */
	readonly activityChanged: ((chat: ChatRow, step: ChatActivity) => void)[] = [];
	/** Each event of a running turn, as it arrives (a remote session's card follows these). */
	readonly turnEvent: ((chat: ChatRow, event: AgentEvent) => void)[] = [];
	readonly statusChanged: ((chat: ChatRow, status: ChatStatus) => Promise<void>)[] = [];
	/** The background work a chat follows changed. */
	readonly backgroundChanged: ((chat: ChatRow) => Promise<void>)[] = [];
	/** A block's own chat was made, renamed, closed, or a message was queued in it. */
	readonly blockChatChanged: ((chat: ChatRow) => void)[] = [];



	constructor(protected readonly deps: AppDeps) {
		// An agent's terminal that goes (its owner can no longer edit the workspace): its session ends too.
		deps.terminalClosed.push((record) => {
			const turn = record.agent ? this.live.get(record.agent.chatId) : undefined;
			if (turn?.terminal?.recordId === record.id && !turn.finished) void this.endTerminal(turn.chat);
		});
	}

	/** `containerId` may be several containers' ids: their chats, all together. */
	protected scopeWhere(workspaceId: string, containerId: string | readonly string[] | null) {
		// A child thread or a second opinion is listed under its parent, not among the place's chats.
		// A chat of an extra canvas (`scope` canvas, from before a workspace had only its main canvas) is never listed.
		// A block's own chat is not one of the place's chats: it is reached through its block (`ofBlock`). Nor is an
		// investigation's, which is bound to its record (`ofSheet`). A doc's kept in a document of its own is (`scope` doc).
		// A conversation's agent chat is reached through its conversation (`ensureConversationChat`).
		return and(eq(chat.kind, "main"), eq(chat.workspaceId, workspaceId), containerId ? (typeof containerId === "string" ? eq(chat.containerId, containerId) : inArray(chat.containerId, [...containerId])) : isNull(chat.containerId), isNull(chat.blockId), containerId ? isNull(chat.sheetId) : or(isNull(chat.sheetId), eq(chat.scope, "doc")), or(isNull(chat.scope), ne(chat.scope, "conversation")));
	}

	protected blockWhere(workspaceId: string, sheetId: string | null, blockId: string) {
		return and(eq(chat.workspaceId, workspaceId), eq(chat.blockId, blockId), sheetId ? eq(chat.sheetId, sheetId) : isNull(chat.sheetId), isNull(chat.closedAt));
	}

	/** Who a chat belongs to, where it was started from, and how far along it is. */
	protected async summary(row: ChatRow): Promise<ChatSummary> {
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
			kind: row.kind,
			parentChatId: row.parentChatId,
			stepId: row.stepId,
			sourceSeq: row.sourceSeq,
			forkedFrom: row.forkedFromId ? { chatId: row.forkedFromId, owner: source?.userId ? { id: source.userId, name: known.get(source.userId) ?? "Someone" } : null, seq: row.forkedSeq ?? 0 } : null,
			blockId: row.blockId,
			sheetId: row.blockId || isSheetChat(row) || row.scope ? row.sheetId : null,
			blockTitle: row.blockId ? row.blockTitle : null,
			docId: row.containerId ? null : row.docId,
			scope: chatScopeOf(row).scope,
			scopeId: chatScopeOf(row).id,
			// An investigation's chat is called by its question; a chat started with a title (from a doc), by that title.
			title: row.blockId ? (row.blockTitle ?? null) : isSheetChat(row) && row.blockTitle ? chatTitle(row.blockTitle) : row.blockTitle ? row.blockTitle : first ? chatTitle(first.text) : null,
			status: row.status,
			messages: row.nextSeq - 1,
			lastActivityAt: (last?.at ?? row.createdAt).toISOString(),
			createdAt: row.createdAt.toISOString(),
		};
	}

	/** Tells everyone in the workspace a chat exists or changed hands, so their tabs follow. */
	announce(row: ChatRow): void {
		// A block's chat is no tab: its block hears of it instead (`blockChatChanged`). An investigation's is its tab's,
		// unless it answers in a doc: then it is one of that doc's chats.
		if (row.blockId || (isSheetChat(row) && !row.docId)) return;
		void this.summary(row)
			.then((summary) => this.publish(row, "chat.created", summary))
			.catch(() => {});
	}

	async byId(chatId: string): Promise<ChatRow | null> {
		return (await this.deps.db.select().from(chat).where(eq(chat.id, chatId)))[0] ?? null;
	}

	/** A turn of the chat runs or is about to. A terminal session whose CLI waits for the next message is not one. */
	isRunning(chatId: string): boolean {
		const turn = this.live.get(chatId);
		return (!!turn && !this.idleSession(turn)) || this.starting.has(chatId);
	}

	/** A terminal session that takes turns, its CLI waiting for the next message: it keeps nothing from going on. */
	protected idleSession(turn: LiveTurn): boolean {
		return this.takesTurns(turn) && !turn.terminal.busy;
	}

	/**
	 * Everything about a chat, its text included, goes to the chat's own channel `chat:<id>`, which the hub opens only
	 * to people who may open the chat (`chatAccess`). The workspace channel only hears
	 * that a chat changed (`chatNotice`): ids, a status, counts, never text.
	 */
	protected publish(row: ChatRow, name: "chat.delta" | "chat.message" | "chat.status" | "chat.queue" | "chat.created" | "chat.closed" | "chat.background", payload: unknown): void {
		this.deps.broker.publish(`chat:${row.id}`, name, payload);
		const notice = chatNotice(row, name, payload);
		if (notice) this.deps.broker.publish(`ws:${row.workspaceId}`, name, notice);
	}

	protected async names(ids: (string | null)[]): Promise<Map<string, string>> {
		const wanted = [...new Set(ids.filter((i): i is string => !!i))];
		if (!wanted.length) return new Map();
		const rows = await this.deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, wanted));
		return new Map(rows.map((r) => [r.id, r.name]));
	}

	protected toMessage(row: MessageRow, names: Map<string, string>): ChatMessage {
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
			appsSaved: meta.appsSaved ?? [],
			appsSkipped: meta.appsSkipped ?? [],
			monitorsCreated: meta.monitorsCreated ?? [],
			monitorsSkipped: meta.monitorsSkipped ?? [],
			error: meta.error ?? null,
			load: meta.load ?? null,
			usage: meta.usage ?? null,
			memory: meta.memory ?? null,
			resources: meta.resources ?? null,
			turnUsage: meta.turnUsage ?? null,
			cancelled: !!meta.cancelled,
			agent: meta.agent ?? null,
			...(row.workspaceAgentId ? { workspaceAgentId: row.workspaceAgentId } : {}),
			...(row.ruleId ? { ruleId: row.ruleId } : {}),
			...(row.effort ? { effort: row.effort } : {}),
			...(meta.crewFallthrough ? { crewFallthrough: meta.crewFallthrough } : {}),
			...(row.fromAgentId ? { fromAgentId: row.fromAgentId } : {}),
			...(row.toAgentId ? { toAgentId: row.toAgentId } : {}),
			...(meta.steps?.length ? { steps: meta.steps } : {}),
			...(meta.findings?.length ? { findings: meta.findings } : {}),
			...(meta.handoff ? { handoff: meta.handoff } : {}),
			...(meta.secondOpinion ? { secondOpinion: meta.secondOpinion } : {}),
			...(meta.childChat ? { childChat: meta.childChat } : {}),
			...(meta.remoteSession ? { remoteSession: meta.remoteSession } : {}),
			...(meta.actionVersion ? { actionVersion: meta.actionVersion } : {}),
			...(meta.actionRun ? { actionRun: meta.actionRun } : {}),
			...(meta.turnLimit !== undefined ? { turnLimit: meta.turnLimit } : {}),
			git: meta.git ?? null,
			...(meta.followUp ? { followUp: meta.followUp } : {}),
			...(meta.fromProject ? { fromProject: meta.fromProject } : {}),
			...(meta.fromChat ? { fromChat: meta.fromChat } : {}),
			...(meta.sentTo ? { sentTo: meta.sentTo } : {}),
			...(meta.steered ? { steered: true } : {}),
			...(meta.via ? { via: meta.via } : {}),
			...(meta.continued ? { continued: true } : {}),
			...(meta.resume ? { resume: true } : {}),
			...(meta.filed ? { filed: meta.filed } : {}),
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

	protected toLive(turn: LiveTurn): ChatLive {
		return { turnId: turn.turnId, text: turn.text, activity: turn.activity, subagents: turn.subagents, todos: turn.todos, queuedPosition: turn.queuedPosition, queuedReason: turn.queuedPosition === null ? null : turn.queuedReason, load: turn.queuedPosition === null ? null : turn.queuedLoad, startedBy: turn.userId, canSteer: this.steerRefusal(turn) === null, ...(turn.terminal ? { terminal: { terminalId: turn.terminal.recordId, busy: !!turn.terminal.busy } } : {}) };
	}

	async queue(chatId: string): Promise<ChatQueueItem[]> {
		const rows = await this.deps.db.select().from(chatQueue).where(eq(chatQueue.chatId, chatId)).orderBy(asc(chatQueue.createdAt), asc(chatQueue.id));
		const names = await this.names(rows.map((r) => r.userId));
		return rows.map((r) => ({ id: r.id, chatId: r.chatId, author: { id: r.userId, name: names.get(r.userId) ?? "Someone" }, text: r.resumesTurnId ? (r.text.startsWith(USAGE_CARRY_ON_MARK) ? "Carry on after the usage limit" : r.text.startsWith(CARRY_ON_MARK) ? "Carry on with the open must-haves" : r.text ? "Pick up the background work's result" : "Carry on after the interruption") : r.text || (r.mode === "implement" ? "Work on the spec" : r.mode === "spec-draft" ? "Write the spec" : ""), held: !!r.heldBy, steerable: steerableItem(r), editable: !r.resumesTurnId, createdAt: r.createdAt.toISOString() }));
	}

	/** Appends a message and tells everyone watching. */
	async post(row: ChatRow, input: { role: MessageRow["role"]; text: string; userId?: string | null; meta?: ChatMessageMeta; workspaceAgentId?: string | null; ruleId?: string | null; effort?: string | null; fromAgentId?: string | null; toAgentId?: string | null }): Promise<ChatMessage> {
		const { db } = this.deps;
		const [next] = await db
			.update(chat)
			.set({ nextSeq: sql`${chat.nextSeq} + 1` })
			.where(eq(chat.id, row.id))
			.returning({ nextSeq: chat.nextSeq });
		const [inserted] = await db
			.insert(chatMessage)
			.values({ chatId: row.id, seq: (next?.nextSeq ?? 2) - 1, role: input.role, userId: input.userId ?? null, text: input.text, meta: input.meta ?? {}, workspaceAgentId: input.workspaceAgentId ?? null, ruleId: input.ruleId ?? null, effort: input.effort ?? null, fromAgentId: input.fromAgentId ?? null, toAgentId: input.toAgentId ?? null })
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

	/** The chat's status, and whether a terminal session opens once its turn is over (`terminalPending`). */
	protected publishStatus(row: ChatRow, status: ChatStatus): void {
		this.publish(row, "chat.status", { chatId: row.id, containerId: row.containerId, ...(row.blockId ? { blockId: row.blockId } : {}), status, ...(status === "running" ? { mode: this.live.get(row.id)?.mode ?? null } : {}), ...(this.terminalAfter.has(row.id) ? { terminalPending: true } : {}) });
	}

	protected async setStatus(row: ChatRow, status: ChatStatus): Promise<void> {
		await this.deps.db
			.update(chat)
			.set({ status, turnId: status === "running" || status === "background" || status === "terminal" ? (this.live.get(row.id)?.turnId ?? null) : null })
			.where(eq(chat.id, row.id));
		this.publishStatus(row, status);
		for (const hook of this.statusChanged) await hook(row, status).catch((err) => console.error(JSON.stringify({ tag: "chat_status_hook_failed", error: String(err) })));
	}

	/** The turn of this chat that waits in its runner's queue: its place there, or null when nothing waits. */
	queuedPosition(chatId: string): number | null {
		const turn = this.live.get(chatId);
		return turn && !turn.finished && !turn.cancelled ? turn.queuedPosition : null;
	}

	/**
	 * The chat's terminal session takes its turns: queued messages are typed
	 * into it with their prompt, one at a time, and Stop interrupts its CLI rather than ending it.
	 */
	protected takesTurns(turn: LiveTurn | undefined): turn is LiveTurn & { terminal: NonNullable<LiveTurn["terminal"]>; stream: RunnerStreamHandle } {
		return !!turn?.terminal && !turn.finished && !turn.cancelled && !!turn.stream;
	}

	/** A turn's state, empty. */
	protected newTurn(row: ChatRow, userId: string, mode: TurnMode, item: QueueRow | null): LiveTurn {
		return { turnId: newId("evc"), chat: row, mode, userId, agent: null, stream: null, runnerId: null, params: null, reconnect: null, interrupted: false, blocks: [], partial: "", text: "", activity: [], subagents: [], toolText: 0, todos: [], queuedPosition: null, queuedReason: null, queuedLoad: null, item, loadNotice: null, holdForUsage: null, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: null }, limits: null, reportedModel: null, startedAt: Date.now(), error: null, cancelled: false, pausedForMove: false, finished: false, leftRunning: [], waitingOnShells: false, started: false, steers: new Map(), steering: Promise.resolve(), steeredIds: [] };
	}

	/** Why no message can be pushed into this turn now; null when one can. */
	protected steerRefusal(turn: LiveTurn | undefined): string | null {
		if (!turn || turn.finished || turn.cancelled || !turn.stream) return "The agent is not working on a turn now.";
		if (turn.terminal) return "The agent runs in a terminal: messages sent to the chat are typed into it.";
		if (!turn.started || turn.queuedPosition !== null) return "The turn is still waiting for the computer.";
		if (!capabilitiesOf(turn.agent?.provider).steering) return "This agent takes no messages while it works.";
		return null;
	}

	/** What a queued message asked for, for the resolver. A kind of work named on it (a child's `--skill`) may choose the agent. */
	protected choiceOf(item: QueueRow): AgentChoice {
		return { provider: item.provider ?? undefined, model: item.model ?? undefined, effort: item.effort ?? undefined, agentId: item.workspaceAgentId ?? undefined, accountId: item.accountId ?? undefined, ruleId: item.ruleId ?? undefined, ...(item.skill ? { skill: item.skill } : {}) };
	}

	/** What the resolver falls back on. Writing a spec is planning work: its model comes from that kind's list, without changing who writes it. */
	protected async defaultsOf(item: QueueRow, ws: Parameters<Agents["defaultsFor"]>[0], ctr: Parameters<Agents["defaultsFor"]>[1]): Promise<CrewFallback> {
		const defaults = await this.deps.agents.defaultsFor(ws, ctr);
		return item.mode === "spec-draft" && !item.skill ? { ...defaults, skill: "planning" } : defaults;
	}


	protected delta(turn: LiveTurn, payload: ChatDelta): void {
		this.publish(turn.chat, "chat.delta", payload);
	}

	protected appendText(turn: LiveTurn, text: string): void {
		turn.text += text;
		this.delta(turn, { chatId: turn.chat.id, turnId: turn.turnId, kind: "text", text });
	}

	/** A block a subagent wrote: kept with it (its last `TOOL_TEXT_MAX` characters), never in the reply. */
	protected subagentText(turn: LiveTurn, id: string, text: string): void {
		const subagent = turn.subagents.find((s) => s.id === id);
		if (!subagent) return;
		const joined = redact(subagent.text ? `${subagent.text}\n\n${text}` : text);
		subagent.text = joined.length > TOOL_TEXT_MAX ? `…${joined.slice(-(TOOL_TEXT_MAX - 1))}` : joined;
		this.delta(turn, { chatId: turn.chat.id, turnId: turn.turnId, kind: "subagent", subagent });
	}

	/** Subagents still running when the turn ends ended with it. */
	protected endSubagents(turn: LiveTurn, failed: boolean): void {
		const now = new Date().toISOString();
		for (const s of turn.subagents) {
			if (s.status === "running") Object.assign(s, { status: failed ? "failed" : "stopped", endedAt: now });
			s.canStop = false;
		}
	}

	/**
	 * A turn ended on its account's usage limit (or was stopped while waiting on the runner because of it): the account
	 * is marked limited, the turn's message waits for it, and the account's other turns still waiting on a runner are
	 * taken back to wait too. Turns of other accounts carry on.
	 */
	protected turnRef(turn: LiveTurn): Pick<TurnEnd, "turnId" | "itemId" | "resumesTurnId" | "steered"> {
		return { turnId: turn.turnId, itemId: turn.item?.id ?? null, resumesTurnId: turn.item?.resumesTurnId ?? null, steered: [...(turn.steeredIds ?? [])] };
	}
}
