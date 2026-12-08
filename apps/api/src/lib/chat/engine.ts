import { boxExitedText, effectiveLimits, RequestError, smallBox } from "@yard/shared";
import { type ChatMemoryNotice, type ChatResourcesNotice, type ChatQueueItem, waitsOn } from "@yard/shared/contract";
import type { AgentTurnParams } from "@yard/shared/protocol";
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import { boxOomKill, chat, chatMessage, chatQueue, container, type TurnMode, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { containerLimitsOf, limitsOf } from "../workspaces.ts";
import { BlockChats } from "./block-chats.ts";
import { Investigations } from "./investigations.ts";
import { ChatEngineTurns } from "./engine/turns.ts";
import { type ChatRow, type MessageRow, type QueueRow, type UserRow, MAX_AUTO_RESUMES, MEMORY_MERGE_MS, memoryText, USAGE_SWEEP_MS, withoutStaleShells, RESUME_LINES } from "./engine/helpers.ts";

export { type ChatRow, loadPolicyOf, CARRY_ON_MARK, type TurnEnd, type SendInput, isSheetChat, chatScopeOf, cliSessionParams, agentKey } from "./engine/helpers.ts";

/**
 * Chats with agents. Every message is queued; the queue drains one turn at a
 * time per chat. A turn is one run of an agent CLI on the workspace's runner:
 * the API builds the prompt, relays what comes back to everyone watching, and
 * stores the result. Nothing of the agent runs here.
 *
 * The engine is one class built in layers, each in `engine/`: its state (`base`), chat rows (`rows`), the queue
 * (`queue`), AI usage (`usage`), background work (`background`), terminal sessions (`terminal`), a turn's events
 * (`events`) and starting a turn (`turns`). This last layer recovers turns after a restart and follows the boxes.
 */
export class ChatEngine extends ChatEngineTurns {
	/** What blocks show of their own chats. */
	readonly blocks: BlockChats;
	/** Investigations: tabs whose own chat answers a question (their state follows the chat's turns). */
	override readonly investigations: Investigations;

	constructor(deps: AppDeps) {
		super(deps);
		this.blocks = new BlockChats(deps, this);
		this.investigations = new Investigations(deps, this);
	}

	/**
	 * After a restart nothing is running, whatever the rows say. Chats from
	 * before chats had owners get one: a project's chat is its creator's, the
	 * workspace chat the workspace creator's. What is still queued runs once
	 * the workspace's runner is back (see `resume`).
	 */
	async recover(): Promise<void> {
		const { db } = this.deps;
		// Turns the restart cut off are carried on once their runner is connected. A turn kept open only for its CLI's
		// background shells was cut off too.
		const cut = await db.select().from(chat).where(and(sql`(${chat.status} = 'running' OR (${chat.status} = 'background' AND ${chat.turnId} IS NOT NULL))`, isNull(chat.closedAt)));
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
			if (queued) await this.post(row, { role: "system", text: "Yard restarted while the agent was working. It carries on once the computer is connected." });
		}
		await db.update(chat).set({ status: "idle", turnId: null }).where(eq(chat.status, "running"));
		// The CLI's shells went with their turns, whatever the chat's status (a turn cut off while running left its own,
		// and rows stuck from before are cleared too); what earlier turns left in the box is still followed (see `resume`).
		const shelled = await db
			.select()
			.from(chat)
			.where(and(isNull(chat.closedAt), sql`EXISTS (SELECT 1 FROM jsonb_array_elements(${chat.background}) AS e WHERE e->>'id' LIKE '%:task:%')`));
		for (const row of shelled) {
			const background = withoutStaleShells(row.background, null);
			// A chat that waits on someone (a question, an error) keeps saying so.
			const settled = row.status === "idle" || row.status === "background";
			const status = settled ? (background.some(waitsOn) ? "background" : "idle") : row.status;
			await db.update(chat).set({ background, status, ...(settled ? { turnId: null } : {}) }).where(eq(chat.id, row.id));
		}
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
		// Terminal sessions from before an API restart are followed again.
		await this.reattachTerminals(workspaceIds).catch((err) => console.error(JSON.stringify({ tag: "chat_terminal_reattach_failed", error: String(err) })));
		for (const [turnId, turn] of this.orphans) {
			if (!workspaceIds.includes(turn.chat.workspaceId) || !turn.runnerId || !turn.params) continue;
			this.orphans.delete(turnId);
			void this.deps.links
				.openStream(turn.runnerId, "agent.turn", { ...(turn.params as AgentTurnParams), reattach: true })
				.then((stream) => {
					stream.write({ type: "cancel" });
					stream.close();
				})
				.catch(() => {});
		}
		await this.autoResume(workspaceIds).catch((err) => console.error(JSON.stringify({ tag: "chat_auto_resume_failed", error: String(err) })));
		const rows = await this.deps.db.selectDistinct({ id: chatQueue.chatId }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).where(inArray(chat.workspaceId, workspaceIds));
		for (const r of rows) void this.drain(r.id);
		void this.watchBackground(workspaceIds).catch((err) => console.error(JSON.stringify({ tag: "background_watch_failed", error: String(err) })));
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
			.where(and(inArray(chat.workspaceId, workspaceIds), this.forcedResume.size ? or(eq(workspace.autoResume, true), inArray(chat.id, [...this.forcedResume.keys()])) : eq(workspace.autoResume, true), eq(chat.status, "error"), isNull(chat.closedAt), isNotNull(chat.userId)));
		for (const { chat: row } of rows) {
			if (this.isRunning(row.id)) continue;
			const cut = await this.interruptedTurn(row);
			if (!cut) continue;
			if (!(await this.queueResume(row, cut, true))) continue;
			this.forcedResume.delete(row.id);
			await this.setStatus(row, "idle");
			// Spent: a continuation that is cut off again is not carried on before the runner's next return.
			this.resumes.set(row.id, MAX_AUTO_RESUMES);
		}
	}

	/** Wires the chats to what runners report. Called once at boot. */
	install(): void {
		this.blocks.install();
		this.investigations.install();

		this.deps.links.on("box.status", (runnerId, p) => this.onBoxStatus(runnerId, p).catch((err) => console.error(JSON.stringify({ tag: "chat_box_status_failed", error: String(err) }))));
		this.deps.links.on("box.oom", (runnerId, p) => this.onBoxOom(runnerId, p).catch((err) => console.error(JSON.stringify({ tag: "chat_box_oom_failed", error: String(err) }))));
		this.deps.links.on("box.exited", (runnerId, p) => this.onBoxExited(runnerId, p).catch((err) => console.error(JSON.stringify({ tag: "chat_box_exited_failed", error: String(err) }))));
		this.deps.links.on("agent.background", (runnerId, p) => this.onRunnerBackground(runnerId, p).catch((err) => console.error(JSON.stringify({ tag: "chat_background_failed", error: String(err) }))));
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

	/** The chats that run in a box: a project's, or for the workspace's own box its doc and canvas chats. */
	private boxChatsWhere(workspaceId: string, containerId: string | null) {
		if (containerId) return this.scopeWhere(workspaceId, containerId);
		return and(eq(chat.kind, "main"), eq(chat.workspaceId, workspaceId), isNull(chat.containerId), isNull(chat.blockId), or(isNull(chat.sheetId), eq(chat.scope, "doc"), eq(chat.scope, "canvas")));
	}

	/** A box the runner paused under load, or started again: its chats say so. A box a person stopped says nothing. */
	private async onBoxStatus(runnerId: string, p: { workspaceId: string; container: string | null; running: boolean; paused?: boolean; restarted?: boolean }): Promise<void> {
		if (p.running && p.container) await this.noteSmallBox(runnerId, p.workspaceId, p.container);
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
		const rows = await db.select().from(chat).where(and(this.boxChatsWhere(p.workspaceId, containerId), isNull(chat.closedAt), gt(chat.nextSeq, 1))).orderBy(desc(chat.createdAt)).limit(5);
		const text = state === "paused" ? "The workspace was paused because the computer was overloaded. It will restart automatically." : "Workspace restarted.";
		for (const row of rows) await this.post(row, { role: "system", text, meta: { load: { state } } });
	}

	/**
	 * A project's box started with less than heavy checks need (`smallBox`): one line in the project's chat, with the
	 * Resources button for owners. Said once per project and limit setting (`resourcesWarned`).
	 */
	private async noteSmallBox(runnerId: string, workspaceId: string, slug: string): Promise<void> {
		const { db, links } = this.deps;
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, workspaceId));
		if (!ws || ws.runnerId !== runnerId) return;
		const [ctr] = await db.select().from(container).where(and(eq(container.workspaceId, workspaceId), eq(container.slug, slug), isNull(container.deletedAt)));
		if (!ctr || ctr.closedAt) return;
		const limits = effectiveLimits(limitsOf(ws), containerLimitsOf(ctr));
		const host = links.capabilities(runnerId);
		const key = `${limits.cpus ?? ""}/${limits.memoryMb ?? ""}/${limits.shmMb}`;
		if (ctr.resourcesWarned === key) return;
		// Claimed first: two starts at once say it once.
		const [claimed] = await db
			.update(container)
			.set({ resourcesWarned: key })
			.where(and(eq(container.id, ctr.id), or(isNull(container.resourcesWarned), ne(container.resourcesWarned, key))))
			.returning({ id: container.id });
		if (!claimed) return;
		const size = smallBox(limits, host && host.driver === "docker" ? host : null);
		if (!size) return;
		const row = await this.primary(workspaceId, ctr.id, ctr.createdBy);
		if (row.closedAt) return;
		const notice: ChatResourcesNotice = { cpus: limits.cpus ?? (host?.cpus ?? null), memoryMb: limits.memoryMb ?? (host ? Math.floor(host.memBytes / 1024 ** 2) : null), shmMb: limits.shmMb };
		await this.post(row, { role: "system", text: `This project's box has ${size}. Type checks and browser tests in large repositories may run out of memory or time out.`, meta: { resources: notice } });
	}

	/** The memory line last posted in each chat, while more kills may still merge into it. */
	private readonly memoryLines = new Map<string, { id: string; at: number; notice: ChatMemoryNotice }>();
	private memoryChain: Promise<void> = Promise.resolve();

	/**
	 * The kernel ended a process in a box for memory: kept (Settings → Resources counts them), and said in the chat of
	 * the turn running in that box, or else in the box's recent chats. Workspace and project come from the database row.
	 */
	private async onBoxOom(runnerId: string, p: { workspaceId: string; container: string | null; at: string; command: string | null; limitBytes: number | null; peakBytes: number | null; turnId: string | null }): Promise<void> {
		const { db } = this.deps;
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, p.workspaceId));
		if (!ws || ws.runnerId !== runnerId) return;
		let containerId: string | null = null;
		if (p.container) {
			const [ctr] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, p.workspaceId), eq(container.slug, p.container)));
			if (!ctr) return;
			containerId = ctr.id;
		}
		const at = Number.isNaN(Date.parse(p.at)) ? new Date() : new Date(Math.min(Date.parse(p.at), Date.now()));
		const command = p.command?.trim().slice(0, 300) || null;
		await db.insert(boxOomKill).values({ workspaceId: p.workspaceId, containerId, command, limitBytes: p.limitBytes, peakBytes: p.peakBytes, at });
		// The running turn's chat, when it is in this box; otherwise the chats someone wrote in, newest first.
		const live = p.turnId ? [...this.live.values()].find((t) => t.turnId === p.turnId && t.chat.workspaceId === p.workspaceId && (t.chat.containerId ?? null) === containerId) : undefined;
		// Should the turn be cut off now, its chat says the box ran out of memory rather than that the runner went away.
		if (live) live.boxOom = true;
		const rows = live ? [live.chat] : await db.select().from(chat).where(and(this.boxChatsWhere(p.workspaceId, containerId), isNull(chat.closedAt), gt(chat.nextSeq, 1))).orderBy(desc(chat.createdAt)).limit(5);
		const notice: ChatMemoryNotice = { command, limitBytes: p.limitBytes, peakBytes: p.peakBytes };
		for (const row of rows) await this.noteMemory(row, notice);
	}

	/**
	 * A box's container ended without the runner stopping it: one line in the chat of the turn running there (and that
	 * turn, should it be cut off now, says the box stopped). Nobody else's chat hears of it. Workspace and project come
	 * from the database row.
	 */
	private async onBoxExited(runnerId: string, p: { workspaceId: string; container: string | null; at: string; exitCode: number | null; oomKilled: boolean | null; turnId: string | null }): Promise<void> {
		const { db } = this.deps;
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, p.workspaceId));
		if (!ws || ws.runnerId !== runnerId) return;
		let containerId: string | null = null;
		if (p.container) {
			const [ctr] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, p.workspaceId), eq(container.slug, p.container)));
			if (!ctr) return;
			containerId = ctr.id;
		}
		console.warn(JSON.stringify({ tag: "box_exited", runnerId, workspaceId: p.workspaceId, containerId, exitCode: p.exitCode, oomKilled: p.oomKilled }));
		const live = p.turnId ? [...this.live.values()].find((t) => t.turnId === p.turnId && t.chat.workspaceId === p.workspaceId && (t.chat.containerId ?? null) === containerId) : undefined;
		if (!live || live.boxExited) return;
		live.boxExited = true;
		await this.post(live.chat, { role: "system", text: boxExitedText(p), meta: { mode: live.mode } });
	}

	/** Posts a memory line, or rewrites the chat's last one when it is a few seconds old (like `noteLoad`). One at a time. */
	private noteMemory(row: ChatRow, notice: ChatMemoryNotice): Promise<void> {
		const next = this.memoryChain.then(async () => {
			const last = this.memoryLines.get(row.id);
			const now = Date.now();
			if (last && now - last.at < MEMORY_MERGE_MS) {
				const merged: ChatMemoryNotice = { ...notice, command: notice.command ?? last.notice.command, count: (last.notice.count ?? 1) + 1 };
				if (await this.update(row, last.id, { text: memoryText(merged), meta: { memory: merged } })) {
					this.memoryLines.set(row.id, { id: last.id, at: now, notice: merged });
					return;
				}
			}
			const message = await this.post(row, { role: "system", text: memoryText(notice), meta: { memory: notice } });
			this.memoryLines.set(row.id, { id: message.id, at: now, notice });
			for (const [chatId, line] of this.memoryLines) if (now - line.at >= MEMORY_MERGE_MS) this.memoryLines.delete(chatId);
		});
		this.memoryChain = next.catch(() => {});
		return next;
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
		const userId = (await this.turnSender(row, last.seq)) ?? row.userId;
		return { userId, mode: last.meta.mode ?? "chat", turnId: last.meta.turnId ?? last.id, provider: last.meta.agent?.provider, model: last.meta.agent?.model ?? null, at: last.createdAt };
	}

	/**
	 * Carries on the chat's last turn after it was cut off by its runner going away: the agent is told to pick up where
	 * it left off, not sent the message again. Queued like any message, so it waits for an offline runner.
	 */
	async resumeInterrupted(row: ChatRow, callerId?: string): Promise<ChatQueueItem[]> {
		if (row.closedAt) throw new RequestError(409, "chat_closed", "This chat was closed. Write in another one.");
		if (this.isRunning(row.id)) throw new RequestError(409, "agent_busy", "The agent is already working.");
		const cut = await this.interruptedTurn(row);
		if (!cut) throw new RequestError(409, "nothing_to_resume", "The agent's last turn was not cut off.");
		// The continuation runs on the account the cut-off turn ran on: whoever sent its message resumes it.
		if (callerId && cut.userId !== callerId) throw new RequestError(409, "not_your_message", "Only the person who sent this message can resume it: it runs on their agent account.");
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
			turn.error ??= { message: "The computer went offline while the agent was working.", auth: false };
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

	/** A continuation of a cut-off turn waits in one of the project's open chats: its work carries on by itself. */
	async resumingIn(containerId: string): Promise<boolean> {
		const [item] = await this.deps.db
			.select({ id: chatQueue.id })
			.from(chatQueue)
			.innerJoin(chat, eq(chat.id, chatQueue.chatId))
			.where(and(eq(chat.containerId, containerId), isNull(chat.closedAt), isNotNull(chatQueue.resumesTurnId)))
			.limit(1);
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
		// Sent again on the account of whoever sent it: theirs to retry.
		if ((await this.turnSender(row, failed.seq)) !== sender.id) throw new RequestError(409, "not_your_message", "Only the person who sent this message can retry it: it runs on their agent account.");
		const isResume = (m: MessageRow | undefined) => !!m && m.role === "system" && (!!m.meta?.resume || RESUME_LINES.includes(m.text));
		// The line just before the failed reply: a "carries on" line says the failed turn was a continuation.
		const [before] = await db
			.select()
			.from(chatMessage)
			.where(and(eq(chatMessage.chatId, row.id), lt(chatMessage.seq, failed.seq), sql`(${chatMessage.role} = 'user' OR (${chatMessage.role} = 'system' AND ${chatMessage.meta}->>'mode' IS NOT NULL))`, sql`${chatMessage.meta}->'load' IS NULL`, sql`${chatMessage.meta}->'usage' IS NULL`))
			.orderBy(desc(chatMessage.seq))
			.limit(1);
		// The message the turn answered: the person's own, or the line that started work on the spec. Lines Yard posted when
		// it carried a turn on are looked past: they were never asked for.
		const [asked] = await db
			.select()
			.from(chatMessage)
			.where(
				and(
					eq(chatMessage.chatId, row.id),
					lt(chatMessage.seq, failed.seq),
					sql`(${chatMessage.role} = 'user' OR (${chatMessage.role} = 'system' AND ${chatMessage.meta}->>'mode' IS NOT NULL))`,
					sql`${chatMessage.meta}->'load' IS NULL`,
					sql`${chatMessage.meta}->'usage' IS NULL`,
					sql`${chatMessage.meta}->'resume' IS NULL`,
					notInArray(chatMessage.text, RESUME_LINES),
				),
			)
			.orderBy(desc(chatMessage.seq))
			.limit(1);
		const mode = (failed.meta?.mode ?? asked?.meta?.mode ?? "chat") as TurnMode;
		if (isResume(before)) {
			// A continuation failed. Nothing asked since the last reply that went through: it is carried on once more, rather
			// than sending a message the agent already answered.
			const [ok] = await db
				.select({ seq: chatMessage.seq })
				.from(chatMessage)
				.where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "agent"), lt(chatMessage.seq, failed.seq), sql`${chatMessage.meta}->'error' IS NULL`, sql`${chatMessage.meta}->'cancelled' IS NULL`, sql`${chatMessage.meta}->'resume' IS NULL`))
				.orderBy(desc(chatMessage.seq))
				.limit(1);
			if (!asked || (ok && asked.seq < ok.seq)) {
				await this.setStatus(row, "idle");
				await this.queueResume(row, { userId: sender.id, mode, turnId: failed.meta?.turnId ?? failed.id, provider: failed.meta?.agent?.provider, model: failed.meta?.agent?.model ?? null, at: failed.createdAt }, true);
				const [queued] = await this.queue(row.id);
				void this.drain(row.id);
				if (!queued) throw new RequestError(409, "nothing_to_retry", "There is no turn to retry.");
				return queued;
			}
		}
		const text = asked?.role === "user" ? asked.text : "";
		if (!text && mode === "chat") throw new RequestError(409, "nothing_to_retry", "There is no message to send again.");
		const monitorIds = asked?.role === "user" ? (asked.meta?.monitorIds ?? []) : [];
		const refs = (asked?.role === "user" ? (asked.meta?.context ?? []) : []).filter((c) => !monitorIds.includes(c.id) && c.type !== "canvas");
		// A block of another tab is named with its tab again.
		const contextBlockIds = refs.filter((c) => c.sheetId === undefined).map((c) => c.id);
		const contextBlocks = refs.flatMap((c) => (c.sheetId !== undefined ? [{ sheetId: c.sheetId, blockId: c.id }] : []));
		const choice = failed.meta?.agent ? { provider: failed.meta.agent.provider, ...(failed.meta.agent.model ? { model: failed.meta.agent.model } : {}) } : {};
		// The chat is no longer one that failed: it waits for its turn (set first: the turn may start at once).
		await this.setStatus(row, "idle");
		return this.send(row, sender, { text, contextBlockIds, contextBlocks, monitorIds, ...(asked?.role === "user" && asked.meta?.statIds?.length ? { statIds: asked.meta.statIds } : {}), ...(asked?.role === "user" && asked.meta?.allStats ? { allStats: true } : {}), ...(asked?.role === "user" && asked.meta?.reviewChanges?.length ? { reviewChanges: asked.meta.reviewChanges } : {}), ...(asked?.role === "user" && asked.meta?.contextDocs?.length ? { contextDocs: asked.meta.contextDocs } : {}), ...(asked?.role === "user" && asked.meta?.contextCanvases?.length ? { contextCanvases: asked.meta.contextCanvases } : {}), ...(asked?.role === "user" && asked.meta?.contextLinks?.length ? { contextLinks: asked.meta.contextLinks } : {}), ...(asked?.role === "user" && asked.meta?.given?.length ? { context: asked.meta.given } : {}), ...(asked?.role === "user" && asked.meta?.givenPaths?.length ? { contextPaths: asked.meta.givenPaths } : {}), ...(asked?.role === "user" && asked.meta?.prototypePrefs ? { prototypePrefs: asked.meta.prototypePrefs } : {}), draftMonitors: asked?.role === "user" ? asked.meta?.draftMonitors : undefined, attachments: asked?.role === "user" ? (asked.meta?.attachments ?? []) : [], ...choice }, mode);
	}

	/** Chats on these workspaces whose last turn failed, for "Retry all failed". */
	async failedChats(workspaceIds: string[]): Promise<ChatRow[]> {
		if (!workspaceIds.length) return [];
		return this.deps.db.select().from(chat).where(and(inArray(chat.workspaceId, workspaceIds), eq(chat.status, "error"), isNull(chat.closedAt), isNotNull(chat.userId)));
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
		const row = await this.byId(chatId);
		if (row) await this.stopAllBackground(row, "Yard").catch((err) => console.error(JSON.stringify({ tag: "background_stop_failed", chatId, error: String(err) })));
	}
}
