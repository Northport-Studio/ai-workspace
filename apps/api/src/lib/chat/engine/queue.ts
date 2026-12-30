import { RequestError } from "@yard/shared";
import { AGENT_CATALOG, type ChatQueueItem } from "@yard/shared/contract";
import { and, asc, desc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { canvasSheet, chat, chatMessage, chatQueue, container, type TurnMode, user, workspace } from "../../../db/schema/index.ts";
import type { ResolvedAgent } from "../../agents.ts";
import { redact } from "@yard/shared/redact";
import { steerMessage } from "../prompt.ts";
import { runLocation } from "../../runs/move.ts";
import { ChatEngineRows } from "./rows.ts";
import { type ChatRow, type QueueRow, type UserRow, STEER_TIMEOUT_MS, MAX_AUTO_RESUMES, steerableItem, type LiveTurn, type SendInput, isSheetChat, shownModel } from "./helpers.ts";

/** The queue: every message waits in it, and it drains one turn at a time per chat. */
export abstract class ChatEngineQueue extends ChatEngineRows {
	protected abstract startTurn(row: ChatRow, item: QueueRow): Promise<void>;
	protected abstract finish(turn: LiveTurn, code: number, cancelledByRunner?: boolean): Promise<void>;
	protected abstract startSession(row: ChatRow, owner: { id: string; name: string; email: string }, agent: ResolvedAgent, ws: typeof workspace.$inferSelect, ctr: typeof container.$inferSelect | undefined, size: { cols: number; rows: number }, busy?: boolean): Promise<LiveTurn>;
	protected abstract terminalItem(row: ChatRow, item: QueueRow): boolean;
	protected abstract setBusy(turn: LiveTurn, busy: boolean): void;
	protected abstract typeIntoTerminal(turn: LiveTurn, sender: UserRow, input: SendInput): Promise<ChatQueueItem>;

	/** Queues a message. It starts at once when the agent is free. */
	async send(row: ChatRow, sender: UserRow, input: SendInput, mode: TurnMode = "chat"): Promise<ChatQueueItem> {
		const { db } = this.deps;
		const live = this.live.get(row.id);
		// A session that takes turns gets this one from the queue (`drain`), with its prompt; an older runner's is typed into at once.
		if (live?.terminal && !live.finished && live.stream && mode === "chat" && !this.takesTurns(live)) return this.typeIntoTerminal(live, sender, input);
		const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(chatQueue).where(eq(chatQueue.chatId, row.id));
		if (n >= 20) throw new RequestError(409, "queue_full", "Too many messages are waiting. Let the agent catch up first.");
		const [item] = await db
			.insert(chatQueue)
			.values({ ...(input.id ? { id: input.id } : {}), chatId: row.id, userId: sender.id, text: input.text, mode, contextBlockIds: input.contextBlockIds ?? [], contextBlocks: row.containerId ? [] : (input.contextBlocks ?? []).map((ref) => ({ sheetId: ref.sheetId ?? null, blockId: ref.blockId })), sheetId: row.containerId ? null : row.blockId || isSheetChat(row) || row.scope ? row.sheetId : (input.sheetId ?? null), attachments: input.attachments ?? [], provider: input.provider ?? null, model: input.model ?? null, effort: input.effort ?? null, workspaceAgentId: input.agentId ?? null, accountId: input.accountId ?? null, ruleId: input.ruleId ?? null, fromContainerId: input.fromContainerId ?? null, fromChat: input.fromChat ?? null, place: row.containerId || row.blockId || isSheetChat(row) ? null : (input.place ?? null), location: row.containerId || row.blockId || isSheetChat(row) ? null : (input.location ?? null), draftMonitors: row.blockId || isSheetChat(row) ? null : (input.draftMonitors ?? null), monitorIds: row.blockId ? [] : (input.monitorIds ?? []), statIds: row.containerId || row.blockId ? [] : (input.statIds ?? []), allStats: row.containerId || row.blockId ? false : !!input.allStats, contextDocs: row.containerId || !input.contextDocs?.length ? null : input.contextDocs, contextLinks: input.contextLinks?.length ? input.contextLinks : null, context: input.context?.length ? input.context : null, contextPaths: input.contextPaths?.length ? input.contextPaths : null, prototypePrefs: input.prototypePrefs && Object.keys(input.prototypePrefs).length ? input.prototypePrefs : null, added: row.containerId && (input.added?.blockIds.length || input.added?.repos.length) ? input.added : null })
			.returning();
		// A workspace chat takes the doc its first message was written in, and the document kept apart that keeps it (the caller checked it).
		if (!row.containerId && !row.blockId && !row.scope && !isSheetChat(row) && !row.docId && input.docId) {
			const [store] = input.sheetId ? await db.select({ kind: canvasSheet.kind }).from(canvasSheet).where(eq(canvasSheet.id, input.sheetId)) : [];
			await db
				.update(chat)
				.set({ docId: input.docId, ...(store?.kind === "tab" ? { sheetId: input.sheetId!, scope: "doc" as const } : {}) })
				.where(and(eq(chat.id, row.id), isNull(chat.docId)));
		}
		this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		// Its block shows Working from now, also while the turn still waits for the runner.
		if (row.blockId) for (const hook of this.blockChatChanged) hook(row);
		void this.drain(row.id);
		return { id: item!.id, chatId: row.id, author: { id: sender.id, name: sender.name }, text: item!.text, held: false, steerable: steerableItem(item!), editable: true, createdAt: item!.createdAt.toISOString() };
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
	 * New words for a message that waits: it keeps its place in the queue. People edit their own; `anyone` lets an
	 * owner edit others'. Once a turn took it (the row is gone) or it is being pushed into the running turn, it is too late.
	 */
	async editQueued(row: ChatRow, itemId: string, userId: string, anyone: boolean, text: string): Promise<ChatQueueItem> {
		const { db } = this.deps;
		const taken = () => new RequestError(409, "queue_item_taken", "That message has already gone to the agent, so it can no longer be edited.");
		const [item] = await db.select().from(chatQueue).where(and(eq(chatQueue.id, itemId), eq(chatQueue.chatId, row.id)));
		if (!item) throw taken();
		if (!anyone && item.userId !== userId) throw new RequestError(404, "queue_item_not_found");
		if (item.resumesTurnId) throw new RequestError(409, "cannot_edit", "Yard queued this itself. It can be taken back, not edited.");
		if (this.live.get(row.id)?.steers.has(item.id)) throw taken();
		const [updated] = await db.update(chatQueue).set({ text }).where(and(eq(chatQueue.id, item.id), eq(chatQueue.chatId, row.id))).returning({ id: chatQueue.id });
		if (!updated) throw taken();
		const queue = await this.queue(row.id);
		this.publish(row, "chat.queue", { chatId: row.id, queue });
		return queue.find((entry) => entry.id === item.id)!;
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
	protected async queueResume(row: ChatRow, input: { userId: string; mode: TurnMode; turnId: string; provider?: QueueRow["provider"]; model?: string | null; effort?: string | null; agentId?: string | null; accountId?: string | null; ruleId?: string | null; at: Date; fromContainerId?: string | null }, always = false): Promise<boolean> {
		const count = this.resumes.get(row.id) ?? 0;
		if ((count >= MAX_AUTO_RESUMES && !always) || row.closedAt) return false;
		const { db } = this.deps;
		await db.insert(chatQueue).values({ chatId: row.id, userId: input.userId, text: "", mode: input.mode, resumesTurnId: input.turnId, provider: input.provider ?? null, model: input.model ?? null, effort: input.effort ?? null, workspaceAgentId: input.agentId ?? null, accountId: input.accountId ?? null, ruleId: input.ruleId ?? null, createdAt: input.at, fromContainerId: input.fromContainerId ?? null });
		this.resumes.set(row.id, count + 1);
		this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		return true;
	}

	/**
	 * Queues the turn that carries on work whose agent stopped early. Whatever is queued already runs first instead (a
	 * person's message, a resume): that turn's end looks again. False only for a closed chat.
	 */
	async queueCarryOn(row: ChatRow, input: { userId: string; mode: TurnMode; turnId: string; text: string }): Promise<boolean> {
		if (row.closedAt) return false;
		const { db } = this.deps;
		const [waiting] = await db.select({ id: chatQueue.id }).from(chatQueue).where(eq(chatQueue.chatId, row.id)).limit(1);
		if (waiting) return true;
		await db.insert(chatQueue).values({ chatId: row.id, userId: input.userId, text: input.text, mode: input.mode, resumesTurnId: input.turnId });
		this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		return true;
	}

	/** Has the runner start the waiting turn now, over its limit. Returns false when no turn of this chat was waiting. */
	startNow(chatId: string): boolean {
		const turn = this.live.get(chatId);
		if (!turn?.stream || this.queuedPosition(chatId) === null) return false;
		turn.stream.write({ type: "start" });
		return true;
	}

	/**
	 * Stop, as the chat's Stop button means it: a terminal session that takes turns has its CLI interrupted and goes on
	 * (End ends it); anything else is cancelled.
	 */
	stop(chatId: string): boolean {
		const turn = this.live.get(chatId);
		if (!this.takesTurns(turn)) return this.cancel(chatId);
		if (!turn.terminal.busy) return false;
		turn.stream.write({ type: "interrupt" });
		this.setBusy(turn, false);
		return true;
	}

	/** Stops the running turn (a terminal session ends). Returns false when there was none. */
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

	/**
	 * Pushes a queued message into the running turn: the agent reads it at its next step, and the turn goes on. People
	 * steer their own messages; `anyone` lets an owner steer others'. Answers "queued" when the runner could not take it
	 * now (the turn was ending): the message then stays queued and runs as the next turn, as it would have.
	 */
	async steer(row: ChatRow, itemId: string, userId: string, anyone: boolean): Promise<"steered" | "queued"> {
		const { db } = this.deps;
		const turn = this.live.get(row.id);
		const refused = this.steerRefusal(turn);
		if (refused || !turn) throw new RequestError(409, "cannot_steer", refused ?? undefined);
		const [item] = await db
			.select()
			.from(chatQueue)
			.where(and(eq(chatQueue.id, itemId), eq(chatQueue.chatId, row.id), anyone ? undefined : eq(chatQueue.userId, userId)));
		if (!item) throw new RequestError(404, "queue_item_not_found");
		if (!steerableItem(item)) throw new RequestError(409, "cannot_steer", "This message runs as a turn of its own.");
		if (turn.steers.has(item.id)) throw new RequestError(409, "cannot_steer", "This message is already on its way to the agent.");
		const [sender] = await db.select({ name: user.name }).from(user).where(eq(user.id, item.userId));
		// The turn may have ended, or stopped taking messages, while the rows were read.
		if (this.steerRefusal(turn) || !turn.stream) return "queued";
		const ok = await new Promise<boolean>((resolve) => {
			let waiting = true;
			const timer = setTimeout(() => {
				waiting = false;
				resolve(false);
			}, STEER_TIMEOUT_MS);
			const answer = (delivered: boolean) => {
				clearTimeout(timer);
				if (turn.steers.get(item.id) === answer) turn.steers.delete(item.id);
				// A late yes: the agent has the message all the same, so it leaves the queue rather than run twice.
				if (!waiting) return void (delivered && this.steered(turn, item));
				resolve(delivered);
			};
			turn.steers.set(item.id, answer);
			turn.stream!.write({ type: "user_message", id: item.id, text: steerMessage({ sender: sender?.name ?? "Someone", text: item.text, attachments: item.attachments }) });
		});
		if (!ok) return "queued";
		await this.steered(turn, item);
		return "steered";
	}

	/**
	 * A message went into the running turn: it leaves the queue, the reply so far becomes a message of its own, and the
	 * steered message follows it, so the conversation reads in the order the agent saw it.
	 */
	protected steered(turn: LiveTurn, item: QueueRow): Promise<void> {
		const row = turn.chat;
		turn.steeredIds.push(item.id);
		// Taken from the live turn at once: whatever arrives from now on belongs after the steered message.
		if (turn.partial) turn.blocks.push(turn.partial);
		const text = redact(turn.blocks.join("\n\n")).trim();
		const activity = turn.activity.filter((a) => a.done);
		turn.activity = turn.activity.filter((a) => !a.done);
		turn.blocks = [];
		turn.partial = "";
		turn.text = "";
		this.delta(turn, { chatId: row.id, turnId: turn.turnId, kind: "split" });
		turn.steering = turn.steering.then(async () => {
			await this.deps.db.delete(chatQueue).where(eq(chatQueue.id, item.id));
			this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
			if (text || activity.length) {
				await this.post(row, { role: "agent", text, meta: { activity, continued: true, ...(turn.agent ? { agent: { provider: turn.agent.provider, model: shownModel(turn) } } : {}), mode: turn.mode } });
			}
			await this.post(row, { role: "user", userId: item.userId, text: item.text, meta: { attachments: item.attachments, mode: item.mode, steered: true } });
		}).catch((err) => console.error(JSON.stringify({ tag: "chat_steer_post_failed", chatId: row.id, error: String(err) })));
		return turn.steering;
	}

	/**
	 * A project being set up (`Containers.provision`): its chats' messages wait in the queue until it is, so the first
	 * turn always has the worktrees. Held from creation; `releaseSetup` lets them run.
	 */
	holdForSetup(containerId: string): void {
		this.settingUp.add(containerId);
	}

	/** The project is set up (or its set-up failed): what waited in its chats runs now, in order. */
	async releaseSetup(containerId: string): Promise<void> {
		if (!this.settingUp.delete(containerId)) return;
		const rows = await this.deps.db.selectDistinct({ id: chatQueue.chatId }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).where(eq(chat.containerId, containerId));
		for (const r of rows) void this.drain(r.id);
	}

	/** Turns running or starting in the workspace's chats (the layout move, DM24, waits for them to end). */
	busyIn(workspaceId: string): number {
		let n = 0;
		for (const [chatId, turn] of this.live) if (turn.chat.workspaceId === workspaceId && this.isRunning(chatId)) n++;
		for (const [chatId, ws] of this.startingWs) if (ws === workspaceId && !this.live.has(chatId)) n++;
		return n;
	}

	/** What waited in the workspace's chats runs now, in order (a hold such as the layout move is over). */
	async drainWorkspace(workspaceId: string): Promise<void> {
		const rows = await this.deps.db.selectDistinct({ id: chatQueue.chatId }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).where(eq(chat.workspaceId, workspaceId));
		for (const r of rows) void this.drain(r.id);
	}

	/** Chats whose run is moving to another machine (DM34): their messages wait, and run there once it is over. */
	protected readonly movingChats = new Set<string>();

	/**
	 * Holds a chat for a run move and ends what runs in it (a turn, a terminal session), waiting up to `timeoutMs` for
	 * it to be over. Returns the turn that was stopped (null when the chat was idle); throws when it did not end.
	 */
	async holdForMove(chatId: string, timeoutMs = 60_000): Promise<{ turnId: string | null }> {
		this.movingChats.add(chatId);
		const turnId = this.live.get(chatId)?.turnId ?? null;
		this.cancel(chatId);
		const until = Date.now() + timeoutMs;
		while (this.live.has(chatId) || this.starting.has(chatId)) {
			if (Date.now() > until) throw new Error("the agent did not stop in time");
			await new Promise((r) => setTimeout(r, 200));
		}
		return { turnId };
	}

	/** The move is over (done, cancelled or failed, or a failover moved it): what waited runs, where the chat now runs. */
	releaseMove(chatId: string): void {
		this.movingChats.delete(chatId);
		void this.drain(chatId);
	}

	/** Whether a project's messages wait for its set-up to end. */
	isSettingUp(containerId: string | null): boolean {
		return !!containerId && this.settingUp.has(containerId);
	}

	protected async drain(chatId: string): Promise<void> {
		// A terminal session that takes turns runs the queue's next message once its CLI is done answering.
		const session = this.live.get(chatId);
		if (this.starting.has(chatId) || (session && (!this.takesTurns(session) || session.terminal.busy))) return;
		this.starting.add(chatId);
		this.startingIn.set(chatId, null);
		/** The terminal was asked for after this drain looked: it opens on the next one, unless a turn now runs. */
		let looked = false;
		try {
			const { db, links } = this.deps;
			const row = await this.byId(chatId);
			if (!row) return;
			// The project is still being set up: what was sent waits for its worktrees (`releaseSetup`).
			if (this.isSettingUp(row.containerId)) return;
			// A project made from an old chat has no directory until a message is to run in it: that makes it, and this waits.
			if (row.containerId) {
				const ctr = await this.deps.containers.byId(row.containerId);
				if (ctr?.convertedAt && ctr.unstarted && !ctr.closedAt) {
					const [next] = await db.select({ userId: chatQueue.userId }).from(chatQueue).where(eq(chatQueue.chatId, chatId)).limit(1);
					const [who] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, next?.userId ?? row.userId ?? ctr.createdBy ?? ""));
					if (next && who) await this.deps.containers.begin(ctr, who);
					return;
				}
			}
			this.startingIn.set(chatId, row.containerId);
			this.startingWs.set(chatId, row.workspaceId);
			// Messages wait for an offline runner rather than failing: `resume` runs them when it is back.
			const [ws] = await db.select({ runnerId: workspace.runnerId, status: workspace.status, migrationState: workspace.migrationState }).from(workspace).where(eq(workspace.id, row.workspaceId));
			if (!ws?.runnerId || ws.status !== "ready") return;
			// The run is moving to another machine (DM34): it waits for the move; a moved one waits for the machine it moved to.
			if (this.movingChats.has(chatId)) return;
			if (!links.isOnline(await runLocation(db, chatId, ws.runnerId))) return;
			// The project's folder is moving to the new layout (DM24): messages wait, and run once it is live (`drainWorkspace`).
			if (ws.migrationState !== "live" && ws.migrationState !== "failed") return;
			// The turn is over and the terminal was asked for while it ran: it opens first, and takes the queue from there.
			const after = this.terminalAfter.get(chatId);
			looked = !after;
			if (after && !session) return void (await this.openAfterTurn(row, after));
			const [item] = await db.select().from(chatQueue).where(eq(chatQueue.chatId, chatId)).orderBy(asc(chatQueue.createdAt), asc(chatQueue.id)).limit(1);
			// Waiting for its account's usage to come back: nothing after it runs either, in order.
			if (!item || item.heldBy) return;
			// Not a turn the terminal session can take (a spec or an implementation, Yard's own, another project's): the
			// session ends first, and the message runs headless once it has (`closeTerminal` drains again).
			if (session && !this.terminalItem(row, item)) return void (await this.endTerminal(row));
			await db.delete(chatQueue).where(eq(chatQueue.id, item.id));
			this.publish(row, "chat.queue", { chatId, queue: await this.queue(chatId) });
			await this.startTurn(row, item);
		} catch (err) {
			console.error(JSON.stringify({ tag: "chat_drain_failed", chatId, error: String(err) }));
		} finally {
			this.starting.delete(chatId);
			this.startingIn.delete(chatId);
			this.startingWs.delete(chatId);
			if (looked && this.terminalAfter.has(chatId) && !this.live.has(chatId)) setTimeout(() => void this.drain(chatId), 0);
		}
	}

	/**
	 * Opens the terminal session asked for while the chat's last turn ran, resuming the CLI session that turn wrote. When
	 * it cannot open (the project closed, the account signed out) the chat says why, and the queue goes on headless.
	 */
	protected async openAfterTurn(row: ChatRow, after: { owner: UserRow; agent: ResolvedAgent; size: { cols: number; rows: number } }): Promise<void> {
		const { db } = this.deps;
		try {
			const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
			const [ctr] = row.containerId ? await db.select().from(container).where(eq(container.id, row.containerId)) : [];
			if (row.closedAt) throw new RequestError(409, "chat_closed", "This chat was closed.");
			if (row.containerId && (!ctr || ctr.deletedAt)) throw new RequestError(404, "container_not_found", "This project no longer exists.");
			if (ctr?.deletingAt) throw new RequestError(409, "container_deleting", "This project is being deleted.");
			if (ctr?.closedAt) throw new RequestError(409, "container_closed", "This project is closed. Reopen it to keep working.");
			if (!ws) throw new RequestError(404, "workspace_not_found", "The workspace no longer exists.");
			await this.startSession(row, after.owner, after.agent, ws, ctr, after.size);
		} catch (err) {
			this.terminalAfter.delete(row.id);
			const why = err instanceof RequestError ? err.message : "Something went wrong.";
			if (!(err instanceof RequestError)) console.error(JSON.stringify({ tag: "chat_terminal_after_turn_failed", chatId: row.id, error: String(err) }));
			await this.post(row, { role: "system", text: `The terminal could not open: ${why}`, meta: { via: "terminal" } });
			const fresh = await this.byId(row.id);
			if (fresh) this.publishStatus(fresh, fresh.status);
		}
		// What was sent while the turn ran: typed into the session that opened, or run headless when none did.
		setTimeout(() => void this.drain(row.id), 0);
	}

	/** Says once that a rule fell through to the next agent or account, and why: a line in the chat, not one per turn. */
	protected async noteFallthrough(row: ChatRow, agent: ResolvedAgent): Promise<void> {
		const skipped = (agent.skipped ?? []).filter((s) => s.why === "signed_out" || s.why === "out_of_usage");
		const key = skipped.length ? `${agent.agentId ?? agent.provider}:${agent.accountId ?? ""}:${skipped.map((s) => `${s.name}/${s.why}`).join()}` : null;
		if (this.fellThrough.get(row.id) === (key ?? undefined)) return;
		if (!key) return void this.fellThrough.delete(row.id);
		this.fellThrough.set(row.id, key);
		const to = agent.agentName ?? AGENT_CATALOG.find((a) => a.provider === agent.provider)?.name ?? agent.provider;
		const why = skipped.map((s) => `${s.name} is ${s.why === "signed_out" ? "signed out" : "out of usage"}`).join(", ");
		await this.post(row, { role: "system", text: `${why}. ${to} takes this turn.`, meta: { crewFallthrough: { to, skipped } } });
	}

	/**
	 * How many agent-to-agent messages this chat has run or has waiting since a person last wrote in it. A person's
	 * message starts the count again.
	 */
	async agentTurnsSince(row: ChatRow): Promise<number> {
		const { db } = this.deps;
		const [person] = await db.select({ seq: chatMessage.seq }).from(chatMessage).where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "user"), isNull(chatMessage.fromAgentId), sql`${chatMessage.meta}->'fromChat' IS NULL`)).orderBy(desc(chatMessage.seq)).limit(1);
		const [{ posted } = { posted: 0 }] = await db.select({ posted: sql<number>`count(*)::int` }).from(chatMessage).where(and(eq(chatMessage.chatId, row.id), isNotNull(chatMessage.fromAgentId), person ? gt(chatMessage.seq, person.seq) : undefined));
		const [{ waiting } = { waiting: 0 }] = await db.select({ waiting: sql<number>`count(*)::int` }).from(chatQueue).where(and(eq(chatQueue.chatId, row.id), sql`${chatQueue.fromChat}->>'agentId' IS NOT NULL`));
		return posted + waiting;
	}

	/**
	 * A turn started by another agent's message ended: its reply goes back to that agent, which wakes on it, while the
	 * workspace lets agents message and the exchange is under its limit. Otherwise the chat says why it stopped.
	 */
	protected async replyToSender(turn: LiveTurn, text: string): Promise<void> {
		const from = turn.item?.fromChat;
		const row = turn.chat;
		if (!from?.agentId || from.reply || row.closedAt || !text.trim() || !turn.agent) return;
		const { db } = this.deps;
		const [ws] = await db.select({ allowed: workspace.agentsMayMessage, limit: workspace.agentTurnLimit }).from(workspace).where(eq(workspace.id, row.workspaceId));
		const [sender] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, turn.userId));
		if (!ws?.allowed || !sender) return;
		if ((await this.agentTurnsSince(row)) >= ws.limit) {
			await this.post(row, { role: "system", text: `The agents stopped here: they reached this workspace's limit of ${ws.limit} messages to each other. Write a message to carry on.`, meta: { turnLimit: ws.limit } });
			return;
		}
		await this.send(row, sender, { text, agentId: from.agentId, fromChat: { chatId: row.id, title: from.title, scope: from.scope, ...(turn.agent.agentId ? { agentId: turn.agent.agentId } : {}), agentName: turn.agent.agentName ?? from.agentName, reply: true } }, "chat");
	}

	/** Stops a chat, whatever it was doing, and takes back what waits in it. */
	async halt(row: ChatRow): Promise<void> {
		this.cancel(row.id);
		await this.deps.db.delete(chatQueue).where(eq(chatQueue.chatId, row.id));
		this.publish(row, "chat.queue", { chatId: row.id, queue: [] });
	}

	/** Nobody was left and a person chooses: `agentId` takes the chat's waiting messages. */
	async chooseForHeld(row: ChatRow, agentId: string): Promise<number> {
		const { db } = this.deps;
		const freed = await db.update(chatQueue).set({ heldBy: null, workspaceAgentId: agentId, provider: null, model: null, effort: null, accountId: null }).where(and(eq(chatQueue.chatId, row.id), isNotNull(chatQueue.heldBy))).returning({ id: chatQueue.id });
		if (!freed.length) return 0;
		const notices = await db.select().from(chatMessage).where(and(eq(chatMessage.chatId, row.id), sql`${chatMessage.meta}->'usage'->>'held' = 'true'`));
		for (const m of notices) await this.update(row, m.id, { text: m.text, meta: { ...m.meta, usage: { resetsAt: m.meta?.usage?.resetsAt ?? null, held: false } } });
		await this.setStatus(row, "idle");
		this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		void this.drain(row.id);
		return freed.length;
	}
}
