import { activityText, type ChatQuestion, chatTitle, DECIDE_FOR_ME, formatAnswers, NOTE_ATTACHMENTS } from "@yard/shared/chat";
export { NOTE_ATTACHMENTS };
import type { components } from "@yard/shared/client";
import type { ChatDelta, ChatLimitsEvent } from "@yard/shared/contract";
import type { ChatPlace, ContextEntity, PrototypePrefs } from "@yard/shared/contract";
import type { ConversationRange } from "@yard/shared/entity";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { ComposerAttachments, type ComposerFile } from "./composer-attachments.svelte.ts";
import { mergeLiveText } from "./feed.ts";
import { contextFields, sendContext } from "./send-context.ts";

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
const FORK_START = "Continue from the conversation quoted above: reply with one short line that you have the context.";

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

interface Buffered {
	name: string;
	chatId: string;
	payload: unknown;
}

const emptyLive = (turnId = ""): LiveTurn => ({ turnId, text: "", activity: [], subagents: [], todos: [], queuedPosition: null, queuedReason: null, load: null, canSteer: false });
let counter = 0;

function problemOf(err: unknown): SendProblem {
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
function terminalRefusal(err: unknown): string {
	if (!(err instanceof ApiRequestError)) return errorText(err);
	if (err.code === "agent_unsupported") return "Only Claude Code and Codex run in a terminal. Pick one of them for this chat.";
	if (err.code === "runner_offline") return "The computer is offline, so the agent cannot run in a terminal.";
	if (err.code === "runner_update_required") return err.message || "This computer is too old to run the agent in a terminal. Update it first.";
	if (err.code === "container_unstarted") return err.message || "This project's box has not started yet. Try again once it is set up.";
	if (err.code === "not_your_chat") return "Only this chat's owner can open its agent in a terminal.";
	return errorText(err);
}

/**
 * One chat with an agent: its messages, what is queued, the reply being
 * written, and the composer's unsent state. Kept up to date by the realtime
 * events the registry hands it. Actions report success as a boolean.
 */
export class ChatController {
	/** The chat's id. */
	id = $state<string | null>(null);
	/** Whose chat it is: only they write in it. */
	owner = $state.raw<{ id: string; name: string } | null>(null);
	/** The chat this one was started from, quoted to its agent as text. */
	forkedFrom = $state.raw<ChatDto["forkedFrom"]>(null);
	/** "Start my own chat" was chosen on someone else's chat: waiting for "Start my chat". */
	forkAsk = $state.raw<ForkAsk | null>(null);
	forking = $state(false);
	/** What the chat is about (`ChatDto.scope`): a block's and an investigation's chat are everyone's who may edit. Null until loaded. */
	scope = $state<ChatDto["scope"] | null>(null);
	/** "Summarize and continue in a new chat": the summary is being written. */
	continuing = $state(false);
	messages = $state.raw<ChatMessageDto[]>([]);
	/** Older messages exist on the server. */
	hasMore = $state(false);
	status = $state<ChatStatus>("idle");
	live = $state.raw<LiveTurn | null>(null);
	loading = $state(false);
	/** The first load has finished (successfully or not). */
	loaded = $state(false);
	loadingOlder = $state(false);
	error = $state<string | null>(null);
	/** Why the last send was refused. Cleared by the next send. */
	problem = $state.raw<SendProblem | null>(null);
	/** The container is gone: the chat can be read, not written. */
	deleted = $state(false);
	stopping = $state(false);
	/** The conversation's AI usage, and (for its owner) their account's plan limits. Null until read. */
	usage = $state.raw<ChatUsageDto | null>(null);
	/** Subagents asked to stop whose status has not changed yet. */
	stoppingSubagents = $state.raw<string[]>([]);
	/** Work the agent left running in the box (ended and stopped ones stay until it picks up the result). */
	background = $state.raw<ChatBackgroundDto[]>([]);
	/** Background processes asked to stop whose state has not changed yet. */
	stoppingBackground = $state.raw<string[]>([]);
	/** The subagent whose thread is open in place of the feed. */
	openSubagent = $state<string | null>(null);
	/** The list of this chat's completed agents is shown over the feed ("View 6 completed agents"). */
	completedOpen = $state(false);
	/** The agent runs as its own CLI in a terminal session (status `terminal`): the terminal to attach to. Null otherwise, or until read. */
	terminalId = $state<string | null>(null);
	/** The terminal session's CLI is answering: the chat shows it working, and Stop interrupts it. */
	terminalBusy = $state(false);
	/** "Open in terminal" is on its way. */
	openingTerminal = $state(false);
	/** "Open in terminal" was asked while a turn runs: the terminal session opens once the turn is over. */
	terminalPending = $state(false);
	/** "End" was pressed: waiting for the session to end. */
	endingTerminal = $state(false);

	// The composer: kept here so it survives switching to another chat and back.
	draft = $state("");
	context = $state.raw<ChatContextBlock[]>([]);
	/** Monitors the next message carries as context without a board block ("Flow: Sign in"); they go with that one message. */
	monitors = $state.raw<ChatContextBlock[]>([]);
	/** Docs and canvas tabs dropped on the composer; they go with the next message only. */
	dropped = $state.raw<ChatDroppedDoc[]>([]);
	/** A project chat: what was linked to the project from the chat since its last message (`ChatAddedItem`). */
	added = $state.raw<ChatAddedItem[]>([]);
	/** The files of the next message. */
	readonly files = new ComposerAttachments(
		() => this.host.workspaceId(),
		(path) => this.host.fileUrl?.(path) ?? null,
	);
	get attachments(): ChatAttachment[] {
		return this.files.items;
	}
	set attachments(items: ChatAttachment[]) {
		this.files.items = items;
	}
	/**
	 * A queued message being edited in the composer: its text is the draft, and what was typed before waits in `put`
	 * to come back once the edit is saved or cancelled.
	 */
	editing = $state.raw<{ id: string; put: string } | null>(null);

	// The question form.
	answers = $state.raw<QuestionAnswers>({});
	/** Free text sent after the answers. */
	note = $state("");
	/** Id of the message whose questions were just answered. */
	answeredFor = $state<string | null>(null);
	answering = $state(false);

	#queue = $state.raw<ChatQueueItemDto[]>([]);
	#pending = $state.raw<QueueEntry[]>([]);
	/** Queue ids the server has told this tab about. */
	#seen = new Set<string>();
	/** Unsent messages taken back before the server answered. */
	#withdrawn = new Set<string>();
	/** Queue ids on their way into the running turn. */
	#steering = $state.raw<string[]>([]);
	/** Turns whose final message has arrived: a late delta must not reopen them. */
	#ended = new Set<string>();
	/** Events that arrived while a load was out. */
	#buffer: Buffered[] | null = null;
	#load: Promise<boolean> | null = null;
	#disposed = false;

	constructor(
		private readonly host: ChatHost,
		chatId: string,
		/** The container the chat is in; null for the workspace's. */
		readonly containerId: string | null = null,
	) {
		this.id = chatId;
	}

	/** This person's own chat: what they write goes to their agent here. Unknown until loaded. */
	get mine(): boolean {
		return !this.owner || this.owner.id === this.host.user().id;
	}

	/**
	 * Someone else's chat, or one whose owner is gone: only its owner carries it on, so this person reads it and starts a
	 * chat of their own from it (`continueInNew`). A block's or an investigation's chat is everyone's. False until loaded.
	 */
	get othersChat(): boolean {
		if (!this.loaded || this.scope === "prototype" || this.scope === "investigation") return false;
		return !this.owner || this.owner.id !== this.host.user().id;
	}

	/** Waiting messages, oldest first: the server's, then the ones on their way there. */
	get queue(): QueueEntry[] {
		return [...this.#queue.map((item) => ({ id: item.id, text: item.text, author: item.author, pending: false, held: item.held, steerable: item.steerable, steering: this.#steering.includes(item.id), editable: item.editable })), ...this.#pending];
	}

	get running(): boolean {
		return this.status === "running";
	}

	/** The agent runs in a terminal session: what is sent is typed into it, and nothing waits in the queue. */
	get inTerminal(): boolean {
		return this.status === "terminal";
	}

	/** The agent is at work: a turn runs, or the terminal session's CLI is answering. */
	get working(): boolean {
		return this.running || (this.inTerminal && this.terminalBusy);
	}

	get uploading(): boolean {
		return this.files.uploading;
	}

	/** The newest agent message that asked something nobody has answered yet. */
	get openQuestions(): ChatMessageDto | null {
		const last = this.messages[this.messages.length - 1];
		return last && last.role === "agent" && last.questions.length > 0 ? last : null;
	}

	// ── Loading ─────────────────────────────────────────────────────────

	/** Reads the chat. Calls made while one is out share it. */
	load(): Promise<boolean> {
		this.#load ??= this.#fetch(0).finally(() => (this.#load = null));
		return this.#load;
	}

	async #fetch(attempt: number): Promise<boolean> {
		if (this.#disposed) return false;
		if (!this.loaded) this.loading = true;
		this.#buffer = [];
		try {
			const chat = await unwrap(api.GET("/v1/chats/{id}", { params: { path: { id: this.id! } } }));
			if (this.#disposed) return false;
			const during = (this.#buffer ?? []).filter((event) => event.chatId === chat.id);
			this.#buffer = null;
			this.#apply(chat, during);
			this.error = null;
			void this.loadUsage();
			// Something other than a piece of the reply changed while the request was out: the copy may already be old.
			if (during.some((event) => event.name !== "chat.delta") && attempt < 2) return this.#fetch(attempt + 1);
			return true;
		} catch (err) {
			if (!this.#disposed) this.error = errorText(err);
			return false;
		} finally {
			this.#buffer = null;
			this.loading = false;
			this.loaded = true;
		}
	}

	/** Takes a copy of the chat that was read elsewhere (the tabs read this person's own). */
	adopt(chat: ChatDto): void {
		if (this.loaded || this.#disposed) return;
		this.#apply(chat, []);
		this.loaded = true;
		void this.loadUsage();
	}

	/** Reads the conversation's AI usage. A failure leaves what was shown: the meter is not worth an error. */
	async loadUsage(): Promise<boolean> {
		if (!this.id || this.#disposed) return false;
		const { data } = await api.GET("/v1/chats/{id}/usage", { params: { path: { id: this.id } } }).catch(() => ({ data: undefined }));
		if (!data || this.#disposed || data.chatId !== this.id) return false;
		this.usage = data;
		return true;
	}

	/** Its owner's plan limits changed during a turn of this chat (their own channel; never someone else's). */
	limitsChanged(event: ChatLimitsEvent): void {
		if (event.chatId !== this.id || this.#disposed) return;
		const totals = this.usage?.totals ?? { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: null, turns: 0 };
		this.usage = { chatId: event.chatId, totals, limits: event.limits };
	}

	#apply(chat: ChatDto, during: Buffered[]): void {
		this.id = chat.id;
		this.owner = chat.owner;
		this.forkedFrom = chat.forkedFrom;
		this.scope = chat.scope;
		// Pages loaded with "Load earlier" stay, unless so much was missed that there is a gap.
		const first = chat.messages[0]?.seq ?? Number.POSITIVE_INFINITY;
		const older = this.messages.filter((message) => message.seq < first);
		const contiguous = older.length > 0 && older[older.length - 1]!.seq === first - 1;
		this.messages = contiguous ? [...older, ...chat.messages] : chat.messages;
		if (!contiguous) this.hasMore = chat.hasMore;
		this.#queue = chat.queue;
		this.#editedGone();
		for (const item of chat.queue) this.#seen.add(item.id);
		this.status = chat.status;
		this.terminalId = chat.status === "terminal" ? (chat.live?.terminal?.terminalId ?? null) : null;
		this.terminalBusy = chat.status === "terminal" && !!chat.live?.terminal?.busy;
		this.terminalPending = !!chat.terminalPending;
		this.background = chat.background ?? [];

		let live: LiveTurn | null = chat.live ? { turnId: chat.live.turnId, text: chat.live.text, activity: chat.live.activity, subagents: chat.live.subagents ?? [], todos: chat.live.todos, queuedPosition: chat.live.queuedPosition, queuedReason: chat.live.queuedReason, load: chat.live.load, canSteer: chat.live.canSteer } : null;
		if (live) {
			const deltas = during.filter((event) => event.name === "chat.delta").map((event) => event.payload as ChatDelta).filter((delta) => delta.turnId === live!.turnId);
			// A rewrite during the load is the whole reply as of then: the text that came after it goes on from it.
			const rewrite = deltas.findLastIndex((delta) => delta.kind === "rewrite");
			const base = rewrite < 0 ? live.text : (deltas[rewrite] as Extract<ChatDelta, { kind: "rewrite" }>).text;
			live = { ...live, text: mergeLiveText(base, deltas.slice(rewrite + 1).flatMap((delta) => (delta.kind === "text" ? [delta.text] : []))) };
			for (const delta of deltas) if (delta.kind !== "text" && delta.kind !== "rewrite") live = this.#reduce(live, delta);
		} else if (chat.status === "running" || chat.status === "terminal") {
			live = emptyLive();
		}
		this.live = live;
		this.#settled();
	}

	/** Reads the page before the oldest message shown. */
	async loadOlder(): Promise<boolean> {
		const first = this.messages[0];
		if (!this.id || !first || !this.hasMore || this.loadingOlder) return false;
		this.loadingOlder = true;
		try {
			const page = await unwrap(api.GET("/v1/chats/{id}/messages", { params: { path: { id: this.id }, query: { before: first.seq } } }));
			const known = new Set(this.messages.map((message) => message.id));
			this.messages = [...page.messages.filter((message) => !known.has(message.id)), ...this.messages];
			this.hasMore = page.hasMore;
			return true;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.loadingOlder = false;
		}
	}

	// ── Realtime ────────────────────────────────────────────────────────

	/** Takes a `chat.*` event from this chat's own channel (`chat:<id>`). Events of other chats are ignored. */
	event(name: string, payload: unknown): void {
		const chatId = (payload as { chatId?: unknown } | null)?.chatId;
		if (typeof chatId !== "string" || this.#disposed) return;
		this.#buffer?.push({ name, chatId, payload });
		if (chatId !== this.id) return;
		if (name === "chat.queue") {
			const { queue } = payload as { queue: ChatQueueItemDto[] };
			for (const item of queue) this.#seen.add(item.id);
			this.#queue = queue;
			this.#editedGone();
		} else if (name === "chat.message") {
			this.#message(payload as ChatMessageDto);
		} else if (name === "chat.status") {
			const { status, terminalPending } = payload as { status: ChatStatus; terminalPending?: boolean };
			this.status = status;
			this.terminalPending = !!terminalPending;
			this.#settled();
			if (status !== "terminal") {
				this.terminalId = null;
				this.terminalBusy = false;
				this.endingTerminal = false;
			} else {
				// The session lives on: its reply streams in as a turn does. The event does not say which terminal it is.
				this.stopping = false;
				this.live ??= emptyLive();
				if (!this.terminalId) void this.load();
				return;
			}
			// A turn kept open only for its CLI's background shells is still the same turn: what it wrote stays.
			if (status === "background" && this.live) return;
			if (status !== "running") {
				this.live = null;
				this.stopping = false;
				this.stoppingSubagents = [];
			} else if (!this.live) this.live = emptyLive();
		} else if (name === "chat.background") {
			this.background = (payload as { background: ChatBackgroundDto[] }).background;
			this.stoppingBackground = this.stoppingBackground.filter((id) => this.background.some((p) => p.id === id && p.state === "running"));
		} else if (name === "chat.delta") {
			const delta = payload as ChatDelta;
			if (this.#ended.has(delta.turnId)) return;
			// The terminal session's CLI started or finished answering: nothing of the reply changes.
			if (delta.kind === "terminal") {
				this.terminalBusy = delta.busy;
				if (!delta.busy) this.stopping = false;
				return;
			}
			const live = this.live;
			// A new turn id means the previous turn is over, whatever this tab saw of it.
			this.live = this.#reduce(!live || (live.turnId && live.turnId !== delta.turnId) ? emptyLive(delta.turnId) : live, delta);
		}
	}

	#reduce(live: LiveTurn, delta: ChatDelta): LiveTurn {
		const next = live.turnId ? live : { ...live, turnId: delta.turnId };
		if (delta.kind === "text") return { ...next, text: next.text + delta.text };
		if (delta.kind === "rewrite") return { ...next, text: delta.text };
		if (delta.kind === "tool") {
			const at = next.activity.findIndex((step) => step.id === delta.activity.id);
			return { ...next, activity: at < 0 ? [...next.activity, delta.activity] : next.activity.map((step, i) => (i === at ? delta.activity : step)) };
		}
		if (delta.kind === "subagent") {
			const at = next.subagents.findIndex((s) => s.id === delta.subagent.id);
			if (delta.subagent.status !== "running") this.stoppingSubagents = this.stoppingSubagents.filter((id) => id !== delta.subagent.id);
			return { ...next, subagents: at < 0 ? [...next.subagents, delta.subagent] : next.subagents.map((s, i) => (i === at ? delta.subagent : s)) };
		}
		if (delta.kind === "todos") return { ...next, todos: delta.todos };
		if (delta.kind === "queued") return { ...next, queuedPosition: delta.position, queuedReason: delta.reason, load: delta.reason === "load" ? { cpuPercent: delta.cpuPercent, memPercent: delta.memPercent } : null, canSteer: false };
		// A message was steered in: the reply so far arrives as a message of its own, and the live one starts again.
		if (delta.kind === "split") return { ...next, text: "", activity: next.activity.filter((step) => !step.done) };
		if (delta.kind === "terminal") return next;
		return { ...next, queuedPosition: null, queuedReason: null, load: null, canSteer: delta.canSteer };
	}

	#message(message: ChatMessageDto): void {
		const at = this.messages.findIndex((existing) => existing.id === message.id);
		if (at >= 0) this.messages = this.messages.map((existing, i) => (i === at ? message : existing));
		else this.messages = [...this.messages, message].sort((a, b) => a.seq - b.seq);
		if (message.role === "agent" && at < 0 && message.turnUsage && this.usage) {
			// What the turn used counts in the conversation's total at once, without another read.
			const t = this.usage.totals;
			const u = message.turnUsage;
			const costUsd = u.costUsd === null ? t.costUsd : (t.costUsd ?? 0) + u.costUsd;
			this.usage = { ...this.usage, totals: { inputTokens: t.inputTokens + u.inputTokens, outputTokens: t.outputTokens + u.outputTokens, cacheReadTokens: t.cacheReadTokens + u.cacheReadTokens, cacheWriteTokens: t.cacheWriteTokens + u.cacheWriteTokens, costUsd, turns: t.turns + 1 } };
		} else if (message.role === "agent" && at < 0 && message.turnUsage) void this.loadUsage();
		if (message.role === "agent" && !message.continued && this.inTerminal) {
			// A terminal session is one turn that answers again and again: the next answer streams under the same turn id.
			const live = this.live;
			this.live = { ...emptyLive(live?.turnId ?? ""), subagents: (live?.subagents ?? []).filter((s) => s.status === "running"), todos: live?.todos ?? [] };
		} else if (message.role === "agent" && !message.continued) {
			// The finished reply takes the place of the one being streamed.
			if (this.live?.turnId) this.#ended.add(this.live.turnId);
			this.live = null;
		} else if (message.role === "user" && this.answeredFor) {
			// The answer is in the conversation now; the form has nothing left to show.
			this.answeredFor = null;
			this.answers = {};
			this.note = "";
		}
	}

	// ── Actions ─────────────────────────────────────────────────────────

	/** Queues a message. It shows in the queue at once and starts when the agent is free. */
	async send(text: string, options: SendOptions = {}): Promise<boolean> {
		return (await this.#send(text, options)) !== null;
	}

	/**
	 * `send`, then straight into the running turn (a board's doc composer, whose text is not this chat's draft). True
	 * once it is queued: when the turn cannot take it now, it stays queued and runs next.
	 */
	async sendAndSteer(text: string, options: SendOptions = {}): Promise<boolean> {
		const item = await this.#send(text, options);
		if (!item) return false;
		await this.steer(item.id);
		return true;
	}

	/** `send`, answering with the queued item (null when it was not queued). */
	async #send(text: string, options: SendOptions): Promise<ChatQueueItemDto | null> {
		const body = text.trim();
		if (!body) return null;
		if (!this.id && !(await this.load())) {
			this.problem = { code: "error", message: this.error ?? "The chat could not be loaded." };
			return null;
		}
		const user = this.host.user();
		const entry: QueueEntry = { id: `pending-${++counter}`, text: body, author: { id: user.id, name: user.name }, pending: true, held: false, steerable: false, steering: false, editable: false };
		// Into a terminal session it is typed at once: it never waits, so it is not shown as waiting either.
		const typed = this.inTerminal;
		if (!typed) this.#pending = [...this.#pending, entry];
		this.problem = null;
		try {
			const item = await unwrap(
				api.POST("/v1/chats/{id}/messages", {
					params: { path: { id: this.id! } },
					body: { text: body, ...(options.context?.length ? { context: options.context } : {}), ...(options.contextPaths?.length ? { contextPaths: options.contextPaths } : {}), sheetId: options.sheetId !== undefined ? options.sheetId : (this.host.sheetId?.() ?? null), ...(options.monitorIds?.length ? { monitorIds: options.monitorIds } : {}), ...(options.draftMonitors ? { draftMonitors: options.draftMonitors } : {}), ...(this.host.place?.() && !this.containerId ? { place: this.host.place() } : {}), ...(this.host.location?.() && !this.containerId ? { location: this.host.location()! } : {}), ...(options.docId ? { docId: options.docId } : {}), ...(options.prototypePrefs ? { prototypePrefs: options.prototypePrefs } : {}), ...(options.added && this.containerId ? { added: options.added } : {}), ...(options.commentThreads?.length && this.containerId ? { commentThreads: options.commentThreads } : {}), ...(!this.containerId ? (this.host.stats?.() ?? {}) : {}), ...(this.containerId && this.host.reviewChanges?.().length ? { reviewChanges: this.host.reviewChanges() } : {}), attachments: options.attachments ?? [], provider: options.provider, model: options.model || undefined, effort: options.effort || undefined },
				}),
			);
			this.#pending = this.#pending.filter((pending) => pending.id !== entry.id);
			if (this.#withdrawn.delete(entry.id)) {
				void this.unqueue(item.id);
				return null;
			}
			// Typed into the terminal: it is in the conversation already (or about to be), not in the queue.
			if (typed || this.inTerminal) return item;
			// The socket usually says so first. When it has not yet, show the item until it does.
			if (!this.#seen.has(item.id)) {
				this.#seen.add(item.id);
				this.#queue = [...this.#queue, item];
			}
			return item;
		} catch (err) {
			this.#pending = this.#pending.filter((pending) => pending.id !== entry.id);
			this.#withdrawn.delete(entry.id);
			this.problem = problemOf(err);
			if (this.problem.code === "container_deleted") this.deleted = true;
			return null;
		}
	}

	/** Sends what is in the composer with the chosen agent. The draft comes back if the send is refused. */
	async submit(choice: SubmitChoice = {}): Promise<boolean> {
		if (this.editing) return this.saveEdit();
		return (await this.#submit(choice)) !== null;
	}

	/**
	 * Sends what is in the composer straight into the running turn: it is queued, then steered. When the turn cannot
	 * take it now, it stays queued and runs next.
	 */
	async steerDraft(choice: SubmitChoice = {}): Promise<boolean> {
		const item = await this.#submit(choice);
		return item ? this.steer(item.id) : false;
	}

	/** "Edit" on a queued message: its words go into the composer, and Send saves them in its place in the queue. */
	editQueued(itemId: string): void {
		const item = this.#queue.find((entry) => entry.id === itemId);
		if (!item?.editable) return;
		this.editing = { id: itemId, put: this.editing ? this.editing.put : this.draft };
		this.draft = item.text;
	}

	/** The message being edited left the queue (its turn took it, someone took it back): the edit becomes a new message to send. */
	#editedGone(): void {
		if (!this.editing || this.#queue.some((entry) => entry.id === this.editing!.id)) return;
		this.editing = null;
		toasts.show("That message already went to the agent. Your edit is in the box: send it as a new message.");
	}

	/** Leaves the edit: the queued message stays as it was, and what was typed before is back in the composer. */
	cancelEdit(): void {
		if (!this.editing) return;
		this.draft = this.editing.put;
		this.editing = null;
	}

	/** Saves the composer's text into the queued message being edited. False when it was taken meanwhile: the text stays to be sent anew. */
	async saveEdit(): Promise<boolean> {
		const editing = this.editing;
		const text = this.draft.trim();
		if (!editing || !text || !this.id) return false;
		try {
			const item = await unwrap(api.PATCH("/v1/chats/{id}/queue/{item}", { params: { path: { id: this.id, item: editing.id } }, body: { text } }));
			this.#queue = this.#queue.map((entry) => (entry.id === item.id ? item : entry));
			if (this.editing?.id === editing.id) {
				this.draft = editing.put;
				this.editing = null;
			}
			return true;
		} catch (err) {
			if (err instanceof ApiRequestError && err.status === 409 && err.code === "queue_item_taken") {
				// Too late: the edit becomes a message of its own to send, if the person wants to.
				this.editing = null;
				toasts.show("That message already went to the agent. Your edit is in the box: send it as a new message.");
			} else toasts.show(errorText(err), "error");
			return false;
		}
	}

	/** `submit`, answering with the queued item (null when nothing was queued). */
	async #submit(choice: SubmitChoice): Promise<ChatQueueItemDto | null> {
		if (this.uploading) {
			toasts.show("Wait for the upload to finish.");
			return null;
		}
		// Someone else's chat is written in as it is: the turn runs on this person's own agent account, which gets the
		// messages so far as context. "Start my own chat" (`startOwn`) makes a separate one instead.
		const draft = this.draft;
		const files = this.attachments;
		const text = draft.trim() || (files.length ? `See the attached ${files.length === 1 ? "file" : "files"}.` : "");
		if (!text) return null;
		const monitors = this.monitors;
		const added = this.added;
		const dropped = this.dropped;
		this.draft = "";
		this.attachments = [];
		this.monitors = [];
		this.added = [];
		this.dropped = [];
		// Blocks picked here, blocks of other tabs, and what was dropped on the composer: things, read with what they depend on.
		const given = sendContext(
			[...this.context.map((block) => ({ kind: "block", id: block.id, label: block.label, ...(block.sheetId !== undefined ? { sheetId: block.sheetId } : {}) })), ...monitors.map((monitor) => ({ kind: "monitor", id: monitor.id })), ...dropped.map((d) => ({ kind: d.kind, id: d.id, label: d.label, ...(d.kind === "repo" ? { repoId: d.id } : {}), ...(d.range ? { range: d.range } : {}) }))],
			files.flatMap((file) => (file.path ? [file.path] : [])),
		);
		const newly = added.length ? { blockIds: added.flatMap((a) => (a.kind === "block" ? [a.id] : [])), repos: added.flatMap((a) => (a.kind === "repository" ? [a.name ?? a.label] : [])) } : undefined;
		const item = await this.#send(text, { ...choice, ...(newly ? { added: newly } : {}), ...given, attachments: files.flatMap((file) => (file.path ? [file.path] : [])) });
		if (!item && this.problem) {
			if (!this.draft) this.draft = draft;
			if (!this.monitors.length) this.monitors = monitors;
			if (!this.added.length) this.added = added;
			if (!this.dropped.length) this.dropped = dropped;
			this.attachments = [...files, ...this.attachments];
		} else this.files.release(files);
		return item;
	}

	/** The turn that waits in the runner's queue is being started ahead of it. */
	startingNow = $state(false);
	/** Start now was pressed while the turn waits for the runner's load: the warning is up, waiting for a yes. */
	confirmingStart = $state(false);

	/**
	 * Starts the turn that waits in the runner's queue now, over the runner's limit. While it waits for the runner's
	 * load, the first press only raises the warning; `confirmed` is the person's yes to it.
	 */
	async startNow(confirmed = false): Promise<boolean> {
		if (!this.id || this.startingNow) return false;
		if (this.live?.queuedReason === "load" && !confirmed) {
			this.confirmingStart = true;
			return false;
		}
		this.confirmingStart = false;
		this.startingNow = true;
		try {
			const { started } = await unwrap(api.POST("/v1/chats/{id}/start-now", { params: { path: { id: this.id }, query: confirmed ? { confirmLoad: "true" } : {} } }));
			return started;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.startingNow = false;
		}
	}

	/** The failed turn, or the messages held for AI usage, are being sent again. */
	retrying = $state(false);
	resuming = $state(false);
	/** The turn the runner going offline cut off is being carried on. */
	resumingTurn = $state(false);

	/**
	 * Carries on the turn the runner going offline cut off: the agent picks up where it left off; nothing is sent again.
	 * While the runner is offline it waits in the queue and starts when the runner is back.
	 */
	async resumeInterrupted(): Promise<boolean> {
		if (!this.id || this.resumingTurn) return false;
		this.resumingTurn = true;
		try {
			const { queue } = await unwrap(api.POST("/v1/chats/{id}/resume", { params: { path: { id: this.id } } }));
			for (const item of queue) this.#seen.add(item.id);
			this.#queue = queue;
			this.#editedGone();
			if (this.status === "error") this.status = "idle";
			return true;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.resumingTurn = false;
		}
	}

	/** Sends again what the last turn was asked, after it ended in an error. */
	async retry(): Promise<boolean> {
		if (!this.id || this.retrying) return false;
		this.retrying = true;
		try {
			await unwrap(api.POST("/v1/chats/{id}/retry", { params: { path: { id: this.id } } }));
			return true;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.retrying = false;
		}
	}

	/** Usage is available again: the messages held for the agent account go back into the queue. */
	async resumeUsage(): Promise<boolean> {
		if (!this.id || this.resuming) return false;
		this.resuming = true;
		try {
			await unwrap(api.POST("/v1/chats/{id}/resume-usage", { params: { path: { id: this.id } } }));
			return true;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.resuming = false;
		}
	}

	/** Stops the running turn. */
	async stop(): Promise<boolean> {
		if (!this.id || this.stopping) return false;
		this.stopping = true;
		try {
			const { stopped } = await unwrap(api.POST("/v1/chats/{id}/cancel", { params: { path: { id: this.id } } }));
			// The status event clears `stopping`; when nothing was running there will be none. A terminal session's CLI
			// is interrupted and goes on, so its status stays.
			if (!stopped || this.inTerminal) this.stopping = false;
			return stopped;
		} catch (err) {
			this.stopping = false;
			toasts.show(errorText(err), "error");
			return false;
		}
	}

	// ── Terminal session ────────────────────────────────────────────────

	/** Called each time the status is known anew: what waits for the terminal session asked for after a turn. */
	#statusWaiters: (() => void)[] = [];

	#settled(): void {
		for (const waiter of this.#statusWaiters.slice()) waiter();
	}

	/** The terminal asked for after the running turn: it, once the session is open, or null when it did not open. */
	#terminalWait: Promise<string | null> | null = null;

	#untilTerminal(): Promise<string | null> {
		this.#terminalWait ??= new Promise<string | null>((resolve) => {
			const check = () => {
				const opened = this.status === "terminal" && this.terminalId ? this.terminalId : null;
				if (!opened && (this.terminalPending || this.status === "terminal")) return;
				this.#statusWaiters = this.#statusWaiters.filter((waiter) => waiter !== check);
				this.#terminalWait = null;
				resolve(opened);
			};
			this.#statusWaiters = [...this.#statusWaiters, check];
			check();
		});
		return this.#terminalWait;
	}

	/**
	 * "Open in terminal": the chat's agent as its own CLI in a terminal session, on the chosen agent. Answers the
	 * terminal to attach to, or null. While a turn runs nothing is stopped: the session opens once the turn is over
	 * (`terminalPending`), and the answer waits for it.
	 */
	async openTerminal(choice: AgentChoice = {}, size?: { cols: number; rows: number }): Promise<string | null> {
		if (!this.id || this.openingTerminal) return null;
		if (this.inTerminal && this.terminalId) return this.terminalId;
		if (this.terminalPending && this.#terminalWait) return this.#terminalWait;
		this.openingTerminal = true;
		let terminalId: string | null;
		try {
			({ terminalId } = await unwrap(
				api.POST("/v1/chats/{id}/terminal", { params: { path: { id: this.id } }, body: { ...(size ? { cols: size.cols, rows: size.rows } : {}), provider: choice.provider, model: choice.model || undefined, effort: choice.effort || undefined } }),
			));
		} catch (err) {
			toasts.show(terminalRefusal(err), "error");
			return null;
		} finally {
			this.openingTerminal = false;
		}
		if (!terminalId) {
			// The turn goes on; the status event usually says so first.
			this.terminalPending = true;
			return this.#untilTerminal();
		}
		this.terminalId = terminalId;
		if (!this.inTerminal) {
			// The status event usually says so first.
			this.status = "terminal";
			this.live ??= emptyLive();
		}
		return terminalId;
	}

	/** "End": the agent's CLI is hung up on; the chat says so, and the next message carries the conversation on. */
	async endTerminal(): Promise<boolean> {
		if (!this.id || this.endingTerminal) return false;
		this.endingTerminal = true;
		try {
			const { ended } = await unwrap(api.DELETE("/v1/chats/{id}/terminal", { params: { path: { id: this.id } } }));
			// The status event clears `endingTerminal`; with nothing to end there is none.
			if (!ended) this.endingTerminal = false;
			return ended;
		} catch (err) {
			this.endingTerminal = false;
			toasts.show(errorText(err), "error");
			return false;
		}
	}

	/** Stops one subagent of the running turn; the turn goes on. It shows as stopping until its status changes. */
	async stopSubagent(subagentId: string): Promise<boolean> {
		if (!this.id || this.stoppingSubagents.includes(subagentId)) return false;
		this.stoppingSubagents = [...this.stoppingSubagents, subagentId];
		const done = () => (this.stoppingSubagents = this.stoppingSubagents.filter((id) => id !== subagentId));
		try {
			const { stopped } = await unwrap(api.POST("/v1/chats/{id}/subagents/{subagentId}/stop", { params: { path: { id: this.id, subagentId } } }));
			if (!stopped) done();
			return stopped;
		} catch {
			done();
			return false;
		}
	}

	/** Stops one process the agent left running; the others go on. It shows as stopping until its state changes. */
	async stopBackground(processId: string): Promise<boolean> {
		if (!this.id || this.stoppingBackground.includes(processId)) return false;
		this.stoppingBackground = [...this.stoppingBackground, processId];
		const done = () => (this.stoppingBackground = this.stoppingBackground.filter((id) => id !== processId));
		try {
			const { stopped } = await unwrap(api.POST("/v1/chats/{id}/background/{processId}/stop", { params: { path: { id: this.id, processId } } }));
			if (!stopped) done();
			return stopped;
		} catch (err) {
			done();
			toasts.show(errorText(err), "error");
			return false;
		}
	}

	/** The agents of this chat that have ended (done, failed or stopped), oldest first: the loaded messages', then the live turn's. */
	get completedSubagents(): ChatSubagentDto[] {
		return [...this.messages.flatMap((message) => message.subagents ?? []), ...(this.live?.subagents ?? [])].filter((s) => s.status !== "running");
	}

	/** A subagent of the live turn or of a message, with its own steps; null when it is in neither. */
	subagent(subagentId: string): { subagent: ChatSubagentDto; steps: ChatActivityDto[]; live: boolean } | null {
		const live = this.live?.subagents.find((s) => s.id === subagentId);
		if (live) return { subagent: live, steps: this.live!.activity.filter((step) => step.parent === subagentId), live: true };
		for (let i = this.messages.length - 1; i >= 0; i--) {
			const message = this.messages[i]!;
			const found = message.subagents?.find((s) => s.id === subagentId);
			if (found) return { subagent: found, steps: message.activity.filter((step) => step.parent === subagentId), live: false };
		}
		return null;
	}

	/** Takes a waiting message back. */
	async unqueue(itemId: string): Promise<boolean> {
		if (this.editing?.id === itemId) this.cancelEdit();
		if (this.#pending.some((pending) => pending.id === itemId)) {
			// Not on the server yet: it is removed there as soon as it arrives.
			this.#withdrawn.add(itemId);
			this.#pending = this.#pending.filter((pending) => pending.id !== itemId);
			return true;
		}
		if (!this.id) return false;
		const before = this.#queue;
		this.#queue = before.filter((item) => item.id !== itemId);
		try {
			await unwrap(api.DELETE("/v1/chats/{id}/queue/{item}", { params: { path: { id: this.id, item: itemId } } }));
			return true;
		} catch (err) {
			if (err instanceof ApiRequestError && err.status === 404) {
				toasts.show("That message has already started.");
				return false;
			}
			// Still waiting as far as this tab knows: put it back.
			if (!this.#queue.some((item) => item.id === itemId) && before.some((item) => item.id === itemId)) this.#queue = before;
			toasts.show(errorText(err), "error");
			return false;
		}
	}

	/**
	 * Pushes a waiting message into the running turn: the agent reads it at its next step, without stopping. When the
	 * runner cannot take it now, it stays queued and runs next, and a toast says so.
	 */
	async steer(itemId: string): Promise<boolean> {
		if (!this.id || this.#steering.includes(itemId)) return false;
		this.#steering = [...this.#steering, itemId];
		try {
			const { steered } = await unwrap(api.POST("/v1/chats/{id}/queue/{item}/steer", { params: { path: { id: this.id, item: itemId } } }));
			if (!steered) toasts.show("The agent could not take it now; it stays queued.");
			return steered;
		} catch (err) {
			if (err instanceof ApiRequestError && err.status === 404) toasts.show("That message has already started.");
			else if (err instanceof ApiRequestError && err.code === "cannot_steer") toasts.show(`${err.message || "It cannot go into this turn."} It stays queued.`);
			else toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.#steering = this.#steering.filter((id) => id !== itemId);
		}
	}

	/** Takes back every waiting message this person may remove: their own, or everyone's with `anyone` (owners). */
	async clearQueue(anyone = false): Promise<boolean> {
		for (const pending of this.#pending) this.#withdrawn.add(pending.id);
		this.#pending = [];
		if (!this.id) return true;
		const me = this.host.user().id;
		const before = this.#queue;
		const kept = before.filter((item) => !anyone && item.author.id !== me);
		this.#queue = kept;
		try {
			await unwrap(api.DELETE("/v1/chats/{id}/queue", { params: { path: { id: this.id } } }));
			return true;
		} catch (err) {
			// Nothing was removed: show what is still waiting, unless the server has said otherwise since.
			if (this.#queue === kept) this.#queue = before;
			toasts.show(errorText(err), "error");
			return false;
		}
	}

	setAnswer(questionId: string, value: string | string[]): void {
		this.answers = { ...this.answers, [questionId]: value };
	}

	/** What was attached to each question (or `NOTE_ATTACHMENTS`): files, and things dragged in, sent with the answers. */
	questionFiles = $state.raw<Record<string, { id: string; label: string }[]>>({});

	/** Files for one question: they go with the next message, and the answer says which question they are for. */
	attachToQuestion(question: string, files: File[]): void {
		const before = new Set(this.attachments.map((file) => file.id));
		this.attach(files);
		const added = this.attachments.filter((file) => !before.has(file.id)).map((file) => ({ id: file.id, label: file.name }));
		this.questionFiles = { ...this.questionFiles, [question]: [...(this.questionFiles[question] ?? []), ...added] };
	}

	/** Something dragged onto a question: the caller has put it in the message's context, and the answer says what for. */
	noteOnQuestion(question: string, items: { id: string; label: string }[]): void {
		this.questionFiles = { ...this.questionFiles, [question]: [...(this.questionFiles[question] ?? []), ...items] };
	}

	removeFromQuestion(question: string, id: string): void {
		this.questionFiles = { ...this.questionFiles, [question]: (this.questionFiles[question] ?? []).filter((item) => item.id !== id) };
		if (this.attachments.some((file) => file.id === id)) this.removeAttachment(id);
		else this.removeContext(id);
	}

	setNote(value: string): void {
		this.note = value;
	}

	/** "Decide for me": every question the agent recommended an option for takes that option, and the note says it was left to the agent. */
	decideForMe(questions: ChatQuestion[]): void {
		const answers = { ...this.answers };
		for (const q of questions) if (q.recommended) answers[q.id] = q.recommended;
		this.answers = answers;
		this.note = [this.note.trim(), `${DECIDE_FOR_ME}: I take your recommendation. Write it down as recommended.`].filter(Boolean).join("\n\n");
	}

	/** Sends the filled-in form back to the agent as an ordinary message. */
	async answer(questions: ChatQuestion[], answers: QuestionAnswers = this.answers, options: SendOptions = {}, note: string = this.note): Promise<boolean> {
		if (this.answering) return false;
		// Someone else's chat: the answers go to a chat of this person's own, started from a summary, once they confirm.
		if (this.othersChat) {
			this.forkAsk = { owner: this.owner?.name ?? "Someone", kind: "answer", choice: { provider: options.provider, model: options.model, effort: options.effort }, text: formatAnswers(questions, answers, note) };
			return false;
		}
		const asked = this.openQuestions?.id ?? null;
		this.answering = true;
		this.answeredFor = asked;
		try {
			const named = Object.fromEntries(Object.entries(this.questionFiles).map(([id, items]) => [id, items.map((item) => item.label)]));
			const ok = await this.send(formatAnswers(questions, answers, note, named), options);
			if (ok) this.questionFiles = {};
			if (!ok) this.answeredFor = null;
			// The user message may have arrived before the request returned.
			else if (this.openQuestions?.id !== asked) {
				this.answeredFor = null;
				this.answers = {};
				this.note = "";
			}
			return ok;
		} finally {
			this.answering = false;
		}
	}

	// ── Composer ────────────────────────────────────────────────────────


	setContext(blocks: ChatContextBlock[]): void {
		this.context = blocks;
	}

	removeContext(blockId: string): void {
		this.context = this.context.filter((block) => block.id !== blockId);
		this.monitors = this.monitors.filter((monitor) => monitor.id !== blockId);
		this.added = this.added.filter((item) => item.id !== blockId);
		this.dropped = this.dropped.filter((item) => item.id !== blockId);
	}

	/** Blocks dropped on the composer: context of the next message, once each. */
	addContext(blocks: ChatContextBlock[]): void {
		this.context = [...this.context, ...blocks.filter((block, at) => !this.context.some((have) => have.id === block.id) && blocks.findIndex((other) => other.id === block.id) === at)];
	}

	/** Docs and canvas tabs dropped on the composer: context of the next message only, once each. */
	addDropped(items: ChatDroppedDoc[]): void {
		this.dropped = [...this.dropped, ...items.filter((item, at) => !this.dropped.some((have) => have.id === item.id) && items.findIndex((other) => other.id === item.id) === at)];
	}

	/** A dropped conversation's messages were chosen: its range, and how many messages that is. */
	setDroppedRange(id: string, range: ConversationRange, size: number): void {
		this.dropped = this.dropped.map((item) => (item.id === id ? { ...item, range, size } : item));
	}

	/** Something was linked to the project from this chat: a chip until the next message, which names it as newly added. */
	addLinked(items: ChatAddedItem[]): void {
		this.added = [...this.added, ...items.filter((item) => !this.added.some((have) => have.id === item.id))];
	}

	/** Uploads files into the workspace as attachments of the next message. */
	attach(files: File[]): void {
		this.files.attach(files);
	}

	/** Files already in the box (picked in the explorer, or named with @): attached as they are, nothing is uploaded. */
	addPaths(entries: { name: string; path: string }[]): void {
		this.files.addPaths(entries);
	}

	retryAttachment(id: string): void {
		this.files.retry(id);
	}

	removeAttachment(id: string): void {
		this.files.remove(id);
	}

	dismissProblem(): void {
		this.problem = null;
	}

	/**
	 * "Start my own chat" on someone else's chat: the message being written goes to a new chat of this person's own,
	 * which quotes this one, after they confirm (`confirmFork`).
	 */
	startOwn(choice: AgentChoice = {}): void {
		if (this.mine) return;
		this.forkAsk = { owner: this.owner?.name ?? "Someone", kind: "draft", choice };
	}

	cancelFork(): void {
		this.forkAsk = null;
	}

	/**
	 * "Start my chat": a new chat of this person's own, quoting this one, with the message sent there (or, with none, a
	 * line asking the agent to take the context in). Answers to the agent's questions go through `continueInNew`
	 * instead. This chat is left as it was; the composer here empties, and the host shows the new chat.
	 */
	async confirmFork(): Promise<boolean> {
		const ask = this.forkAsk;
		if (!ask || !this.id || this.forking || this.continuing) return false;
		if (ask.kind === "answer") {
			const ok = await this.continueInNew(ask.choice, ask.text);
			this.forkAsk = null;
			if (ok) {
				this.answers = {};
				this.note = "";
			}
			return ok;
		}
		const files = this.attachments;
		const text = this.draft.trim() || (files.length ? `See the attached ${files.length === 1 ? "file" : "files"}.` : FORK_START);
		this.forking = true;
		this.problem = null;
		try {
			const chat = await this.#fork(text, ask.choice, files.flatMap((file) => (file.path ? [file.path] : [])));
			this.forkAsk = null;
			this.draft = "";
			this.files.clear();
			this.host.forked?.(chat);
			return true;
		} catch (err) {
			this.forkAsk = null;
			this.problem = problemOf(err);
			return false;
		} finally {
			this.forking = false;
		}
	}

	/**
	 * "Summarize and continue in a new chat" on someone else's chat: this person's agent summarizes it, on their own
	 * account, into a new chat of theirs that starts from the summary; `text` is sent there after it. An agent that
	 * cannot write the summary (`agent_unsupported`: Codex, Cursor) gets the plain fork instead, which quotes this chat.
	 */
	async continueInNew(choice: AgentChoice = {}, text?: string): Promise<boolean> {
		if (!this.id || this.continuing || this.forking) return false;
		this.continuing = true;
		this.problem = null;
		try {
			const { chat } = await unwrap(
				api.POST("/v1/chats/{id}/continue", {
					params: { path: { id: this.id } },
					body: { ...(text?.trim() ? { text: text.trim() } : {}), provider: choice.provider, model: choice.model || undefined, effort: choice.effort || undefined },
				}),
			);
			this.host.forked?.(chat);
			return true;
		} catch (err) {
			if (!(err instanceof ApiRequestError) || err.code !== "agent_unsupported") {
				this.problem = problemOf(err);
				return false;
			}
			try {
				const chat = await this.#fork(text?.trim() || FORK_START, choice, []);
				toasts.show("Your agent cannot write a summary, so your new chat quotes this one instead.");
				this.host.forked?.(chat);
				return true;
			} catch (failed) {
				this.problem = problemOf(failed);
				return false;
			}
		} finally {
			this.continuing = false;
		}
	}

	/** A new chat of this person's own that quotes this one as text, with `text` sent there. */
	async #fork(text: string, choice: AgentChoice, attachments: string[]): Promise<ChatDto> {
		const { chat } = await unwrap(
			api.POST("/v1/chats/{id}/fork", {
				params: { path: { id: this.id! } },
				body: { text, ...contextFields(sendContext(this.context.map((block) => ({ kind: "block", id: block.id, label: block.label, ...(block.sheetId !== undefined ? { sheetId: block.sheetId } : {}) })))), attachments, provider: choice.provider, model: choice.model || undefined, effort: choice.effort || undefined },
			}),
		);
		return chat;
	}

	dispose(): void {
		this.#disposed = true;
		this.#buffer = null;
	}
}

/**
 * Everyone's chats in the workspace, or in one container: the tabs above the
 * chat. This person can have several of their own, each a conversation the
 * agent keeps apart; the others' are read, and writing into one starts a chat
 * of their own. Kept live by the workspace channel.
 */
export class ChatTabs {
	chats = $state.raw<ChatSummaryDto[]>([]);
	/** The chat shown. Null until the first load decides. */
	selectedId = $state<string | null>(null);
	/** This person's newest chat here. */
	mineId = $state<string | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** A chat is being started, closed or cleared. */
	working = $state(false);
	/** How many messages of each chat this tab has shown: the rest are unread. A chat is counted from when it was first listed. */
	#seen = $state<Record<string, number>>({});
	#load: Promise<boolean> | null = null;
	/** Chats closed in this view: a list fetched before the close finished must not bring their tabs back. */
	#closed = new Set<string>();
	#disposed = false;

	constructor(
		private readonly host: ChatHost,
		private readonly registry: ChatRegistry,
		/** Null for the workspace's chats. */
		readonly containerId: string | null,
		/** A canvas (its sheet id): these are that canvas's own chats, which read it whole and nothing else. */
		readonly canvasId: string | null = null,
	) {}

	/** Own chats first (in the order they were started, so a new tab opens at their end), then everyone else's by who was active last. */
	get ordered(): ChatSummaryDto[] {
		const me = this.host.user().id;
		const mine = this.chats.filter((chat) => chat.owner?.id === me).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
		const others = this.chats.filter((chat) => chat.owner?.id !== me).sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
		return [...mine, ...others];
	}

	/**
	 * The chats of this room, in `ordered`'s order.
	 */
	get room(): ChatSummaryDto[] {
		return this.ordered;
	}

	/** The chat the room shows: the one selected when it is the room's, else this person's own there, else the first. */
	get roomSelected(): string | null {
		const room = this.room;
		if (!this.loaded || room.some((chat) => chat.id === this.selectedId)) return this.selectedId;
		const me = this.host.user().id;
		return (room.find((chat) => chat.id === this.mineId) ?? room.find((chat) => chat.owner?.id === me) ?? room[0])?.id ?? null;
	}

	/** Messages in the room's chats not yet seen here: the sidebar's "Workspace chat · 2 new". */
	get roomUnread(): number {
		return this.room.reduce((sum, chat) => sum + (chat.id === this.selectedId ? 0 : this.unread(chat.id)), 0);
	}

	/**
	 * The agents at work here: how many chats run a turn, and the step the newest of them is on (or finished last),
	 * when this tab has followed its turn. For the workspace row in the left sidebar.
	 */
	get agents(): { running: number; activity: string | null } {
		const running = this.chats.filter((chat) => chat.status === "running").sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
		for (const chat of running) {
			const step = this.registry.peek(chat.id)?.live?.activity.findLast((entry) => !entry.parent);
			if (step) return { running: running.length, activity: activityText(step) };
		}
		return { running: running.length, activity: null };
	}

	/** Messages in a chat since it was last on screen here. */
	unread(chatId: string): number {
		const chat = this.chats.find((entry) => entry.id === chatId);
		const seen = this.#seen[chatId];
		return chat && seen !== undefined ? Math.max(0, chat.messages - seen) : 0;
	}

	/** The chat is on screen: what it holds now is read. */
	markSeen(chatId: string): void {
		const chat = this.chats.find((entry) => entry.id === chatId);
		if (chat && this.#seen[chatId] !== chat.messages) this.#seen = { ...this.#seen, [chatId]: chat.messages };
	}

	/** Chats listed for the first time start out read: only what arrives while they are not shown counts. */
	#know(chats: ChatSummaryDto[]): void {
		const unknown = chats.filter((chat) => this.#seen[chat.id] === undefined);
		if (unknown.length) this.#seen = { ...this.#seen, ...Object.fromEntries(unknown.map((chat) => [chat.id, chat.messages])) };
	}

	load(): Promise<boolean> {
		return this.#load ?? this.#start(this.#fetch());
	}

	/** Loads again once the fetch already running is done, so what it lists is the state after a change. */
	#reload(): Promise<boolean> {
		const running = this.#load;
		return this.#start(running ? running.then(() => this.#fetch()) : this.#fetch());
	}

	#start(fetch: Promise<boolean>): Promise<boolean> {
		const load = fetch.finally(() => {
			if (this.#load === load) this.#load = null;
		});
		this.#load = load;
		return load;
	}

	async #fetch(): Promise<boolean> {
		const ws = this.host.workspaceId();
		const query = this.containerId ? { container: this.containerId } : this.canvasId ? { canvas: this.canvasId } : {};
		try {
			const [list, mine] = await Promise.all([
				unwrap(api.GET("/v1/workspaces/{ws}/chats", { params: { path: { ws }, query } })),
				// The workspace itself has no chat of its own any more: only a project or a canvas has one of this person's.
				this.containerId || this.canvasId ? unwrap(api.GET("/v1/workspaces/{ws}/chat", { params: { path: { ws }, query } })) : null,
			]);
			if (this.#disposed) return false;
			const known = new Map(list.chats.filter((chat) => !chat.blockId && !this.#closed.has(chat.id)).map((chat) => [chat.id, chat]));
			if (!mine) {
				this.mineId = null;
			} else if (this.#closed.has(mine.id)) {
				// Fetched before the close finished: this person's chat is their newest one still open.
				const me = this.host.user().id;
				this.mineId = [...known.values()].filter((chat) => chat.owner?.id === me).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.id ?? null;
			} else {
				this.registry.controller(mine.id, this.containerId).adopt(mine);
				this.mineId = mine.id;
				if (!known.has(mine.id)) known.set(mine.id, summaryOf(mine));
			}
			this.chats = [...known.values()];
			this.#know(this.chats);
			if (!this.selectedId || !known.has(this.selectedId)) this.selectedId = this.#preferred();
			this.error = null;
			return true;
		} catch (err) {
			if (!this.#disposed) this.error = errorText(err);
			return false;
		} finally {
			this.loaded = true;
		}
	}

	/**
	 * What opens first: this person's own chat, in the workspace always, and
	 * in a project when it has something in it. Otherwise the project chat
	 * that was active last (so a project someone else set up shows its spec
	 * being drafted), and their own empty one when there is none.
	 */
	#preferred(): string | null {
		const me = this.host.user().id;
		const mine = this.chats.find((chat) => chat.id === this.mineId);
		if (!this.containerId || (mine && (mine.messages > 0 || mine.status === "running"))) return this.mineId;
		const active = this.chats.filter((chat) => chat.owner?.id !== me && (chat.messages > 0 || chat.status === "running")).sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))[0];
		return active?.id ?? this.mineId;
	}

	select(chatId: string): void {
		if (this.chats.some((chat) => chat.id === chatId)) this.selectedId = chatId;
	}

	/** A chat of this person's own was started from another: it joins the tabs and is shown. */
	add(chat: ChatDto, show = true): void {
		this.registry.controller(chat.id, this.containerId).adopt(chat);
		// The socket may have listed it already, with when it was made.
		const known = this.chats.find((entry) => entry.id === chat.id);
		this.#upsert({ ...summaryOf(chat), ...(known ? { createdAt: known.createdAt } : {}) });
		this.mineId = chat.id;
		if (show) this.selectedId = chat.id;
	}

	/** "New chat": another conversation of this person's own, in a new tab. The agent there knows nothing of the others. */
	async create(): Promise<boolean> {
		if (this.working) return false;
		this.working = true;
		try {
			const ws = this.host.workspaceId();
			this.add(await unwrap(api.POST("/v1/workspaces/{ws}/chats", { params: { path: { ws }, query: this.containerId ? { container: this.containerId } : this.canvasId ? { canvas: this.canvasId } : {} } })));
			return true;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.working = false;
		}
	}

	/**
	 * A chat of this person's own with nothing in it, shown: where a request that is a piece of work of its own starts
	 * ("Set up apps", "Draft monitors"), so it does not land in the middle of another conversation. Their empty chat
	 * when they have one, else a new tab. Null when none could be opened.
	 */
	async fresh(): Promise<string | null> {
		if (!this.loaded) await this.load();
		const mine = this.chats.find((chat) => chat.id === this.mineId);
		if (mine && mine.messages === 0 && mine.status !== "running" && !this.registry.peek(mine.id)?.queue.length) {
			this.selectedId = mine.id;
			return mine.id;
		}
		if (!this.mineId || !(await this.create())) return null;
		return this.mineId;
	}

	/** Closes one of this person's own chats: its tab goes away. With none left, an empty one takes its place. */
	async close(chatId: string): Promise<boolean> {
		if (this.working) return false;
		this.working = true;
		this.#closed.add(chatId);
		try {
			await unwrap(api.DELETE("/v1/chats/{id}", { params: { path: { id: chatId } } }));
			this.#remove(chatId);
			return true;
		} catch (err) {
			this.#closed.delete(chatId);
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.working = false;
		}
	}

	/** Clears a conversation: an empty chat takes its tab, and the agent starts fresh there. */
	async clear(chatId: string): Promise<string | false> {
		if (this.working) return false;
		this.working = true;
		// Asked now: the socket may take the old tab away before the request returns.
		const shown = this.selectedId === chatId;
		try {
			const fresh = await unwrap(api.POST("/v1/chats/{id}/clear", { params: { path: { id: chatId } } }));
			this.#closed.add(chatId);
			this.add(fresh, shown);
			this.#remove(chatId);
			return fresh.id;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.working = false;
		}
	}

	/** A chat was closed (here or by its owner elsewhere): its tab goes, and the one beside it is shown. */
	#remove(chatId: string): void {
		const order = this.ordered;
		const at = order.findIndex((chat) => chat.id === chatId);
		if (at < 0) return;
		const me = this.host.user().id;
		this.chats = this.chats.filter((chat) => chat.id !== chatId);
		this.registry.forget(chatId);
		const own = this.chats.filter((chat) => chat.owner?.id === me).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
		if (this.mineId === chatId) this.mineId = own[0]?.id ?? null;
		if (this.selectedId === chatId) {
			// The tab beside it, staying among this person's own when it was one of theirs.
			const mine = order[at]!.owner?.id === me;
			const beside = [order[at + 1], order[at - 1]].find((chat) => chat && (!mine || chat.owner?.id === me));
			this.selectedId = beside?.id ?? this.mineId ?? (mine ? null : this.#preferred());
		}
		// Everyone has a chat of their own to write in: the server makes the next one, and it is shown where the closed one was.
		if (!this.mineId) {
			const shown = this.selectedId === null;
			void this.#reload().then(() => {
				if (shown && this.mineId) this.selectedId = this.mineId;
			});
		}
	}

	#upsert(summary: ChatSummaryDto): void {
		if (this.#closed.has(summary.id)) return;
		// A chat someone else started with messages in it: those are new to this person.
		if (this.#seen[summary.id] === undefined) this.#seen = { ...this.#seen, [summary.id]: summary.owner?.id === this.host.user().id ? summary.messages : 0 };
		const at = this.chats.findIndex((chat) => chat.id === summary.id);
		this.chats = at < 0 ? [...this.chats, summary] : this.chats.map((chat, i) => (i === at ? summary : chat));
	}

	#patch(chatId: string, change: Partial<ChatSummaryDto>): boolean {
		const at = this.chats.findIndex((chat) => chat.id === chatId);
		if (at < 0) return false;
		this.chats = this.chats.map((chat, i) => (i === at ? { ...chat, ...change } : chat));
		return true;
	}

	/**
	 * Takes a `chat.*` notice from the workspace channel. It carries no text (a chat may be on a tab someone else may
	 * not open): a title that is not known yet is read with the list, which only holds the chats this person may open.
	 */
	event(name: string, payload: unknown): void {
		if (this.#disposed || !this.loaded) return;
		const p = payload as { chatId?: string; id?: string; containerId?: string | null; status?: ChatStatus; createdAt?: string };
		// A block's own chat (a stat's, a prototype's) is not a tab: it opens from its block ("Open its log").
		if ((payload as { blockId?: string | null }).blockId) return;
		if (name === "chat.created") {
			const notice = payload as ChatSummaryDto;
			if ((notice.containerId ?? null) !== this.containerId) return;
			const known = this.chats.find((chat) => chat.id === notice.id);
			const summary = known && notice.title === null ? { ...notice, title: known.title, blockTitle: known.blockTitle } : notice;
			// A canvas's chats are tabs of that canvas only; the workspace's tabs never show them.
			if (!this.containerId && (this.canvasId ? summary.scope !== "canvas" || summary.scopeId !== this.canvasId : summary.scope === "canvas")) return;
			// An empty chat of someone else's is not a tab until they write in it.
			const mine = summary.owner?.id === this.host.user().id;
			if (mine || summary.messages > 0) {
				this.#upsert(summary);
				if (summary.title === null && summary.messages > 0) void this.#reload();
			}
			// Started in another window: it is the one this person's next work goes to here too.
			if (mine) this.mineId = this.chats.filter((chat) => chat.owner?.id === summary.owner?.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.id ?? summary.id;
			return;
		}
		if (!p.chatId) return;
		if (name === "chat.closed") {
			this.#closed.add(p.chatId);
			this.#remove(p.chatId);
			return;
		}
		if (name === "chat.status" && p.status) {
			if (!this.#patch(p.chatId, { status: p.status }) && (p.containerId ?? null) === this.containerId && p.status === "running") void this.load();
			// This person's own agent started (they pressed Work, or created the project): show it.
			else if (p.status === "running" && p.chatId === this.mineId && this.selectedId !== this.mineId && this.#startedHere) {
				this.#startedHere = false;
				this.selectedId = this.mineId;
			}
		} else if (name === "chat.message") {
			const message = payload as { chatId: string; seq: number; role: string; createdAt: string };
			const known = this.chats.find((chat) => chat.id === message.chatId);
			// A chat that is not a tab yet becomes one when its turn starts (`chat.status` says where it is).
			if (known) this.#patch(message.chatId, { messages: Math.max(known.messages, message.seq), lastActivityAt: message.createdAt });
			// Its first message names the tab: the notice has no text, the list has the title.
			if (known && known.title === null && message.role === "user") void this.#reload();
		}
	}

	#startedHere = false;

	/** This person is about to set their own agent to work here: when it starts, their chat is shown. */
	expectOwnStart(): void {
		this.#startedHere = true;
		if (this.mineId && this.selectedId !== this.mineId) this.selectedId = this.mineId;
	}

	dispose(): void {
		this.#disposed = true;
	}
}

function summaryOf(chat: ChatDto): ChatSummaryDto {
	const last = chat.messages[chat.messages.length - 1];
	const first = chat.hasMore ? undefined : chat.messages.find((message) => message.role === "user");
	return {
		id: chat.id,
		workspaceId: chat.workspaceId,
		containerId: chat.containerId,
		owner: chat.owner,
		forkedFrom: chat.forkedFrom,
		docId: chat.docId,
		scope: chat.scope,
		scopeId: chat.scopeId,
		blockId: chat.blockId,
		sheetId: chat.sheetId,
		blockTitle: chat.blockTitle,
		title: chat.blockId ? chat.blockTitle : first ? chatTitle(first.text) : null,
		status: chat.status,
		messages: last?.seq ?? 0,
		lastActivityAt: last?.createdAt ?? new Date().toISOString(),
		createdAt: last?.createdAt ?? new Date().toISOString(),
	};
}

/**
 * The chats of one open workspace, one controller per chat, so each keeps its
 * composer while another is shown, and one set of tabs per place (the
 * workspace, each container). Owns the subscription that feeds them.
 */
export class ChatRegistry {
	#chats = new Map<string, ChatController>();
	/** Each controller's own channel, `chat:<id>`: its messages, the reply as it comes, its queue. */
	#chatOffs = new Map<string, () => void>();
	#tabs = new Map<string, ChatTabs>();
	#off: (() => void) | null = null;
	/** The person's own channel: their agent account's plan limits. */
	#offUser: (() => void) | null = null;
	/** The subscription has been confirmed once; later confirmations are reconnects. */
	#joined = false;
	#disposed = false;
	readonly #host: ChatHost;

	constructor(host: ChatHost) {
		// A new chat of this person's own, started from another: it opens beside the one it came from, in that chat's room (a project's or a canvas's).
		this.#host = {
			...host,
			forked: (chat) => {
				const from = chat.forkedFrom?.chatId;
				const beside = from ? [...this.#tabs.values()].find((tabs) => tabs.chats.some((entry) => entry.id === from)) : undefined;
				(beside ?? this.tabs(chat.containerId)).add(chat);
			},
		};
	}

	/** The tabs of the workspace's chats (`null`), a container's, or (`canvasId`) one canvas's own chats. */
	tabs(containerId: string | null, canvasId: string | null = null): ChatTabs {
		const key = containerId ?? (canvasId ? `canvas:${canvasId}` : "");
		let tabs = this.#tabs.get(key);
		if (!tabs) {
			tabs = new ChatTabs(this.#host, this, containerId, containerId ? null : canvasId);
			this.#tabs.set(key, tabs);
		}
		this.#listen();
		return tabs;
	}

	/** The controller of one chat. */
	controller(chatId: string, containerId: string | null): ChatController {
		let chat = this.#chats.get(chatId);
		if (!chat) {
			chat = new ChatController(this.#host, chatId, containerId);
			this.#chats.set(chatId, chat);
		}
		this.#listen();
		this.#follow(chatId, chat);
		return chat;
	}

	/** Subscribes a controller to its chat's channel; after a reconnect it reads the chat again (the reply so far included). */
	#follow(chatId: string, chat: ChatController): void {
		if (this.#disposed || this.#chatOffs.has(chatId)) return;
		let joined = false;
		const off = hub.subscribe(`chat:${chatId}`, (event) => chat.event(event.name, event.payload), {
			onReady: () => {
				if (joined && chat.loaded) void chat.load();
				joined = true;
			},
		});
		this.#chatOffs.set(chatId, off);
	}

	/** The controller of one chat if something made it already; never makes one. */
	peek(chatId: string): ChatController | undefined {
		return this.#chats.get(chatId);
	}

	/** A chat was closed: nothing shows it any more. */
	forget(chatId: string): void {
		this.#chats.get(chatId)?.dispose();
		this.#chats.delete(chatId);
		this.#chatOffs.get(chatId)?.();
		this.#chatOffs.delete(chatId);
	}

	#listen(): void {
		const workspaceId = this.#host.workspaceId();
		if (this.#off || this.#disposed || !workspaceId) return;
		const userId = this.#host.user().id;
		if (userId)
			this.#offUser = hub.subscribe(`user:${userId}`, (event) => {
				if (event.name !== "agent.limits") return;
				const payload = event.payload as ChatLimitsEvent;
				this.#chats.get(payload.chatId)?.limitsChanged(payload);
			});
		this.#off = hub.subscribe(
			`ws:${workspaceId}`,
			(event) => {
				// Notices only (no text): the tabs follow them; each open chat hears its own channel (`#follow`).
				if (!event.name.startsWith("chat.")) return;
				for (const tabs of this.#tabs.values()) tabs.event(event.name, event.payload);
			},
			{
				onReady: () => {
					// After a reconnect: whatever was missed is in a fresh copy.
					if (this.#joined) {
						for (const tabs of this.#tabs.values()) if (tabs.loaded) void tabs.load();
					}
					this.#joined = true;
				},
			},
		);
	}

	dispose(): void {
		this.#disposed = true;
		this.#off?.();
		this.#off = null;
		this.#offUser?.();
		this.#offUser = null;
		for (const off of this.#chatOffs.values()) off();
		this.#chatOffs.clear();
		for (const chat of this.#chats.values()) chat.dispose();
		for (const tabs of this.#tabs.values()) tabs.dispose();
		this.#chats.clear();
		this.#tabs.clear();
	}
}
