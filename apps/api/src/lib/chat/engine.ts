import { newId, RequestError } from "@yard/shared";
import { docIds, SPEC_FRAGMENT } from "@yard/shared/canvas";
import { type ChatQuestion, parseChatActions, parseChatQuestions } from "@yard/shared/chat";
import type { AgentChoice, AgentEvent, AgentTodo, Chat, ChatActivity, ChatDelta, ChatLive, ChatMessage, ChatQueueItem, ChatStatus } from "@yard/shared/contract";
import { fragmentToMarkdown } from "@yard/shared/doc";
import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { chat, chatMessage, type ChatMessageMeta, chatQueue, container, containerRepo, repo, type TurnMode, user, workspace, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { ResolvedAgent } from "../agents.ts";
import type { RunnerStreamHandle } from "../link-registry.ts";
import { redact } from "../redact.ts";
import { buildContext } from "./context.ts";
import { buildPrompt, type PromptRepo } from "./prompt.ts";

export type ChatRow = typeof chat.$inferSelect;
type MessageRow = typeof chatMessage.$inferSelect;
type QueueRow = typeof chatQueue.$inferSelect;
type UserRow = { id: string; name: string; email: string };

const PAGE = 60;
const HISTORY_MESSAGES = 12;
const HISTORY_CHARS = 1500;
const MAX_ACTIVITY = 300;

interface LiveTurn {
	turnId: string;
	chat: ChatRow;
	mode: TurnMode;
	userId: string;
	agent: ResolvedAgent | null;
	stream: RunnerStreamHandle | null;
	/** Finished blocks of the reply, and the block being written. */
	blocks: string[];
	partial: string;
	/** Everything published so far, exactly as a browser accumulating deltas has it. */
	text: string;
	activity: ChatActivity[];
	todos: AgentTodo[];
	queuedPosition: number | null;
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
}

export interface SendInput extends AgentChoice {
	text: string;
	contextBlockIds?: string[];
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
	private readonly starting = new Set<string>();
	/** Called after a turn's result is stored (container stages hang off this). */
	readonly turnEnded: ((end: TurnEnd) => Promise<void>)[] = [];
	readonly planChanged: ((chat: ChatRow, todos: AgentTodo[]) => Promise<void>)[] = [];
	readonly statusChanged: ((chat: ChatRow, status: ChatStatus) => Promise<void>)[] = [];

	constructor(private readonly deps: AppDeps) {}

	/** After a restart nothing is running, whatever the rows say. */
	async recover(): Promise<void> {
		await this.deps.db.update(chat).set({ status: "idle" }).where(eq(chat.status, "running"));
	}

	async ensure(workspaceId: string, containerId: string | null): Promise<ChatRow> {
		const { db } = this.deps;
		const where = and(eq(chat.workspaceId, workspaceId), containerId ? eq(chat.containerId, containerId) : isNull(chat.containerId));
		const [existing] = await db.select().from(chat).where(where);
		if (existing) return existing;
		await db.insert(chat).values({ workspaceId, containerId }).onConflictDoNothing();
		return (await db.select().from(chat).where(where))[0]!;
	}

	async byId(chatId: string): Promise<ChatRow | null> {
		return (await this.deps.db.select().from(chat).where(eq(chat.id, chatId)))[0] ?? null;
	}

	isRunning(chatId: string): boolean {
		return this.live.has(chatId) || this.starting.has(chatId);
	}

	private publish(row: ChatRow, name: "chat.delta" | "chat.message" | "chat.status" | "chat.queue", payload: unknown): void {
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
		return rows.map((r) => ({ id: r.id, chatId: r.chatId, author: { id: r.userId, name: names.get(r.userId) ?? "Someone" }, text: r.text, createdAt: r.createdAt.toISOString() }));
	}

	async state(row: ChatRow): Promise<Chat> {
		const fresh = (await this.byId(row.id)) ?? row;
		const turn = this.live.get(row.id);
		return { id: fresh.id, workspaceId: fresh.workspaceId, containerId: fresh.containerId, status: fresh.status, ...(await this.messages(row.id)), queue: await this.queue(row.id), live: turn ? this.toLive(turn) : null };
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
		await this.deps.db.update(chat).set({ status }).where(eq(chat.id, row.id));
		this.publish(row, "chat.status", { chatId: row.id, containerId: row.containerId, status });
		for (const hook of this.statusChanged) await hook(row, status).catch((err) => console.error(JSON.stringify({ tag: "chat_status_hook_failed", error: String(err) })));
	}

	/** Queues a message. It starts at once when the agent is free. */
	async send(row: ChatRow, sender: UserRow, input: SendInput, mode: TurnMode = "chat"): Promise<ChatQueueItem> {
		const { db } = this.deps;
		const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(chatQueue).where(eq(chatQueue.chatId, row.id));
		if (n >= 20) throw new RequestError(409, "queue_full", "Too many messages are waiting. Let the agent catch up first.");
		const [item] = await db
			.insert(chatQueue)
			.values({ chatId: row.id, userId: sender.id, text: input.text, mode, contextBlockIds: input.contextBlockIds ?? [], attachments: input.attachments ?? [], provider: input.provider ?? null, model: input.model ?? null, effort: input.effort ?? null })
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
		try {
			const { db } = this.deps;
			const row = await this.byId(chatId);
			if (!row) return;
			const [item] = await db.select().from(chatQueue).where(eq(chatQueue.chatId, chatId)).orderBy(asc(chatQueue.createdAt), asc(chatQueue.id)).limit(1);
			if (!item) return;
			await db.delete(chatQueue).where(eq(chatQueue.id, item.id));
			this.publish(row, "chat.queue", { chatId, queue: await this.queue(chatId) });
			await this.startTurn(row, item);
		} catch (err) {
			console.error(JSON.stringify({ tag: "chat_drain_failed", chatId, error: String(err) }));
		} finally {
			this.starting.delete(chatId);
		}
	}

	private async startTurn(row: ChatRow, item: QueueRow): Promise<void> {
		const { db, links, rooms, agents, githubUsers } = this.deps;
		const turn: LiveTurn = { turnId: newId("evc"), chat: row, mode: item.mode, userId: item.userId, agent: null, stream: null, blocks: [], partial: "", text: "", activity: [], todos: [], queuedPosition: null, error: null, cancelled: false, finished: false };
		const [sender] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, item.userId));
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		const [ctr] = row.containerId ? await db.select().from(container).where(eq(container.id, row.containerId)) : [];
		if (!sender || !ws) return;

		let posted = false;
		const postUser = async (context: ChatMessageMeta["context"] = []) => {
			if (posted) return;
			posted = true;
			if (item.text.trim()) await this.post(row, { role: "user", userId: sender.id, text: item.text, meta: { context, attachments: item.attachments, mode: item.mode } });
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
				const rows = await db.select({ slug: repo.slug, fullName: repo.fullName, branch: containerRepo.branch, mode: containerRepo.mode }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(eq(containerRepo.containerId, ctr.id));
				repos = rows;
			} else {
				const rows = await db.select({ slug: repo.slug, fullName: repo.fullName, branch: repo.defaultBranch }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.status, "ready")));
				repos = rows;
			}
			const docId = ctr ? docIds.container(ws.id, ctr.slug) : docIds.workspace(ws.id);
			const { context, spec } = await rooms.read(docId, ws.runnerId, (doc) => ({
				context: buildContext(doc, item.contextBlockIds, (slug) => (ctr ? slug : `repos/${slug}`)),
				spec: ctr ? fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)) : "",
			}));
			const earlier = (await db.select().from(chatMessage).where(and(eq(chatMessage.chatId, row.id), inArray(chatMessage.role, ["user", "agent"]))).orderBy(desc(chatMessage.seq)).limit(HISTORY_MESSAGES)).reverse();
			const names = await this.names(earlier.map((m) => m.userId));
			const history = earlier.filter((m) => m.text.trim()).map((m) => ({ who: m.role === "agent" ? "Agent" : (names.get(m.userId ?? "") ?? "Someone"), text: m.text.length > HISTORY_CHARS ? `${m.text.slice(0, HISTORY_CHARS)}…` : m.text }));

			const prompt = buildPrompt({
				mode: item.mode,
				workspaceName: ws.name,
				container: ctr ? { slug: ctr.slug, title: ctr.title, status: ctr.status, instructions: ctr.instructions, spec } : undefined,
				repos,
				context,
				attachments: item.attachments,
				history,
				sender: sender.name,
				message: item.text,
			});

			await postUser(context.refs);
			this.live.set(row.id, turn);
			await this.setStatus(row, "running");

			const author = await githubUsers.author(sender);
			const stream = await links.openStream(
				ws.runnerId,
				"agent.turn",
				{ workspaceId: ws.id, container: ctr?.slug, turnId: turn.turnId, provider: turn.agent.provider, model: turn.agent.model ?? undefined, effort: turn.agent.effort ?? undefined, prompt, credentials: turn.agent.credentials, apiKey: turn.agent.apiKey, author },
				{ timeoutMs: 60_000 },
			);
			turn.stream = stream;
			stream.onData((chunk) => void this.onEvent(turn, chunk as AgentEvent));
			stream.onEnd((info) => {
				if (turn.finished) return;
				if (!turn.error) turn.error = { message: info.error === "runner_offline" ? "The runner went offline while the agent was working." : "The agent stopped unexpectedly.", auth: false };
				void this.finish(turn, 1);
			});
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
				let entry = turn.activity.find((a) => a.id === event.id);
				if (!entry) {
					if (turn.activity.length >= MAX_ACTIVITY) return;
					entry = { id: event.id, kind: event.kind, label: event.label, detail: event.detail, done: false };
					turn.activity.push(entry);
				}
				if (event.phase === "end") Object.assign(entry, { done: true, ok: event.ok ?? true, label: event.label || entry.label });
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
				if (turn.agent?.accountId) await this.deps.agents.saveCredentials(turn.userId, turn.agent.accountId, event.bundle);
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
		turn.stream?.close();
		const { agents } = this.deps;
		const row = turn.chat;
		const cancelled = turn.cancelled || !!cancelledByRunner;
		try {
			if (turn.partial) turn.blocks.push(turn.partial);
			const text = redact(turn.blocks.join("\n\n")).trim();
			const questions = cancelled ? [] : parseChatQuestions(text);
			const actions = cancelled ? [] : parseChatActions(text);
			const error = cancelled ? null : (turn.error ?? (code !== 0 ? { message: `The agent exited with code ${code}.`, auth: false } : null));
			if (turn.agent?.accountId) {
				await agents.touch(turn.agent.accountId);
				if (error?.auth) await agents.markExpired(turn.agent.accountId);
			}
			for (const a of turn.activity) if (!a.done) Object.assign(a, { done: true, ok: false });

			await this.post(row, {
				role: "agent",
				text,
				meta: { activity: turn.activity, questions, ...(actions.length ? { actions } : {}), ...(error ? { error } : {}), ...(cancelled ? { cancelled: true } : {}), ...(turn.agent ? { agent: { provider: turn.agent.provider, model: turn.agent.model } } : {}), mode: turn.mode },
			});
			this.live.delete(row.id);
			await this.setStatus(row, error ? "error" : questions.length ? "awaiting_input" : "idle");

			const end: TurnEnd = { chat: row, mode: turn.mode, userId: turn.userId, ok: !error && !cancelled, cancelled, questions, error, todos: turn.todos };
			for (const hook of this.turnEnded) await hook(end).catch((err) => console.error(JSON.stringify({ tag: "turn_end_hook_failed", chatId: row.id, error: String(err) })));
		} catch (err) {
			console.error(JSON.stringify({ tag: "turn_finish_failed", chatId: row.id, error: String(err) }));
			this.live.delete(row.id);
		}
		// Whatever was sent in the meantime runs next.
		setTimeout(() => void this.drain(row.id), 0);
	}

	/** Stops everything for a workspace or container that is going away. */
	async close(chatId: string): Promise<void> {
		await this.deps.db.delete(chatQueue).where(eq(chatQueue.chatId, chatId));
		this.cancel(chatId);
	}
}
