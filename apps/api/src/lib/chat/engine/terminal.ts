import { DIFF_REVIEW_MARK } from "../../diff-reviewer.ts";
import { newId, RequestError } from "@yard/shared";
import { parseChatActions, parseChatQuestions } from "@yard/shared/chat";
import { type AgentChoice, capabilitiesOf, type ChatAction, type ChatQueueItem, type ChatTerminal } from "@yard/shared/contract";
import type { AgentTerminalParams } from "@yard/shared/protocol";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { chat, type ChatSessionSeen, container, runner, workspace } from "../../../db/schema/index.ts";
import type { ResolvedAgent } from "../../agents.ts";
import { BOX_SESSION_TTL } from "../../box-session.ts";
import type { RunnerStreamHandle } from "../../link-registry.ts";
import { redact } from "@yard/shared/redact";
import { runLocation } from "../../runs/move.ts";
import { ChatEngineBackground } from "./background.ts";
import { type ChatRow, type QueueRow, type UserRow, TERMINAL_ENDED, terminalEnded, loadPolicyOf, usageKey, type LiveTurn, type SendInput, isSheetChat, shownModel, agentKey, cliSessionParams } from "./helpers.ts";

/** Terminal sessions: an agent that runs as its own CLI in a terminal people can attach to. */
export abstract class ChatEngineTerminal extends ChatEngineBackground {
	protected abstract wire(turn: LiveTurn, stream: RunnerStreamHandle): void;
	protected abstract withSpecFiles(row: ChatRow, actions: ChatAction[]): Promise<ChatAction[]>;

	/**
	 * Opens the chat's agent as its own interactive CLI in a terminal session, on its owner's account, resuming the
	 * chat's CLI session: the owner types in it, others may watch, and the chat follows what the CLI records. The
	 * session is the chat's running turn while it lives (status `terminal`). Answers the terminal to attach to; the live
	 * one when there is one. While a headless turn runs (or is about to) nothing is stopped: the session opens once the
	 * turn is over (`terminalAfter`), and the answer is `pending` with no terminal yet.
	 */
	async openTerminal(row: ChatRow, owner: UserRow, choice: AgentChoice, size: { cols: number; rows: number }): Promise<ChatTerminal> {
		const { db, links, agents } = this.deps;
		const live = this.live.get(row.id);
		if (live?.terminal && !live.finished) return { terminalId: live.terminal.recordId };
		const [home] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		// A chat whose run was moved (DM34) opens its terminal on the machine it moved to.
		const ws = home && { ...home, runnerId: home.runnerId ? await runLocation(db, row.id, home.runnerId) : null };
		const [ctr] = row.containerId ? await db.select().from(container).where(eq(container.id, row.containerId)) : [];
		if (this.movingChats.has(row.id)) throw new RequestError(409, "run_moving", "This chat's run is moving to another computer. Try again once it is there.");
		if (!ws?.runnerId || ws.status !== "ready" || !links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline.");
		if (row.containerId && (!ctr || ctr.deletedAt)) throw new RequestError(404, "container_not_found", "This project no longer exists.");
		if (ctr?.deletingAt) throw new RequestError(409, "container_deleting", "This project is being deleted.");
		if (ctr?.closedAt) throw new RequestError(409, "container_closed", "This project is closed. Reopen it to keep working.");
		// The agent the chat carries on: the one its CLI session is of, unless another is asked for.
		const agent = await agents.resolve(owner.id, { provider: choice.provider ?? (row.cliSession?.provider as AgentChoice["provider"]), model: choice.model, effort: choice.effort }, await agents.defaultsFor(ws, ctr));
		if (!capabilitiesOf(agent.provider).terminal) throw new RequestError(409, "agent_unsupported", "Only Claude Code and Codex run in a terminal. Pick one of them for this chat.");
		// The turn carries on to its end, and the terminal takes the conversation from there (`drain`).
		if (this.live.has(row.id) || this.starting.has(row.id)) {
			this.terminalAfter.set(row.id, { owner, agent, size });
			const fresh = await this.byId(row.id);
			if (fresh) this.publishStatus(fresh, fresh.status);
			return { terminalId: null, pending: true };
		}
		this.starting.add(row.id);
		try {
			const turn = await this.startSession(row, owner, agent, ws, ctr, size);
			return { terminalId: turn.terminal!.recordId };
		} finally {
			this.starting.delete(row.id);
		}
	}

	/**
	 * Starts the chat's terminal session on its owner's account (`agent.terminal`), resuming the chat's CLI session: it
	 * is the chat's live turn from now on (status `terminal`), with a terminal people attach to. Answers that turn.
	 */
	protected async startSession(row: ChatRow, owner: { id: string; name: string; email: string }, agent: ResolvedAgent, ws: typeof workspace.$inferSelect, ctr: typeof container.$inferSelect | undefined, size: { cols: number; rows: number }, busy = false): Promise<LiveTurn> {
		const { db, links, agents, githubUsers } = this.deps;
		const runnerId = ws.runnerId!;

		const turn = this.newTurn(row, owner.id, "chat", null);
		const ptyId = `agent-${row.id}`;
		// The session that opens is the one asked for after the turn: it is not opened again.
		this.terminalAfter.delete(row.id);
		// Started for a turn: busy with its prompt from the start, so nothing reads it as waiting in between.
		turn.terminal = { recordId: newId("trm"), ptyId, busy };
		try {
			turn.agent = await agents.beginTurn(turn.turnId, owner.id, agent);
			const github = await this.deps.repos.turnGithub(ws.orgId, ws.id).catch(() => undefined);
			const [limit] = await db.select().from(runner).where(eq(runner.id, runnerId));
			const params: AgentTerminalParams = {
				github,
				workspaceId: ws.id,
				container: ctr?.slug,
				turnId: turn.turnId,
				provider: turn.agent.provider,
				model: turn.agent.model ?? undefined,
				effort: turn.agent.effort ?? undefined,
				...(await agents.turnSecrets(turn.agent, owner.id, ws.orgId, runnerId)),
				author: await githubUsers.author(owner),
				boxSession: this.deps.boxSessions.issue({ userId: owner.id, workspaceId: ws.id, container: ctr?.slug ?? null, kind: "turn", ref: turn.turnId, ttlMs: BOX_SESSION_TTL.turn }),
				// The CLI runs as the owner's own uid in the box: their credentials and session are theirs alone there.
				member: owner.id,
				concurrency: limit?.agentConcurrency ?? undefined,
				loadPolicy: limit ? loadPolicyOf(limit) : undefined,
				mode: "chat",
				keepBackground: await this.keepBackground(row),
				...cliSessionParams(row, turn.agent, (turn.phase = ctr?.progress?.currentPhase ?? null)),
				terminalId: ptyId,
				cols: size.cols,
				rows: size.rows,
			};
			Object.assign(turn, { runnerId, params });
			this.live.set(row.id, turn);
			await this.setStatus(row, "terminal");
			const title = (await this.summary(row)).title ?? "Untitled chat";
			this.deps.terminals.add({ id: turn.terminal.recordId, workspaceId: ws.id, container: ctr?.slug ?? null, runnerId, title: `Agent · ${title}`.slice(0, 120), userId: owner.id, shared: true, agent: { chatId: row.id, ptyId } });
			const stream = await links.openStream(runnerId, "agent.terminal", params, { timeoutMs: 60_000 });
			turn.stream = stream;
			this.wire(turn, stream);
			return turn;
		} catch (err) {
			if (this.live.get(row.id) === turn) this.live.delete(row.id);
			this.dropTerminalRecord(turn);
			agents.endTurn(turn.turnId);
			await this.setStatus(row, "idle").catch(() => {});
			throw err;
		}
	}

	/**
	 * A queued message a terminal session can take: the chat owner's own message in a chat of theirs (not a block's or
	 * an investigation's), and not a spec or an implementation, Yard's own carrying on, or another project's or chat's.
	 */
	protected terminalItem(row: ChatRow, item: QueueRow): boolean {
		return item.mode === "chat" && !!row.userId && item.userId === row.userId && !item.resumesTurnId && !item.fromContainerId && !item.fromChat && !row.blockId && !isSheetChat(row) && !item.text.startsWith(DIFF_REVIEW_MARK);
	}

	/** The message starts the chat's terminal session and runs in it: one it can take, on an agent `CHAT_TERMINAL_AGENTS` names. */
	protected startsTerminal(row: ChatRow, item: QueueRow, agent: ResolvedAgent): boolean {
		return this.terminalItem(row, item) && !!agent.accountId && capabilitiesOf(agent.provider).terminal && this.deps.env.CHAT_TERMINAL_AGENTS.includes(agent.provider);
	}

	/** A turn's prompt, typed into the chat's terminal session: its CLI is busy with it until `turn_end`. */
	protected typePrompt(session: LiveTurn, prompt: string): void {
		session.stream?.write({ type: "user_message", text: prompt });
		if (session.terminal?.busy) return;
		this.setBusy(session, true);
	}

	/** The terminal session's CLI started or finished answering. Once it is done, the next queued message goes in. */
	protected setBusy(turn: LiveTurn, busy: boolean): void {
		if (!turn.terminal || turn.finished || !!turn.terminal.busy === busy) return;
		turn.terminal.busy = busy;
		this.delta(turn, { chatId: turn.chat.id, turnId: turn.turnId, kind: "terminal", busy });
		if (!busy) setTimeout(() => void this.drain(turn.chat.id), 0);
	}

	/** Ends the chat's terminal session: the CLI is hung up on. A session the API lost track of (the runner never came back) just ends here. */
	async endTerminal(row: ChatRow): Promise<boolean> {
		// Asked for after the running turn and not open yet: it no longer opens, and the turn goes on.
		if (this.terminalAfter.delete(row.id)) {
			const fresh = await this.byId(row.id);
			if (fresh) this.publishStatus(fresh, fresh.status);
			return true;
		}
		const turn = this.live.get(row.id);
		if (turn?.terminal && !turn.finished) {
			turn.cancelled = true;
			turn.stream?.write({ type: "close" });
			// A runner that never answers must not leave the chat stuck.
			setTimeout(() => void this.finish(turn, 130), 10_000).unref?.();
			return true;
		}
		const fresh = await this.byId(row.id);
		if (fresh?.status !== "terminal") return false;
		await this.post(fresh, { role: "system", text: TERMINAL_ENDED, meta: { via: "terminal" } });
		await this.setStatus(fresh, "idle");
		return true;
	}

	/** A chat message while the agent runs in a terminal: posted at once, and typed into the CLI rather than queued. */
	protected async typeIntoTerminal(turn: LiveTurn, sender: UserRow, input: SendInput): Promise<ChatQueueItem> {
		const row = turn.chat;
		const attached = input.attachments?.length ? `\n\nAttached: ${input.attachments.join(", ")}` : "";
		// Whatever the agent was saying is its own message; this one comes after it, as the CLI sees it.
		turn.events = (turn.events ?? Promise.resolve()).then(async () => {
			await this.postTerminalReply(turn);
			await this.post(row, { role: "user", userId: sender.id, text: input.text, meta: { mode: turn.mode, attachments: input.attachments ?? [] } });
		});
		await turn.events;
		turn.stream?.write({ type: "user_message", text: `${input.text}${attached}` });
		return { id: input.id ?? newId("que"), chatId: row.id, author: { id: sender.id, name: sender.name }, text: input.text, held: false, steerable: false, editable: false, createdAt: new Date().toISOString() };
	}

	/** What the agent answered in the terminal since the last prompt, posted as its message; the live reply starts again. */
	protected async postTerminalReply(turn: LiveTurn): Promise<void> {
		if (turn.partial) turn.blocks.push(turn.partial);
		const text = redact(turn.blocks.join("\n\n")).trim();
		const activity = turn.activity;
		const subagents = turn.subagents;
		turn.blocks = [];
		turn.partial = "";
		turn.text = "";
		turn.activity = [];
		turn.toolText = 0;
		// A subagent still at work in the background stays with the live reply until it ends.
		turn.subagents = subagents.filter((s) => s.status === "running" && s.background);
		const usage = { ...turn.usage };
		turn.usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: null };
		if (!text && !activity.length && !subagents.length) return;
		this.delta(turn, { chatId: turn.chat.id, turnId: turn.turnId, kind: "split" });
		const questions = parseChatQuestions(text);
		const actions = await this.withSpecFiles(turn.chat, parseChatActions(text));
		const done = subagents.filter((s) => !turn.subagents.includes(s));
		await this.post(turn.chat, {
			workspaceAgentId: turn.agent?.agentId,
			ruleId: turn.agent?.ruleId,
			effort: turn.agent?.effort,
			role: "agent",
			text,
			meta: {
				activity,
				...(done.length ? { subagents: done } : {}),
				questions,
				...(actions.length ? { actions } : {}),
				...(turn.agent ? { agent: { provider: turn.agent.provider, model: shownModel(turn) }, turnUsage: usage, limitsKey: usageKey(turn.userId, turn.agent) } : {}),
				mode: turn.mode,
				turnId: turn.turnId,
			},
		});
		await this.noteSeen(turn).catch(() => {});
		if (turn.agent && (usage.inputTokens || usage.outputTokens)) {
			const total = turn.usage;
			turn.usage = usage;
			await this.recordUsage(turn, "ok").catch((err) => console.error(JSON.stringify({ tag: "usage_record_failed", chatId: turn.chat.id, error: String(err) })));
			turn.usage = total;
		}
	}

	/**
	 * The CLI of a terminal session exited (or the session was ended, or lost): what it said last is posted, and the chat
	 * is free again. It runs after the session's events so far, in their chain; called from within it (`done`), it is
	 * queued there rather than waited for.
	 */
	protected finishTerminal(turn: LiveTurn, code: number): Promise<void> {
		if (turn.finished) return Promise.resolve();
		turn.finished = true;
		if (turn.reconnect) clearTimeout(turn.reconnect);
		turn.reconnect = null;
		turn.stream?.close();
		turn.events = (turn.events ?? Promise.resolve()).then(() => this.closeTerminal(turn, code));
		return Promise.resolve();
	}

	protected async closeTerminal(turn: LiveTurn, code: number): Promise<void> {
		const row = turn.chat;
		try {
			await this.postTerminalReply(turn);
			const why = !turn.cancelled && code !== 0 && code !== 130 && turn.error ? ` (${turn.error.message})` : "";
			await this.post(row, { role: "system", text: terminalEnded(why), meta: { mode: turn.mode, via: "terminal" } });
			if (turn.agent?.accountId) await this.deps.agents.touch(turn.agent.accountId);
			const background = await this.afterTurn(turn, true);
			this.live.delete(row.id);
			await this.setStatus(row, background.length ? "background" : "idle");
		} catch (err) {
			console.error(JSON.stringify({ tag: "terminal_finish_failed", chatId: row.id, error: String(err) }));
			this.live.delete(row.id);
		}
		this.dropTerminalRecord(turn);
		this.deps.agents.endTurn(turn.turnId);
		// Whatever waits in the queue (a project's message, Yard's own) runs now.
		setTimeout(() => void this.drain(row.id), 0);
	}

	/** The terminal people attach to goes, and every socket on it closes. */
	protected dropTerminalRecord(turn: LiveTurn): void {
		const record = turn.terminal ? this.deps.terminals.get(turn.terminal.recordId) : undefined;
		if (!record) return;
		this.deps.terminals.remove(record.id);
		for (const fn of this.deps.terminalClosed) fn(record);
	}

	/**
	 * Terminal sessions that were live when the API stopped: the runner keeps them through a dropped link, so each is
	 * followed again once its workspace's runner is connected. One the runner no longer has ends as an exit does.
	 */
	protected async reattachTerminals(workspaceIds: string[]): Promise<void> {
		const { db, links, agents } = this.deps;
		const rows = await db.select().from(chat).where(and(eq(chat.status, "terminal"), inArray(chat.workspaceId, workspaceIds), isNull(chat.closedAt)));
		for (const row of rows) {
			if (this.live.has(row.id) || !row.userId) continue;
			const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
			const [ctr] = row.containerId ? await db.select().from(container).where(eq(container.id, row.containerId)) : [];
			if (!ws?.runnerId || !row.turnId) {
				await this.endTerminal(row);
				continue;
			}
			const turn = this.newTurn(row, row.userId, "chat", null);
			turn.turnId = row.turnId;
			turn.terminal = { recordId: newId("trm"), ptyId: `agent-${row.id}` };
			turn.started = true;
			turn.agent = await agents.resolve(row.userId, { provider: row.cliSession?.provider as AgentChoice["provider"] }, await agents.defaultsFor(ws, ctr)).catch(() => null);
			const params: AgentTerminalParams = { workspaceId: ws.id, container: ctr?.slug, turnId: row.turnId, provider: (turn.agent?.provider ?? "claude") as AgentTerminalParams["provider"], chatId: row.id, terminalId: turn.terminal.ptyId, cols: 120, rows: 32 };
			Object.assign(turn, { runnerId: ws.runnerId, params });
			this.live.set(row.id, turn);
			this.deps.terminals.add({ id: turn.terminal.recordId, workspaceId: ws.id, container: ctr?.slug ?? null, runnerId: ws.runnerId, title: `Agent · ${(await this.summary(row)).title ?? "Untitled chat"}`.slice(0, 120), userId: row.userId, shared: true, agent: { chatId: row.id, ptyId: turn.terminal.ptyId } });
			try {
				const stream = await links.openStream(ws.runnerId, "agent.terminal", { ...params, reattach: true }, { timeoutMs: 60_000 });
				turn.stream = stream;
				this.wire(turn, stream);
				this.publish(row, "chat.status", { chatId: row.id, containerId: row.containerId, status: "terminal" });
			} catch (err) {
				console.warn(JSON.stringify({ tag: "chat_terminal_reattach_failed", chatId: row.id, error: String(err) }));
				await this.finishTerminal(turn, 1);
			}
		}
	}

	/** Notes how far this turn's agent has read the chat: up to and including what it just wrote. */
	protected async noteSeen(turn: LiveTurn): Promise<void> {
		const agent = turn.agent;
		if (!agent) return;
		const fresh = await this.byId(turn.chat.id);
		if (!fresh) return;
		const key = agentKey(agent);
		const entry: ChatSessionSeen = { provider: agent.provider, accountId: agent.accountId ?? null, agentId: agent.agentId ?? null, sessionId: fresh.cliSessions?.[key]?.sessionId ?? (fresh.cliSession?.provider === agent.provider && fresh.cliSession?.accountId === (agent.accountId ?? null) ? fresh.cliSession.sessionId : null), seq: fresh.nextSeq - 1, phase: fresh.cliSessions?.[key]?.phase ?? null };
		const next = { ...fresh.cliSessions, [key]: entry };
		turn.chat.cliSessions = next;
		await this.deps.db.update(chat).set({ cliSessions: next }).where(eq(chat.id, turn.chat.id));
	}
}
