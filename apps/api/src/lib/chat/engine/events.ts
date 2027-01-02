import { blockTitle, docIds, readBlocks, resolveSpecFiles } from "@yard/shared/canvas";
import { parseChatActions, parseChatFindings, parseChatQuestions, parseChatSteps } from "@yard/shared/chat";
import { capabilitiesOf, type AgentEvent, type ChatAction, type ChatLoadNotice, type ChatFiledAction, waitsOn } from "@yard/shared/contract";
import type { AgentTerminalParams, AgentTurnParams } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { chat, type ChatCliSession, workspace } from "../../../db/schema/index.ts";
import type { RunnerStreamHandle } from "../../link-registry.ts";
import { redact } from "@yard/shared/redact";
import { ChatEngineTerminal } from "./terminal.ts";
import { type ChatRow, MAX_ACTIVITY, MAX_TOOL_TEXT, MAX_SUBAGENTS, TURN_RECONNECT_MS, YARD_PROMPT, MAX_AUTO_RESUMES, LOAD_NOTICE_MS, loadText, usageKey, commandText, LOST_CONNECTION, type LiveTurn, type TurnEnd, closingWords, withoutNul, withStatsLine, shownModel, agentKey } from "./helpers.ts";

/** A running turn: the runner's stream of events, and the turn's end. */
export abstract class ChatEngineEvents extends ChatEngineTerminal {
	/** Follows a turn's stream. A link that drops under it is waited out: the runner keeps the turn running meanwhile. */
	protected wire(turn: LiveTurn, stream: RunnerStreamHandle): void {
		stream.onData((chunk) => {
			const event = withoutNul(chunk) as AgentEvent;
			if (!turn.terminal) return void this.onEvent(turn, event);
			turn.events = (turn.events ?? Promise.resolve()).then(() => this.onEvent(turn, event)).catch((err) => console.error(JSON.stringify({ tag: "chat_terminal_event_failed", chatId: turn.chat.id, error: String(err) })));
		});
		stream.onEnd((info) => {
			if (turn.finished || turn.stream !== stream) return;
			turn.stream = null;
			const offline = info.error === "runner_offline" || info.error === "superseded";
			if (offline && !turn.cancelled && turn.runnerId) {
				console.warn(JSON.stringify({ tag: "chat_turn_link_lost", chatId: turn.chat.id, turnId: turn.turnId, reason: info.error }));
				if (turn.reconnect) clearTimeout(turn.reconnect);
				turn.reconnect = setTimeout(() => {
					turn.interrupted = true;
					turn.error ??= { message: "The computer went offline while the agent was working and did not come back in time.", auth: false };
					void this.finish(turn, 1);
				}, TURN_RECONNECT_MS);
				turn.reconnect.unref?.();
				if (this.deps.links.isOnline(turn.runnerId)) void this.reattach(turn);
				return;
			}
			if (offline || info.error === "turn_gone") turn.interrupted = true;
			if (!turn.error) turn.error = { message: offline || info.error === "turn_gone" ? "The computer went offline while the agent was working." : "The agent stopped unexpectedly.", auth: false };
			void this.finish(turn, 1);
		});
	}

	/** A new stream for a turn whose link dropped, now that its runner is back. Failing, it waits for the next time. */
	protected async reattach(turn: LiveTurn): Promise<void> {
		if (!turn.reconnect || turn.stream || turn.finished || !turn.runnerId || !turn.params) return;
		try {
			const stream = await this.deps.links.openStream(turn.runnerId, turn.terminal ? "agent.terminal" : "agent.turn", { ...turn.params, reattach: true } as AgentTurnParams & AgentTerminalParams, { timeoutMs: 60_000 });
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

	protected async onEvent(turn: LiveTurn, event: AgentEvent): Promise<void> {
		if (turn.finished) return;
		const ids = { chatId: turn.chat.id, turnId: turn.turnId };
		for (const hook of this.turnEvent) {
			try {
				hook(turn.chat, event);
			} catch (err) {
				console.error(JSON.stringify({ tag: "turn_event_hook_failed", chatId: turn.chat.id, error: String(err) }));
			}
		}
		switch (event.type) {
			case "session":
				if (event.model) turn.reportedModel = event.model;
				return this.keepSession(turn, event.id);
			case "models":
				// What the CLI offers the account, read after the turn because the API had none (or old ones).
				if (turn.agent?.accountId) await this.deps.agents.saveModels(turn.agent.accountId, event.models).catch((err) => console.error(JSON.stringify({ tag: "agent_models_save_failed", error: String(err) })));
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
				turn.started = true;
				turn.queuedPosition = null;
				turn.queuedReason = null;
				if (turn.loadNotice) this.noteLoad(turn, { state: "started" }, true);
				return this.delta(turn, { ...ids, kind: "started", canSteer: this.steerRefusal(turn) === null });
			case "steered":
				// The runner's answer to a message written into the turn; not part of the reply.
				return turn.steers.get(event.id)?.(event.ok);
			case "background":
				return this.onShells(turn, event.processes, event.idle);
			case "cleanup": {
				if (!event.stopped.length) return;
				const n = event.stopped.length;
				await this.post(turn.chat, { role: "system", text: `Stopped ${n} process${n === 1 ? "" : "es"} left from the previous session: ${event.stopped.map((p) => commandText(p.command)).join(", ")}.`, meta: { mode: turn.mode, resume: true } });
				return;
			}
			case "text.delta":
				// A subagent's text is its own, not part of the reply: it arrives whole as `message`.
				if (event.parent) return;
				if (turn.waitingOnShells) await this.backToWork(turn);
				// A new block of the reply starts on its own paragraph.
				if (!turn.partial && turn.blocks.length) this.appendText(turn, "\n\n");
				turn.partial += event.text;
				return this.appendText(turn, event.text);
			case "message":
				if (event.parent) return this.subagentText(turn, event.parent, event.text);
				// When the block was streamed, its text is already out; the finished block is the authoritative copy, and
				// takes the place of what was streamed when that differs (a terminal session streams its TUI's screen).
				if (!turn.partial) this.appendText(turn, `${turn.blocks.length ? "\n\n" : ""}${event.text}`);
				else if (turn.partial !== event.text && turn.text.endsWith(turn.partial)) {
					turn.text = turn.text.slice(0, turn.text.length - turn.partial.length) + event.text;
					this.delta(turn, { ...ids, kind: "rewrite", text: turn.text });
				}
				turn.blocks.push(event.text);
				turn.partial = "";
				return;
			case "tool": {
				if (!event.parent && turn.waitingOnShells) await this.backToWork(turn);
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
					if (!event.parent) turn.answerFrom = turn.blocks.length + (turn.partial ? 1 : 0);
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
				entry.canStop = entry.status === "running" && !!entry.taskId && capabilitiesOf(turn.agent?.provider).subagents;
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
				// How full the context is now, not a sum.
				if (event.contextTokens !== undefined) turn.usage.contextTokens = event.contextTokens;
				if (event.contextWindow !== undefined) turn.usage.contextWindow = event.contextWindow;
				return;
			case "limits":
				return this.noteLimits(turn, event.windows);
			case "done":
				turn.leftRunning = event.background ?? [];
				return this.finish(turn, event.code, event.cancelled);
			case "terminal_input":
				// Typed into the terminal by its owner: what the agent was saying goes first, the prompt after it.
				if (!turn.terminal) return;
				await this.postTerminalReply(turn);
				// One Yard typed that a runner did not recognise as its own: the raw prompt is never shown as the person's message.
				if (!YARD_PROMPT.test(event.text)) await this.post(turn.chat, { role: "user", userId: turn.userId, text: event.text, meta: { mode: turn.mode, via: "terminal" } });
				this.setBusy(turn, true);
				return;
			case "turn_end":
				// The agent finished answering in the terminal: its reply is posted, and the session goes on.
				if (!turn.terminal) return;
				await this.postTerminalReply(turn);
				this.setBusy(turn, false);
				return;
			default:
				return;
		}
	}

	/** The CLI's session of the chat, as the CLI named it: the next turn on the same provider and account resumes it. */
	protected async keepSession(turn: LiveTurn, sessionId: string): Promise<void> {
		if (!turn.agent || !turn.params?.chatId) return;
		const next: ChatCliSession = { provider: turn.agent.provider, accountId: turn.agent.accountId ?? null, sessionId };
		const kept = turn.chat.cliSession;
		const key = agentKey(turn.agent);
		const had = turn.chat.cliSessions?.[key];
		if (kept && kept.provider === next.provider && kept.accountId === next.accountId && kept.sessionId === next.sessionId && had?.sessionId === sessionId && had.phase !== undefined) return;
		turn.chat.cliSession = next;
		const cliSessions = { ...(await this.byId(turn.chat.id))?.cliSessions, [key]: { provider: next.provider, accountId: next.accountId, agentId: turn.agent.agentId ?? null, sessionId, seq: had?.seq ?? 0, phase: had?.sessionId === sessionId ? (had.phase ?? turn.phase ?? null) : (turn.phase ?? null) } };
		turn.chat.cliSessions = cliSessions;
		await this.deps.db.update(chat).set({ cliSession: next, cliSessions }).where(eq(chat.id, turn.chat.id)).catch((err) => console.error(JSON.stringify({ tag: "chat_cli_session_failed", chatId: turn.chat.id, error: String(err) })));
	}

	protected async finish(turn: LiveTurn, code: number, cancelledByRunner?: boolean): Promise<void> {
		if (turn.terminal) return this.finishTerminal(turn, code);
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
		// Steers still waiting for an answer did not get in: their messages stay queued and run next.
		for (const answer of [...turn.steers.values()]) answer(false);
		// What a steer split off is posted before the rest of the reply.
		await turn.steering;
		if (turn.loadNotice?.timer) clearTimeout(turn.loadNotice.timer);
		// Ended before it ever started: its "queued for load" line says so rather than still counting places.
		if (turn.loadNotice && turn.queuedPosition !== null && !turn.holdForUsage) this.noteLoad(turn, { state: "expired" }, true);
		const limited = turn.holdForUsage ?? (turn.error?.usageLimit && turn.agent ? usageKey(turn.userId, turn.agent) : null);
		if (limited) {
			// The CLI's shells ended with the turn; nothing it left is followed while it waits.
			await this.afterTurn(turn, false).catch((err) => console.error(JSON.stringify({ tag: "turn_background_failed", chatId: row.id, error: String(err) })));
			await this.held(turn, limited).catch((err) => console.error(JSON.stringify({ tag: "turn_hold_failed", chatId: row.id, error: String(err) })));
			agents.endTurn(turn.turnId);
			setTimeout(() => void this.drain(row.id), 0);
			return;
		}
		try {
			if (turn.partial) turn.blocks.push(turn.partial);
			const text = redact(turn.blocks.join("\n\n")).trim();
			const questions = cancelled ? [] : parseChatQuestions(text);
			const actions = cancelled ? [] : await this.withSpecFiles(row, parseChatActions(text));
			const steps = cancelled ? [] : parseChatSteps(text).map((step) => ({ ...step, state: "proposed" as const, chatId: null }));
			const findings = cancelled ? [] : parseChatFindings(text);
			let error = cancelled ? null : paused ? { message: "Paused for the move to another computer.", auth: false } : (turn.error ?? (code !== 0 ? { message: code === 137 ? "The agent was stopped or killed (exit 137)." : `The agent exited with code ${code}.`, auth: false } : null));
			// Cut off by its runner going away (not stopped): it carries on by itself, unless that keeps happening.
			// A turn cut off by an update someone asked for (Stop and update) always carries on.
			const forced = turn.interrupted && this.forcedResume.has(row.id);
			const continues =
				!!error &&
				(turn.interrupted || paused) &&
				(await this.queueResume(row, { userId: turn.userId, mode: turn.mode, turnId: turn.turnId, provider: turn.agent?.provider, model: turn.agent?.model, effort: turn.agent?.effort, agentId: turn.agent?.agentId, accountId: turn.agent?.accountId, ruleId: turn.agent?.ruleId, at: new Date(turn.startedAt), fromContainerId: turn.item?.fromContainerId }, paused || forced).catch(() => false));
			if (continues && forced) this.forcedResume.delete(row.id);
			// The line that says how carrying it on goes, posted after the reply (or rewritten where it is).
			let attempt: string | null = null;
			const keepAttempt = this.attemptLines.has(row.id);
			if (continues && paused) error = { message: "Paused while the workspace moves to another computer. The agent carries on where it left off once the move is done.", auth: false };
			else if (continues) {
				const cause = this.cutOffCause(turn);
				this.attemptCauses.set(row.id, cause);
				error = { message: `${cause} while the agent was working. It carries on where it left off once the computer is back.`, auth: false };
				attempt = `${cause} while the agent was working. Retrying when the computer is back (attempt ${Math.min(this.resumes.get(row.id) ?? 1, MAX_AUTO_RESUMES)} of ${MAX_AUTO_RESUMES}).`;
			} else if (!turn.interrupted) {
				const attempts = this.resumes.get(row.id) ?? 0;
				if (keepAttempt && attempts > 0) attempt = `${this.attemptCauses.get(row.id) ?? LOST_CONNECTION} while the agent was working. Carried on (attempt ${Math.min(attempts, MAX_AUTO_RESUMES)} of ${MAX_AUTO_RESUMES}).`;
				this.resumes.delete(row.id);
			}
			// Cut off and not carried on: Resume (or the runner coming back) continues it. The attempts ran out: the chat says so.
			else if (error && !paused) {
				error = { ...error, interrupted: true };
				attempt = `${this.cutOffCause(turn)} again. Yard stopped retrying after ${MAX_AUTO_RESUMES} attempts: Resume carries the turn on, Retry sends the message again.`;
			}
			if (turn.agent?.accountId) {
				await agents.touch(turn.agent.accountId);
				// Signed out, unless another turn refreshed the tokens while this one ran with the old ones.
				if (error?.auth) {
					await agents.rejected(turn.turnId, turn.agent, turn.userId);
					error = { ...error, accountId: turn.agent.accountId };
				}
			}
			for (const a of turn.activity) if (!a.done) Object.assign(a, { done: true, ok: false });
			this.endSubagents(turn, !!error);
			const background = await this.afterTurn(turn, !error && !cancelled);
			const filed = await this.filedBy(turn);

			await this.post(row, {
				role: "agent",
				text: withStatsLine(turn, text),
				workspaceAgentId: turn.agent?.agentId,
				ruleId: turn.agent?.ruleId,
				effort: turn.agent?.effort,
				meta: {
					activity: turn.activity,
					...(turn.subagents.length ? { subagents: turn.subagents } : {}),
					questions,
					...(actions.length ? { actions } : {}),
					...(steps.length ? { steps } : {}),
					...(findings.length ? { findings } : {}),
					...(filed ? { filed } : {}),
					// Carried on by itself after a disconnect: the attempt line says so, and the error shows once the attempts run out.
					...(error && !(continues && !paused) ? { error } : {}),
					...(continues ? { resume: true } : {}),
					...(cancelled ? { cancelled: true } : {}),
					...(turn.agent ? { agent: { provider: turn.agent.provider, model: shownModel(turn) }, turnUsage: { ...turn.usage }, limitsKey: usageKey(turn.userId, turn.agent) } : {}),
					mode: turn.mode,
					turnId: turn.turnId,
				},
			});
			await this.noteSeen(turn).catch((err) => console.error(JSON.stringify({ tag: "chat_seen_failed", chatId: row.id, error: String(err) })));
			if (!error && !cancelled) await this.replyToSender(turn, text).catch((err) => console.error(JSON.stringify({ tag: "agent_reply_failed", chatId: row.id, error: String(err) })));
			if (attempt) await this.noteAttempt(row, attempt);
			// Carried on no more (it went through, or the attempts ran out): the next cut-off starts a line of its own.
			if (!continues) {
				this.attemptLines.delete(row.id);
				this.attemptCauses.delete(row.id);
			}
			this.live.delete(row.id);
			// A server it left (it listens on a port) is not waited for: only other work keeps the chat in the background.
			await this.setStatus(row, error && !continues ? "error" : questions.length ? "awaiting_input" : background.some(waitsOn) ? "background" : "idle");

			if (turn.agent) await this.recordUsage(turn, error ? "error" : cancelled ? "cancelled" : "ok").catch((err) => console.error(JSON.stringify({ tag: "usage_record_failed", chatId: row.id, error: String(err) })));
			const end: TurnEnd = { chat: row, mode: turn.mode, userId: turn.userId, ok: !error && !cancelled, cancelled, questions, error, todos: turn.todos, continues, held: false, ...this.turnRef(turn), background, provider: turn.agent?.provider, answer: closingWords(turn) };
			for (const hook of this.turnEnded) await hook(end).catch((err) => console.error(JSON.stringify({ tag: "turn_end_hook_failed", chatId: row.id, error: String(err) })));
		} catch (err) {
			console.error(JSON.stringify({ tag: "turn_finish_failed", chatId: row.id, error: String(err).slice(0, 2000) }));
			this.live.delete(row.id);
			// The chat says so and can be tried again, instead of looking busy for good.
			await this.post(row, { role: "agent", text: "", meta: { error: { message: "The agent finished, but its answer could not be saved.", auth: false }, mode: turn.mode, turnId: turn.turnId } }).catch(() => {});
			await this.setStatus(row, "error").catch(() => {});
		}
		agents.endTurn(turn.turnId);
		// Whatever was sent in the meantime runs next.
		setTimeout(() => void this.drain(row.id), 0);
	}

	/**
	 * Spec cards link the canvas files their instructions mention, not only the blocks the agent listed: the stored card
	 * is complete, and what could not be linked is named on it. Cards of a project's chat are left as written.
	 */
	protected async withSpecFiles(row: ChatRow, actions: ChatAction[]): Promise<ChatAction[]> {
		if (row.containerId || !actions.some((a) => a.kind === "spec")) return actions;
		const { db, rooms } = this.deps;
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, row.workspaceId));
		if (!ws?.runnerId) return actions;
		const blocks = await rooms.read(docIds.workspace(row.workspaceId), ws.runnerId, (doc) => readBlocks(doc)).catch(() => null);
		if (!blocks) return actions;
		return actions.map((a) => {
			if (a.kind !== "spec") return a;
			const found = resolveSpecFiles(blocks, a.instructions, a.blocks, a.files);
			return { ...a, blocks: found.blocks, unresolved: found.unresolved };
		});
	}

	/**
	 * What a turn filed into a document of docs: the blocks filed into a folder other than the one they were in when it started
	 * (`yard-canvas file` makes a block for a file it names, so new blocks count too). Null when nothing was, or the
	 * document cannot be read.
	 */
	protected async filedBy(turn: LiveTurn): Promise<ChatFiledAction | null> {
		const filing = turn.filing;
		if (!filing) return null;
		const items = await this.deps.rooms
			.read(filing.docId, filing.runnerId, (doc) =>
				readBlocks(doc).flatMap((b) => {
					const folder = b.filed !== false && b.folder ? b.folder : null;
					return folder && folder !== (filing.before.get(b.id) ?? null) && !b.archived ? [{ blockId: b.id, title: (blockTitle(b) || b.type).slice(0, 200), folder }] : [];
				}),
			)
			.catch(() => []);
		if (!items.length) return null;
		return { kind: "filed", items: items.slice(0, 100), ...(filing.chatDocId ? { docId: filing.chatDocId } : {}) };
	}

	// ---- runner load -------------------------------------------------------------------

	/**
	 * Posts, or rewrites in place, the line that says why a turn waits for the runner's load. Rewrites go out at most
	 * every `LOAD_NOTICE_MS` (the last one always does); `now` skips the wait, for the line's final state.
	 */
	protected noteLoad(turn: LiveTurn, next: ChatLoadNotice, now = false): void {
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
								? `The computer is under heavy load${loadText(load.cpuPercent, load.memPercent)}. Your message is queued (position ${load.position}) and will start automatically.`
								: `The computer's load is back to normal. Your message waits for a free slot (position ${load.position}).`
							: load.state === "started"
								? "The computer's load is back to normal. Your message has started."
								: "This message did not start: it was stopped while it waited for the computer.";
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

	/**
	 * Why a turn was cut off, as the chat says it: a process in its box killed for memory, else what the API knows of
	 * how its runner's link went away since the turn started (`LinkRegistry.lossCause`), else the words used when
	 * nothing more is known.
	 */
	protected cutOffCause(turn: LiveTurn): string {
		if (turn.boxOom) return "The box ran out of memory";
		if (turn.boxExited) return "The box stopped unexpectedly";
		const loss = turn.runnerId ? this.deps.links.lossCause(turn.runnerId, turn.startedAt) : null;
		switch (loss) {
			case "silent":
				return "The computer stopped answering for 35 s";
			case "not_answering":
				return "The computer stopped answering";
			case "restarted_oom":
				return "The computer's Yard restarted after it was killed for memory";
			case "restarted":
				return "Yard restarted on the computer";
			default:
				return LOST_CONNECTION;
		}
	}

	/** Posts the chat's attempt line, or rewrites the one already there. */
	protected async noteAttempt(row: ChatRow, text: string): Promise<void> {
		const id = this.attemptLines.get(row.id);
		if (id && (await this.update(row, id, { text }))) return;
		this.attemptLines.set(row.id, (await this.post(row, { role: "system", text })).id);
	}
}
