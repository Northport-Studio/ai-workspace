import type { components } from "@yard/shared/client";
import type { ChatPlace, ContextEntity, PrototypePrefs } from "@yard/shared/contract";
import type { ConversationRange } from "@yard/shared/entity";
import { ApiRequestError } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import type { ComposerFile } from "./composer-attachments.svelte.ts";

/** The chat's types (re-exported by `chat.svelte.ts`) and the helpers its layers share. */
export type ChatDto = components["schemas"]["Chat"];
export type ChatSummaryDto = components["schemas"]["ChatSummary"];
export type ChatMessageDto = components["schemas"]["ChatMessage"];
export type ChatQueueItemDto = components["schemas"]["ChatQueueItem"];
export type ChatActivityDto = components["schemas"]["ChatActivity"];
export type ChatUsageDto = components["schemas"]["ChatUsage"];
export type ChatSubagentDto = components["schemas"]["ChatSubagent"];
export type ChatBackgroundDto = components["schemas"]["ChatBackgroundProcess"];
export type ChatStatus = ChatDto["status"];
export type AgentProvider = NonNullable<components["schemas"]["SendChatBody"]["provider"]>;
type Todo = NonNullable<ChatDto["live"]>["todos"][number];

/** A container's chats. Without one the sidebar shows the workspace's. `chatId` is the container's first chat. */
export interface ChatScope {
	containerId: string;
	chatId?: string;
	title: string;
}

/** The first message of a chat started from someone else's without one of the person's own (a plain fork). */
export const FORK_START = "Continue from the conversation quoted above: reply with one short line that you have the context.";

/** Starting a chat of one's own from someone else's waits for this to be confirmed. */
export interface ForkAsk {
	/** Whose chat it is. */
	owner: string;
	/** What would be sent: the composer's draft, or the answers to the agent's questions. */
	kind: "draft" | "answer";
	choice: AgentChoice;
	/** The answers, formatted, when `kind` is `answer`. */
	text?: string;
}

/** Which agent a message is sent to. Empty fields mean "the default". */
export interface AgentChoice {
	provider?: AgentProvider;
	model?: string;
	effort?: string;
}

/** What `submit` sends with besides the composer's own: the agent, and the board's doc the message was written on. */
export type SubmitChoice = AgentChoice & Pick<SendOptions, "docId">;

export interface SendOptions extends AgentChoice {
	/** What the message is given, as things and workspace files (`sendContext`): resolved, with what they depend on, into the files the agent reads. */
	context?: ContextEntity[];
	contextPaths?: string[];
	/** Paths of uploaded files. */
	attachments?: string[];
	/** The document the message is about, when it is not the open one ("Draft monitors" puts its drafts in a chosen one). */
	sheetId?: string | null;
	/** Monitors given as context without a block ("Ask the agent to check"): their own ids. */
	monitorIds?: string[];
	/** "Draft monitors": the API writes the one sentence the chat shows from these, and gives the agent the drafting instructions with the turn. */
	draftMonitors?: { repos: string[]; kinds: ("flow" | "cron" | "environment")[]; note?: string };
	docId?: string;
	/** The composer's prototype mode: the preferences of this run. */
	prototypePrefs?: PrototypePrefs;
	/** A project chat: what was linked to the project from the chat since its last message. */
	added?: { blockIds: string[]; repos: string[] };
	/** A project chat: the diff comment threads this message sends to the agent ("Send to <agent>"), recorded on them as sent. */
	commentThreads?: string[];
}

/** The turn in progress, as far as this tab has seen it. */
export interface LiveTurn {
	/** Empty until the first event of the turn says which one it is. */
	turnId: string;
	text: string;
	activity: ChatActivityDto[];
	/** Subagents the agent handed work to; their steps are in `activity` with a `parent`. */
	subagents: ChatSubagentDto[];
	todos: Todo[];
	/** Waiting in the runner's queue: its place, and why (every slot taken, or the runner overloaded). */
	queuedPosition: number | null;
	queuedReason: "concurrency" | "load" | null;
	/** The runner's CPU and memory when it held the turn for load. */
	load: { cpuPercent: number | null; memPercent: number | null } | null;
	/** A queued message can be pushed into this turn now (steered). */
	canSteer: boolean;
}

/** A message waiting for the agent. `pending` ones have not reached the server yet. */
export interface QueueEntry {
	id: string;
	text: string;
	author: { id: string; name: string };
	pending: boolean;
	/** Waiting for the agent account's AI usage to come back. */
	held: boolean;
	/** A chat message that may be pushed into a running turn (see `LiveTurn.canSteer` for whether the turn takes one). */
	steerable: boolean;
	/** On its way into the running turn. */
	steering: boolean;
	/** Its words can be changed while it waits. */
	editable: boolean;
}

/** A file of the next message (`ComposerAttachments`): uploading, uploaded, or stopped with why. */
export type ChatAttachment = ComposerFile;

/** A canvas block used as context for the next message. */
export interface ChatContextBlock {
	id: string;
	label: string;
	/** Set for a block picked from another tab than the open one ("Edit context"): the tab it is on (null: the first tab). */
	sheetId?: string | null;
	/** Attached from outside the chat's place: the section it came from ("Canvas", "Prototypes"). Told to the agent as a link. */
	from?: string;
}

/**
 * Something dropped on the composer or picked from its attach menu, for the next message: a doc or canvas tab (read
 * whole where the chat can), or a project, goal, repository or chat (told to the agent as a link).
 */
export interface ChatDroppedDoc {
	/** `entity`: a thing of the entity store (a task, a chart, a mod's issue) by its key, written as a file from its components. */
	kind: "doc" | "canvas" | "project" | "goal" | "repo" | "chat" | "research" | "file" | "action" | "conversation" | "entity";
	/** The doc's id, the canvas tab's sheet id, the project's, goal's, repository's, chat's or conversation's id. */
	id: string;
	label: string;
	/** Attached from outside the chat's place: the section it came from ("Docs", "Projects"). Told to the agent as a link. */
	from?: string;
	/** A conversation: which of its messages go in (the last 50 until one is chosen), and how many that is, once known. */
	range?: ConversationRange;
	size?: number;
	/** A store entity: how many of its personal fields this chat does not read (`personal-context.ts`). */
	hidden?: number;
	/** A chart: read live, or a dated snapshot (`id` is then the snapshot's). */
	as?: "live" | "snapshot";
}

/** A block or repository linked to the project from its chat: a chip until the next message, which names it as newly added. */
export interface ChatAddedItem {
	kind: "block" | "repository";
	/** The block's id, or the repository's id. */
	id: string;
	label: string;
	/** A repository's full name, as the agent is told it. */
	name?: string;
}

/** Why the last send was refused. */
export interface SendProblem {
	/** `agent_not_connected`, `runner_offline`, `container_deleted`, `forbidden`, `rate_limited`, or the API's code. */
	code: string;
	message: string;
}

export type QuestionAnswers = Record<string, string | string[]>;

/** What a chat needs to know about the workspace it belongs to. Functions, because the workspace loads after the session is made. */
export interface ChatHost {
	workspaceId(): string;
	user(): { id: string; name: string };
	/** The sheet of the workspace canvas that is open: a workspace message takes its context from there. Null: the first sheet. */
	sheetId?(): string | null;
	/** The page a workspace message is written on, when the agent should know: Quick start (it can then do a step of the guide). */
	place?(): "quick-start" | undefined;
	/** Where the person is right now (page, item, canvas tab): sent with every workspace message, so the agent is told the place of each one. */
	location?(): ChatPlace | null;
	/** The stats a workspace message is asked about (the Insights page): every stat of the page, or the ones named. */
	stats?(): { allStats: true } | { statIds: string[] } | null;
	/** Changes of a project's review digest asked about ("Ask about this"): sent with a project chat's message. */
	reviewChanges?(): { repo: string; changeId: string }[];
	/** A chat of this person's own was started from another one: it is shown, with the message on its way. */
	forked?(chat: ChatDto): void;
	/** Where a workspace file attached by its path (`@`, Files) loads from: its thumbnail in the composer. */
	fileUrl?(path: string): string | null;
}

export const emptyLive = (turnId = ""): LiveTurn => ({ turnId, text: "", activity: [], subagents: [], todos: [], queuedPosition: null, queuedReason: null, load: null, canSteer: false });

export function problemOf(err: unknown): SendProblem {
	if (err instanceof ApiRequestError) {
		if (err.code === "agent_not_connected") return { code: err.code, message: err.message || "Connect an agent account first." };
		if (err.code === "runner_offline") return { code: err.code, message: "The computer is offline, so the agent cannot run. Your message was not sent." };
		if (err.code === "container_deleted") return { code: err.code, message: "This project was deleted. Its chat is read-only." };
		if (err.code === "container_closed") return { code: err.code, message: "This project is closed. Its chat is read-only until it is reopened." };
		if (err.code === "vault_missing") return { code: err.code, message: "This computer has no vault access, so it cannot open the agent's sign-in. An org admin approves it on the Computers page." };
		if (err.code === "vault_unavailable" || err.code === "runner_outdated") return { code: err.code, message: err.message || "No computer that can open this organization's secrets is online." };
		if (err.code === "not_your_chat") return { code: err.code, message: err.message || "This is someone else's chat. Only its owner can continue it." };
		if (err.status === 403) return { code: "forbidden", message: "You can read this chat but not send messages." };
		if (err.status === 429) return { code: "rate_limited", message: "You are sending messages too quickly. Wait a moment and try again." };
		return { code: err.code || "error", message: errorText(err) };
	}
	return { code: "error", message: errorText(err) };
}

/** Why "Open in terminal" was refused, as the person is told it. */
export function terminalRefusal(err: unknown): string {
	if (!(err instanceof ApiRequestError)) return errorText(err);
	if (err.code === "agent_unsupported") return "Only Claude Code and Codex run in a terminal. Pick one of them for this chat.";
	if (err.code === "runner_offline") return "The computer is offline, so the agent cannot run in a terminal.";
	if (err.code === "runner_update_required") return err.message || "This computer is too old to run the agent in a terminal. Update it first.";
	if (err.code === "container_unstarted") return err.message || "This project's box has not started yet. Try again once it is set up.";
	if (err.code === "not_your_chat") return "Only this chat's owner can open its agent in a terminal.";
	return errorText(err);
}
