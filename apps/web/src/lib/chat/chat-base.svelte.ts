import type { ChatDelta, ChatLimitsEvent } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { ComposerAttachments } from "./composer-attachments.svelte.ts";
import { mergeLiveText } from "./feed.ts";
import { emptyLive, type ChatAddedItem, type ChatAttachment, type ChatBackgroundDto, type ChatContextBlock, type ChatDroppedDoc, type ChatDto, type ChatHost, type ChatMessageDto, type ChatQueueItemDto, type ChatStatus, type ChatUsageDto, type ForkAsk, type LiveTurn, type QuestionAnswers, type QueueEntry, type SendProblem } from "./chat-model.ts";

interface Buffered {
	name: string;
	chatId: string;
	payload: unknown;
}

/** Loading and realtime: what the chat holds, as read and as the events change it. Extended by `ChatTurns` and `ChatController`. */
export class ChatBase {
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

	protected serverQueue = $state.raw<ChatQueueItemDto[]>([]);
	protected pending = $state.raw<QueueEntry[]>([]);
	/** Queue ids the server has told this tab about. */
	protected readonly seen = new Set<string>();
	/** Unsent messages taken back before the server answered. */
	protected readonly withdrawn = new Set<string>();
	/** Queue ids on their way into the running turn. */
	protected steering = $state.raw<string[]>([]);
	/** Turns whose final message has arrived: a late delta must not reopen them. */
	#ended = new Set<string>();
	/** Events that arrived while a load was out. */
	#buffer: Buffered[] | null = null;
	#load: Promise<boolean> | null = null;
	#disposed = false;

	constructor(
		protected readonly host: ChatHost,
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
		return [...this.serverQueue.map((item) => ({ id: item.id, text: item.text, author: item.author, pending: false, held: item.held, steerable: item.steerable, steering: this.steering.includes(item.id), editable: item.editable })), ...this.pending];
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
		this.serverQueue = chat.queue;
		this.editedGone();
		for (const item of chat.queue) this.seen.add(item.id);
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
			for (const item of queue) this.seen.add(item.id);
			this.serverQueue = queue;
			this.editedGone();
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

	// ── Terminal session ────────────────────────────────────────────────

	/** Called each time the status is known anew: what waits for the terminal session asked for after a turn. */
	protected statusWaiters: (() => void)[] = [];

	#settled(): void {
		for (const waiter of this.statusWaiters.slice()) waiter();
	}

	/** The message being edited left the queue (its turn took it, someone took it back): the edit becomes a new message to send. */
	protected editedGone(): void {
		if (!this.editing || this.serverQueue.some((entry) => entry.id === this.editing!.id)) return;
		this.editing = null;
		toasts.show("That message already went to the agent. Your edit is in the box: send it as a new message.");
	}

	dispose(): void {
		this.#disposed = true;
		this.#buffer = null;
	}
}
