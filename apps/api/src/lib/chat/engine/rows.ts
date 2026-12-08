import { RequestError } from "@yard/shared";
import { docIds, readDocs } from "@yard/shared/canvas";
import { type ChatQuestion, gitEventText } from "@yard/shared/chat";
import type { Chat, ChatAction, ChatGitEvent, ChatMessage, ChatSummary, ChatOverview, ChatContextLink, ChatFromChat, ChatPlace, QueueReason } from "@yard/shared/contract";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { canvasSheet, chat, chatMessage, type ChatMessageMeta, chatQueue, container, containerRepo, goal, repo, type TurnMode, workspace, workspaceRepo } from "../../../db/schema/index.ts";
import type { ResolvedAgent } from "../../agents.ts";
import { sheetAccess, visibleSheets, workspaceAccess } from "../../workspace-scope.ts";
import type { PromptLibrary, PromptLink, PromptWhere, PromptInput } from "../prompt.ts";
import { familyOf } from "../../sub-projects.ts";
import { ChatEngineBase } from "./base.ts";
import { type ChatRow, type MessageRow, type UserRow, DOC_TITLES_WAIT_MS, TRANSCRIPT_MESSAGES, TRANSCRIPT_CHARS, TRANSCRIPT_MESSAGE_CHARS, FORK_DEPTH, withinBudget, shownBackground, isSheetChat, chatScopeOf, workspaceChatGone } from "./helpers.ts";

/** Chat rows: finding and making a place's chats, listing them, their messages and what a turn is told of them. */
export abstract class ChatEngineRows extends ChatEngineBase {
	abstract cancel(chatId: string): boolean;

	/** This person's agent chat for a direct message or a channel: made the first time they ask an agent there. */
	async ensureConversationChat(workspaceId: string, conversationId: string, userId: string): Promise<ChatRow> {
		const { db } = this.deps;
		const where = and(eq(chat.kind, "main"), eq(chat.workspaceId, workspaceId), eq(chat.scope, "conversation"), eq(chat.conversationId, conversationId), eq(chat.userId, userId), isNull(chat.closedAt));
		const [existing] = await db.select().from(chat).where(where).orderBy(desc(chat.createdAt)).limit(1);
		if (existing) return existing;
		const [made] = await db.insert(chat).values({ workspaceId, userId, scope: "conversation", conversationId }).returning();
		this.announce(made!);
		return made!;
	}

	/** The open chat of a block on a tab (`sheetId` null: the first tab), when it has one. */
	async ofBlock(workspaceId: string, sheetId: string | null, blockId: string): Promise<ChatRow | null> {
		return (await this.deps.db.select().from(chat).where(this.blockWhere(workspaceId, sheetId, blockId)).limit(1))[0] ?? null;
	}

	/**
	 * A block's own chat, made when the block has none: one per block and tab, whoever asks. It belongs to whoever
	 * opened it first; like any chat, everyone who may edit writes in it, each turn on its sender's own agent account.
	 * `title` (the block's name) is kept for the panel's title.
	 */
	async ensureBlock(workspaceId: string, sheetId: string | null, blockId: string, userId: string, title?: string): Promise<ChatRow> {
		const { db } = this.deps;
		const existing = await this.ofBlock(workspaceId, sheetId, blockId);
		if (existing) {
			if (title === undefined || title === (existing.blockTitle ?? "")) return existing;
			const [renamed] = await db.update(chat).set({ blockTitle: title || null }).where(eq(chat.id, existing.id)).returning();
			for (const hook of this.blockChatChanged) hook(renamed!);
			return renamed!;
		}
		// The unique index settles two people opening it at once.
		const [made] = await db.insert(chat).values({ workspaceId, containerId: null, userId, blockId, sheetId, blockTitle: title || null }).onConflictDoNothing().returning();
		const row = made ?? (await this.ofBlock(workspaceId, sheetId, blockId));
		if (!row) throw new RequestError(409, "chat_not_made", "The block's chat could not be opened. Try again.");
		if (made) for (const hook of this.blockChatChanged) hook(made);
		return row;
	}

	/** The open chat bound to a tab itself (an investigation's), when it has one. */
	async ofSheet(workspaceId: string, sheetId: string): Promise<ChatRow | null> {
		return (await this.deps.db.select().from(chat).where(and(eq(chat.workspaceId, workspaceId), eq(chat.sheetId, sheetId), isNull(chat.blockId), isNull(chat.closedAt))).orderBy(asc(chat.createdAt)).limit(1))[0] ?? null;
	}

	/**
	 * The chat of a tab itself, made when the tab has none: an investigation's chat, bound to its tab (`sheetId` with no
	 * `blockId`). Like a block's chat it is not among the workspace's chat tabs, belongs to whoever opened it first, and
	 * everyone who may edit writes in it. `title` (the question) is kept as the chat's title.
	 */
	async ensureSheet(workspaceId: string, sheetId: string, userId: string, title?: string, doc?: { docId: string }): Promise<ChatRow> {
		const existing = await this.ofSheet(workspaceId, sheetId);
		if (existing) return existing;
		// An investigation that answers in a doc: its chat is also that doc's, and is listed (and told) like the doc's others.
		const [made] = await this.deps.db.insert(chat).values({ workspaceId, containerId: null, userId, blockId: null, sheetId, blockTitle: title?.slice(0, 200) || null, ...(doc ? { docId: doc.docId } : {}) }).returning();
		if (doc) this.announce(made!);
		return made!;
	}

	/**
	 * Closes the chat bound to a tab that is being deleted: its turn is stopped, what waits is dropped, and nothing more
	 * is written in it. The chat lets go of the tab, so its messages stay when the tab's row goes.
	 */
	async shutSheet(workspaceId: string, sheetId: string): Promise<void> {
		const { db } = this.deps;
		const rows = await db.select().from(chat).where(and(eq(chat.workspaceId, workspaceId), eq(chat.sheetId, sheetId), isNull(chat.blockId)));
		for (const row of rows) {
			this.cancel(row.id);
			await db.delete(chatQueue).where(eq(chatQueue.chatId, row.id));
			await db.update(chat).set({ closedAt: row.closedAt ?? new Date(), sheetId: null }).where(eq(chat.id, row.id));
			if (!row.closedAt) this.publish(row, "chat.closed", { chatId: row.id, containerId: row.containerId });
		}
	}

	/** Every open block chat of a workspace, oldest first. */
	async blockChats(workspaceId: string): Promise<ChatRow[]> {
		return this.deps.db.select().from(chat).where(and(eq(chat.workspaceId, workspaceId), isNotNull(chat.blockId), isNull(chat.closedAt))).orderBy(asc(chat.createdAt), asc(chat.id));
	}

	/** A message waits in the chat or a turn of it runs. */
	async working(row: ChatRow): Promise<boolean> {
		if (this.isRunning(row.id)) return true;
		const [waiting] = await this.deps.db.select({ id: chatQueue.id }).from(chatQueue).where(eq(chatQueue.chatId, row.id)).limit(1);
		return !!waiting;
	}

	/** What the agent asked in the chat's last reply, while nobody has answered it. */
	async openQuestions(chatId: string): Promise<ChatQuestion[]> {
		const [last] = await this.deps.db.select({ role: chatMessage.role, meta: chatMessage.meta }).from(chatMessage).where(eq(chatMessage.chatId, chatId)).orderBy(desc(chatMessage.seq)).limit(1);
		return last?.role === "agent" ? (last.meta?.questions ?? []) : [];
	}

	protected readonly ensuring = new Map<string, Promise<ChatRow>>();

	/** This person's chat in a container or on a canvas: their newest open one, made when they have none. The workspace has no chat of its own. */
	ensure(workspaceId: string, containerId: string | null, userId: string | null, canvasId: string | null = null): Promise<ChatRow> {
		if (!containerId && !canvasId) return Promise.reject(workspaceChatGone());
		const key = `${workspaceId}/${containerId ?? ""}/${canvasId ?? ""}/${userId ?? ""}`;
		let pending = this.ensuring.get(key);
		if (!pending) {
			pending = (async () => {
				const { db } = this.deps;
				const where = and(this.scopeWhere(workspaceId, containerId, canvasId), userId ? eq(chat.userId, userId) : isNull(chat.userId), isNull(chat.closedAt));
				const [existing] = await db.select().from(chat).where(where).orderBy(desc(chat.createdAt), desc(chat.id)).limit(1);
				if (existing) return existing;
				const [made] = await db.insert(chat).values({ workspaceId, containerId, userId, ...(canvasId && !containerId ? { sheetId: canvasId, scope: "canvas" as const } : {}) }).returning();
				this.announce(made!);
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
	async create(workspaceId: string, containerId: string | null, userId: string, place: { docId?: string; sheetId?: string; title?: string; canvasId?: string } = {}): Promise<ChatRow> {
		const { db } = this.deps;
		if (!containerId && !place.canvasId && !place.docId) throw workspaceChatGone();
		// Started from a doc (its composer): stored with that doc, in the document kept apart `sheetId` that keeps it (the
		// caller checked it), and its title when one was given.
		const canvasId = containerId ? null : (place.canvasId ?? null);
		const store = !containerId && !canvasId && place.docId ? (place.sheetId ?? null) : null;
		const where = containerId ? {} : canvasId ? { sheetId: canvasId, scope: "canvas" as const, ...(place.title ? { blockTitle: place.title } : {}) } : { ...(place.docId ? { docId: place.docId } : {}), ...(store ? { sheetId: store, scope: "doc" as const } : {}), ...(place.title ? { blockTitle: place.title } : {}) };
		const [newest] = await db.select().from(chat).where(and(this.scopeWhere(workspaceId, containerId, canvasId), eq(chat.userId, userId), isNull(chat.closedAt))).orderBy(desc(chat.createdAt), desc(chat.id)).limit(1);
		if (newest && newest.nextSeq === 1 && !this.isRunning(newest.id) && !(await this.queue(newest.id)).length) {
			if (!Object.keys(where).length || canvasId) return newest;
			// The empty one is taken for this doc instead of another empty one beside it.
			const [moved] = await db.update(chat).set({ docId: place.docId ?? null, sheetId: store, scope: store ? "doc" : null, blockTitle: place.title ?? null }).where(eq(chat.id, newest.id)).returning();
			return moved ?? newest;
		}
		const [made] = await db.insert(chat).values({ workspaceId, containerId, userId, ...where }).returning();
		this.announce(made!);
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
		// Its terminal session, waiting for a message that will not come, ends with it.
		if (this.live.get(row.id)?.terminal) await this.endTerminal(row);
		this.terminalAfter.delete(row.id);
		await db.update(chat).set({ closedAt: new Date() }).where(eq(chat.id, row.id));
		this.publish(row, "chat.closed", { chatId: row.id, containerId: row.containerId });
		if (row.blockId) for (const hook of this.blockChatChanged) hook({ ...row, closedAt: new Date() });
	}

	/** Clears a conversation: the chat is closed and an empty one of the same person (or for the same block) takes its place. The agent starts fresh there. */
	async clear(row: ChatRow, userId: string): Promise<ChatRow> {
		await this.shut(row);
		if (row.blockId) return this.ensureBlock(row.workspaceId, row.sheetId, row.blockId, userId, row.blockTitle ?? undefined);
		if (row.scope === "canvas" && row.sheetId) return this.create(row.workspaceId, null, userId, { canvasId: row.sheetId });
		return this.create(row.workspaceId, row.containerId, userId, { ...(row.docId ? { docId: row.docId } : {}), ...(row.scope === "doc" && row.sheetId ? { sheetId: row.sheetId } : {}) });
	}

	/** A container's first chat: the one the spec was drafted in. Made for the container's creator when there is none. */
	async primary(workspaceId: string, containerId: string, creatorId: string | null): Promise<ChatRow> {
		const [first] = await this.deps.db.select().from(chat).where(this.scopeWhere(workspaceId, containerId)).orderBy(asc(chat.createdAt), asc(chat.id)).limit(1);
		return first ?? this.ensure(workspaceId, containerId, creatorId);
	}

	/** `primary` of many containers of one workspace, in one query when each has its chat already. */
	async primaries(workspaceId: string, containers: readonly { id: string; createdBy: string | null }[]): Promise<Map<string, ChatRow>> {
		const firsts = new Map<string, ChatRow>();
		if (!containers.length) return firsts;
		const ids = containers.map((c) => c.id);
		const rows = await this.deps.db
			.select()
			.from(chat)
			.where(this.scopeWhere(workspaceId, ids))
			.orderBy(asc(chat.createdAt), asc(chat.id));
		for (const row of rows) if (row.containerId && !firsts.has(row.containerId)) firsts.set(row.containerId, row);
		for (const c of containers) if (!firsts.has(c.id)) firsts.set(c.id, await this.ensure(workspaceId, c.id, c.createdBy));
		return firsts;
	}

	/** Every chat of a container. */
	async ofContainer(containerId: string): Promise<ChatRow[]> {
		return this.deps.db.select().from(chat).where(eq(chat.containerId, containerId)).orderBy(asc(chat.createdAt), asc(chat.id));
	}

	/** A line about the project's branches in each of its open chats that has messages; in its first chat when none has. */
	async postGitEvent(workspaceId: string, containerId: string, event: ChatGitEvent): Promise<void> {
		// A conflict is said once, in the project's main chat: where "Resolve with the agent" and the merge queue work.
		const open = event.kind === "pr_conflicting" ? [] : (await this.ofContainer(containerId)).filter((c) => c.kind === "main" && !c.closedAt && c.nextSeq > 1);
		const targets = open.length ? open : [await this.primary(workspaceId, containerId, null)];
		for (const row of targets) if (!row.closedAt) await this.post(row, { role: "system", text: gitEventText(event), meta: { git: event } });
	}

	/** A turn of one of these kinds is running in one of the container's chats. Without `modes`, any turn. */
	busy(containerId: string, modes?: TurnMode[]): boolean {
		for (const turn of this.live.values()) if (turn.chat.containerId === containerId && !turn.finished && !this.idleSession(turn) && (!modes || modes.includes(turn.mode))) return true;
		for (const id of this.starting) if (this.startingIn.get(id) === containerId && !modes) return true;
		return false;
	}

	/** What a chat's turn would be running, if one runs. */
	runningMode(chatId: string): TurnMode | null {
		return this.live.get(chatId)?.mode ?? null;
	}

	/** The mode of a turn that is running, by its id (a box session's `ref`): null once it has ended. */
	turnMode(turnId: string): TurnMode | null {
		for (const turn of this.live.values()) if (turn.turnId === turnId && !turn.finished) return turn.mode;
		return null;
	}

	/**
	 * The project whose agent sent the message a running turn was started by (`yard project message`), by the turn's id
	 * (a box session's `ref`): null for any other turn, and once it has ended.
	 */
	turnFromProject(turnId: string): string | null {
		for (const turn of this.live.values()) if (turn.turnId === turnId && !turn.finished) return turn.item?.fromContainerId ?? null;
		return null;
	}

	/** Whether a running turn was started by another chat's agent (`yard chat message`), by its id. Such a turn never wakes another chat. */
	turnFromChat(turnId: string): boolean {
		for (const turn of this.live.values()) if (turn.turnId === turnId && !turn.finished) return !!turn.item?.fromChat;
		return false;
	}

	/** A chat as another chat's message names it: its id, what it is called and what it is about. */
	async describe(row: ChatRow): Promise<ChatFromChat> {
		const summary = await this.summary(row);
		return { chatId: row.id, title: summary.title ?? "Untitled chat", scope: summary.scope };
	}

	/** The tab a running turn was sent from (null: the first tab, a project, or a turn that has ended), by the turn's id. */
	/** A running turn asked by the "Draft monitors" dialog: what it makes goes to the tab it was asked for, not its project. */
	draftsMonitors(turnId: string): boolean {
		for (const turn of this.live.values()) if (turn.turnId === turnId && !turn.finished) return !!turn.item?.draftMonitors;
		return false;
	}

	sheetOfTurn(turnId: string): string | null {
		for (const turn of this.live.values()) if (turn.turnId === turnId && !turn.finished) return turn.chat.blockId || isSheetChat(turn.chat) ? turn.chat.sheetId : (turn.item?.sheetId ?? null);
		return null;
	}

	/** The chat a running turn is in, by the turn's id (a box session's `ref`): null once it has ended. */
	/**
	 * A runner is about to be updated with turns running on it (Stop and update): each of those chats carries its turn
	 * on once the runner is back, whatever its workspace's "carry on interrupted work" says and however often it was
	 * carried on before.
	 */
	markForResume(runnerId: string): void {
		for (const [chatId, turn] of this.live) if (turn.runnerId === runnerId && !turn.finished) this.forcedResume.set(chatId, runnerId);
	}

	/** The update did not happen: nothing is to be carried on because of it. */
	unmarkForResume(runnerId: string): void {
		for (const [chatId, by] of this.forcedResume) if (by === runnerId) this.forcedResume.delete(chatId);
	}

	chatOfTurn(turnId: string): string | null {
		for (const [chatId, turn] of this.live) if (turn.turnId === turnId && !turn.finished) return chatId;
		return null;
	}

	/**
	 * Every open chat of the workspace the caller may read, each with the place it belongs to ("All chats"): the
	 * workspace's, its docs', its projects', its canvases' and investigations', its blocks' and its goals'. As `list`
	 * does, only chats someone wrote in (or the caller's own, or one at work) are listed; one on a sheet the caller may
	 * not open (`sheets`, the ones they may: id → name) is left out, as is one of a closed project. Newest activity first.
	 */
	async overview(workspaceId: string, callerId: string, sheets: ReadonlyMap<string, string>): Promise<ChatOverview[]> {
		const { db } = this.deps;
		const rows = await db.select().from(chat).where(and(eq(chat.kind, "main"), eq(chat.workspaceId, workspaceId), isNull(chat.closedAt)));
		const projects = new Map((await db.select({ id: container.id, title: container.title, slug: container.slug, closedAt: container.closedAt }).from(container).where(eq(container.workspaceId, workspaceId))).map((c) => [c.id, c]));
		const goals = new Map((await db.select({ id: goal.id, chatId: goal.chatId, title: goal.title, slug: goal.slug }).from(goal).where(eq(goal.workspaceId, workspaceId))).flatMap((g) => (g.chatId ? [[g.chatId, g] as const] : [])));
		const shown = rows.filter((r) => {
			if (!(r.nextSeq > 1 || r.userId === callerId || this.isRunning(r.id))) return false;
			if (r.containerId) return !!projects.get(r.containerId) && !projects.get(r.containerId)!.closedAt;
			return !r.sheetId || sheets.has(r.sheetId);
		});
		const docTitles = await this.docTitles(workspaceId, shown.filter((r) => !r.containerId && chatScopeOf(r).scope === "doc"));
		const out = await Promise.all(
			shown.map(async (r): Promise<ChatOverview> => {
				const summary = await this.summary(r);
				const [last] = await db.select({ role: chatMessage.role, userId: chatMessage.userId, text: chatMessage.text }).from(chatMessage).where(and(eq(chatMessage.chatId, r.id), inArray(chatMessage.role, ["user", "agent"]))).orderBy(desc(chatMessage.seq)).limit(1);
				const who = last ? (last.role === "agent" ? "Agent" : ((await this.names([last.userId])).get(last.userId ?? "") ?? "Someone")) : null;
				const line = last?.text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
				const project = r.containerId ? projects.get(r.containerId) : undefined;
				const ofGoal = goals.get(r.id);
				const place: ChatOverview["place"] = project
					? { kind: "project", id: project.id, name: project.title, slug: project.slug }
					: ofGoal
						? { kind: "goal", id: ofGoal.id, name: ofGoal.title, slug: ofGoal.slug }
						: r.blockId
							? { kind: "prototype", id: r.blockId, name: r.blockTitle ?? null, slug: null }
							: r.scope === "canvas" && r.sheetId
								? { kind: "canvas", id: r.sheetId, name: sheets.get(r.sheetId) ?? null, slug: null }
								: isSheetChat(r) && !r.docId
									? { kind: "investigation", id: r.sheetId, name: sheets.get(r.sheetId!) ?? null, slug: null }
									: chatScopeOf(r).scope === "doc"
										? { kind: "doc", id: r.docId, name: (r.docId && docTitles.get(r.docId)) ?? null, slug: null }
										: { kind: "workspace", id: null, name: null, slug: null };
				return { ...summary, place, last: who ? { who, text: line.length > 160 ? `${line.slice(0, 159)}…` : line } : null };
			}),
		);
		return out.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
	}

	/**
	 * The titles of the docs these doc chats belong to (id → title, "Untitled" for an empty one), read from the documents
	 * that keep them: the workspace's own, and a document of docs kept apart a chat was started in. Each is read once,
	 * through the workspace's runner (the API's copy when the room is open). With the runner away, or a document that
	 * cannot be read, its docs are not named.
	 */
	protected async docTitles(workspaceId: string, rows: readonly ChatRow[]): Promise<Map<string, string>> {
		const titles = new Map<string, string>();
		if (!rows.some((r) => r.docId)) return titles;
		const [ws] = await this.deps.db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, workspaceId));
		const runnerId = ws?.runnerId;
		if (!runnerId || !this.deps.links.isOnline(runnerId)) return titles;
		const stores = new Set([docIds.workspace(workspaceId), ...rows.flatMap((r) => (r.docId && r.scope === "doc" && r.sheetId ? [docIds.sheet(workspaceId, r.sheetId)] : []))]);
		// A runner slow to load a document does not hold the list up: past DOC_TITLES_WAIT_MS its docs go unnamed.
		const read = await Promise.all(
			[...stores].map((store) =>
				Promise.race([
					this.deps.rooms.read(store, runnerId, (doc) => readDocs(doc).map((d) => [d.id, d.title || "Untitled"] as const)).catch(() => []),
					new Promise<[]>((resolve) => setTimeout(() => resolve([]), DOC_TITLES_WAIT_MS).unref?.()),
				]),
			),
		);
		for (const [id, title] of read.flat()) titles.set(id, title);
		return titles;
	}

	/**
	 * The chats of the workspace (`containerId` null) or of a container that
	 * anyone has written in, and the caller's own even when empty. Closed ones
	 * are left out. Oldest first.
	 */
	async list(workspaceId: string, containerId: string | null, callerId: string, filter: { doc?: string | "none"; canvas?: string } = {}): Promise<ChatSummary[]> {
		const canvasId = containerId ? null : (filter.canvas ?? null);
		const rows = await this.deps.db.select().from(chat).where(and(this.scopeWhere(workspaceId, containerId, canvasId), isNull(chat.closedAt))).orderBy(asc(chat.createdAt), asc(chat.id));
		const waiting = new Set((await this.deps.db.selectDistinct({ id: chatQueue.chatId }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).where(this.scopeWhere(workspaceId, containerId, canvasId))).map((r) => r.id));
		let shown = rows.filter((r) => r.nextSeq > 1 || r.userId === callerId || waiting.has(r.id) || this.isRunning(r.id));
		// A doc's chat kept in a document of docs kept apart: for those who may open that document (everyone in the workspace).
		const closed = new Set<string>();
		for (const id of new Set(shown.flatMap((r) => (r.scope === "doc" && r.sheetId ? [r.sheetId] : [])))) if (!(await sheetAccess(this.deps.db, callerId, id))) closed.add(id);
		if (closed.size) shown = shown.filter((r) => !(r.scope === "doc" && r.sheetId && closed.has(r.sheetId)));
		// An investigation that answers in a doc: its chat, bound to its record, is that doc's chat, listed with the others.
		if (!containerId && !canvasId) {
			const bound = await this.deps.db.select().from(chat).where(and(eq(chat.workspaceId, workspaceId), isNull(chat.containerId), isNull(chat.blockId), isNotNull(chat.sheetId), isNotNull(chat.docId), isNull(chat.closedAt))).orderBy(asc(chat.createdAt), asc(chat.id));
			for (const r of bound) if (isSheetChat(r) && (await sheetAccess(this.deps.db, callerId, r.sheetId!))) shown.push(r);
		}
		// `doc`: the chats of one doc, or ("none") those with no doc.
		if (filter.doc) shown = shown.filter((r) => (filter.doc === "none" ? !r.docId : r.docId === filter.doc));
		return Promise.all(shown.map((r) => this.summary(r)));
	}

	/**
	 * The chat so far as quoted text, oldest first, for "Summarize and continue": what a turn is told of it
	 * (`historyOf`, the chats it was started from included), a longer stretch of it, the newest within a budget.
	 */
	async transcript(row: ChatRow): Promise<{ who: string; text: string }[]> {
		const earlier = await this.historyOf(row, TRANSCRIPT_MESSAGES);
		const names = await this.names(earlier.map((m) => m.userId));
		return withinBudget(
			earlier.filter((m) => m.text.trim()).map((m) => ({ who: m.role === "agent" ? "Agent" : m.role === "system" ? "Yard" : (names.get(m.userId ?? "") ?? "Someone"), text: m.text.length > TRANSCRIPT_MESSAGE_CHARS ? `${m.text.slice(0, TRANSCRIPT_MESSAGE_CHARS)}…` : m.text })),
			TRANSCRIPT_CHARS,
		);
	}

	/**
	 * What a turn is told of the chat so far, oldest first, at most `limit` messages: this chat's, then, when there is
	 * room, the chats it was started from (each up to where it was forked), however many forks up. Git lines and memory
	 * kills count; other system lines do not.
	 */
	/** The projects created from this chat's spec cards (newest first, at most 20), with the card each came from. */
	/** The project's family for its prompt (`familySection`): undefined when it has none. */
	protected async familyForPrompt(ctr: typeof container.$inferSelect): Promise<PromptInput["family"] | undefined> {
		const { db } = this.deps;
		const family = await familyOf(db, ctr);
		if (!family.parent && !family.siblings.length && !family.children.length) return undefined;
		const member = async (r: typeof container.$inferSelect) => {
			const [link] = await db.select({ branch: containerRepo.branch }).from(containerRepo).where(and(eq(containerRepo.containerId, r.id), eq(containerRepo.mode, "worktree"))).limit(1);
			return { slug: r.slug, title: r.title, status: r.unstarted ? "not started" : r.agentState === "running" ? "working" : r.status, branch: link?.branch ?? null };
		};
		return { parent: family.parent ? await member(family.parent) : null, siblings: await Promise.all(family.siblings.map(member)), children: await Promise.all(family.children.map(member)) };
	}

	protected async projectsFromCards(row: ChatRow): Promise<{ messageId: string; card: string; id: string; slug: string; title: string; status: string }[]> {
		const { db } = this.deps;
		const messages = await db
			.select({ id: chatMessage.id, meta: chatMessage.meta })
			.from(chatMessage)
			.where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "agent"), sql`${chatMessage.meta} ? 'specsCreated'`))
			.orderBy(desc(chatMessage.seq))
			.limit(20);
		const entries = messages.flatMap((m) => (m.meta?.specsCreated ?? []).map((e) => ({ messageId: m.id, containerId: e.containerId, card: m.meta?.actions?.[e.index] })));
		if (!entries.length) return [];
		const rows = await db.select({ id: container.id, slug: container.slug, title: container.title, status: container.status }).from(container).where(and(eq(container.workspaceId, row.workspaceId), inArray(container.id, [...new Set(entries.map((e) => e.containerId))])));
		const byId = new Map(rows.map((r) => [r.id, r]));
		return entries.flatMap((e) => {
			const made = byId.get(e.containerId);
			return made ? [{ messageId: e.messageId, card: e.card && "title" in e.card ? e.card.title : made.title, ...made }] : [];
		}).slice(0, 20);
	}

	protected async historyOf(row: ChatRow, limit: number): Promise<MessageRow[]> {
		const { db } = this.deps;
		let earlier = (await db.select().from(chatMessage).where(and(eq(chatMessage.chatId, row.id), inArray(chatMessage.role, ["user", "agent", "system"]))).orderBy(desc(chatMessage.seq)).limit(limit))
			.reverse()
			.filter((m) => m.role !== "system" || m.meta?.git || m.meta?.memory);
		// A chat started from someone else's carries theirs as quoted text, before its own.
		const seen = new Set([row.id]);
		let from = row.forkedFromId ? { id: row.forkedFromId, upTo: row.forkedSeq ?? 0 } : null;
		for (let depth = 0; from && earlier.length < limit && depth < FORK_DEPTH && !seen.has(from.id); depth++) {
			seen.add(from.id);
			const quoted = await db
				.select()
				.from(chatMessage)
				.where(and(eq(chatMessage.chatId, from.id), inArray(chatMessage.role, ["user", "agent"]), lte(chatMessage.seq, from.upTo)))
				.orderBy(desc(chatMessage.seq))
				.limit(limit - earlier.length);
			earlier = [...quoted.reverse(), ...earlier];
			const [parent] = await db.select({ forkedFromId: chat.forkedFromId, forkedSeq: chat.forkedSeq }).from(chat).where(eq(chat.id, from.id));
			from = parent?.forkedFromId ? { id: parent.forkedFromId, upTo: parent.forkedSeq ?? 0 } : null;
		}
		return earlier;
	}

	/**
	 * Whose agent account the turn answered by the message at `seq` ran on: whoever sent the message it answered (the
	 * last one from a person before it), else the chat's owner.
	 */
	protected async turnSender(row: ChatRow, seq: number): Promise<string | null> {
		const [asked] = await this.deps.db
			.select({ userId: chatMessage.userId })
			.from(chatMessage)
			.where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "user"), lt(chatMessage.seq, seq)))
			.orderBy(desc(chatMessage.seq))
			.limit(1);
		return asked?.userId ?? row.userId;
	}

	/**
	 * Writing into someone else's chat: a new chat of the caller's own in the
	 * same place, which quotes that chat's messages so far to the agent as
	 * text. No agent session is shared: the new chat runs on the caller's
	 * account and starts fresh.
	 */
	async fork(source: ChatRow, sender: UserRow): Promise<ChatRow> {
		const { db } = this.deps;
		const [made] = await db.insert(chat).values({ workspaceId: source.workspaceId, containerId: source.containerId, userId: sender.id, forkedFromId: source.id, forkedSeq: source.nextSeq - 1, docId: source.docId, ...(source.scope ? { sheetId: source.sheetId, scope: source.scope } : {}) }).returning();
		const owner = source.userId ? ((await this.names([source.userId])).get(source.userId) ?? "someone") : "someone";
		await this.post(made!, { role: "system", text: `Started from ${owner}'s chat. Its messages are given to the agent as text, not as a shared session.` });
		const fresh = (await this.byId(made!.id))!;
		this.announce(fresh);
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

	async state(row: ChatRow): Promise<Chat> {
		const fresh = (await this.byId(row.id)) ?? row;
		const turn = this.live.get(row.id);
		const { owner, forkedFrom, blockId, sheetId, blockTitle, docId, scope, scopeId } = await this.summary(fresh);
		return { id: fresh.id, workspaceId: fresh.workspaceId, containerId: fresh.containerId, owner, kind: fresh.kind, parentChatId: fresh.parentChatId, stepId: fresh.stepId, sourceSeq: fresh.sourceSeq, forkedFrom, blockId, sheetId, blockTitle, docId, scope, scopeId, status: fresh.status, terminalPending: this.terminalAfter.has(row.id), ...(await this.messages(row.id)), queue: await this.queue(row.id), live: turn ? this.toLive(turn) : null, background: fresh.background.map(shownBackground) };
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
		// A spec card, or an investigation's "Suggested next step" card a project was made from.
		const kind = found?.meta?.actions?.[from.index]?.kind;
		if (kind !== "spec" && kind !== "next") return;
		const entry = JSON.stringify([{ index: from.index, containerId }]);
		const [updated] = await this.deps.db
			.update(chatMessage)
			.set({ meta: sql`jsonb_set(coalesce(${chatMessage.meta}, '{}'::jsonb), '{specsCreated}', coalesce(${chatMessage.meta}->'specsCreated', '[]'::jsonb) || ${entry}::jsonb)` })
			.where(eq(chatMessage.id, from.messageId))
			.returning();
		if (updated) this.publish(row, "chat.message", this.toMessage(updated, await this.names([updated.userId])));
	}

	/** The app action at `index` of a message of this chat; 404 `action_not_found` when there is none. */
	async monitorAction(row: ChatRow, messageId: string, index: number): Promise<{ action: Extract<ChatAction, { kind: "monitor" }>; created: boolean }> {
		const [found] = await this.deps.db.select({ meta: chatMessage.meta }).from(chatMessage).where(and(eq(chatMessage.id, messageId), eq(chatMessage.chatId, row.id)));
		const action = found?.meta?.actions?.[index];
		if (action?.kind !== "monitor") throw new RequestError(404, "action_not_found", "This message has no monitor proposal there.");
		return { action, created: !!found?.meta?.monitorsCreated?.some((m) => m.index === index) };
	}

	async appAction(row: ChatRow, messageId: string, index: number): Promise<Extract<ChatAction, { kind: "app" }>> {
		const [found] = await this.deps.db.select({ meta: chatMessage.meta }).from(chatMessage).where(and(eq(chatMessage.id, messageId), eq(chatMessage.chatId, row.id)));
		const action = found?.meta?.actions?.[index];
		if (action?.kind !== "app") throw new RequestError(404, "action_not_found", "This message has no app proposal there.");
		return action;
	}

	/**
	 * Records what was done from an app card: appended to `appsSaved` or `appsSkipped` in one statement, so two
	 * people at once both stay on the list; then every open chat is told.
	 */
	async appRecorded(row: ChatRow, messageId: string, record: { saved: NonNullable<ChatMessageMeta["appsSaved"]>[number] } | { skipped: number } | { created: NonNullable<ChatMessageMeta["monitorsCreated"]>[number] } | { monitorSkipped: number }): Promise<ChatMessage | null> {
		const [key, entry] =
			"saved" in record
				? ["appsSaved", JSON.stringify([record.saved])]
				: "created" in record
					? ["monitorsCreated", JSON.stringify([record.created])]
					: "monitorSkipped" in record
						? ["monitorsSkipped", JSON.stringify([record.monitorSkipped])]
						: ["appsSkipped", JSON.stringify([record.skipped])];
		const [updated] = await this.deps.db
			.update(chatMessage)
			.set({ meta: sql`jsonb_set(coalesce(${chatMessage.meta}, '{}'::jsonb), ${`{${key}}`}::text[], coalesce(${chatMessage.meta}->${key}, '[]'::jsonb) || ${entry}::jsonb)` })
			.where(and(eq(chatMessage.id, messageId), eq(chatMessage.chatId, row.id)))
			.returning();
		if (!updated) return null;
		const message = this.toMessage(updated, await this.names([updated.userId]));
		this.publish(row, "chat.message", message);
		return message;
	}

	/**
	 * Where the person was when they sent this message, for the prompt: the page kind they report, the canvas tab on
	 * screen with its sibling tabs, and what else the workspace holds by kind. Read per message and never stored with the chat.
	 */
	/**
	 * Things attached from outside the chat's place, as the prompt names them: a project, goal or repository is looked up
	 * in this workspace (one of another workspace, or gone, is left out); anything else is named by its label.
	 */
	protected async linksOf(workspaceId: string, links: ChatContextLink[]): Promise<PromptLink[]> {
		const { db } = this.deps;
		const out: PromptLink[] = [];
		for (const link of links) {
			if (link.kind === "project") {
				const [found] = await db.select({ slug: container.slug, title: container.title, status: container.status }).from(container).where(and(eq(container.workspaceId, workspaceId), eq(container.id, link.id)));
				if (found) out.push({ kind: "project", title: found.title, detail: found.status, address: `project \`${found.slug}\`` });
			} else if (link.kind === "goal") {
				const [found] = await db.select({ slug: goal.slug, title: goal.title, state: goal.state }).from(goal).where(and(eq(goal.workspaceId, workspaceId), eq(goal.id, link.id)));
				if (found) out.push({ kind: "goal", title: found.title, detail: found.state, address: `goal \`${found.slug}\`` });
			} else if (link.kind === "repo") {
				const [found] = await db.select({ slug: repo.slug, fullName: repo.fullName }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(workspaceRepo.repoId, link.id)));
				if (found) out.push({ kind: "repository", title: found.fullName, address: `\`repos/${found.slug}\` in the workspace home` });
			} else out.push({ kind: link.kind, title: link.label || "Untitled", ...(link.from ? { detail: `from ${link.from}` } : {}), address: `\`${link.id}\`` });
		}
		return out;
	}

	protected async whereOf(userId: string, workspaceId: string, location: ChatPlace | null, place: { sheetId: string | null; name: string; prefix: string } | null, home: { prefix: string } | null, library: PromptLibrary | null, scoped: boolean): Promise<PromptWhere> {
		const { db } = this.deps;
		const sheet = place?.sheetId ? (await db.select({ kind: canvasSheet.kind }).from(canvasSheet).where(eq(canvasSheet.id, place.sheetId)))[0] : undefined;
		const page: PromptWhere["page"] = location?.page ?? (library ? "docs" : sheet?.kind === "canvas" || place ? "canvas" : "workspace");
		const access = await workspaceAccess(db, userId, workspaceId);
		const visible = access ? await visibleSheets(db, userId, { workspaceId, role: access.role }) : [];
		const projects = await db.select({ slug: container.slug, title: container.title }).from(container).where(and(eq(container.workspaceId, workspaceId), isNull(container.closedAt))).limit(30);
		return {
			page,
			...(location?.title ? { title: location.title } : page === "doc" && library ? ((t) => (t ? { title: t } : {}))(library.docs.find((d) => d.id === location?.id)?.title) : page === "canvas" && place ? { title: place.name } : {}),
			...(page === "canvas" && place ? { tab: { name: location?.tab || place.name, dir: place.prefix } } : page === "doc" || page === "docs" ? { tab: { name: "", dir: home?.prefix ?? "" } } : {}),
			tabs: [],
			...(library && (page === "doc" || page === "docs") ? { library } : {}),
			// A chat of one item is not told what else the workspace holds.
			items: scoped ? undefined : {
				docs: library ? library.docs.map((d) => ({ id: d.id, title: d.title })) : [],
				canvases: visible.filter(({ sheet }) => sheet.kind === "canvas").map(({ sheet }) => ({ id: sheet.id, title: sheet.name })),
				projects,
			},
		};
	}


	/** The running turn behind a box session (`claims.ref`): its chat and agent. Null once it has ended. */
	turnOf(turnId: string): { chatId: string; agent: ResolvedAgent | null; userId: string } | null {
		for (const [chatId, turn] of this.live) if (turn.turnId === turnId && !turn.finished) return { chatId, agent: turn.agent, userId: turn.userId };
		return null;
	}

	/** The children of a chat, oldest first. */
	async childrenOf(parentId: string): Promise<ChatRow[]> {
		return this.deps.db.select().from(chat).where(eq(chat.parentChatId, parentId)).orderBy(asc(chat.createdAt), asc(chat.id));
	}

	/** Summaries of a chat's children, as the sidebar lists them under their project with Stop. */
	async childSummaries(parentId: string): Promise<ChatSummary[]> {
		return Promise.all((await this.childrenOf(parentId)).map((row) => this.summary(row)));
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
}
