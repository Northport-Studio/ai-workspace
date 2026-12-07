import { describeReviewChanges } from "../review-context.ts";
import { REVIEW_EXPLAIN_MARK } from "../review-explain.ts";
import { DIFF_REVIEW_MARK } from "../diff-reviewer.ts";

import { boxExitedText, compareVersions, effectiveLimits, memoryKillText, needLabel, newId, RequestError, runnerMeets, smallBox } from "@yard/shared";
import { blockTitle, contextual, keepsDocs, DEFAULT_FILING_RULES, docIds, docSlugs, folderCounts, getBlock, hasNoteText, isMonitorBlock, monitorIdOf, noteFragmentName, prototypePrefsText, readBlocks, readDocs, readSettings, resolveSpecFiles, SPEC_FRAGMENT, splitContextIds, titleOfBlock } from "@yard/shared/canvas";
import { GENERATED_DIR, type Given } from "@yard/shared/entity";
import { type ChatQuestion, chatTitle, gitEventText, parseChatActions, parseChatFindings, parseChatQuestions, parseChatSteps } from "@yard/shared/chat";
import { type AgentChoice, capabilitiesOf, AGENT_CATALOG, type AgentEvent, type AgentLimits, type AgentLimitWindow, type AgentTodo, type BackgroundProcess, type Chat, type ChatAction, type ChatBackgroundProcess, type ChatActivity, type ChatDelta, type ChatGitEvent, type ChatLive, type ChatLoadNotice, type ChatMemoryNotice, type ChatMessage, type ChatResourcesNotice, type ChatQueueItem, type ChatStatus, type ChatSubagent, type ChatTerminal, type ChatSummary, type ChatOverview, type ChatUsage, type ChatContextCanvas, type ChatContextDoc, type ChatContextLink, type ContextEntity, type ChatFromChat, type ChatPlace, type ChatScopeKind, type ChatFiledAction, type PrototypePrefs, type QueueReason, TOOL_TEXT_MAX, joinAsks, waitsOn } from "@yard/shared/contract";
import { fragmentToMarkdown } from "@yard/shared/doc";
import type { AgentTerminalParams, AgentTurnParams, LoadPolicy, RemoteSessionParams, RootRef, RunnerCapabilities } from "@yard/shared/protocol";
import { REMOTE_SESSION_RUNNER_VERSION } from "@yard/shared/protocol";
import type * as Y from "yjs";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, ne, notInArray, or, sql } from "drizzle-orm";
import { agentLimitSnapshot, agentUsage, agentUsageLimit, boxOomKill, canvasSheet, chat, chatMessage, type ChatCliSession, type ChatMessageMeta, type ChatSessionSeen, chatQueue, type DraftMonitorsChoice, container, containerRepo, goal, org, repo, runner, type StoredBackground, type TurnMode, user, userPreference, workspace, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { ResolvedAgent } from "../agents.ts";
import { BOX_SESSION_TTL } from "../box-session.ts";
import type { RunnerStreamHandle } from "../link-registry.ts";
import { redact } from "../redact.ts";
import { canvasPlace, docsPlace, otherTabs, sheetPlace } from "../sheets.ts";
import { runnerKind, sheetAccess, visibleSheets, workspaceAccess } from "../workspace-scope.ts";
import { containerLimitsOf, limitsOf } from "../workspaces.ts";
import { describeMonitors, describeStats, existingMonitorLines, monitorLine, monitorRefs, type StatsRead, statsReadLine } from "../monitors/context.ts";
import { BlockChats } from "./block-chats.ts";
import { byTab, defaultContext, givenOfSheet, turnContext, type TabBlock } from "./context.ts";
import { DocsHost, snapshotOf } from "./context-host.ts";
import { conversationContext } from "./conversation-context.ts";
import { entitiesOfBody } from "./entities/of-body.ts";
import { Investigations } from "./investigations.ts";

import { attachmentPaths, refreshLive } from "../container-attachments.ts";
import { readQuickStart } from "../quick-start.ts";
import { activeMods, featuresOff, type ModPlace } from "../mods/catalog.ts";
import { loadProjectMods } from "../mods/project-mods.ts";
import { buildPrompt, type PromptActionTools, type PromptMods, type PromptModSuggest, type PromptCrew, type PromptLibrary, type PromptLink, type PromptWhere, type PromptEnvironment, type PromptInput, type PromptInvestigation, type PromptRepo, steerMessage } from "./prompt.ts";
import { requestedBy } from "../requested-by.ts";
import { agentSlug } from "../crew.ts";
import { familyOf, relationOf } from "../sub-projects.ts";

export type ChatRow = typeof chat.$inferSelect;
type MessageRow = typeof chatMessage.$inferSelect;
type QueueRow = typeof chatQueue.$inferSelect;
type UserRow = { id: string; name: string; email: string };

const PAGE = 60;
/** How long All chats waits for the documents that keep doc titles before it lists doc chats unnamed. */
const DOC_TITLES_WAIT_MS = 3000;
/** Runners from this version on apply `yard-canvas file`, `place` and `docs`: the prompt tells the agent to file things only then. */
const MIN_FILING_VERSION = "0.28.0";
/** Runners from this version read ```question fences in docs, so a doc chat's agent is told to ask in the doc. */
const MIN_DOC_QUESTION_VERSION = "0.31.0";
const HISTORY_MESSAGES = 12;
const HISTORY_CHARS = 1500;
/** What "Summarize and continue" reads of a chat (`transcript`): at most this many messages and characters, the newest. */
const TRANSCRIPT_MESSAGES = 200;
const TRANSCRIPT_CHARS = 120_000;
/** Characters of one message the transcript keeps. */
const TRANSCRIPT_MESSAGE_CHARS = 8_000;
/** How many chats up a chain of forks the quoted history reaches. */
const FORK_DEPTH = 8;
const MAX_ACTIVITY = 300;
/** Characters of tool input and output one turn keeps, in all; past it, steps are kept without them. */
const MAX_TOOL_TEXT = 200_000;
/** Subagents one turn keeps track of. */
const MAX_SUBAGENTS = 50;
/** Runners from this version write a message into a running turn (`user_message`). */
const MIN_STEER_VERSION = "0.17.0";
/** How long a steer waits for the runner to say the message went in; past it, the message stays queued. */
const STEER_TIMEOUT_MS = 5_000;
/** How long a turn whose runner dropped off waits for it to come back before it ends as interrupted. */
const TURN_RECONNECT_MS = 5 * 60_000;
/** Runners from this version keep a turn running through a dropped link and let a new stream attach to it. */
const MIN_REATTACH_VERSION = "0.10.0";
/** Runners from this version keep each chat's CLI transcripts between turns, so a turn can resume the chat's CLI session. */
export const MIN_CLI_SESSION_VERSION = "0.35.0";
/**
 * Runners from this version wait for a terminal session's CLI before typing into it and interrupt it on Stop: a
 * person's own chat turns run in the chat's terminal session (`CHAT_TERMINAL_AGENTS`).
 */
export const MIN_TERMINAL_TURN_VERSION = "0.36.0";
/** Runners from this version have `yard crew` in their boxes: the prompt offers it only then. */
export const MIN_CREW_VERSION = "0.40.0";
/** Runners from this version have `yard agent call|list` in their boxes: the prompt offers calling agents by name only then. */
export const MIN_AGENT_CALL_VERSION = "0.59.0";
/** A terminal session started for a turn, before anyone looks at it: the first viewer gives it its own size. */
const TURN_TERMINAL_SIZE = { cols: 120, rows: 32 };
/** What the chat says once the agent's terminal session ended. */
export const TERMINAL_ENDED = "Terminal session ended. The next message carries on from here.";
/** The line, with why the session ended (`(why)` after "ended"). */
const terminalEnded = (why: string) => TERMINAL_ENDED.replace("ended.", `ended${why}.`);
/**
 * A prompt Yard built (`prompt.ts` heads each with its mode), as a terminal's transcript records it, maybe inside Claude
 * Code's `<pasted_content>` wrapper: Yard typed it in, and the chat has its message already.
 */
const YARD_PROMPT = /^\s*(?:<pasted_content id="[^"]*">\s*)?<!-- yard:mode=/;
/** How many times in a row Yard carries on a chat's turn by itself after it was cut off. */
const MAX_AUTO_RESUMES = 3;
/** At most one rewrite of a turn's "queued for load" line per this long: its place changes with every turn that starts. */
const LOAD_NOTICE_MS = 3_000;
/** Memory kills in the same chat this close together are one line, rewritten as more come. */
const MEMORY_MERGE_MS = 10_000;

/** The chat line for memory kills: the last one's command, limit and peak, and how many there were. */
export function memoryText(notice: ChatMemoryNotice): string {
	const count = notice.count ?? 1;
	return `${memoryKillText(notice)}${count > 1 ? ` ${count} processes were killed within a few seconds.` : ""}`;
}

/** How often held turns are checked for an account whose usage reset. */
const USAGE_SWEEP_MS = 30_000;

/** A queued chat message, not held and not a "carry on": one that can be pushed into a running turn. */
const steerableItem = (item: QueueRow) => !!item.text.trim() && !item.resumesTurnId && !item.heldBy && item.mode === "chat" && !item.fromContainerId && !item.fromChat?.agentId;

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

/** The newest messages of `history` that fit in `chars` characters together; the oldest go first. */
function withinBudget<T extends { text: string }>(history: T[], chars: number): T[] {
	let total = 0;
	let start = history.length;
	while (start > 0 && total + history[start - 1]!.text.length <= chars) total += history[--start]!.text.length;
	return history.slice(start);
}

/** How a message held for a person's choice names its limit in `chat_queue.held_by`: the reset does not start it. */
const ASK_PREFIX = "ask:";

function askText(resetsAt: Date | null): string {
	const when = resetsAt ? ` Usage comes back ${resetsAt.toISOString().slice(0, 16).replace("T", " ")} UTC.` : "";
	return `Everyone who could take this message is out of AI usage.${when} It waits until you pick another agent or press Resume.`;
}

function usageText(resetsAt: Date | null): string {
	const when = resetsAt ? ` It resets ${resetsAt.toISOString().slice(0, 16).replace("T", " ")} UTC, and waiting messages start again by themselves then.` : " Press Resume once usage is available again.";
	return `Your AI usage limit was reached. This message is waiting and will start when usage is available again.${when}`;
}

/** Runners from this version find, follow and stop the processes a turn leaves in its box. */
const MIN_BACKGROUND_VERSION = "0.15.0";

/** A stored background entry as the chat shows it. */
const shownBackground = ({ mode: _m, userId: _u, ...p }: StoredBackground): ChatBackgroundProcess => p;
const runningBackground = (list: StoredBackground[]) => list.filter((p) => p.state === "running");
/** A shell the CLI keeps open in its own turn (`<turnId>:task:<id>`), rather than a process left in the box. */
const isCliShell = (p: { id: string }) => p.id.includes(":task:");
/** The list without the CLI shells of turns that are gone: only the live turn (if any) still has its CLI to end them. */
const withoutStaleShells = <T extends { id: string; turnId: string }>(list: T[], liveTurnId: string | null) => list.filter((p) => !isCliShell(p) || p.turnId === liveTurnId);

/** "3 s", "12 min", "2 h 5 min". */
export function durationText(ms: number): string {
	const s = Math.max(0, Math.round(ms / 1000));
	if (s < 60) return `${s} s`;
	const m = Math.floor(s / 60);
	if (m < 60) return `${m} min`;
	return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

const clock = (iso: string) => `${iso.slice(11, 16)} UTC`;
const commandText = (command: string) => `\`${command.length > 120 ? `${command.slice(0, 119)}…` : command}\``;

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
const RESUME_LINES = ["The agent was interrupted and carries on where it left off.", "The background work ended. The agent picks up its result."];

/** What the agent is told when it carries on a turn that was cut off. */
/** What the chat says of a turn cut off when nothing more is known of why. */
const LOST_CONNECTION = "The computer lost its connection";
const RESUME_MESSAGE = "Your previous turn was cut off before it finished (the computer lost its connection, or the workspace moved to another computer). Carry on where you left off: check git status in the worktrees and your todo list, finish what is left, and do not redo finished work.";

interface LiveTurn {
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
	/** Where the turn runs, that runner's version, and what it was started with: what a stream after a dropped link needs. */
	runnerId: string | null;
	runnerVersion: string | null;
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
	/** Queued messages that were steered into this turn (the ids `send` answered for them). */
	steered: string[];
	/** Background work still running in the chat after this turn (its own, and what earlier turns left). */
	background: ChatBackgroundProcess[];
}

/**
 * The reply as it is kept: a turn that was given stats ends with the line that says what it was given and what was
 * left out. The API writes it, whatever the model wrote; a turn that was sent to no model (it never started) gets none.
 */
/** Where each block of a document of docs is filed now: its folder, or null for none (or still in Uploads). */
function filedFolders(doc: Y.Doc): Map<string, string | null> {
	return new Map(readBlocks(doc).map((b) => [b.id, b.filed !== false && b.folder ? b.folder : null]));
}

/** A document that keeps docs, as the prompt describes it: its docs and their files, its folders, and its filing rules. */
function docsLibrary(doc: Y.Doc, prefix: string, workspaceRules?: string): PromptLibrary | null {
	if (!keepsDocs(doc)) return null;
	const docs = readDocs(doc);
	const slugs = docSlugs(docs);
	const blocks = readBlocks(doc);
	return {
		docs: docs.map((d) => ({ id: d.id, title: d.title || "Untitled", file: `${prefix}docs/${slugs.get(d.id)}.md` })),
		folders: folderCounts(blocks),
		uploads: blocks.filter((b) => b.filed === false && !b.archived).length,
		// The rules are the workspace's (set on its Uploads page); a doc from before that keeps its own until they are set.
		filingRules: workspaceRules?.trim() || readSettings(doc).filingRules?.trim() || DEFAULT_FILING_RULES,
	};
}

function withStatsLine(turn: Pick<LiveTurn, "statsRead" | "started">, text: string): string {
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
	/** Changes of the project's review digest asked about: described to the agent from the digest. Only in a project. */
	reviewChanges?: { repo: string; changeId: string }[];
	/** Context blocks of any tab, beside `contextBlockIds`: each is read from its own tab's document, when the sender may open it. */
	contextBlocks?: TabBlock[];
	/** The doc the message was written in: a chat with no doc yet is stored with it, in the document `sheetId` when that keeps docs (the caller checked it). */
	docId?: string;
	/** Docs given as context, whole or by section. */
	contextDocs?: ChatContextDoc[];
	/** Canvases given whole as context. */
	contextCanvases?: ChatContextCanvas[];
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
 * their columns. A chat with none of them (`id` null) is one `convertOldChats` has not reached: it becomes a project.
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
	return { scope: "project", id: null };
}

/** The refusal wherever something asks for the workspace's own chat: conversations start as projects now. */
export const workspaceChatGone = (): RequestError => new RequestError(410, "workspace_chat_removed", "The workspace has no chat of its own any more. Start a project, or write to one with `yard project message`.");

/**
 * Chats with agents. Every message is queued; the queue drains one turn at a
 * time per chat. A turn is one run of an agent CLI on the workspace's runner:
 * the API builds the prompt, relays what comes back to everyone watching, and
 * stores the result. Nothing of the agent runs here.
 */

/** The model a turn ran: what the CLI said it ran ("auto"/"default" say nothing), beating the alias it was given, or none for the CLI's default. */
function ranModel(turn: { reportedModel: string | null; agent: { model: string | null } | null }): string | null {
	return (turn.reportedModel && !/^(auto|default)$/i.test(turn.reportedModel) ? turn.reportedModel : null) ?? turn.agent?.model ?? turn.reportedModel ?? null;
}

/** The model a reply names: the one picked (as the picker calls it), else, for the CLI's default (Codex), the one it said it ran. */
function shownModel(turn: { reportedModel: string | null; agent: { model: string | null } | null }): string | null {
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
 * it runs on the provider and account that session belongs to. A runner too old to keep them gets neither: every turn
 * is a fresh session there, as before (the prompt carries the conversation either way).
 */
export function cliSessionParams(row: Pick<ChatRow, "id" | "cliSession"> & { cliSessions?: ChatRow["cliSessions"] }, agent: Pick<ResolvedAgent, "provider" | "accountId" | "agentId">, runnerVersion: string | null, phase: number | null = null): { chatId?: string; resume?: string } {
	if (!runnerVersion || compareVersions(runnerVersion, MIN_CLI_SESSION_VERSION) < 0) return {};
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

export class ChatEngine {
	private readonly live = new Map<string, LiveTurn>();
	/** Turns Yard carried on by itself in a row, by chat: a turn that keeps getting cut off stops being carried on. */
	private readonly resumes = new Map<string, number>();
	/** Chats whose turn an update someone asked for cuts off, by the runner: they carry on once it is back (`markForResume`). */
	private readonly forcedResume = new Map<string, string>();
	/** Projects being set up: their chats' messages wait until `releaseSetup`. */
	private readonly settingUp = new Set<string>();
	/** The "Retrying when the runner is back (attempt N of 3)" line of each chat whose turn is being carried on, rewritten in place. */
	private readonly attemptLines = new Map<string, string>();
	/** Why each of those chats' turn was cut off, as its attempt line says it (`cutOffCause`). */
	private readonly attemptCauses = new Map<string, string>();
	/** Turns stopped while their runner was away: the runner is told to stop them too when it is back. */
	private readonly orphans = new Map<string, LiveTurn>();
	private readonly starting = new Set<string>();
	/** The last fall-through each chat said (`noteFallthrough`). */
	private readonly fellThrough = new Map<string, string>();
	/**
	 * "Open in terminal" asked while a headless turn runs: the turn goes on to its end (its reply is posted), then the
	 * terminal session opens on the owner's account, resuming the CLI session the turn wrote, before the queue goes on.
	 * Kept in memory: an API restart forgets it, and the person opens the terminal again.
	 */
	private readonly terminalAfter = new Map<string, { owner: UserRow; agent: ResolvedAgent; size: { cols: number; rows: number } }>();
	/** The workspace of each chat in `starting`. */
	private readonly startingWs = new Map<string, string>();
	/** The container of each chat in `starting`. */
	private readonly startingIn = new Map<string, string | null>();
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
	/** An app change of a message was saved or skipped (the goal driver carries its goal on). */
	readonly appsRecorded: ((chat: ChatRow) => void)[] = [];

	/** What blocks show of their own chats. */
	readonly blocks: BlockChats;
	/** Investigations: tabs whose own chat answers a question (their state follows the chat's turns). */
	readonly investigations: Investigations;

	constructor(private readonly deps: AppDeps) {
		// An agent's terminal that goes (its owner can no longer edit the workspace): its session ends too.
		deps.terminalClosed.push((record) => {
			const turn = record.agent ? this.live.get(record.agent.chatId) : undefined;
			if (turn?.terminal?.recordId === record.id && !turn.finished) void this.endTerminal(turn.chat);
		});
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
	 * Chats still following background work have their runner watch it again (it restarted, or the API did and missed
	 * its reports). A runner too old to know the work is taken as having nothing left: the agent resumes.
	 */
	private async watchBackground(workspaceIds: string[]): Promise<void> {
		const { db, links } = this.deps;
		const rows = await db
			.select({ chat, slug: container.slug, runnerId: workspace.runnerId })
			.from(chat)
			.innerJoin(workspace, eq(workspace.id, chat.workspaceId))
			.leftJoin(container, eq(container.id, chat.containerId))
			.where(and(inArray(chat.workspaceId, workspaceIds), isNull(chat.closedAt), sql`jsonb_array_length(${chat.background}) > 0`));
		for (const { chat: fetched, slug, runnerId } of rows) {
			if (this.live.has(fetched.id)) continue;
			// No live turn: its CLI's shells went with it and nobody is left to end them.
			const row = await this.dropShells(fetched, isCliShell);
			const turnIds = [...new Set(runningBackground(row.background).filter((p) => !isCliShell(p)).map((p) => p.turnId))];
			if (!turnIds.length || !runnerId) {
				await this.onBackgroundReport(row, null, []);
				continue;
			}
			const version = links.version(runnerId);
			try {
				if (version && compareVersions(version, MIN_BACKGROUND_VERSION) < 0) throw new Error("runner too old");
				await links.call(runnerId, "agent.background.watch", { workspaceId: row.workspaceId, ...(slug ? { container: slug } : {}), turnIds }, { timeoutMs: 15_000 });
			} catch (err) {
				console.warn(JSON.stringify({ tag: "background_watch_unavailable", chatId: row.id, error: String(err) }));
				for (const turnId of turnIds) await this.onBackgroundReport(row, turnId, []);
			}
		}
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

	/** `containerId` may be several containers' ids: their chats, all together. */
	private scopeWhere(workspaceId: string, containerId: string | readonly string[] | null, canvasId?: string | null) {
		// A child thread or a second opinion is listed under its parent, not among the place's chats.
		// A canvas's chats: the ones made for that canvas, whole canvas and all its tabs.
		if (canvasId && !containerId) return and(eq(chat.kind, "main"), eq(chat.workspaceId, workspaceId), isNull(chat.containerId), eq(chat.sheetId, canvasId), eq(chat.scope, "canvas"), isNull(chat.blockId));
		// A block's own chat is not one of the place's chats: it is reached through its block (`ofBlock`). Nor is an
		// investigation's, which is bound to its record (`ofSheet`). A doc's kept in a document of its own is (`scope` doc).
		// A conversation's agent chat is reached through its conversation (`ensureConversationChat`).
		return and(eq(chat.kind, "main"), eq(chat.workspaceId, workspaceId), containerId ? (typeof containerId === "string" ? eq(chat.containerId, containerId) : inArray(chat.containerId, [...containerId])) : isNull(chat.containerId), isNull(chat.blockId), containerId ? isNull(chat.sheetId) : or(isNull(chat.sheetId), eq(chat.scope, "doc")), or(isNull(chat.scope), ne(chat.scope, "conversation")));
	}

	/** This person's agent chat for a direct message or a channel: made the first time they ask an agent there. */
	async ensureConversationChat(workspaceId: string, conversationId: string, userId: string): Promise<ChatRow> {
		const { db } = this.deps;
		const where = and(eq(chat.kind, "main"), eq(chat.workspaceId, workspaceId), eq(chat.scope, "conversation"), eq(chat.conversationId, conversationId), eq(chat.userId, userId), isNull(chat.closedAt));
		const [existing] = await db.select().from(chat).where(where).orderBy(desc(chat.createdAt)).limit(1);
		if (existing) return existing;
		const [made] = await db.insert(chat).values({ workspaceId, userId, scope: "conversation", conversationId }).returning();
		this.announceChat(made!);
		return made!;
	}

	private blockWhere(workspaceId: string, sheetId: string | null, blockId: string) {
		return and(eq(chat.workspaceId, workspaceId), eq(chat.blockId, blockId), sheetId ? eq(chat.sheetId, sheetId) : isNull(chat.sheetId), isNull(chat.closedAt));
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
		if (doc) this.announceChat(made!);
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

	private readonly ensuring = new Map<string, Promise<ChatRow>>();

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
	private async docTitles(workspaceId: string, rows: readonly ChatRow[]): Promise<Map<string, string>> {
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

	/** Tells everyone in the workspace a chat exists or changed hands, so their tabs follow. */
	private announceChat(row: ChatRow): void {
		// A block's chat is no tab: its block hears of it instead (`blockChatChanged`). An investigation's is its tab's,
		// unless it answers in a doc: then it is one of that doc's chats.
		if (row.blockId || (isSheetChat(row) && !row.docId)) return;
		void this.summary(row)
			.then((summary) => this.publish(row, "chat.created", summary))
			.catch(() => {});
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
	private async familyForPrompt(ctr: typeof container.$inferSelect): Promise<PromptInput["family"] | undefined> {
		const { db } = this.deps;
		const family = await familyOf(db, ctr);
		if (!family.parent && !family.siblings.length && !family.children.length) return undefined;
		const member = async (r: typeof container.$inferSelect) => {
			const [link] = await db.select({ branch: containerRepo.branch }).from(containerRepo).where(and(eq(containerRepo.containerId, r.id), eq(containerRepo.mode, "worktree"))).limit(1);
			return { slug: r.slug, title: r.title, status: r.unstarted ? "not started" : r.agentState === "running" ? "working" : r.status, branch: link?.branch ?? null };
		};
		return { parent: family.parent ? await member(family.parent) : null, siblings: await Promise.all(family.siblings.map(member)), children: await Promise.all(family.children.map(member)) };
	}

	private async projectsFromCards(row: ChatRow): Promise<{ messageId: string; card: string; id: string; slug: string; title: string; status: string }[]> {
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

	private async historyOf(row: ChatRow, limit: number): Promise<MessageRow[]> {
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
	private async turnSender(row: ChatRow, seq: number): Promise<string | null> {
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

	/** A turn of the chat runs or is about to. A terminal session whose CLI waits for the next message is not one. */
	isRunning(chatId: string): boolean {
		const turn = this.live.get(chatId);
		return (!!turn && !this.idleSession(turn)) || this.starting.has(chatId);
	}

	/** A terminal session that takes turns, its CLI waiting for the next message: it keeps nothing from going on. */
	private idleSession(turn: LiveTurn): boolean {
		return this.takesTurns(turn) && !turn.terminal.busy;
	}

	/**
	 * Everything about a chat, its text included, goes to the chat's own channel `chat:<id>`, which the hub opens only
	 * to people who may open the chat (`chatAccess`). The workspace channel only hears
	 * that a chat changed (`chatNotice`): ids, a status, counts, never text.
	 */
	private publish(row: ChatRow, name: "chat.delta" | "chat.message" | "chat.status" | "chat.queue" | "chat.created" | "chat.closed" | "chat.background", payload: unknown): void {
		this.deps.broker.publish(`chat:${row.id}`, name, payload);
		const notice = chatNotice(row, name, payload);
		if (notice) this.deps.broker.publish(`ws:${row.workspaceId}`, name, notice);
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

	private toLive(turn: LiveTurn): ChatLive {
		return { turnId: turn.turnId, text: turn.text, activity: turn.activity, subagents: turn.subagents, todos: turn.todos, queuedPosition: turn.queuedPosition, queuedReason: turn.queuedPosition === null ? null : turn.queuedReason, load: turn.queuedPosition === null ? null : turn.queuedLoad, startedBy: turn.userId, canSteer: this.steerRefusal(turn) === null, ...(turn.terminal ? { terminal: { terminalId: turn.terminal.recordId, busy: !!turn.terminal.busy } } : {}) };
	}

	async queue(chatId: string): Promise<ChatQueueItem[]> {
		const rows = await this.deps.db.select().from(chatQueue).where(eq(chatQueue.chatId, chatId)).orderBy(asc(chatQueue.createdAt), asc(chatQueue.id));
		const names = await this.names(rows.map((r) => r.userId));
		return rows.map((r) => ({ id: r.id, chatId: r.chatId, author: { id: r.userId, name: names.get(r.userId) ?? "Someone" }, text: r.resumesTurnId ? (r.text.startsWith(CARRY_ON_MARK) ? "Carry on with the open must-haves" : r.text ? "Pick up the background work's result" : "Carry on after the interruption") : r.text || (r.mode === "implement" ? "Work on the spec" : r.mode === "spec-draft" ? "Write the spec" : ""), held: !!r.heldBy, steerable: steerableItem(r), editable: !r.resumesTurnId, createdAt: r.createdAt.toISOString() }));
	}

	async state(row: ChatRow): Promise<Chat> {
		const fresh = (await this.byId(row.id)) ?? row;
		const turn = this.live.get(row.id);
		const { owner, forkedFrom, blockId, sheetId, blockTitle, docId, scope, scopeId } = await this.summary(fresh);
		return { id: fresh.id, workspaceId: fresh.workspaceId, containerId: fresh.containerId, owner, kind: fresh.kind, parentChatId: fresh.parentChatId, stepId: fresh.stepId, sourceSeq: fresh.sourceSeq, forkedFrom, blockId, sheetId, blockTitle, docId, scope, scopeId, status: fresh.status, terminalPending: this.terminalAfter.has(row.id), ...(await this.messages(row.id)), queue: await this.queue(row.id), live: turn ? this.toLive(turn) : null, background: fresh.background.map(shownBackground) };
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
		if ("saved" in record || "skipped" in record) for (const hook of this.appsRecorded) hook(row);
		return message;
	}

	/** The chat's status, and whether a terminal session opens once its turn is over (`terminalPending`). */
	private publishStatus(row: ChatRow, status: ChatStatus): void {
		this.publish(row, "chat.status", { chatId: row.id, containerId: row.containerId, ...(row.blockId ? { blockId: row.blockId } : {}), status, ...(status === "running" ? { mode: this.live.get(row.id)?.mode ?? null } : {}), ...(this.terminalAfter.has(row.id) ? { terminalPending: true } : {}) });
	}

	private async setStatus(row: ChatRow, status: ChatStatus): Promise<void> {
		await this.deps.db
			.update(chat)
			.set({ status, turnId: status === "running" || status === "background" || status === "terminal" ? (this.live.get(row.id)?.turnId ?? null) : null })
			.where(eq(chat.id, row.id));
		this.publishStatus(row, status);
		for (const hook of this.statusChanged) await hook(row, status).catch((err) => console.error(JSON.stringify({ tag: "chat_status_hook_failed", error: String(err) })));
	}

	/**
	 * Where the person was when they sent this message, for the prompt: the page kind they report, the canvas tab on
	 * screen with its sibling tabs, and what else the workspace holds by kind. Read per message and never stored with the chat.
	 */
	/**
	 * Things attached from outside the chat's place, as the prompt names them: a project, goal or repository is looked up
	 * in this workspace (one of another workspace, or gone, is left out); anything else is named by its label.
	 */
	private async linksOf(workspaceId: string, links: ChatContextLink[]): Promise<PromptLink[]> {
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

	private async whereOf(userId: string, workspaceId: string, location: ChatPlace | null, place: { sheetId: string | null; name: string; prefix: string } | null, home: { prefix: string } | null, library: PromptLibrary | null, scoped: boolean): Promise<PromptWhere> {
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
			.values({ ...(input.id ? { id: input.id } : {}), chatId: row.id, userId: sender.id, text: input.text, mode, contextBlockIds: input.contextBlockIds ?? [], contextBlocks: row.containerId ? [] : (input.contextBlocks ?? []).map((ref) => ({ sheetId: ref.sheetId ?? null, blockId: ref.blockId })), sheetId: row.containerId ? null : row.blockId || isSheetChat(row) || row.scope ? row.sheetId : (input.sheetId ?? null), attachments: input.attachments ?? [], provider: input.provider ?? null, model: input.model ?? null, effort: input.effort ?? null, workspaceAgentId: input.agentId ?? null, accountId: input.accountId ?? null, ruleId: input.ruleId ?? null, fromContainerId: input.fromContainerId ?? null, fromChat: input.fromChat ?? null, place: row.containerId || row.blockId || isSheetChat(row) ? null : (input.place ?? null), location: row.containerId || row.blockId || isSheetChat(row) ? null : (input.location ?? null), draftMonitors: row.blockId || isSheetChat(row) ? null : (input.draftMonitors ?? null), monitorIds: row.blockId ? [] : (input.monitorIds ?? []), statIds: row.containerId || row.blockId ? [] : (input.statIds ?? []), allStats: row.containerId || row.blockId ? false : !!input.allStats, reviewChanges: row.containerId ? (input.reviewChanges ?? []) : [], contextDocs: row.containerId || !input.contextDocs?.length ? null : input.contextDocs, contextCanvases: row.containerId || !input.contextCanvases?.length ? null : input.contextCanvases, contextLinks: input.contextLinks?.length ? input.contextLinks : null, context: input.context?.length ? input.context : null, contextPaths: input.contextPaths?.length ? input.contextPaths : null, prototypePrefs: input.prototypePrefs && Object.keys(input.prototypePrefs).length ? input.prototypePrefs : null, added: row.containerId && (input.added?.blockIds.length || input.added?.repos.length) ? input.added : null })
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
	private async queueResume(row: ChatRow, input: { userId: string; mode: TurnMode; turnId: string; provider?: QueueRow["provider"]; model?: string | null; effort?: string | null; agentId?: string | null; accountId?: string | null; ruleId?: string | null; at: Date; fromContainerId?: string | null }, always = false): Promise<boolean> {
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

	/** The turn of this chat that waits in its runner's queue: its place there, or null when nothing waits. */
	queuedPosition(chatId: string): number | null {
		const turn = this.live.get(chatId);
		return turn && !turn.finished && !turn.cancelled ? turn.queuedPosition : null;
	}

	// ---- terminal sessions ---------------------------------------------------------------

	/** The chat's live terminal session, when its agent runs in one. */
	terminalOf(chatId: string): { terminalId: string } | null {
		const turn = this.live.get(chatId);
		return turn?.terminal && !turn.finished ? { terminalId: turn.terminal.recordId } : null;
	}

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
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		const [ctr] = row.containerId ? await db.select().from(container).where(eq(container.id, row.containerId)) : [];
		if (!ws?.runnerId || ws.status !== "ready" || !links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline.");
		if (row.containerId && (!ctr || ctr.deletedAt)) throw new RequestError(404, "container_not_found", "This project no longer exists.");
		if (ctr?.closedAt) throw new RequestError(409, "container_closed", "This project is closed. Reopen it to keep working.");
		const version = links.version(ws.runnerId);
		if (!version || compareVersions(version, MIN_CLI_SESSION_VERSION) < 0) throw new RequestError(409, "runner_update_required", `This computer (${version ?? "unknown"}) is too old to run the agent in a terminal. Update it to ${MIN_CLI_SESSION_VERSION} or later.`);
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
	private async startSession(row: ChatRow, owner: { id: string; name: string; email: string }, agent: ResolvedAgent, ws: typeof workspace.$inferSelect, ctr: typeof container.$inferSelect | undefined, size: { cols: number; rows: number }, busy = false): Promise<LiveTurn> {
		const { db, links, agents, githubUsers } = this.deps;
		const runnerId = ws.runnerId!;
		const version = links.version(runnerId);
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
				...cliSessionParams(row, turn.agent, version, (turn.phase = ctr?.progress?.currentPhase ?? null)),
				terminalId: ptyId,
				cols: size.cols,
				rows: size.rows,
			};
			Object.assign(turn, { runnerId, runnerVersion: version, params });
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
	 * The chat's terminal session takes its turns (a runner from `MIN_TERMINAL_TURN_VERSION`): queued messages are typed
	 * into it with their prompt, one at a time, and Stop interrupts its CLI rather than ending it.
	 */
	private takesTurns(turn: LiveTurn | undefined): turn is LiveTurn & { terminal: NonNullable<LiveTurn["terminal"]>; stream: RunnerStreamHandle } {
		return !!turn?.terminal && !turn.finished && !turn.cancelled && !!turn.stream && compareVersions(turn.runnerVersion ?? "0.0.0", MIN_TERMINAL_TURN_VERSION) >= 0;
	}

	/**
	 * A queued message a terminal session can take: the chat owner's own message in a chat of theirs (not a block's or
	 * an investigation's), and not a spec or an implementation, Yard's own carrying on, or another project's or chat's.
	 */
	private terminalItem(row: ChatRow, item: QueueRow): boolean {
		return item.mode === "chat" && !!row.userId && item.userId === row.userId && !item.resumesTurnId && !item.fromContainerId && !item.fromChat && !row.blockId && !isSheetChat(row) && !item.text.startsWith(REVIEW_EXPLAIN_MARK) && !item.text.startsWith(DIFF_REVIEW_MARK);
	}

	/** The message starts the chat's terminal session and runs in it: one it can take, on an agent `CHAT_TERMINAL_AGENTS` names and a runner that takes turns there. */
	private startsTerminal(row: ChatRow, item: QueueRow, agent: ResolvedAgent, runnerId: string): boolean {
		const version = this.deps.links.version(runnerId);
		return this.terminalItem(row, item) && !!agent.accountId && capabilitiesOf(agent.provider).terminal && this.deps.env.CHAT_TERMINAL_AGENTS.includes(agent.provider) && !!version && compareVersions(version, MIN_TERMINAL_TURN_VERSION) >= 0;
	}

	/** A turn's prompt, typed into the chat's terminal session: its CLI is busy with it until `turn_end`. */
	private typePrompt(session: LiveTurn, prompt: string): void {
		session.stream?.write({ type: "user_message", text: prompt });
		if (session.terminal?.busy) return;
		this.setBusy(session, true);
	}

	/** The terminal session's CLI started or finished answering. Once it is done, the next queued message goes in. */
	private setBusy(turn: LiveTurn, busy: boolean): void {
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

	/** A turn's state, empty. */
	private newTurn(row: ChatRow, userId: string, mode: TurnMode, item: QueueRow | null): LiveTurn {
		return { turnId: newId("evc"), chat: row, mode, userId, agent: null, stream: null, runnerId: null, runnerVersion: null, params: null, reconnect: null, interrupted: false, blocks: [], partial: "", text: "", activity: [], subagents: [], toolText: 0, todos: [], queuedPosition: null, queuedReason: null, queuedLoad: null, item, loadNotice: null, holdForUsage: null, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: null }, limits: null, reportedModel: null, startedAt: Date.now(), error: null, cancelled: false, pausedForMove: false, finished: false, leftRunning: [], waitingOnShells: false, started: false, steers: new Map(), steering: Promise.resolve(), steeredIds: [] };
	}

	/** A chat message while the agent runs in a terminal: posted at once, and typed into the CLI rather than queued. */
	private async typeIntoTerminal(turn: LiveTurn, sender: UserRow, input: SendInput): Promise<ChatQueueItem> {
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
	private async postTerminalReply(turn: LiveTurn): Promise<void> {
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
	private finishTerminal(turn: LiveTurn, code: number): Promise<void> {
		if (turn.finished) return Promise.resolve();
		turn.finished = true;
		if (turn.reconnect) clearTimeout(turn.reconnect);
		turn.reconnect = null;
		turn.stream?.close();
		turn.events = (turn.events ?? Promise.resolve()).then(() => this.closeTerminal(turn, code));
		return Promise.resolve();
	}

	private async closeTerminal(turn: LiveTurn, code: number): Promise<void> {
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
	private dropTerminalRecord(turn: LiveTurn): void {
		const record = turn.terminal ? this.deps.terminals.get(turn.terminal.recordId) : undefined;
		if (!record) return;
		this.deps.terminals.remove(record.id);
		for (const fn of this.deps.terminalClosed) fn(record);
	}

	/**
	 * Terminal sessions that were live when the API stopped: the runner keeps them through a dropped link, so each is
	 * followed again once its workspace's runner is connected. One the runner no longer has ends as an exit does.
	 */
	private async reattachTerminals(workspaceIds: string[]): Promise<void> {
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
			Object.assign(turn, { runnerId: ws.runnerId, runnerVersion: links.version(ws.runnerId), params });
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

	/** Why no message can be pushed into this turn now; null when one can. */
	private steerRefusal(turn: LiveTurn | undefined): string | null {
		if (!turn || turn.finished || turn.cancelled || !turn.stream) return "The agent is not working on a turn now.";
		if (turn.terminal) return "The agent runs in a terminal: messages sent to the chat are typed into it.";
		if (!turn.started || turn.queuedPosition !== null) return "The turn is still waiting for the computer.";
		if (!capabilitiesOf(turn.agent?.provider).steering) return "This agent takes no messages while it works.";
		if (!turn.runnerVersion || compareVersions(turn.runnerVersion, MIN_STEER_VERSION) < 0) return "The computer is too old to pass a message into a running turn.";
		return null;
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
	private steered(turn: LiveTurn, item: QueueRow): Promise<void> {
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

	/** Whether a project's messages wait for its set-up to end. */
	isSettingUp(containerId: string | null): boolean {
		return !!containerId && this.settingUp.has(containerId);
	}

	private async drain(chatId: string): Promise<void> {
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
			const [ws] = await db.select({ runnerId: workspace.runnerId, status: workspace.status }).from(workspace).where(eq(workspace.id, row.workspaceId));
			if (!ws?.runnerId || ws.status !== "ready" || !links.isOnline(ws.runnerId)) return;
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
	private async openAfterTurn(row: ChatRow, after: { owner: UserRow; agent: ResolvedAgent; size: { cols: number; rows: number } }): Promise<void> {
		const { db } = this.deps;
		try {
			const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
			const [ctr] = row.containerId ? await db.select().from(container).where(eq(container.id, row.containerId)) : [];
			if (row.closedAt) throw new RequestError(409, "chat_closed", "This chat was closed.");
			if (row.containerId && (!ctr || ctr.deletedAt)) throw new RequestError(404, "container_not_found", "This project no longer exists.");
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

	/** What a queued message asked for, for the resolver. */
	private choiceOf(item: QueueRow): AgentChoice {
		return { provider: item.provider ?? undefined, model: item.model ?? undefined, effort: item.effort ?? undefined, agentId: item.workspaceAgentId ?? undefined, accountId: item.accountId ?? undefined, ruleId: item.ruleId ?? undefined };
	}

	/** Says once that a rule fell through to the next agent or account, and why: a line in the chat, not one per turn. */
	private async noteFallthrough(row: ChatRow, agent: ResolvedAgent): Promise<void> {
		const skipped = (agent.skipped ?? []).filter((s) => s.why === "signed_out" || s.why === "out_of_usage");
		const key = skipped.length ? `${agent.agentId ?? agent.provider}:${agent.accountId ?? ""}:${skipped.map((s) => `${s.name}/${s.why}`).join()}` : null;
		if (this.fellThrough.get(row.id) === (key ?? undefined)) return;
		if (!key) return void this.fellThrough.delete(row.id);
		this.fellThrough.set(row.id, key);
		const to = agent.agentName ?? AGENT_CATALOG.find((a) => a.provider === agent.provider)?.name ?? agent.provider;
		const why = skipped.map((s) => `${s.name} is ${s.why === "signed_out" ? "signed out" : "out of usage"}`).join(", ");
		await this.post(row, { role: "system", text: `${why}. ${to} takes this turn.`, meta: { crewFallthrough: { to, skipped } } });
	}

	private async startTurn(row: ChatRow, item: QueueRow): Promise<void> {
		const { db, links, rooms, agents, githubUsers } = this.deps;
		const turn = this.newTurn(row, item.userId, item.mode, item);
		const [sender] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, item.userId));
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		const [ctr] = row.containerId ? await db.select().from(container).where(eq(container.id, row.containerId)) : [];
		if (!sender || !ws) return;
		// Sent by another project's agent: that project, as the message is marked and the prompt names it.
		const [fromCtr] = item.fromContainerId ? await db.select().from(container).where(eq(container.id, item.fromContainerId)) : [];
		const [toCtr] = fromCtr && row.containerId ? await db.select().from(container).where(eq(container.id, row.containerId)) : [];
		const relation = fromCtr && toCtr ? relationOf(fromCtr, toCtr) : null;
		const fromProject = fromCtr ? { containerId: fromCtr.id, slug: fromCtr.slug, title: fromCtr.title, href: await this.deps.containers.href(fromCtr), ...(relation ? { relation } : {}) } : null;

		/** The chat's live terminal session, when it takes this turn. */
		let session: LiveTurn | null = null;
		let posted = false;
		const postUser = async (context: ChatMessageMeta["context"] = []) => {
			if (posted) return;
			posted = true;
			if (item.resumesTurnId && item.text.startsWith(CARRY_ON_MARK)) await this.post(row, { role: "system", text: "The agent carries on with what is still open.", meta: { mode: item.mode, resume: true } });
			else if (item.resumesTurnId && item.text) await this.post(row, { role: "system", text: RESUME_LINES[1]!, meta: { mode: item.mode, resume: true } });
			else if (item.resumesTurnId) await this.post(row, { role: "system", text: RESUME_LINES[0]!, meta: { mode: item.mode, resume: true } });
			// Yard's own request for the review brief's words: one line in the chat, not the digest it carries.
			else if (item.text.startsWith(REVIEW_EXPLAIN_MARK)) await this.post(row, { role: "system", text: "Yard asked the agent to explain the review digest.", meta: { mode: item.mode } });
			// The workspace's reviewer asked to read the diff: one line, not the request it carries.
			else if (item.text.startsWith(DIFF_REVIEW_MARK)) await this.post(row, { role: "system", text: "Yard asked the reviewer to read the diff and comment on its lines.", meta: { mode: item.mode } });

			else if (item.text.trim()) await this.post(row, { role: "user", userId: sender.id, text: item.text, fromAgentId: item.fromChat?.agentId, toAgentId: item.fromChat?.agentId ? item.workspaceAgentId : null, meta: { context, attachments: item.attachments, mode: item.mode, ...(fromProject ? { fromProject } : {}), ...(item.fromChat ? { fromChat: item.fromChat } : {}), ...(item.draftMonitors ? { draftMonitors: item.draftMonitors } : {}), ...(item.monitorIds.length ? { monitorIds: item.monitorIds } : {}), ...(item.statIds.length ? { statIds: item.statIds } : {}), ...(item.allStats ? { allStats: true } : {}), ...(item.reviewChanges.length ? { reviewChanges: item.reviewChanges } : {}), ...(item.contextDocs?.length ? { contextDocs: item.contextDocs } : {}), ...(item.contextCanvases?.length ? { contextCanvases: item.contextCanvases } : {}), ...(item.contextLinks?.length ? { contextLinks: item.contextLinks } : {}), ...(item.context?.length ? { given: item.context } : {}), ...(item.contextPaths?.length ? { givenPaths: item.contextPaths } : {}), ...(item.prototypePrefs ? { prototypePrefs: item.prototypePrefs } : {}) } });
			else if (item.mode === "implement") await this.post(row, { role: "system", text: `${sender.name} started work on the spec.`, meta: { mode: item.mode } });
		};

		try {
			if (ws.status !== "ready" || !ws.runnerId || !links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline.");
			if (row.containerId && (!ctr || ctr.deletedAt)) throw new RequestError(404, "container_not_found", "This project no longer exists.");
			if (ctr?.closedAt) throw new RequestError(409, "container_closed", "This project is closed. Reopen it to keep working.");
			turn.agent = await agents.resolve(sender.id, this.choiceOf(item), await agents.defaultsFor(ws, ctr));
			// Out of AI usage: it waits for the account rather than failing (and the runner never sees it).
			if (await this.holdIfLimited(row, item, usageKey(sender.id, turn.agent), turn.agent.noOneLeft)) return;
			// A checkout removed when its pull request merged comes back for a follow-up turn, as it does on Start.
			if (ctr) await this.deps.containers.restoreWorktrees(ctr).catch((err) => console.warn(JSON.stringify({ tag: "worktree_restore_failed", containerId: ctr.id, error: String(err instanceof Error ? err.message : err) })));
			// The chat's terminal session takes the turn: the one that lives (`drain` only gets here with one that can
			// take it), or one started for it. Another agent, account or model than the live session's ends that one,
			// and the message starts the next.
			const live = this.live.get(row.id);
			session = !row.remoteSession && this.takesTurns(live) ? live : null;
			if (session && (session.agent?.provider !== turn.agent.provider || session.agent?.accountId !== turn.agent.accountId || (session.agent?.model ?? null) !== (turn.agent.model ?? null))) {
				await db.insert(chatQueue).values(item);
				this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
				session = null;
				await this.endTerminal(row);
				return;
			}
			// A remote session (plan 20) runs headless on its computer, never in this runner's terminal.
			const viaTerminal = !row.remoteSession && (!!session || this.startsTerminal(row, item, turn.agent, ws.runnerId));

			// What the agent is told about: repositories, the selected blocks, the spec, and the conversation so far.
			let repos: PromptRepo[];
			if (ctr) {
				const rows = await db
					.select({ slug: sql<string>`coalesce(nullif(${containerRepo.dir}, ''), ${repo.slug})`, fullName: repo.fullName, branch: containerRepo.branch, base: containerRepo.base, mode: containerRepo.mode, readOnly: workspaceRepo.readOnly })
					.from(containerRepo)
					.innerJoin(repo, eq(repo.id, containerRepo.repoId))
					.leftJoin(workspaceRepo, and(eq(workspaceRepo.repoId, containerRepo.repoId), eq(workspaceRepo.workspaceId, ws.id)))
					.where(eq(containerRepo.containerId, ctr.id));
				// Files are linked on GitHub at the base branch: the project's own branch may not be pushed yet.
				repos = rows.map(({ base, readOnly, ...r }) => ({ ...r, readOnly: !!readOnly, linkBranch: base.replace(/^origin\//, "") }));
			} else {
				const rows = await db.select({ slug: repo.slug, fullName: repo.fullName, branch: sql<string>`coalesce(${workspaceRepo.branch}, ${repo.defaultBranch})`, readOnly: workspaceRepo.readOnly }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.status, "ready")));
				repos = rows;
			}
			// A workspace message takes its context from the sheet it was sent from (the first sheet when that one is gone or no longer theirs).
			// A block's own chat works on its block's tab, whoever writes in it.
			// An investigation's chat works on its own tab, like a block's chat.
			const investigates = isSheetChat(row);

			// A chat scoped to an item reads that item only: a canvas chat works on its canvas, whoever writes in it.
			const scoped = !ctr;
			const ownCanvas = !ctr && row.scope === "canvas";
			const fromSheet = row.blockId || investigates || ownCanvas ? row.sheetId : item.sheetId;
			const place = ctr ? null : ((fromSheet ? await sheetPlace(db, sender.id, ws.id, fromSheet) : null) ?? (await sheetPlace(db, sender.id, ws.id, null)));
			if (row.blockId && (place?.sheetId ?? null) !== (row.sheetId ?? null)) throw new RequestError(404, "sheet_not_found", "The tab this block is on is gone, or you may not open it.");
			if (investigates && place?.sheetId !== row.sheetId) throw new RequestError(404, "sheet_not_found", "The investigation's tab is gone, or you may not open it.");
			if (ownCanvas && (place?.sheetId ?? null) !== row.sheetId) throw new RequestError(404, "sheet_not_found", "The canvas of this chat is gone, or you may not open it.");
			const docId = ctr ? docIds.container(ws.id, ctr.slug) : (place?.docId ?? docIds.workspace(ws.id));
			const runnerId = ws.runnerId;
			// Context blocks named with their tab: those of this tab are picked like the others, the rest are read from their own tabs.
			const byPlace = ctr ? { own: item.contextBlockIds, others: [] } : byTab(place?.sheetId ?? null, item.contextBlockIds, item.contextBlocks);
			// A doc's or canvas's chat takes no block of another tab or canvas as context. A block's own chat (a prototype's,
			// a goal's) and an investigation read everything they are sent: what they were made from is their input.
			const picked = scoped && !investigates && !row.blockId ? { own: byPlace.own, others: [] } : byPlace;
			const repoPath = (slug: string) => (ctr ? (repos.some((r) => r.slug === slug) ? slug : null) : `repos/${slug}`);
			// Nothing picked for a message a person wrote in a workspace or project chat: the context is what their account says it
			// is then (`Preferences.context`). A selection wins over it; a block's own chat, an investigation, a turn that
			// writes or carries out a spec, one Yard starts itself and a message from another project's agent read what they always did.
			const unpicked = picked.own.length === 0 && picked.others.length === 0 && !item.contextCanvases?.length && !item.context?.length && !item.contextPaths?.length && item.monitorIds.length === 0 && item.statIds.length === 0 && !item.allStats;
			const chosen = unpicked && item.mode === "chat" && !row.blockId && !investigates && !scoped && !item.fromContainerId && !item.fromChat && !item.resumesTurnId && !item.draftMonitors;
			const [stored] = chosen ? await db.select({ prefs: userPreference.prefs }).from(userPreference).where(eq(userPreference.userId, sender.id)) : [];
			const unselected = defaultContext(stored?.prefs.context, !!ctr);
			const all = unselected === "all";
			// The document that keeps the docs of the place the message was sent from: the workspace's own, or one kept apart.
			const home = ctr || investigates ? null : await docsPlace(db, sender.id, ws.id, place?.sheetId ?? null);
			let library: PromptLibrary | null = null;

			// What the turn is given, as things: the resolver turns them into the files the agent reads (`resolveContext`).
			const homeSheet = ctr ? null : (place?.sheetId ?? null);
			const wsRepos = await db.select({ repoId: repo.id, slug: repo.slug }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
			const statsGiven = new Map<string, { path: string; text: string }>();
			const host = new DocsHost(
				async (sheetId) => {
					if (ctr) return sheetId === null ? rooms.read(docId, runnerId, (doc) => snapshotOf(doc, { sheetId: null, prefix: "", name: ctr.title })) : null;
					const at = await sheetPlace(db, sender.id, ws.id, sheetId);
					return at ? rooms.read(at.docId, runnerId, (doc) => snapshotOf(doc, { sheetId: at.sheetId, prefix: at.prefix, name: at.name })) : null;
				},
				{
					home: homeSheet,
					// The docs of the place first, then the workspace's own.
					docSheets: [...new Set([home?.sheetId ?? null, null])],
					...(ctr ? { copies: ctr.context } : {}),
					repos: wsRepos,
					// A task given to the turn: its text, and what is attached to it.
					rows: { db, workspaceId: ws.id, userId: sender.id, chatId: row.id },
					generate: async (ref, block) => {
						if (ref.kind === "conversation") return conversationContext(db, { userId: sender.id, workspaceId: ws.id }, ref);
						const kind = ref.kind === "block" ? block?.type : ref.kind;
						if (kind === "stat" || block?.type === "stat") {
							const cardId = block?.type === "stat" ? block.cardId : ref.id;
							if (!cardId) return null;
							if (statsGiven.has(cardId)) return statsGiven.get(cardId)!;
							const mine = await workspaceAccess(db, sender.id, ws.id);
							const given = mine ? await describeStats(this.deps, ws.id, new Set((await visibleSheets(db, sender.id, { workspaceId: ws.id, role: mine.role })).map((s) => s.sheet.id)), { statIds: [cardId] }) : null;
							const note = given?.notes[0];
							if (!given || !note) return null;
							turn.statsRead = { read: [...new Set([...(turn.statsRead?.read ?? []), ...given.read.read])], withheld: [...new Set([...(turn.statsRead?.withheld ?? []), ...given.read.withheld])] };
							return { path: `stat/${cardId}.md`, text: note.text };
						}
						const monitor = block && isMonitorBlock(block) ? { type: block.type, id: monitorIdOf(block), title: titleOfBlock(block) } : ref.kind === "monitor" ? (await monitorRefs(this.deps, ws.id, [ref.id]))[0] : undefined;
						if (!monitor) return null;
						const [note] = await describeMonitors(this.deps, ws.id, [monitor]);
						return note ? { path: `monitor/${monitor.id}.md`, text: note.text } : null;
					},
				},
			);
			const homeSnap = await host.sheet(homeSheet);
			const ownBlocks = homeSnap ? [...homeSnap.blocks.values()] : [];
			const given: Given[] = [];
			// Canvases given whole. A canvas chat reads its own canvas whole, whatever else was asked; a doc's chat, none.
			const asked: ChatContextCanvas[] = ownCanvas ? [{ sheetId: row.sheetId! }] : scoped && !row.blockId ? [] : (item.contextCanvases ?? []);
			// The whole workspace: the top-level blocks of every other document the sender may open (its canvases too).
			if (!ctr && chosen && all) {
				for (const other of await otherTabs(db, sender.id, ws.id, docId, { canvases: true })) {
					const snap = await host.sheet(other.sheetId);
					if (snap) given.push(...givenOfSheet([...snap.blocks.values()], other.sheetId, [], { everything: true }).map((g) => ({ ...g, implicit: "default" as const })));
				}
			}
			// Files given by their paths are the things they are (a note, a doc, a prototype): found in the documents read here.
			const lookup = await host.lookup();
			// Everything else the message gives, from whichever field it came in: blocks of other tabs, docs, canvases,
			// monitors ("Ask the agent to check"), and the things and files given as such.
			const monitorNames = new Map((await monitorRefs(this.deps, ws.id, item.monitorIds)).map((m) => [m.id, m.title]));
			// A project's own context is what it was given: the docs and files copied into it are named with its blocks.
			if (ctr) for (const entry of ctr.context) if (!entry.via && /^(doc|file):/.test(entry.key)) given.push({ ref: entry.key.startsWith("doc:") ? { kind: "doc", id: entry.key.slice(4).split("@")[0]!, label: entry.title } : { kind: "file", id: entry.files[0] ?? entry.key.slice(5), label: entry.title }, implicit: "default" });
			for (const ref of entitiesOfBody({ others: picked.others, contextDocs: item.contextDocs, contextCanvases: asked, monitorIds: [...monitorNames.keys()], context: item.context, contextPaths: item.contextPaths }, { lookup })) {
				if (ref.kind === "canvas") {
					const canvas = await canvasPlace(db, sender.id, ws.id, ref.id);
					if (canvas?.sheetId) given.push({ ref: { ...ref, label: ref.label ?? canvas.name } });
				} else if (ref.kind === "monitor") given.push({ ref: { ...ref, label: ref.label ?? monitorNames.get(ref.id) } });
				else given.push({ ref });
			}
			// Stats given with the message (Insights): each one's query and last result, only as `forAgent` gives it.
			if (!ctr && (item.allStats || item.statIds.length)) {
				const mine = await workspaceAccess(db, sender.id, ws.id);
				const stats = mine ? await describeStats(this.deps, ws.id, new Set((await visibleSheets(db, sender.id, { workspaceId: ws.id, role: mine.role })).map((s) => s.sheet.id)), { statIds: item.statIds, allStats: item.allStats }) : null;
				for (const [i, ref] of (stats?.refs ?? []).entries()) {
					statsGiven.set(ref.id, { path: `stat/${ref.id}.md`, text: stats!.notes[i]!.text });
					given.push({ ref: { kind: "stat", id: ref.id, label: ref.title } });
				}
				if (stats) turn.statsRead = stats.read;
			}
			// Changes of the review digest asked about: their paths, structure hunks and reach, as files of their own.
			const reviewFiles: { path: string; text: string }[] = [];
			if (ctr && item.reviewChanges.length) {
				const asked = await describeReviewChanges(this.deps, ctr.id, item.reviewChanges);
				for (const [i, note] of asked.notes.entries()) {
					const path = `${GENERATED_DIR}/review/${i + 1}-${note.title.replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 60)}.md`;
					reviewFiles.push({ path, text: note.text });
					given.push({ ref: { kind: "file", id: path, label: note.title } });
				}
			}
			const { plan, context } = await turnContext(host, { home: { sheetId: homeSheet, blocks: ownBlocks }, picked: picked.own, everything: all, extra: given }, repoPath);
			// What has no file of its own is written where the agent reads it: the project's directory, or the home.
			const root: RootRef = ctr ? { workspaceId: ws.id, scope: "container", container: ctr.slug } : { workspaceId: ws.id, scope: "workspace" };
			// What is kept live is copied again now, unless the copy was edited here.
			if (ctr) {
				const renewed = await refreshLive(this.deps, ctr, runnerId).catch((err) => {
					console.warn(JSON.stringify({ tag: "live_refresh_failed", containerId: ctr.id, error: String(err instanceof Error ? err.message : err) }));
					return [];
				});
				if (renewed.length) await this.post(row, { role: "system", text: `Updated from where ${renewed.length === 1 ? "it" : "they"} came from: ${renewed.join(", ")}.` });
			}
			for (const file of [...plan.generated, ...reviewFiles]) await links.call(runnerId, "fs.write", { root, path: file.path, content: file.text }).catch((err: unknown) => console.warn(JSON.stringify({ tag: "context_file_failed", path: file.path, error: String(err instanceof Error ? err.message : err) })));
			const { spec, ownBlock, addedBlocks } = await rooms.read(docId, runnerId, (doc) => ({
				spec: ctr ? fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)) : "",
				ownBlock: row.blockId ? getBlock(doc, row.blockId) : null,
				// Blocks linked from a project's chat since its last message: named to the agent as newly added.
				addedBlocks: ctr && item.added ? item.added.blockIds.flatMap((id) => { const b = getBlock(doc, id); return b ? [{ id, title: titleOfBlock(b, hasNoteText(b) ? fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id))) : null) }] : []; }) : [],
			}));
			// The docs of the place: told to the agent so it can file what it makes. A turn there also notes where its blocks are
			// filed, to say afterwards what it filed.
			const docsHome = home;
			if (docsHome && !row.blockId) {
				const workspaceRules = await rooms.read(docIds.workspace(ws.id), runnerId, (home) => readSettings(home).filingRules ?? "").catch(() => "");
				const read = await rooms.read(docsHome.docId, runnerId, (doc) => ({ library: docsLibrary(doc, docsHome.prefix, workspaceRules), folders: keepsDocs(doc) ? filedFolders(doc) : null })).catch(() => null);
				// The filing tools (`yard-canvas file`, `place`, `docs`) came with this runner version; an older one keeps the canvas section.
				const filingTools = compareVersions(links.version(runnerId) ?? "0.0.0", MIN_FILING_VERSION) >= 0;
				const docQuestions = compareVersions(links.version(runnerId) ?? "0.0.0", MIN_DOC_QUESTION_VERSION) >= 0;
				if (read?.library && filingTools) library = docQuestions ? { ...read.library, chat: row.id } : read.library;
				if (read?.folders) turn.filing = { docId: docsHome.docId, runnerId, before: read.folders, chatDocId: row.docId ?? item.contextDocs?.[0]?.docId ?? null };
			}
			const investigation: PromptInvestigation | undefined = investigates && place?.sheetId ? await this.investigations.promptFor(row, place, docId, runnerId) : undefined;

			// A block's own chat: the agent is told which block and tab it works for, and what that kind of block asks of it.
			const stat = row.blockId ? await this.deps.monitors.insights.promptFor(ws.id, row.sheetId, row.blockId) : null;
			const block: PromptInput["block"] = row.blockId ? { id: row.blockId, type: ownBlock?.type ?? (stat ? "stat" : "block"), title: (ownBlock ? blockTitle(ownBlock) : "") || row.blockTitle || "", sheetId: row.sheetId, ...(stat ? { stat } : {}), ...(ownBlock?.type === "prototype" ? { prototype: { dir: ownBlock.dir, round: ownBlock.round, phone: !!ownBlock.request?.phone } } : {}) } : undefined;
			// The prompt's guide section still names the five steps of the old page: the ten are mapped onto them until it is rewritten (pinning is no step any more).
			const guide = !ctr && !row.blockId && item.place === "quick-start" ? (await readQuickStart(this.deps, ws)).steps : undefined;
			const quickStart = guide;
			// Git lines (a push, a merged pull request) and memory kills are told to the agent too; other system lines are not.
			const earlier = await this.historyOf(row, HISTORY_MESSAGES);
			const names = await this.names(earlier.map((m) => m.userId));
			// Projects made from this chat's spec cards: told after the card's message and kept as a list beside the history, which is cut.
			const madeProjects = ctr ? [] : await this.projectsFromCards(row);
			// A sub-project, or a project with sub-projects: its agent is told its family, and how to reach it.
			const family = ctr ? await this.familyForPrompt(ctr) : undefined;
			const projectLine = new Map<string, string>();
			for (const m of madeProjects) {
				const line = `Yard: project “${m.title}” was created from the card “${m.card}” — id ${m.id}, slug ${m.slug}; send follow-ups with \`yard chat message project:${m.slug}\`.`;
				projectLine.set(m.messageId, [projectLine.get(m.messageId), line].filter(Boolean).join("\n"));
			}
			const history = earlier.filter((m) => m.text.trim()).map((m) => {
				const text = m.text.length > HISTORY_CHARS ? `${m.text.slice(0, HISTORY_CHARS)}…` : m.text;
				const added = projectLine.get(m.id);
				return { who: m.role === "agent" ? "Agent" : m.role === "system" ? "Yard" : (names.get(m.userId ?? "") ?? "Someone"), text: added ? `${text}\n\n${added}` : text };
			});

			// What the box can do, and what the sender may change about it: the agent points to a setting or suggests an environment fix.
			const [limit] = await db.select().from(runner).where(eq(runner.id, ws.runnerId));
			const caps = limit ? (links.capabilities(limit.id) ?? limit.capabilities) : null;
			const gpuOnRunner = (caps?.gpu.length ?? 0) > 0;
			const access = await workspaceAccess(db, sender.id, ws.id);
			// Without Sysbox here, the runners the workspace could move to that have it (online, as the Runner tab lists them).
			const dockerElsewhere = caps?.driver === "docker" && !caps.sandboxedDocker && !ws.useDocker ? await this.dockerRunnersFor(ws, sender.id) : [];
			// Likewise for an Android emulator: where it could run when this runner's machine has no KVM.
			const kvmOnRunner = caps && caps.kvm !== undefined ? !!caps.kvm : undefined;
			const kvmElsewhere = caps?.driver === "docker" && kvmOnRunner === false && !ws.useKvm ? await this.runnersWith(ws, sender.id, (c) => !!c.kvm) : [];
			// The box's size, as the runner makes it: a limit that is not set is the machine's.
			const size = effectiveLimits(limitsOf(ws), ctr ? containerLimitsOf(ctr) : null);
			const environment: PromptEnvironment = {
				runnerKind: runnerKind(limit),
				driver: caps?.driver ?? "docker",
				os: caps?.os,
				gpu: ws.useGpu && gpuOnRunner,
				gpuOnRunner,
				canManageWorkspace: access?.role === "owner",
				cpus: size.cpus ?? caps?.cpus ?? null,
				memoryMb: size.memoryMb ?? (caps ? Math.floor(caps.memBytes / 1024 ** 2) : null),
				shmMb: caps?.driver === "process" ? null : size.shmMb,
				project: !!ctr,
				agentFeedback: await this.agentFeedbackOf(ws.orgId),
				docker: ws.useDocker && !!caps?.sandboxedDocker,
				dockerOnRunner: !!caps?.sandboxedDocker,
				dockerElsewhere,
				kvm: ws.useKvm && !!kvmOnRunner,
				kvmOnRunner,
				kvmElsewhere,
				hosting: !!limit?.hostingEnabled,
				need: ctr?.needs ? { label: needLabel(ctr.needs), metHere: !!caps && runnerMeets(caps, ctr.needs).ok, chosen: ctr.remoteRunnerId ? ((await db.select({ name: runner.name }).from(runner).where(eq(runner.id, ctr.remoteRunnerId)))[0]?.name ?? null) : null } : null,
			};

			// Another agent or account worked here since this one last did: it is told what it has not seen.
			const handoff = await this.handoffFor(row, turn.agent);
			const prompt = buildPrompt({
				mode: investigation ? "investigate" : item.mode,
				...(investigation ? { investigation } : {}),
				workspaceName: ws.name,
				container: ctr ? { slug: ctr.slug, title: ctr.title, status: ctr.status, instructions: ctr.instructions, spec, autoPush: ws.autoPush, autoOpenPr: ws.autoPush && ws.autoOpenPr } : undefined,
				repos,
				// An investigation that answers in a doc has no tab to send from: its record is no canvas.
				sheet: place?.sheetId && !investigation?.doc ? { name: place.name, dir: place.prefix } : undefined,
				...(scoped && !row.blockId && !investigates ? { scope: { kind: ownCanvas ? ("canvas" as const) : ("doc" as const), ...((ownCanvas ? place?.name : library?.docs.find((d) => d.id === row.docId)?.title) ? { title: ownCanvas ? place?.name : library?.docs.find((d) => d.id === row.docId)?.title } : {}) } } : {}),
				...(!ctr && !row.blockId && !investigates ? { where: await this.whereOf(sender.id, ws.id, item.location ?? null, place, home, library, scoped) } : {}),
				block,
				quickStart,
				...(item.draftMonitors && !row.blockId ? { draftMonitors: { ...item.draftMonitors, sheetId: ctr ? (item.sheetId ?? null) : (place?.sheetId ?? null), inProject: !!ctr, existing: await existingMonitorLines(this.deps, ws.id) } } : {}),
				context,
				...(chosen ? { unselected } : {}),
				// A project's attached files are told with every turn, like its linked blocks: one attached while the agent worked reaches it at its next step.
				attachments: ctr ? [...new Set([...(await attachmentPaths(db, ctr.id)), ...item.attachments])] : item.attachments,
				// A live terminal session has the conversation already.
				history: session ? [] : history,
				...(madeProjects.length ? { madeProjects: madeProjects.map(({ id, slug, title, status }) => ({ id, slug, title, status })) } : {}),
				...(family ? { family } : {}),
				sender: item.resumesTurnId ? "Yard" : item.fromChat?.agentName ? `${item.fromChat.agentName}, another agent of this workspace,` : sender.name,
				// The composer's prototype mode is told with the message, not shown in the chat.
				message: item.resumesTurnId ? item.text || RESUME_MESSAGE : prototypePrefsText(item.prototypePrefs) ? `${item.text}\n\n${prototypePrefsText(item.prototypePrefs)}` : item.text,
				...(fromProject && !item.resumesTurnId ? { fromProject: { slug: fromProject.slug, title: fromProject.title } } : {}),
				...(item.fromChat && !item.fromChat.agentId && !item.resumesTurnId ? { fromChat: { title: item.fromChat.title, scope: item.fromChat.scope } } : {}),
				...(handoff ? { handoff: handoff.text } : {}),
				environment,
				// How far it verifies its work: the project's own depth, else the workspace's.
				verification: { depth: ctr?.verificationDepth ?? ws.verificationDepth, from: ctr?.verificationDepth ? "project" : "workspace" },
				background: runningBackground(row.background).map((p) => ({ command: p.command, startedAt: p.startedAt })),
				...(ctr ? { testRuns: await this.deps.testRuns.forContainer(ws.id, ctr.id) } : {}),
				...(ctr && item.added && (addedBlocks.length || item.added.repos.length) ? { added: { blocks: addedBlocks, repos: item.added.repos } } : {}),
				...(item.contextLinks?.length ? { links: await this.linksOf(ws.id, item.contextLinks) } : {}),
				crew: await this.crewPrompt(ws.id, ctr?.id ?? null, turn.agent, links.version(ws.runnerId)),
				actionTools: await this.actionToolsPrompt(ws.id, ctr?.id ?? null, row.id),
				mods: await this.modsPrompt({ orgId: ws.orgId, workspaceId: ws.id, userId: sender.id, projectId: ctr?.id ?? null }),
				modSuggest: await this.modSuggestPrompt(sender.id),
				featuresOff: await featuresOff(this.deps.db, { orgId: ws.orgId, workspaceId: ws.id, userId: sender.id, projectId: ctr?.id ?? null }).catch(() => []),
				// What the project's agent stops and asks about: the workspace's "Ask before".
				...(ctr ? { askBefore: joinAsks(ws.askBefore) } : {}),
			});
			// The work it picks up is done with: ended and stopped entries go; anything still running stays followed.
			if (item.resumesTurnId && item.text) await this.setBackground(row, runningBackground(row.background));

			// What the session's agent said since its last prompt (an answer that was interrupted) is its message, before this one.
			if (session) {
				const live = session;
				live.events = (live.events ?? Promise.resolve()).then(() => this.postTerminalReply(live)).catch((err) => console.error(JSON.stringify({ tag: "chat_terminal_event_failed", chatId: row.id, error: String(err) })));
				await live.events;
			}
			await postUser(context.refs);
			await this.noteFallthrough(row, turn.agent).catch(() => {});
			if (handoff) await this.post(row, { role: "system", text: `${handoff.to} takes over here. It was told the ${handoff.messages} message${handoff.messages === 1 ? "" : "s"} it had not seen.`, meta: { handoff: { to: handoff.to, messages: handoff.messages } } }).catch(() => {});
			// The model asked for is not one this account's CLI offers: its default runs instead, and the chat says so.
			if (turn.agent.droppedModel) await this.post(row, { role: "system", text: `${turn.agent.droppedModel} is not offered to this ${AGENT_CATALOG.find((a) => a.provider === turn.agent?.provider)?.name ?? "agent"} account, so this turn runs on its default model. Pick another model to change it.` }).catch(() => {});
			if (viaTerminal) return this.typePrompt(session ?? (await this.startSession(row, sender, turn.agent, ws, ctr, TURN_TERMINAL_SIZE, true)), prompt);

			this.live.set(row.id, turn);
			await this.setStatus(row, "running");

			const author = await githubUsers.author(sender);
			// Another turn of the same account that just started may be refreshing its tokens: this one starts from those.
			turn.agent = await agents.beginTurn(turn.turnId, sender.id, turn.agent);
			// The limit saved for the runner goes with every turn: a runner that restarted, or was offline when it changed, has it again.
			// `git fetch` in the turn: read-only on the mounted repositories, never the sender's own token (a turn can be
			// steered by what it reads; pushing goes through Yard). In the process's environment only.
			const github = await this.deps.repos.turnGithub(ws.orgId, ws.id).catch(() => undefined);
			const remote = row.remoteSession && ctr ? await this.remoteSessionTarget(row, ws, ctr) : null;
			if (remote) {
				// On another computer of the org: its own folder there, nothing of this workspace's box. Same stream, same events.
				const params: AgentTurnParams = { workspaceId: ws.id, turnId: turn.turnId, provider: turn.agent.provider, model: turn.agent.model ?? undefined, effort: turn.agent.effort ?? undefined, prompt, ...(await agents.turnSecrets(turn.agent, sender.id, ws.orgId, remote.runnerId)), author, mode: item.mode, session: remote.session, ...(turn.agent.discoverModels ? { discoverModels: true } : {}), ...cliSessionParams(row, turn.agent, remote.version, null) };
				Object.assign(turn, { runnerId: remote.runnerId, runnerVersion: remote.version, params });
				const stream = await links.openStream(remote.runnerId, "agent.turn", params, { timeoutMs: 60_000 });
				turn.stream = stream;
				this.wire(turn, stream);
				if (turn.cancelled) stream.write({ type: "cancel" });
				return;
			}
			const params: AgentTurnParams = { github, workspaceId: ws.id, container: ctr?.slug, turnId: turn.turnId, provider: turn.agent.provider, model: turn.agent.model ?? undefined, effort: turn.agent.effort ?? undefined, prompt, ...(await agents.turnSecrets(turn.agent, sender.id, ws.orgId, ws.runnerId ?? "")), author, member: sender.id, requestedBy: await requestedBy(this.deps.db, sender.id), boxSession: this.deps.boxSessions.issue({ userId: turn.userId, workspaceId: ws.id, container: ctr?.slug ?? null, kind: "turn", ref: turn.turnId, ttlMs: BOX_SESSION_TTL.turn }), concurrency: limit?.agentConcurrency ?? undefined, loadPolicy: limit ? loadPolicyOf(limit) : undefined, mode: item.mode, supersedes: item.resumesTurnId ?? undefined, keepBackground: await this.keepBackground(row), ...(turn.agent.discoverModels ? { discoverModels: true } : {}), ...cliSessionParams(row, turn.agent, links.version(ws.runnerId), (turn.phase = ctr?.progress?.currentPhase ?? null)) };
			Object.assign(turn, { runnerId: ws.runnerId, runnerVersion: links.version(ws.runnerId), params });
			const stream = await links.openStream(ws.runnerId, "agent.turn", params, { timeoutMs: 60_000 });
			turn.stream = stream;
			this.wire(turn, stream);
			if (turn.cancelled) stream.write({ type: "cancel" });
		} catch (err) {
			await postUser();
			// The live terminal session goes on: only this message failed.
			if (session && this.live.get(row.id) === session) {
				if (!(err instanceof RequestError)) console.error(JSON.stringify({ tag: "terminal_turn_failed", chatId: row.id, error: String(err) }));
				await this.post(row, { role: "system", text: `The message could not go to the agent: ${err instanceof Error ? err.message : String(err)}`, meta: { mode: item.mode } }).catch(() => {});
				return;
			}
			const code = (err as { code?: string }).code;
			turn.error = { message: err instanceof Error ? err.message : "The agent could not be started.", auth: code === "agent_not_connected" };
			// The code says what to fix: a runner without vault access (or too old to open it) is approved or updated on the Runners page.
			if (err instanceof RequestError && code) {
				turn.error.code = code;
				if ((code === "vault_missing" || code === "runner_outdated") && ws.runnerId) turn.error.runnerId = ws.runnerId;
			}
			// The runner went away before the turn got going ("The runner disconnected."): carried on as a cut-off turn is.
			// A spec draft is not: its project starts the draft again itself (as after a restart, see `recover`).
			if (code === "runner_offline" && item.mode !== "spec-draft") turn.interrupted = true;
			if (!(err instanceof RequestError)) console.error(JSON.stringify({ tag: "turn_start_failed", chatId: row.id, error: String(err) }));
			this.live.set(row.id, turn);
			await this.finish(turn, 1);
		}
	}

	/**
	 * Where a remote session's turn goes (plan 20): its computer, online and new enough, and what its folder starts
	 * from. The first turn packs the project's worktrees; later ones find the folder made and send none.
	 */
	private async remoteSessionTarget(row: ChatRow, ws: typeof workspace.$inferSelect, ctr: typeof container.$inferSelect): Promise<{ runnerId: string; version: string; session: RemoteSessionParams }> {
		const { links } = this.deps;
		const remote = row.remoteSession!;
		if (!links.isOnline(remote.runnerId)) throw new RequestError(409, "runner_offline", `${remote.runnerName}, the computer this session works on, is offline. Send the message again once it is back.`);
		const version = links.version(remote.runnerId) ?? "0.0.0";
		if (compareVersions(version, REMOTE_SESSION_RUNNER_VERSION) < 0) throw new RequestError(409, "runner_outdated", `${remote.runnerName} runs Yard ${version}; remote sessions need ${REMOTE_SESSION_RUNNER_VERSION} or later. Update it (yard update).`);
		const sources = remote.folder ? [] : await this.deps.remoteRuns.packSources(ws, ctr, row.id);
		return { runnerId: remote.runnerId, version, session: { id: row.id, sources, ...(remote.gpu ? { gpu: true } : {}), ...(remote.kvm ? { kvm: true } : {}) } };
	}

	/** What `agent` has not seen of this chat, when someone else worked here since it last did. */
	private async handoffFor(row: ChatRow, agent: ResolvedAgent): Promise<{ text: string; to: string; messages: number } | null> {
		const { db } = this.deps;
		const sessions = (await this.byId(row.id))?.cliSessions ?? {};
		const key = agentKey(agent);
		const seen = sessions[key]?.seq ?? 0;
		if (!Object.entries(sessions).some(([other, s]) => other !== key && s.seq > seen)) return null;
		const rows = await db.select().from(chatMessage).where(and(eq(chatMessage.chatId, row.id), gt(chatMessage.seq, seen), inArray(chatMessage.role, ["user", "agent"]))).orderBy(asc(chatMessage.seq));
		if (!rows.length) return null;
		const names = await this.names(rows.map((m) => m.userId));
		const text = handoffText(rows.map((m) => ({ who: m.role === "agent" ? "Agent" : m.meta?.fromChat?.agentName ?? (names.get(m.userId ?? "") ?? "Someone"), text: m.text, activity: m.meta?.activity ?? [] })));
		const to = agent.agentName ?? AGENT_CATALOG.find((a) => a.provider === agent.provider)?.name ?? agent.provider;
		return text ? { text, to, messages: rows.length } : null;
	}

	/** Notes how far this turn's agent has read the chat: up to and including what it just wrote. */
	private async noteSeen(turn: LiveTurn): Promise<void> {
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
	private async replyToSender(turn: LiveTurn, text: string): Promise<void> {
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

	/** Stops a chat, whatever it was doing, and takes back what waits in it. */
	async halt(row: ChatRow): Promise<void> {
		this.cancel(row.id);
		await this.deps.db.delete(chatQueue).where(eq(chatQueue.chatId, row.id));
		this.publish(row, "chat.queue", { chatId: row.id, queue: [] });
	}

	/** A chat's turn start line, told to everyone watching a new child. */
	announce(row: ChatRow): void {
		this.announceChat(row);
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

	/** What the prompt says of who is running and of the workspace's rules. */
	/** The mods on where this turn runs (for the person who sent it), for its prompt: their rules and tools. */
	private async modsPrompt(place: ModPlace): Promise<PromptMods | undefined> {
		try {
			// A project's own `.yard/mods` (read from its computer, cached a minute) count for its chat too.
			if (place.projectId) await loadProjectMods(this.deps, place);
			const on = await activeMods(this.deps.db, place);
			if (!on.length) return undefined;
			return {
				mods: on.map((m) => ({ id: m.id, name: m.checked.manifest!.name, rules: m.checked.rules })),
				tools: on.flatMap((m) =>
					Object.entries(m.checked.manifest!.actions)
						.filter(([, a]) => a.tool)
						.map(([name, a]) => ({ name, description: a.description ?? a.label ?? "", write: a.write, params: Object.entries(a.params).map(([p, d]) => ({ name: p, type: d.type, required: d.required, ...(d.options ? { options: d.options } : {}) })) })),
				),
			};
		} catch {
			return undefined;
		}
	}

	/** The "This could be a mod" topics the sender said Never or Not now (still running) to, for its prompt. */
	private async modSuggestPrompt(userId: string): Promise<PromptModSuggest | undefined> {
		try {
			const [stored] = await this.deps.db.select({ prefs: userPreference.prefs }).from(userPreference).where(eq(userPreference.userId, userId));
			const prefs = stored?.prefs.modSuggest;
			if (!prefs) return undefined;
			const now = Date.now();
			const later = Object.entries(prefs.later ?? {}).flatMap(([topic, until]) => (Date.parse(until) > now ? [topic] : []));
			return { never: prefs.never ?? [], later };
		} catch {
			return undefined;
		}
	}

	/** The workspace's actions this turn's agent may call, for its prompt; none when it has none and may make none. */
	private async actionToolsPrompt(workspaceId: string, containerId: string | null, chatId: string): Promise<PromptActionTools | undefined> {
		try {
			const tools = await this.deps.actions.toolsFor(workspaceId, { containerId, chatId });
			const mayEdit = (await this.deps.actions.settings(workspaceId)).agentsMayEdit;
			if (!tools.length && (containerId || !mayEdit)) return undefined;
			return { tools, workspaceBox: !containerId, mayEdit };
		} catch {
			return undefined;
		}
	}

	private async crewPrompt(workspaceId: string, containerId: string | null, agent: ResolvedAgent, runnerVersion: string | null): Promise<PromptCrew | undefined> {
		const { crew } = this.deps;
		const [agents, rules] = await Promise.all([crew.agents(workspaceId), crew.rules(workspaceId, containerId)]);
		const enabled = agents.filter((a) => a.enabled);
		// One agent and no rules: nobody to hand work to, and nothing to say.
		if (!rules.length && enabled.length < 2) return undefined;
		const nameOf = (id: string) => enabled.find((a) => a.id === id)?.name;
		const own = agents.find((a) => a.id === agent.agentId);
		const rule = rules.find((r) => r.id === agent.ruleId);
		return {
			...(own ? { agent: { name: own.name, instructions: own.instructions } } : {}),
			...(rule ? { rule: { name: rule.name, instructions: rule.instructions } } : {}),
			rules: rules.map((r) => ({ name: r.name, mode: r.mode, isDefault: r.isDefault, agents: r.agentIds.flatMap((id) => nameOf(id) ?? []) })),
			agents: enabled.map((a) => ({ name: agentSlug(a.name), cli: a.provider, lead: a.lead, tags: a.tags, firstFor: a.firstFor, computer: a.computer, self: a.id === agent.agentId })),
			delegates: compareVersions(runnerVersion ?? "0.0.0", MIN_CREW_VERSION) >= 0,
			calls: compareVersions(runnerVersion ?? "0.0.0", MIN_AGENT_CALL_VERSION) >= 0,
		};
	}

	/** Follows a turn's stream. A link that drops under it is waited out, on runners that keep the turn running meanwhile. */
	private wire(turn: LiveTurn, stream: RunnerStreamHandle): void {
		stream.onData((chunk) => {
			if (!turn.terminal) return void this.onEvent(turn, chunk as AgentEvent);
			turn.events = (turn.events ?? Promise.resolve()).then(() => this.onEvent(turn, chunk as AgentEvent)).catch((err) => console.error(JSON.stringify({ tag: "chat_terminal_event_failed", chatId: turn.chat.id, error: String(err) })));
		});
		stream.onEnd((info) => {
			if (turn.finished || turn.stream !== stream) return;
			turn.stream = null;
			const offline = info.error === "runner_offline" || info.error === "superseded";
			if (offline && !turn.cancelled && turn.runnerId && turn.runnerVersion && compareVersions(turn.runnerVersion, MIN_REATTACH_VERSION) >= 0) {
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
	private async reattach(turn: LiveTurn): Promise<void> {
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
	private async keepSession(turn: LiveTurn, sessionId: string): Promise<void> {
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
			const end: TurnEnd = { chat: row, mode: turn.mode, userId: turn.userId, ok: !error && !cancelled, cancelled, questions, error, todos: turn.todos, continues, held: false, ...this.turnRef(turn), background };
			for (const hook of this.turnEnded) await hook(end).catch((err) => console.error(JSON.stringify({ tag: "turn_end_hook_failed", chatId: row.id, error: String(err) })));
		} catch (err) {
			console.error(JSON.stringify({ tag: "turn_finish_failed", chatId: row.id, error: String(err) }));
			this.live.delete(row.id);
		}
		agents.endTurn(turn.turnId);
		// Whatever was sent in the meantime runs next.
		setTimeout(() => void this.drain(row.id), 0);
	}

	/**
	 * Spec cards link the canvas files their instructions mention, not only the blocks the agent listed: the stored card
	 * is complete, and what could not be linked is named on it. Cards of a project's chat are left as written.
	 */
	private async withSpecFiles(row: ChatRow, actions: ChatAction[]): Promise<ChatAction[]> {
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
	private async filedBy(turn: LiveTurn): Promise<ChatFiledAction | null> {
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

	// ---- background work ---------------------------------------------------------------

	/** Background updates of one chat, one after another: two reports at once must not both resume the agent. */
	private readonly backgroundChains = new Map<string, Promise<unknown>>();

	private serial<T>(chatId: string, fn: () => Promise<T>): Promise<T> {
		const next = (this.backgroundChains.get(chatId) ?? Promise.resolve()).then(fn, fn);
		const kept = next.catch(() => {});
		this.backgroundChains.set(chatId, kept);
		void kept.then(() => {
			if (this.backgroundChains.get(chatId) === kept) this.backgroundChains.delete(chatId);
		});
		return next;
	}

	/**
	 * Stores the chat's background work and tells everyone watching. With `resume`, work that has now all ended (and
	 * was not collected yet) queues the turn that collects it: the agent resumes in this chat with nobody writing.
	 * Servers (`waitsOn`) are not waited for: one still serving does not hold the resume back, one that ended leaves
	 * the list with nothing to pick up, and a chat left with only servers no longer reads as in the background.
	 */
	private async setBackground(row: ChatRow, all: StoredBackground[], resume = false): Promise<void> {
		const { db } = this.deps;
		const list = resume ? all.filter((p) => p.state === "running" || !p.ports?.length) : all;
		await db.update(chat).set({ background: list }).where(eq(chat.id, row.id));
		this.publish(row, "chat.background", { chatId: row.id, containerId: row.containerId, background: list.map(shownBackground) });
		for (const hook of this.backgroundChanged) await hook(row).catch((err) => console.error(JSON.stringify({ tag: "chat_background_hook_failed", error: String(err) })));
		if (!resume) return;
		const left = list.filter((p) => !isCliShell(p));
		if (left.some(waitsOn) || row.closedAt) return;
		const ended = left.filter((p) => p.state !== "running");
		if (!ended.length) {
			if (this.live.has(row.id)) return;
			const fresh = await this.byId(row.id);
			if (fresh?.status === "background") await this.setStatus(fresh, "idle");
			return;
		}
		const [queued] = await db.select({ id: chatQueue.id }).from(chatQueue).where(and(eq(chatQueue.chatId, row.id), isNotNull(chatQueue.resumesTurnId), sql`${chatQueue.text} <> ''`)).limit(1);
		if (queued) return;
		// The latest turn's kind, and its person: the work it left is theirs to pick up.
		const last = ended.reduce((a, b) => (Date.parse(b.startedAt) > Date.parse(a.startedAt) ? b : a));
		const userId = last.userId || row.userId;
		if (!userId) return;
		// Not counted against `MAX_AUTO_RESUMES`: nothing was cut off.
		await db.insert(chatQueue).values({ chatId: row.id, userId, text: backgroundEndedText(ended.map(shownBackground)), mode: last.mode, resumesTurnId: last.turnId });
		this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		void this.drain(row.id);
	}

	/** The turns whose background work a new turn in this chat must leave running: this chat's, and the other chats' of its project. */
	private async keepBackground(row: ChatRow): Promise<string[]> {
		const rows = await this.deps.db
			.select({ background: chat.background })
			.from(chat)
			.where(and(eq(chat.workspaceId, row.workspaceId), row.containerId ? eq(chat.containerId, row.containerId) : eq(chat.id, row.id), isNull(chat.closedAt)));
		return [...new Set(rows.flatMap((r) => runningBackground(r.background).map((p) => p.turnId)))];
	}

	/**
	 * A turn ended: the CLI's own shells end with it, and what it left running in the box is followed from now on. Only
	 * a project's turn that ended well is followed; anything else left behind is stopped when the next session starts.
	 * Returns what still runs in the chat.
	 */
	private afterTurn(turn: LiveTurn, ok: boolean): Promise<ChatBackgroundProcess[]> {
		return this.serial(turn.chat.id, async () => {
			const row = (await this.byId(turn.chat.id)) ?? turn.chat;
			const list = row.background.filter((p) => !(isCliShell(p) && p.turnId === turn.turnId));
			const follow = ok && !!row.containerId ? turn.leftRunning : [];
			for (const p of follow) list.push({ ...p, turnId: turn.turnId, mode: turn.mode, userId: turn.userId });
			if (list.length !== row.background.length || follow.length) await this.setBackground(row, list);
			return runningBackground(list).map(shownBackground);
		});
	}

	/** The CLI's own background shells changed; with only them at work, the chat reads as in the background. */
	private async onShells(turn: LiveTurn, processes: BackgroundProcess[], idle: boolean): Promise<void> {
		await this.serial(turn.chat.id, async () => {
			const row = (await this.byId(turn.chat.id)) ?? turn.chat;
			const others = row.background.filter((p) => !(isCliShell(p) && p.turnId === turn.turnId));
			await this.setBackground(row, [...others, ...processes.map((p) => ({ ...p, turnId: turn.turnId, mode: turn.mode, userId: turn.userId }))]);
		});
		if (turn.finished) return;
		if (idle && processes.some((p) => p.state === "running") && !turn.waitingOnShells) {
			turn.waitingOnShells = true;
			await this.setStatus(turn.chat, "background");
		}
	}

	/** The main agent is at work again after its background shells: the chat reads as running. */
	private async backToWork(turn: LiveTurn): Promise<void> {
		turn.waitingOnShells = false;
		if (!turn.finished) await this.setStatus(turn.chat, "running");
	}

	/** The runner reports the processes a finished turn left: only for a chat of the workspace it hosts, in that box. */
	private async onRunnerBackground(runnerId: string, p: { workspaceId: string; container: string | null; turnId: string; processes: BackgroundProcess[] }): Promise<void> {
		const { db } = this.deps;
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, p.workspaceId));
		if (ws?.runnerId !== runnerId) return;
		const rows = await db
			.select({ chat, slug: container.slug })
			.from(chat)
			.leftJoin(container, eq(container.id, chat.containerId))
			.where(and(eq(chat.workspaceId, p.workspaceId), sql`${chat.background} @> ${JSON.stringify([{ turnId: p.turnId }])}::jsonb`));
		for (const { chat: row, slug } of rows) if ((slug ?? null) === p.container) await this.onBackgroundReport(row, p.turnId, p.processes.filter((x) => x.id.startsWith(`${p.turnId}:`)));
	}

	/**
	 * Folds a report into the chat's list. A process the report no longer has ended; one stopped stays stopped (and by
	 * whom); a new one of the turn (a child whose parent went away) is followed too. `turnId` null: every turn's.
	 */
	private onBackgroundReport(row: ChatRow, turnId: string | null, processes: BackgroundProcess[]): Promise<void> {
		return this.serial(row.id, async () => {
			const fresh = (await this.byId(row.id)) ?? row;
			const now = new Date().toISOString();
			const list: StoredBackground[] = fresh.background.map((entry) => {
				if ((turnId !== null && entry.turnId !== turnId) || isCliShell(entry) || entry.state !== "running") return entry;
				const reported = processes.find((p) => p.id === entry.id);
				if (!reported) return { ...entry, state: "exited", endedAt: now };
				return { ...entry, state: reported.state, ...(reported.endedAt ? { endedAt: reported.endedAt } : {}), ...(reported.stoppedBy ? { stoppedBy: reported.stoppedBy } : {}), ...(reported.ports?.length ? { ports: reported.ports } : {}) };
			});
			const base = fresh.background.find((e) => e.turnId === turnId);
			if (turnId && base) for (const p of processes) if (p.state === "running" && !list.some((e) => e.id === p.id)) list.push({ ...p, turnId, mode: base.mode, userId: base.userId });
			await this.setBackground(fresh, list, true);
		});
	}

	/**
	 * Removes the CLI shells `drop` picks (never the live turn's) from the chat's list. Ended work is collected as
	 * usual; a chat left with nothing running no longer reads as in the background. Returns the chat as it is now.
	 */
	private dropShells(row: ChatRow, drop: (p: StoredBackground) => boolean): Promise<ChatRow> {
		return this.serial(row.id, async () => {
			const fresh = (await this.byId(row.id)) ?? row;
			const live = this.live.get(row.id);
			const keep = live && !live.finished ? live.turnId : null;
			const list = fresh.background.filter((p) => !(isCliShell(p) && p.turnId !== keep && drop(p)));
			if (list.length === fresh.background.length) return fresh;
			await this.setBackground(fresh, list, true);
			if (fresh.status === "background" && !this.live.has(row.id) && !runningBackground(list).length) await this.setStatus(fresh, "idle");
			return { ...fresh, background: list };
		});
	}

	/** The box a chat's background work runs in, and its runner. */
	private async boxOf(row: ChatRow): Promise<{ runnerId: string; workspaceId: string; container?: string } | null> {
		const { db, links } = this.deps;
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, row.workspaceId));
		if (!ws?.runnerId || !links.isOnline(ws.runnerId)) return null;
		const [ctr] = row.containerId ? await db.select({ slug: container.slug }).from(container).where(eq(container.id, row.containerId)) : [];
		return { runnerId: ws.runnerId, workspaceId: row.workspaceId, ...(ctr ? { container: ctr.slug } : {}) };
	}

	/**
	 * Stops one background process of the chat (SIGTERM, then SIGKILL after the runner's grace period); the others go
	 * on. Once nothing is left running, the agent resumes as when the work ends by itself. False: it no longer ran.
	 */
	async stopBackground(row: ChatRow, processId: string, by: string): Promise<boolean> {
		const fresh = (await this.byId(row.id)) ?? row;
		const entry = fresh.background.find((p) => p.id === processId);
		if (!entry) throw new RequestError(404, "process_not_found", "This chat follows no such process.");
		if (entry.state !== "running") return false;
		if (isCliShell(entry)) {
			// A shell the CLI keeps: the CLI stops it, and its turn goes on.
			const turn = this.live.get(row.id);
			if (turn?.stream && !turn.finished && turn.turnId === entry.turnId) {
				turn.stream.write({ type: "stop_task", id: entry.id.slice(entry.turnId.length + 1) });
				return true;
			}
			// Its turn is gone, and the shell with it: only the entry was left (a turn still live, waiting on its link, keeps it).
			await this.dropShells(fresh, (p) => p.id === processId);
			return false;
		}
		const box = await this.boxOf(fresh);
		if (!box) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline.");
		const { runnerId, ...ref } = box;
		let gone = false;
		try {
			await this.deps.links.call(runnerId, "agent.background.stop", { ...ref, turnId: entry.turnId, pid: entry.pid, by }, { timeoutMs: 60_000 });
		} catch (err) {
			if ((err as { code?: string }).code !== "not_found") throw err;
			gone = true;
		}
		await this.serial(row.id, async () => {
			const now = (await this.byId(row.id)) ?? fresh;
			const at = new Date().toISOString();
			const list = now.background.map((p) => (p.id === processId && p.state === "running" ? { ...p, state: gone ? ("exited" as const) : ("stopped" as const), endedAt: at, ...(gone ? {} : { stoppedBy: by }) } : p));
			await this.setBackground(now, list, true);
		});
		return !gone;
	}

	/**
	 * Stops all of a chat's background work, with its project's (Stop) or as the chat goes away. Nothing is picked up
	 * after: the list is cleared and the chat no longer waits on it.
	 */
	async stopAllBackground(row: ChatRow, by: string): Promise<number> {
		const fresh = (await this.byId(row.id)) ?? row;
		const running = runningBackground(fresh.background);
		if (!fresh.background.length) return 0;
		// Forgotten first: a report the runner sends while it stops them no longer finds them, so nothing resumes.
		await this.serial(row.id, async () => {
			await this.setBackground(fresh, []);
			const dropped = await this.deps.db.delete(chatQueue).where(and(eq(chatQueue.chatId, row.id), isNotNull(chatQueue.resumesTurnId), sql`${chatQueue.text} <> ''`)).returning({ id: chatQueue.id });
			if (dropped.length) this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		});
		const box = running.some((p) => !isCliShell(p)) ? await this.boxOf(fresh) : null;
		if (box) {
			const { runnerId, ...ref } = box;
			for (const turnId of new Set(running.filter((p) => !isCliShell(p)).map((p) => p.turnId))) {
				await this.deps.links.call(runnerId, "agent.background.stop", { ...ref, turnId, by }, { timeoutMs: 60_000 }).catch((err) => console.warn(JSON.stringify({ tag: "background_stop_failed", chatId: row.id, turnId, error: String(err) })));
			}
		}
		if (fresh.status === "background" && !this.live.has(row.id)) await this.setStatus(fresh, "idle");
		return running.length;
	}

	/** Background work still running that the project's chats follow, oldest first. */
	async containerBackground(containerId: string): Promise<ChatBackgroundProcess[]> {
		return (await this.containerBackgrounds([containerId])).get(containerId) ?? [];
	}

	/** `containerBackground` of many projects in one query; a project with none is left out. */
	async containerBackgrounds(containerIds: readonly string[]): Promise<Map<string, ChatBackgroundProcess[]>> {
		const byContainer = new Map<string, ChatBackgroundProcess[]>();
		if (!containerIds.length) return byContainer;
		const rows = await this.deps.db.select({ containerId: chat.containerId, background: chat.background }).from(chat).where(and(inArray(chat.containerId, [...containerIds]), isNull(chat.closedAt)));
		for (const r of rows) {
			const shown = runningBackground(r.background).map(shownBackground);
			if (r.containerId && shown.length) byContainer.set(r.containerId, [...(byContainer.get(r.containerId) ?? []), ...shown]);
		}
		for (const list of byContainer.values()) list.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
		return byContainer;
	}

	/** As `containerBackground`, without the servers: the work the project's agent is still waiting on. */
	async containerWaitsOn(containerId: string): Promise<ChatBackgroundProcess[]> {
		return (await this.containerBackground(containerId)).filter(waitsOn);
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

	/** The online runners other than the workspace's own it could move to whose Docker has Sysbox, by name, as the Runner tab lists them. */
	private dockerRunnersFor(ws: { orgId: string; runnerId: string | null }, userId: string): Promise<string[]> {
		return this.runnersWith(ws, userId, (caps) => !!caps.sandboxedDocker);
	}

	/** The online runners other than the workspace's own it could move to that offer something, by name, as the Runner tab lists them. */
	private async runnersWith(ws: { orgId: string; runnerId: string | null }, userId: string, has: (caps: RunnerCapabilities) => boolean): Promise<string[]> {
		const { db, links } = this.deps;
		const rows = await db
			.select({ id: runner.id, name: runner.name, scope: runner.scope, tier: runner.tier })
			.from(runner)
			.where(and(or(eq(runner.orgId, ws.orgId), eq(runner.scope, "official"), and(eq(runner.scope, "personal"), eq(runner.ownerId, userId))), eq(runner.acceptsWorkspaces, true), eq(runner.hostingEdge, false), ws.runnerId ? ne(runner.id, ws.runnerId) : undefined));
		return rows.filter((row) => {
			const caps = links.capabilities(row.id);
			return !!caps && has(caps);
		}).map((row) => row.name);
	}

	/** Whether the organization lets its agents send environment feedback themselves (`yard feedback`). */
	private async agentFeedbackOf(orgId: string): Promise<boolean> {
		const [row] = await this.deps.db.select({ on: org.agentFeedback }).from(org).where(eq(org.id, orgId));
		return !!row?.on;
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
	private async holdItem(row: ChatRow, item: QueueRow, key: string, resetsAt: Date | null, ask = false): Promise<void> {
		const { db } = this.deps;
		const heldBy = ask ? `${ASK_PREFIX}${key}` : key;
		await db.insert(chatQueue).values({ ...item, heldBy }).onConflictDoUpdate({ target: chatQueue.id, set: { heldBy } });
		this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		const [last] = await db.select({ meta: chatMessage.meta }).from(chatMessage).where(eq(chatMessage.chatId, row.id)).orderBy(desc(chatMessage.seq)).limit(1);
		if (!last?.meta?.usage?.held) await this.post(row, { role: "system", text: ask ? askText(resetsAt) : usageText(resetsAt), meta: { usage: { resetsAt: resetsAt?.toISOString() ?? null, held: true }, mode: item.mode } });
		if (ask) await this.setStatus(row, "awaiting_input");
	}

	/** True (and the item held) when the account the turn would run with is out of usage. `noOneLeft`: nobody else on its list is free. */
	private async holdIfLimited(row: ChatRow, item: QueueRow, key: string, noOneLeft?: ResolvedAgent["noOneLeft"]): Promise<boolean> {
		const limit = await this.limitOf(key);
		if (!limit) return false;
		await this.holdItem(row, item, key, limit.resetsAt, noOneLeft === "ask");
		return true;
	}

	/**
	 * What a message put back by a usage limit does next. Someone else on its list is free: it goes back into the queue
	 * unheld, and the next turn walks past this account. Nobody is: it is held as the workspace says.
	 */
	private async requeueOrHold(row: ChatRow, turn: LiveTurn, item: QueueRow, key: string, resetsAt: Date | null): Promise<void> {
		const { agents, db } = this.deps;
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		const [ctr] = row.containerId ? await db.select().from(container).where(eq(container.id, row.containerId)) : [];
		const next = ws ? await agents.resolve(turn.userId, this.choiceOf(item), await agents.defaultsFor(ws, ctr)).catch(() => null) : null;
		if (next && !next.noOneLeft && usageKey(turn.userId, next) !== key) {
			await db.insert(chatQueue).values({ ...item, heldBy: null }).onConflictDoUpdate({ target: chatQueue.id, set: { heldBy: null } });
			this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
			return;
		}
		await this.holdItem(row, item, key, resetsAt, next?.noOneLeft === "ask");
	}

	/**
	 * A turn ended on its account's usage limit (or was stopped while waiting on the runner because of it): the account
	 * is marked limited, the turn's message waits for it, and the account's other turns still waiting on a runner are
	 * taken back to wait too. Turns of other accounts carry on.
	 */
	private turnRef(turn: LiveTurn): Pick<TurnEnd, "turnId" | "itemId" | "resumesTurnId" | "steered"> {
		return { turnId: turn.turnId, itemId: turn.item?.id ?? null, resumesTurnId: turn.item?.resumesTurnId ?? null, steered: [...(turn.steeredIds ?? [])] };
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
		if (text || turn.activity.length) await this.post(row, { role: "agent", text: withStatsLine(turn, text), workspaceAgentId: turn.agent?.agentId, ruleId: turn.agent?.ruleId, effort: turn.agent?.effort, meta: { activity: turn.activity, ...(turn.subagents.length ? { subagents: turn.subagents } : {}), questions: [], ...(turn.agent ? { agent: { provider: turn.agent.provider, model: shownModel(turn) }, turnUsage: { ...turn.usage } } : {}), mode: turn.mode, turnId: turn.turnId } });
		this.live.delete(row.id);
		await this.setStatus(row, "idle");
		if (turn.item) await this.requeueOrHold(row, turn, turn.item, key, resetsAt);
		if (turn.agent && turn.error?.usageLimit) await this.recordUsage(turn, "error").catch(() => {});
		const end: TurnEnd = { chat: row, mode: turn.mode, userId: turn.userId, ok: false, cancelled: false, questions: [], error: null, todos: turn.todos, continues: false, held: true, ...this.turnRef(turn), background: [] };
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
	async resumeUsage(key: string, by: "reset" | "person" = "reset"): Promise<number> {
		const { db } = this.deps;
		const plain = key.startsWith(ASK_PREFIX) ? key.slice(ASK_PREFIX.length) : key;
		await db.delete(agentUsageLimit).where(eq(agentUsageLimit.key, plain));
		// A message held for a person's choice (`crew_no_one_left` ask) stays until they make it.
		const freed = await db.update(chatQueue).set({ heldBy: null }).where(by === "person" ? inArray(chatQueue.heldBy, [plain, `${ASK_PREFIX}${plain}`]) : eq(chatQueue.heldBy, plain)).returning({ chatId: chatQueue.chatId });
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

	/** The usage limit holding this chat's messages, if any, and whose message it holds: Resume in the chat lifts that one. */
	async heldKey(chatId: string): Promise<{ key: string; userId: string } | null> {
		const [item] = await this.deps.db.select({ heldBy: chatQueue.heldBy, userId: chatQueue.userId }).from(chatQueue).where(and(eq(chatQueue.chatId, chatId), isNotNull(chatQueue.heldBy))).limit(1);
		return item?.heldBy ? { key: item.heldBy, userId: item.userId } : null;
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

	/**
	 * Why a turn was cut off, as the chat says it: a process in its box killed for memory, else what the API knows of
	 * how its runner's link went away since the turn started (`LinkRegistry.lossCause`), else the words used when
	 * nothing more is known.
	 */
	private cutOffCause(turn: LiveTurn): string {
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
	private async noteAttempt(row: ChatRow, text: string): Promise<void> {
		const id = this.attemptLines.get(row.id);
		if (id && (await this.update(row, id, { text }))) return;
		this.attemptLines.set(row.id, (await this.post(row, { role: "system", text })).id);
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
		const [said] = await db
			.select({ meta: chatMessage.meta })
			.from(chatMessage)
			.where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "agent"), sql`${chatMessage.meta}->'turnUsage'->>'contextTokens' IS NOT NULL`))
			.orderBy(desc(chatMessage.seq))
			.limit(1);
		const context = said?.meta.turnUsage?.contextTokens != null ? { tokens: said.meta.turnUsage.contextTokens, window: said.meta.turnUsage.contextWindow ?? null } : null;
		return { chatId: row.id, totals, limits, context };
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
			model: ranModel(turn),
			accountKind: turn.agent.apiKey || turn.agent.sealed?.kind === "apiKey" ? "key" : "signin",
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
		const row = await this.byId(chatId);
		if (row) await this.stopAllBackground(row, "Yard").catch((err) => console.error(JSON.stringify({ tag: "background_stop_failed", chatId, error: String(err) })));
	}
}
