import { redact } from "@yard/shared/redact";
import { formatDuration, memoryKillText } from "@yard/shared";
import { keepsDocs, DEFAULT_FILING_RULES, docFilePaths, folderCounts, readBlocks, readDocs, readSettings } from "@yard/shared/canvas";
import type { ChatQuestion } from "@yard/shared/chat";
import type { AgentChoice, AgentLimitWindow, AgentTodo, BackgroundProcess, ChatBackgroundProcess, ChatActivity, ChatLoadNotice, ChatMemoryNotice, ChatSubagent, ChatSummary, ChatContextDoc, ChatContextLink, ContextEntity, ChatFromChat, ChatPlace, ChatScopeKind, PrototypePrefs, QueueReason } from "@yard/shared/contract";
import type { AgentTerminalParams, AgentTurnParams, LoadPolicy } from "@yard/shared/protocol";
import type * as Y from "yjs";
import type { chat, chatMessage, chatQueue, DraftMonitorsChoice, runner, StoredBackground, TurnMode } from "../../../db/schema/index.ts";
import type { ResolvedAgent } from "../../agents.ts";
import type { RunnerStreamHandle } from "../../link-registry.ts";
import { type StatsRead, statsReadLine } from "../../monitors/context.ts";
import type { TabBlock } from "../context.ts";
import type { PromptLibrary } from "../prompt.ts";
import { DOC_LAYOUT_V1, type DocLayout } from "../../make-doc.ts";

export type ChatRow = typeof chat.$inferSelect;
export type MessageRow = typeof chatMessage.$inferSelect;
export type QueueRow = typeof chatQueue.$inferSelect;
export type UserRow = { id: string; name: string; email: string };

export const PAGE = 60;

export const HISTORY_MESSAGES = 12;
export const HISTORY_CHARS = 1500;
/** What "Summarize and continue" reads of a chat (`transcript`): at most this many messages and characters, the newest. */
export const TRANSCRIPT_MESSAGES = 200;
export const TRANSCRIPT_CHARS = 120_000;
/** Characters of one message the transcript keeps. */
export const TRANSCRIPT_MESSAGE_CHARS = 8_000;
/** How many chats up a chain of forks the quoted history reaches. */
export const FORK_DEPTH = 8;
export const MAX_ACTIVITY = 300;
/** Characters of tool input and output one turn keeps, in all; past it, steps are kept without them. */
export const MAX_TOOL_TEXT = 200_000;
/** Subagents one turn keeps track of. */
export const MAX_SUBAGENTS = 50;
/** How long a steer waits for the runner to say the message went in; past it, the message stays queued. */
export const STEER_TIMEOUT_MS = 5_000;
/** How long a turn whose runner dropped off waits for it to come back before it ends as interrupted. */
export const TURN_RECONNECT_MS = 5 * 60_000;
/** A terminal session started for a turn, before anyone looks at it: the first viewer gives it its own size. */
export const TURN_TERMINAL_SIZE = { cols: 120, rows: 32 };
/** What the chat says once the agent's terminal session ended. */
export const TERMINAL_ENDED = "Terminal session ended. The next message carries on from here.";
/** The line, with why the session ended (`(why)` after "ended"). */
export const terminalEnded = (why: string) => TERMINAL_ENDED.replace("ended.", `ended${why}.`);
/**
 * A prompt Yard built (`prompt.ts` heads each with its mode), as a terminal's transcript records it, maybe inside Claude
 * Code's `<pasted_content>` wrapper: Yard typed it in, and the chat has its message already.
 */
export const YARD_PROMPT = /^\s*(?:<pasted_content id="[^"]*">\s*)?<!-- yard:mode=/;
/** How many times in a row Yard carries on a chat's turn by itself after it was cut off. */
export const MAX_AUTO_RESUMES = 3;
/** At most one rewrite of a turn's "queued for load" line per this long: its place changes with every turn that starts. */
export const LOAD_NOTICE_MS = 3_000;
/** Memory kills in the same chat this close together are one line, rewritten as more come. */
export const MEMORY_MERGE_MS = 10_000;

/** The chat line for memory kills: the last one's command, limit and peak, and how many there were. */
export function memoryText(notice: ChatMemoryNotice): string {
	const count = notice.count ?? 1;
	return `${memoryKillText(notice)}${count > 1 ? ` ${count} processes were killed within a few seconds.` : ""}`;
}

/** How often held turns are checked for an account whose usage reset. */
export const USAGE_SWEEP_MS = 30_000;

/** A queued chat message, not held and not a "carry on": one that can be pushed into a running turn. */
export const steerableItem = (item: QueueRow) => !!item.text.trim() && !item.resumesTurnId && !item.heldBy && item.mode === "chat" && !item.fromContainerId && !item.fromChat?.agentId;

/** The load gate's settings saved for a runner, as the runner takes them. */
export function loadPolicyOf(row: typeof runner.$inferSelect): LoadPolicy {
	return { cpuThreshold: row.cpuThreshold, memoryThreshold: row.memoryThreshold, hysteresis: row.loadHysteresis, maxQueueWaitMinutes: row.maxQueueWaitMinutes, autoPauseIdleBoxes: row.autoPauseIdleBoxes, busyIdleMinutes: row.busyIdleMinutes };
}

/** "CPU 94%, memory 61%": what the runner said when it held the turn. */
export function loadText(cpu: number | null | undefined, mem: number | null | undefined): string {
	const parts = [cpu != null ? `CPU ${Math.round(cpu)}%` : null, mem != null ? `memory ${Math.round(mem)}%` : null].filter(Boolean);
	return parts.length ? ` (${parts.join(", ")})` : "";
}

/** The key an account's usage limit is kept under: its id, or person and agent for one without an account. */
export const usageKey = (userId: string, agent: ResolvedAgent) => agent.accountId ?? `${userId}:${agent.provider}`;

/** The newest messages of `history` that fit in `chars` characters together; the oldest go first. */
export function withinBudget<T extends { text: string }>(history: T[], chars: number): T[] {
	let total = 0;
	let start = history.length;
	while (start > 0 && total + history[start - 1]!.text.length <= chars) total += history[--start]!.text.length;
	return history.slice(start);
}

/** How a message held for a person's choice names its limit in `chat_queue.held_by`: the reset does not start it. */
export const ASK_PREFIX = "ask:";

export function askText(resetsAt: Date | null): string {
	const when = resetsAt ? ` Usage comes back ${resetsAt.toISOString().slice(0, 16).replace("T", " ")} UTC.` : "";
	return `Everyone who could take this message is out of AI usage.${when} It waits until you pick another agent or press Resume.`;
}

export function usageText(resetsAt: Date | null): string {
	const when = resetsAt ? ` It resets ${resetsAt.toISOString().slice(0, 16).replace("T", " ")} UTC, and waiting messages start again by themselves then.` : " Press Resume once usage is available again.";
	return `Your AI usage limit was reached. This message is waiting and will start when usage is available again.${when}`;
}


/** A stored background entry as the chat shows it. */
export const shownBackground = ({ mode: _m, userId: _u, ...p }: StoredBackground): ChatBackgroundProcess => p;
export const runningBackground = (list: StoredBackground[]) => list.filter((p) => p.state === "running");
/** A shell the CLI keeps open in its own turn (`<turnId>:task:<id>`), rather than a process left in the box. */
export const isCliShell = (p: { id: string }) => p.id.includes(":task:");
/** The list without the CLI shells of turns that are gone: only the live turn (if any) still has its CLI to end them. */
export const withoutStaleShells = <T extends { id: string; turnId: string }>(list: T[], liveTurnId: string | null) => list.filter((p) => !isCliShell(p) || p.turnId === liveTurnId);

/** "3 s", then whole minutes: "12 min", "2 h 5 min". */
export const durationText = (ms: number): string => formatDuration(Math.max(0, ms), { units: "spaced", from: ms < 59_500 ? "s" : "min" });

const clock = (iso: string) => `${iso.slice(11, 16)} UTC`;
export const commandText = (command: string) => `\`${command.length > 120 ? `${command.slice(0, 119)}…` : command}\``;

/**
 * What the agent is told when the background work its turn left has ended: which commands finished and when, which
 * were stopped and by whom. A process that is not the runner's child has no exit code it can know: none is claimed.
 */
export function backgroundEndedText(list: ChatBackgroundProcess[]): string {
	const lines = list.map((p) => {
		const end = p.endedAt ?? new Date().toISOString();
		const ran = durationText(Date.parse(end) - Date.parse(p.startedAt));
		return p.state === "stopped" ? `- ${commandText(p.command)} was stopped by ${p.stoppedBy ?? "Yard"} at ${clock(end)}, after ${ran}.` : `- ${commandText(p.command)} finished at ${clock(end)}, after ${ran}.`;
	});
	return [
		"The background work your previous turn left running has ended:",
		"",
		...lines,
		"",
		"Its output is wherever you sent it (the log files you redirected it to, or the files it writes). Yard cannot tell how a process exited, so read that output before you rely on it. Then carry on: complete what is left of the work, without repeating what is already done.",
	].join("\n");
}

/** How the message that carries on a turn that stopped early starts: the chat shows one line for it, not the message. */
export const CARRY_ON_MARK = "Your previous turn ended, but the work is not finished.";

/** Lines Yard posted when it carried a turn on, from before they were marked `meta.resume`: Retry looks past them too. */
export const RESUME_LINES = ["The agent was interrupted and carries on where it left off.", "The background work ended. The agent picks up its result."];

/** What the chat says of a turn cut off when nothing more is known of why. */
export const LOST_CONNECTION = "The computer lost its connection";
/**
 * A multi-agent run cut off with its turn keeps its journal in the chat's transcript folder (`linkSessions` on the
 * runner), and the next turn resumes the same CLI session: the agent resumes the run rather than starting it over.
 */
export const WORKFLOW_RESUME = "If you had started a multi-agent run that had not finished (Claude Code's Workflow tool, a run id `wf_…`), do not start it again: call Workflow with `resumeFromRunId` set to that run id (it is in your earlier tool results), so the agents that finished come back from its journal and only the rest run.";

/** What the agent is told when it carries on a turn that was cut off. */
export const RESUME_MESSAGE = `Your previous turn was cut off before it finished (the computer lost its connection, or the workspace moved to another computer). Carry on where you left off: check git status in the worktrees and your todo list, finish what is left, and do not redo finished work. ${WORKFLOW_RESUME}`;

/** How the message that carries on a turn stopped by the account's AI usage limit starts. */
export const USAGE_CARRY_ON_MARK = "Your previous turn stopped at the AI usage limit of your account, partway through the work.";
/** What the chat says when a turn stopped by the usage limit carries on. */
export const USAGE_RESUME_LINE = "Usage is available again: the agent carries on where it stopped.";

/**
 * The turn that carries on a turn stopped by the usage limit: the agent is told to pick up where it stopped, with the
 * message it was working on quoted (the next account may be another one, without that session), not sent it afresh.
 */
export function usageCarryOn(original: string): string {
	const quoted = original.trim() && !original.startsWith(USAGE_CARRY_ON_MARK) ? `\n\nThe message you were working on:\n\n<message>\n${original.trim()}\n</message>` : "";
	return `${USAGE_CARRY_ON_MARK} Usage is available again. Carry on where you stopped: check git status in the worktrees, your progress and todo list, finish what is left, and do not redo finished work. ${WORKFLOW_RESUME}${quoted}`;
}

export interface LiveTurn {
	/** The plan's phase when the turn started (`ProjectProgress.currentPhase`), kept with the CLI session it runs in. */
	phase?: number | null;
	/** A process in this turn's box was killed for memory while it ran (`box.oom`). */
	boxOom?: boolean;
	/** The box's container ended under this turn without the runner stopping it (`box.exited`). */
	boxExited?: boolean;
	/** The stats this turn was given as context: its answer ends with the line that says so (`statsReadLine`). */
	statsRead?: StatsRead | null;
	/**
	 * A turn in a document that keeps docs: that document and where each of its blocks was filed when the turn
	 * started. What is filed elsewhere when it ends is what the turn filed (`ChatFiledAction`).
	 */
	filing?: { docId: string; runnerId: string; before: Map<string, string | null>; chatDocId: string | null };
	turnId: string;
	chat: ChatRow;
	mode: TurnMode;
	userId: string;
	agent: ResolvedAgent | null;
	stream: RunnerStreamHandle | null;
	/** Where the turn runs, and what it was started with: what a stream after a dropped link needs. */
	runnerId: string | null;
	params: AgentTurnParams | AgentTerminalParams | null;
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
	/** How many of `blocks` were there at the turn's last step of its own: what follows is its answer. */
	answerFrom?: number;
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
	usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costUsd: number | null; contextTokens?: number; contextWindow?: number };
	/** The account's plan-limit windows, as the CLI last reported them in this turn. */
	limits: AgentLimitWindow[] | null;
	/** The model the agent CLI said it runs, when it says. */
	reportedModel: string | null;
	startedAt: number;
	error: { message: string; auth: boolean; usageLimit?: boolean; resetsAt?: string; interrupted?: boolean; accountId?: string; code?: string; runnerId?: string } | null;
	cancelled: boolean;
	/** Stopped because its workspace moves to another runner: it carries on there, so it is neither stopped nor failed. */
	pausedForMove: boolean;
	finished: boolean;
	/** The runner said the turn started (it left the runner's queue). */
	started: boolean;
	/** Messages written into the turn, by queue item, waiting for the runner's `steered` answer. */
	steers: Map<string, (ok: boolean) => void>;
	/** Posting what steers split off: the turn's own message waits for it, so the order stays. */
	steering: Promise<void>;
	/** Queue items that went into this turn by a steer. */
	steeredIds: string[];
	/** What the turn left running in the box when its CLI exited (`done.background`). */
	leftRunning: BackgroundProcess[];
	/** The main agent finished its reply and only the CLI's own background shells still run: the chat reads `background`. */
	waitingOnShells: boolean;
	/**
	 * The agent runs as its own CLI in a terminal session (`agent.terminal`) rather than a headless turn: the terminal
	 * people attach to (`recordId`), and its id on the runner. It lives until the CLI exits; each answer it gives is
	 * posted as it ends (`turn_end`), and messages sent to the chat are typed into it. `busy`: its CLI is answering
	 * (from a prompt typed in until `turn_end`); queued messages wait for it on runners that take turns there.
	 */
	terminal?: { recordId: string; ptyId: string; busy?: boolean };
	/** A terminal session's events, handled one after another: a typed prompt is posted before the reply that follows. */
	events?: Promise<void>;
}

/** What the agent wrote after its last step, else its last words; without the offers it made (they are on the message). */
export function closingWords(turn: Pick<LiveTurn, "blocks" | "answerFrom">): string | undefined {
	const after = turn.blocks.slice(turn.answerFrom ?? 0).join("\n\n");
	const text = after.trim() ? after : (turn.blocks.at(-1) ?? "");
	return redact(text.replace(/```json chat-actions[\s\S]*?(```|$)/g, "")).trim() || undefined;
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
	/** The agent, and its closing words: what it wrote after its last step (Markdown, redacted). Absent: none. */
	provider?: string;
	answer?: string;
	/** The agent account ran out of AI usage: the turn waits (held) and runs again once usage is back. Not an error. */
	held: boolean;
	/** The turn's own id, the queued message it ran (the id `send` answered), and the turn it carried on, if it did. */
	turnId: string;
	itemId: string | null;
	resumesTurnId: string | null;
	/** Queued messages that were steered into this turn (the ids `send` answered for them). */
	steered: string[];
	/** Background work still running in the chat after this turn (its own, and what earlier turns left). */
	background: ChatBackgroundProcess[];
}

/** Where each block of a document of docs is filed now: its folder, or null for none (or still in Uploads). */
export function filedFolders(doc: Y.Doc): Map<string, string | null> {
	return new Map(readBlocks(doc).map((b) => [b.id, b.filed !== false && b.folder ? b.folder : null]));
}

/** A document that keeps docs, as the prompt describes it: its docs and their files, its folders, and its filing rules. */
export function docsLibrary(doc: Y.Doc, prefix: string, workspaceRules?: string, docsAt: DocLayout = DOC_LAYOUT_V1): PromptLibrary | null {
	if (!keepsDocs(doc)) return null;
	const docs = readDocs(doc);
	const files = docFilePaths(docs, docsAt.layout, docsAt.bundles);
	const blocks = readBlocks(doc);
	return {
		docs: docs.map((d) => ({ id: d.id, title: d.title || "Untitled", file: `${prefix}${files.get(d.id)}` })),
		folders: folderCounts(blocks),
		uploads: blocks.filter((b) => b.filed === false && !b.archived).length,
		// The rules are the workspace's (set on its Uploads page); a doc from before that keeps its own until they are set.
		filingRules: workspaceRules?.trim() || readSettings(doc).filingRules?.trim() || DEFAULT_FILING_RULES,
	};
}

/** What a tool prints can hold NUL (a PDF read as text); Postgres keeps it in neither text nor JSON. */
export function withoutNul<T>(value: T): T {
	if (typeof value === "string") return (value.includes("\0") ? value.replaceAll("\0", "") : value) as T;
	if (Array.isArray(value)) return value.map(withoutNul) as T;
	if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutNul(v)])) as T;
	return value;
}

/**
 * The reply as it is kept: a turn that was given stats ends with the line that says what it was given and what was
 * left out. The API writes it, whatever the model wrote; a turn that was sent to no model (it never started) gets none.
 */
export function withStatsLine(turn: Pick<LiveTurn, "statsRead" | "started">, text: string): string {
	const line = turn.statsRead && (text || turn.started) ? statsReadLine(turn.statsRead) : "";
	return line ? (text ? `${text}\n\n${line}` : line) : text;
}

export interface SendInput extends AgentChoice {
	text: string;
	contextBlockIds?: string[];
	/** The sheet the message was sent from; its selected blocks are the context. Null or absent: the workspace canvas. */
	sheetId?: string | null;
	attachments?: string[];
	/** The queue item's id, chosen by the caller: the merge queue records it before the turn can start (and end). */
	id?: string;
	/** Sent by another project's agent (`yard project message`): that project's id. */
	fromContainerId?: string;
	/** The page the message was written on, when the agent is told about it. */
	place?: "quick-start";
	/** Where the person was when they sent it (page, item, canvas tab): told to the agent for this message only. */
	location?: ChatPlace;
	/** Sent by another chat's agent (`yard chat message`): that chat. */
	fromChat?: ChatFromChat;
	/** Sent from the "Draft monitors" dialog: the turn's prompt carries the drafting instructions for this choice. */
	draftMonitors?: DraftMonitorsChoice | null;
	/** Monitors named as context without a block (the caller checked they are the workspace's). */
	monitorIds?: string[];
	/** Stats given as context (Insights): their card ids, or every stat the sender may open. Each is described through `forAgent`. */
	statIds?: string[];
	allStats?: boolean;
	/** Context blocks of any tab, beside `contextBlockIds`: each is read from its own tab's document, when the sender may open it. */
	contextBlocks?: TabBlock[];
	/** The doc the message was written in: a chat with no doc yet is stored with it, in the document `sheetId` when that keeps docs (the caller checked it). */
	docId?: string;
	/** Docs given as context, whole or by section. */
	contextDocs?: ChatContextDoc[];
	/** Things attached from outside the chat's place, as links: told to the agent as references. */
	contextLinks?: ChatContextLink[];
	/** Things and files given as context: resolved, with what they depend on, into the files the agent reads. */
	context?: ContextEntity[];
	contextPaths?: string[];
	/** The composer's prototype mode for this run. */
	prototypePrefs?: PrototypePrefs;
	/** A project chat: what was linked to the project from the chat since its last message. */
	added?: { blockIds: string[]; repos: string[] };
}

/** A chat bound to a tab and no block: an investigation's own chat. */
export const isSheetChat = (row: Pick<ChatRow, "blockId" | "sheetId" | "containerId" | "scope">): boolean => !row.blockId && !!row.sheetId && !row.containerId && !row.scope;

/**
 * What a chat is about: a project, a prototype or stat block, an investigation, a canvas or a doc. Old rows are read from
 * their columns. A chat with none of them (`id` null) reads as a project.
 */
export function chatScopeOf(row: Pick<ChatRow, "blockId" | "sheetId" | "containerId" | "scope" | "docId"> & { conversationId?: string | null }): { scope: ChatScopeKind; id: string | null } {
	if (row.containerId) return { scope: "project", id: row.containerId };
	// An agent asked in a direct message or a channel: its own session, in the workspace's box.
	if (row.scope === "conversation") return { scope: "workspace", id: row.conversationId ?? null };
	if (row.blockId) return { scope: "prototype", id: row.blockId };
	if (row.scope === "canvas" && row.sheetId) return { scope: "canvas", id: row.sheetId };
	if (row.scope === "doc") return row.docId ? { scope: "doc", id: row.docId } : { scope: "project", id: null };
	if (row.sheetId) return { scope: "investigation", id: row.sheetId };
	if (row.docId) return { scope: "doc", id: row.docId };
	// A chat of a person's own with no container: their agent DM, in the workspace's box (Chat lists it).
	return { scope: "workspace", id: null };
}

/** The model a turn ran: what the CLI said it ran ("auto"/"default" say nothing), beating the alias it was given, or none for the CLI's default. */
export function ranModel(turn: { reportedModel: string | null; agent: { model: string | null } | null }): string | null {
	return (turn.reportedModel && !/^(auto|default)$/i.test(turn.reportedModel) ? turn.reportedModel : null) ?? turn.agent?.model ?? turn.reportedModel ?? null;
}

/** The model a reply names: the one picked (as the picker calls it), else, for the CLI's default (Codex), the one it said it ran. */
export function shownModel(turn: { reportedModel: string | null; agent: { model: string | null } | null }): string | null {
	return turn.agent?.model ?? ranModel(turn);
}

/**
 * What the workspace channel hears of a chat event: who is on the workspace channel without a chat open is still
 * subscribed to its workspace. Status and closing carry no text; a new message says only where and when; a new
 * chat comes without its title. Pieces of a reply, the queue and background work stay on the chat's channel.
 */
export function chatNotice(row: Pick<ChatRow, "id" | "containerId" | "blockId">, name: string, payload: unknown): unknown | null {
	if (name === "chat.status" || name === "chat.closed") return payload;
	if (name === "chat.message") {
		const message = payload as { seq: number; role: string; createdAt: string };
		return { chatId: row.id, containerId: row.containerId, blockId: row.blockId, seq: message.seq, role: message.role, createdAt: message.createdAt };
	}
	if (name === "chat.created") return { ...(payload as ChatSummary), title: null, blockTitle: null };
	return null;
}

/**
 * A turn of a chat keeps its CLI's transcripts in the chat's folder (`chatId`) and resumes the chat's CLI session when
 * it runs on the provider and account that session belongs to.
 */
export function cliSessionParams(row: Pick<ChatRow, "id" | "cliSession"> & { cliSessions?: ChatRow["cliSessions"] }, agent: Pick<ResolvedAgent, "provider" | "accountId" | "agentId">, phase: number | null = null): { chatId?: string; resume?: string } {
	const seen = row.cliSessions?.[agentKey(agent)];
	// A new phase of the plan starts a fresh session: every turn re-reads the whole session, and the work so far is in
	// `.yard/progress.md` and the chat the prompt carries, not in the earlier phase's reads and command output.
	if (seen && phase != null && seen.phase != null && seen.phase !== phase) return { chatId: row.id };
	if (seen) return { chatId: row.id, ...(seen.sessionId ? { resume: seen.sessionId } : {}) };
	// Another agent's session is its own. A chat from before sessions were kept per agent has just the one.
	if (row.cliSessions && Object.keys(row.cliSessions).length) return { chatId: row.id };
	const kept = row.cliSession;
	const same = !!kept && kept.provider === agent.provider && kept.accountId === (agent.accountId ?? null);
	return { chatId: row.id, ...(same ? { resume: kept.sessionId } : {}) };
}

/** What a session of a chat is kept under: its workspace agent (else its CLI) and its account. */
export const agentKey = (agent: Pick<ResolvedAgent, "provider" | "accountId" | "agentId">) => `${agent.agentId ?? agent.provider}:${agent.accountId ?? ""}`;

/** How much of the unseen conversation a handoff carries. */
const HANDOFF_CHARS = 12_000;
const HANDOFF_MESSAGE_CHARS = 800;
const HANDOFF_TOOLS = 40;

/**
 * What an agent has not seen of a chat, in plain text: the messages since it last worked here, the commands run and the
 * files changed. Yard's chat is the source of truth; its session has only what it was there for.
 */
export function handoffText(messages: { who: string; text: string; activity: ChatActivity[] }[]): string {
	const lines = messages.filter((m) => m.text.trim()).map((m) => `- ${m.who}: ${m.text.length > HANDOFF_MESSAGE_CHARS ? `${m.text.slice(0, HANDOFF_MESSAGE_CHARS)}…` : m.text}`);
	const tools = messages.flatMap((m) => m.activity);
	const of = (kinds: string[]) => [...new Set(tools.filter((a) => kinds.includes(a.kind)).map((a) => a.detail || a.label))].slice(-HANDOFF_TOOLS);
	const commands = of(["run"]);
	const files = of(["edit"]);
	const parts = [...(lines.length ? [`Messages:\n${withinBudget(lines.map((text) => ({ text })), HANDOFF_CHARS).map((l) => l.text).join("\n")}`] : []), ...(commands.length ? [`Commands run:\n${commands.map((c) => `- ${c}`).join("\n")}`] : []), ...(files.length ? [`Files changed:\n${files.map((f) => `- ${f}`).join("\n")}`] : [])];
	return parts.join("\n\n");
}
