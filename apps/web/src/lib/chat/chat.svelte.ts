import { type ChatQuestion, formatAnswers } from "@yard/shared/chat";
import type { components } from "@yard/shared/client";
import type { ChatDelta } from "@yard/shared/contract";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { errorText } from "#lib/state/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { uploadFile } from "#lib/uploads.ts";
import { mergeLiveText } from "./feed.ts";

export type ChatDto = components["schemas"]["Chat"];
export type ChatMessageDto = components["schemas"]["ChatMessage"];
export type ChatQueueItemDto = components["schemas"]["ChatQueueItem"];
export type ChatActivityDto = components["schemas"]["ChatActivity"];
export type ChatStatus = ChatDto["status"];
export type AgentProvider = NonNullable<components["schemas"]["SendChatBody"]["provider"]>;
type Todo = NonNullable<ChatDto["live"]>["todos"][number];

/** A container's chat. Without one the sidebar shows the workspace chat. */
export interface ChatScope {
	containerId: string;
	chatId: string;
	title: string;
}

/** Which agent a message is sent to. Empty fields mean "the default". */
export interface AgentChoice {
	provider?: AgentProvider;
	model?: string;
	effort?: string;
}

export interface SendOptions extends AgentChoice {
	contextBlockIds?: string[];
	/** Paths of uploaded files. */
	attachments?: string[];
}

/** The turn in progress, as far as this tab has seen it. */
export interface LiveTurn {
	/** Empty until the first event of the turn says which one it is. */
	turnId: string;
	text: string;
	activity: ChatActivityDto[];
	todos: Todo[];
	/** Waiting for a free slot on the runner. */
	queuedPosition: number | null;
}

/** A message waiting for the agent. `pending` ones have not reached the server yet. */
export interface QueueEntry {
	id: string;
	text: string;
	author: { id: string; name: string };
	pending: boolean;
}

export interface ChatAttachment {
	id: string;
	name: string;
	/** 0–1 while uploading; undefined once the file is in the workspace. */
	progress?: number;
	/** Where the file is in the workspace, once uploaded. */
	path?: string;
}

/** A canvas block used as context for the next message. */
export interface ChatContextBlock {
	id: string;
	label: string;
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
}

interface Buffered {
	name: string;
	chatId: string;
	payload: unknown;
}

const WORKSPACE_KEY = "workspace";
const emptyLive = (turnId = ""): LiveTurn => ({ turnId, text: "", activity: [], todos: [], queuedPosition: null });
let counter = 0;

function problemOf(err: unknown): SendProblem {
	if (err instanceof ApiRequestError) {
		if (err.code === "agent_not_connected") return { code: err.code, message: err.message || "Connect an agent account first." };
		if (err.code === "runner_offline") return { code: err.code, message: "The runner is offline, so the agent cannot run. Your message was not sent." };
		if (err.code === "container_deleted") return { code: err.code, message: "This project was deleted. Its chat is read-only." };
		if (err.code === "container_closed") return { code: err.code, message: "This project is closed. Its chat is read-only until it is reopened." };
		if (err.status === 403) return { code: "forbidden", message: "You can read this chat but not send messages." };
		if (err.status === 429) return { code: "rate_limited", message: "You are sending messages too quickly. Wait a moment and try again." };
		return { code: err.code || "error", message: errorText(err) };
	}
	return { code: "error", message: errorText(err) };
}

/**
 * One chat with an agent: its messages, what is queued, the reply being
 * written, and the composer's unsent state. Kept up to date by the realtime
 * events the registry hands it. Actions report success as a boolean.
 */
export class ChatController {
	/** The chat's id. A container's is known from the start; the workspace's once loaded. */
	id = $state<string | null>(null);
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

	// The composer: kept here so it survives switching to another chat and back.
	draft = $state("");
	context = $state.raw<ChatContextBlock[]>([]);
	attachments = $state.raw<ChatAttachment[]>([]);

	// The question form.
	answers = $state.raw<QuestionAnswers>({});
	/** Id of the message whose questions were just answered. */
	answeredFor = $state<string | null>(null);
	answering = $state(false);

	#queue = $state.raw<ChatQueueItemDto[]>([]);
	#pending = $state.raw<QueueEntry[]>([]);
	/** Queue ids the server has told this tab about. */
	#seen = new Set<string>();
	/** Unsent messages taken back before the server answered. */
	#withdrawn = new Set<string>();
	/** Turns whose final message has arrived: a late delta must not reopen them. */
	#ended = new Set<string>();
	/** Events that arrived while a load was out. */
	#buffer: Buffered[] | null = null;
	#load: Promise<boolean> | null = null;
	#disposed = false;

	constructor(
		private readonly host: ChatHost,
		/** Null for the workspace chat. */
		readonly scope: ChatScope | null,
	) {
		this.id = scope?.chatId ?? null;
	}

	/** Waiting messages, oldest first: the server's, then the ones on their way there. */
	get queue(): QueueEntry[] {
		return [...this.#queue.map((item) => ({ id: item.id, text: item.text, author: item.author, pending: false })), ...this.#pending];
	}

	get running(): boolean {
		return this.status === "running";
	}

	get uploading(): boolean {
		return this.attachments.some((file) => file.path === undefined);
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
			const chat = this.scope
				? await unwrap(api.GET("/v1/chats/{id}", { params: { path: { id: this.scope.chatId } } }))
				: await unwrap(api.GET("/v1/workspaces/{ws}/chat", { params: { path: { ws: this.host.workspaceId() } } }));
			if (this.#disposed) return false;
			const during = (this.#buffer ?? []).filter((event) => event.chatId === chat.id);
			this.#buffer = null;
			this.#apply(chat, during);
			this.error = null;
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

	#apply(chat: ChatDto, during: Buffered[]): void {
		this.id = chat.id;
		// Pages loaded with "Load earlier" stay, unless so much was missed that there is a gap.
		const first = chat.messages[0]?.seq ?? Number.POSITIVE_INFINITY;
		const older = this.messages.filter((message) => message.seq < first);
		const contiguous = older.length > 0 && older[older.length - 1]!.seq === first - 1;
		this.messages = contiguous ? [...older, ...chat.messages] : chat.messages;
		if (!contiguous) this.hasMore = chat.hasMore;
		this.#queue = chat.queue;
		for (const item of chat.queue) this.#seen.add(item.id);
		this.status = chat.status;

		let live: LiveTurn | null = chat.live ? { turnId: chat.live.turnId, text: chat.live.text, activity: chat.live.activity, todos: chat.live.todos, queuedPosition: chat.live.queuedPosition } : null;
		if (live) {
			const deltas = during.filter((event) => event.name === "chat.delta").map((event) => event.payload as ChatDelta).filter((delta) => delta.turnId === live!.turnId);
			live = { ...live, text: mergeLiveText(live.text, deltas.flatMap((delta) => (delta.kind === "text" ? [delta.text] : []))) };
			for (const delta of deltas) if (delta.kind !== "text") live = this.#reduce(live, delta);
		} else if (chat.status === "running") {
			live = emptyLive();
		}
		this.live = live;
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

	/** Takes a `chat.*` event from the workspace channel. Events of other chats are ignored. */
	event(name: string, payload: unknown): void {
		const chatId = (payload as { chatId?: unknown } | null)?.chatId;
		if (typeof chatId !== "string" || this.#disposed) return;
		this.#buffer?.push({ name, chatId, payload });
		if (chatId !== this.id) return;
		if (name === "chat.queue") {
			const { queue } = payload as { queue: ChatQueueItemDto[] };
			for (const item of queue) this.#seen.add(item.id);
			this.#queue = queue;
		} else if (name === "chat.message") {
			this.#message(payload as ChatMessageDto);
		} else if (name === "chat.status") {
			const { status } = payload as { status: ChatStatus };
			this.status = status;
			if (status !== "running") {
				this.live = null;
				this.stopping = false;
			} else if (!this.live) this.live = emptyLive();
		} else if (name === "chat.delta") {
			const delta = payload as ChatDelta;
			if (this.#ended.has(delta.turnId)) return;
			const live = this.live;
			// A new turn id means the previous turn is over, whatever this tab saw of it.
			this.live = this.#reduce(!live || (live.turnId && live.turnId !== delta.turnId) ? emptyLive(delta.turnId) : live, delta);
		}
	}

	#reduce(live: LiveTurn, delta: ChatDelta): LiveTurn {
		const next = live.turnId ? live : { ...live, turnId: delta.turnId };
		if (delta.kind === "text") return { ...next, text: next.text + delta.text };
		if (delta.kind === "tool") {
			const at = next.activity.findIndex((step) => step.id === delta.activity.id);
			return { ...next, activity: at < 0 ? [...next.activity, delta.activity] : next.activity.map((step, i) => (i === at ? delta.activity : step)) };
		}
		if (delta.kind === "todos") return { ...next, todos: delta.todos };
		if (delta.kind === "queued") return { ...next, queuedPosition: delta.position };
		return { ...next, queuedPosition: null };
	}

	#message(message: ChatMessageDto): void {
		const at = this.messages.findIndex((existing) => existing.id === message.id);
		if (at >= 0) this.messages = this.messages.map((existing, i) => (i === at ? message : existing));
		else this.messages = [...this.messages, message].sort((a, b) => a.seq - b.seq);
		if (message.role === "agent") {
			// The finished reply takes the place of the one being streamed.
			if (this.live?.turnId) this.#ended.add(this.live.turnId);
			this.live = null;
		} else if (message.role === "user" && this.answeredFor) {
			// The answer is in the conversation now; the form has nothing left to show.
			this.answeredFor = null;
			this.answers = {};
		}
	}

	// ── Actions ─────────────────────────────────────────────────────────

	/** Queues a message. It shows in the queue at once and starts when the agent is free. */
	async send(text: string, options: SendOptions = {}): Promise<boolean> {
		const body = text.trim();
		if (!body) return false;
		if (!this.id && !(await this.load())) {
			this.problem = { code: "error", message: this.error ?? "The chat could not be loaded." };
			return false;
		}
		const user = this.host.user();
		const entry: QueueEntry = { id: `pending-${++counter}`, text: body, author: { id: user.id, name: user.name }, pending: true };
		this.#pending = [...this.#pending, entry];
		this.problem = null;
		try {
			const item = await unwrap(
				api.POST("/v1/chats/{id}/messages", {
					params: { path: { id: this.id! } },
					body: { text: body, contextBlockIds: options.contextBlockIds ?? [], attachments: options.attachments ?? [], provider: options.provider, model: options.model || undefined, effort: options.effort || undefined },
				}),
			);
			this.#pending = this.#pending.filter((pending) => pending.id !== entry.id);
			if (this.#withdrawn.delete(entry.id)) {
				void this.unqueue(item.id);
				return false;
			}
			// The socket usually says so first. When it has not yet, show the item until it does.
			if (!this.#seen.has(item.id)) {
				this.#seen.add(item.id);
				this.#queue = [...this.#queue, item];
			}
			return true;
		} catch (err) {
			this.#pending = this.#pending.filter((pending) => pending.id !== entry.id);
			this.#withdrawn.delete(entry.id);
			this.problem = problemOf(err);
			if (this.problem.code === "container_deleted") this.deleted = true;
			return false;
		}
	}

	/** Sends what is in the composer with the chosen agent. The draft comes back if the send is refused. */
	async submit(choice: AgentChoice = {}): Promise<boolean> {
		if (this.uploading) {
			toasts.show("Wait for the upload to finish.");
			return false;
		}
		const draft = this.draft;
		const files = this.attachments;
		const text = draft.trim() || (files.length ? `See the attached ${files.length === 1 ? "file" : "files"}.` : "");
		if (!text) return false;
		this.draft = "";
		this.attachments = [];
		const ok = await this.send(text, { ...choice, contextBlockIds: this.context.map((block) => block.id), attachments: files.flatMap((file) => (file.path ? [file.path] : [])) });
		if (!ok && this.problem) {
			if (!this.draft) this.draft = draft;
			this.attachments = [...files, ...this.attachments];
		}
		return ok;
	}

	/** Stops the running turn. */
	async stop(): Promise<boolean> {
		if (!this.id || this.stopping) return false;
		this.stopping = true;
		try {
			const { stopped } = await unwrap(api.POST("/v1/chats/{id}/cancel", { params: { path: { id: this.id } } }));
			// The status event clears `stopping`; when nothing was running there will be none.
			if (!stopped) this.stopping = false;
			return stopped;
		} catch (err) {
			this.stopping = false;
			toasts.show(errorText(err), "error");
			return false;
		}
	}

	/** Takes a waiting message back. */
	async unqueue(itemId: string): Promise<boolean> {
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

	setAnswer(questionId: string, value: string | string[]): void {
		this.answers = { ...this.answers, [questionId]: value };
	}

	/** Sends the filled-in form back to the agent as an ordinary message. */
	async answer(questions: ChatQuestion[], answers: QuestionAnswers = this.answers, options: SendOptions = {}): Promise<boolean> {
		if (this.answering) return false;
		const asked = this.openQuestions?.id ?? null;
		this.answering = true;
		this.answeredFor = asked;
		try {
			const ok = await this.send(formatAnswers(questions, answers), options);
			if (!ok) this.answeredFor = null;
			// The user message may have arrived before the request returned.
			else if (this.openQuestions?.id !== asked) {
				this.answeredFor = null;
				this.answers = {};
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
	}

	/** Uploads files into the workspace as attachments of the next message. */
	attach(files: File[]): void {
		for (const file of files) {
			const id = `file-${++counter}`;
			this.attachments = [...this.attachments, { id, name: file.name || "pasted file", progress: 0 }];
			const patch = (change: Partial<ChatAttachment>) => (this.attachments = this.attachments.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)));
			uploadFile(this.host.workspaceId(), file, { purpose: "attachments", onProgress: (fraction) => patch({ progress: Math.min(fraction, 0.99) }) }).then(
				({ path }) => patch({ path, progress: undefined }),
				(err) => {
					// Removed while uploading: nothing to report.
					if (!this.attachments.some((entry) => entry.id === id)) return;
					this.attachments = this.attachments.filter((entry) => entry.id !== id);
					toasts.show(`${file.name || "The file"} was not uploaded: ${errorText(err)}`, "error");
				},
			);
		}
	}

	removeAttachment(id: string): void {
		this.attachments = this.attachments.filter((entry) => entry.id !== id);
	}

	dismissProblem(): void {
		this.problem = null;
	}

	dispose(): void {
		this.#disposed = true;
		this.#buffer = null;
	}
}

/**
 * The chats of one open workspace, one controller per chat, so each keeps its
 * composer while another is shown. Owns the subscription that feeds them.
 */
export class ChatRegistry {
	#chats = new Map<string, ChatController>();
	#off: (() => void) | null = null;
	/** The subscription has been confirmed once; later confirmations are reconnects. */
	#joined = false;
	#disposed = false;

	constructor(private readonly host: ChatHost) {}

	/** The controller for a container's chat, or for the workspace chat with `null`. */
	for(scope: ChatScope | null): ChatController {
		const key = scope?.chatId ?? WORKSPACE_KEY;
		let chat = this.#chats.get(key);
		if (!chat) {
			chat = new ChatController(this.host, scope);
			this.#chats.set(key, chat);
		}
		this.#listen();
		return chat;
	}

	#listen(): void {
		const workspaceId = this.host.workspaceId();
		if (this.#off || this.#disposed || !workspaceId) return;
		this.#off = hub.subscribe(
			`ws:${workspaceId}`,
			(event) => {
				if (event.name.startsWith("chat.")) for (const chat of this.#chats.values()) chat.event(event.name, event.payload);
			},
			{
				onReady: () => {
					// After a reconnect: whatever was missed is in a fresh copy (the reply so far included).
					if (this.#joined) for (const chat of this.#chats.values()) if (chat.loaded) void chat.load();
					this.#joined = true;
				},
			},
		);
	}

	dispose(): void {
		this.#disposed = true;
		this.#off?.();
		this.#off = null;
		for (const chat of this.#chats.values()) chat.dispose();
		this.#chats.clear();
	}
}
