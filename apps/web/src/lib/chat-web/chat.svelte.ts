/**
 * Chat web (plan W36, spec 2.9): the org's channels, DMs and agent DMs, one conversation open with its thread. Made by
 * the `/[org]/chat` layout and handed to its components; it reads the org conversation API (W30/W34) and keeps it live
 * from the person's own topic and the org's.
 */
import { getContext, setContext } from "svelte";
import type { ConversationDto, ConversationMessageDto, InboxItem, MessageFile, ObjectSearchHit, Run } from "@yard/shared/contract";
import { agentName, type AgentAccountChoice } from "@yard/shared/ui";
import { choiceReply } from "./message-cards.ts";
import { OBJECT_GROUPS, objectSuggestion } from "./object-links.ts";
import { ApiRequestError, api, unwrap } from "#lib/api.ts";
import { API_URL } from "#lib/env.ts";
import { errorText } from "#lib/format/nav.ts";
import { messageReference, placeMessage, sortConversations, taskFromMessage } from "#lib/messages/messages.svelte.ts";
import { PresenceState } from "#lib/realtime/presence.svelte.ts";
import { subscribeTopic } from "#lib/realtime/topics.ts";
import { appComposer } from "#lib/composer/composer-app.ts";
import { ComposerState } from "#lib/composer/composer.svelte.ts";
import type { TriggerChar } from "#lib/composer/triggers.ts";
import type { ComposerSuggestion } from "#lib/composer/types.ts";
import { messageBody } from "#lib/items/conversation.svelte.ts";
import { agentDmKey, agentDmOf, chatSections, flatRows, mergePins, messagePlace, stepRow, threadRoots, type ChatAgent, type ChatAgentDm, type ChatProject, type ChatSection, type ChatStatus } from "./chat-model.ts";
import { loadAgentDms } from "./agent-dm-model.ts";

export interface ChatDeps {
	org: () => { id: string; slug: string; name: string } | null;
	me: () => { id: string; name: string } | null;
	projects: () => ChatProject[];
	/** The org's people, for New message. */
	people: () => { id: string; name: string }[];
	goto: (href: string, options?: { replaceState?: boolean }) => void;
	notify: (text: string, tone?: "default" | "error") => void;
	copy: (text: string) => Promise<void>;
	/** Opens the Ask panel (Ask agent about this). */
	ask?: () => void;
	storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
}

/** What the address opens besides a conversation. */
export type ChatPlace = { kind: "conversation"; id: string } | { kind: "agent"; accountId: string } | { kind: "agentDm"; chatId: string } | { kind: "threads" } | { kind: "mentions" } | { kind: "none" };

export function placeOfKey(key: string | null | undefined): ChatPlace {
	if (!key) return { kind: "none" };
	if (key === "threads" || key === "mentions") return { kind: key };
	if (key.startsWith("agent-")) return { kind: "agent", accountId: key.slice("agent-".length) };
	if (key.startsWith("agent/")) return { kind: "agentDm", chatId: key.slice("agent/".length) };
	return { kind: "conversation", id: key };
}

const isOff = (err: unknown) => err instanceof ApiRequestError && err.code === "feature_off";

/** A file's address, for previews and Download. */
export const messageFileSrc = (workspaceId: string, path: string): string => `${API_URL}/v1/workspaces/${workspaceId}/file?${new URLSearchParams({ path })}`;

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg)$/i;
const VIDEO = /\.(mp4|webm|mov|m4v)$/i;
export const attachmentKind = (path: string): "image" | "video" | "file" => (IMAGE.test(path) ? "image" : VIDEO.test(path) ? "video" : "file");

/** One stream: a conversation's main line, or one thread of it. */
export class MessageStream {
	messages = $state.raw<ConversationMessageDto[]>([]);
	more = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The stream's composer (F51, `#lib/composer`): its text, uploads, linked objects and draft. */
	readonly composer: ComposerState;
	/** In a thread: the reply also goes to the channel. */
	alsoInChannel = $state(false);
	/** Every pinned message of the conversation, as the API lists them (`/pins`), not only the loaded ones. */
	pins = $state.raw<ConversationMessageDto[]>([]);

	constructor(
		readonly chat: ChatSystem,
		readonly conversation: ConversationDto,
		readonly thread: string | null = null,
	) {
		this.composer = new ComposerState(appComposer({ workspace: () => conversation.workspaceId, conversation: () => conversation.id, suggest: (char, query) => chat.suggest(char, query) }));
		this.composer.setKey(`chat:${conversation.id}${thread ? `:${thread}` : ""}`);
	}

	get sending(): boolean {
		return this.composer.sending;
	}

	get id(): string {
		return this.conversation.id;
	}

	/** The thread's first message (a thread only). */
	get root(): ConversationMessageDto | null {
		return this.thread ? (this.messages.find((m) => m.id === this.thread) ?? null) : null;
	}

	get replies(): ConversationMessageDto[] {
		return this.thread ? this.messages.filter((m) => m.id !== this.thread) : this.messages;
	}

	belongs(message: ConversationMessageDto): boolean {
		if (message.conversationId !== this.id) return false;
		return this.thread ? message.threadRootId === this.thread || message.id === this.thread : !message.threadRootId || message.alsoInChannel;
	}

	/** A message that arrived live, or changed. */
	take(message: ConversationMessageDto): void {
		if (this.pins.some((m) => m.id === message.id)) this.pins = this.pins.map((m) => (m.id === message.id ? message : m));
		if (this.belongs(message) || this.messages.some((m) => m.id === message.id)) this.messages = placeMessage(this.messages, message);
		if (!this.thread && message.threadRootId && !message.alsoInChannel && message.conversationId === this.id && !this.messages.some((m) => m.id === message.id)) {
			// A new reply: its root counts one more (a reply seen once only: `seq` grows).
			this.messages = this.messages.map((m) => (m.id === message.threadRootId && message.seq > (this.#counted.get(m.id) ?? 0) ? (this.#counted.set(m.id, message.seq), { ...m, replies: m.replies + 1 }) : m));
		}
	}
	#counted = new Map<string, number>();

	async load(before?: number): Promise<void> {
		try {
			const page = await unwrap(api.GET("/v1/conversations/{id}/messages", { params: { path: { id: this.id }, query: { before, thread: this.thread ?? undefined } } }));
			this.messages = before ? [...page.messages, ...this.messages] : page.messages;
			for (const m of page.messages) if (m.threadRootId) this.#counted.set(m.threadRootId, Math.max(this.#counted.get(m.threadRootId) ?? 0, m.seq));
			this.more = page.more;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** The conversation's pins from the API; what is loaded stays on top of them (`mergePins`). */
	async loadPins(): Promise<void> {
		try {
			this.pins = (await unwrap(api.GET("/v1/conversations/{id}/pins", { params: { path: { id: this.id } } }))).messages;
		} catch {
			// The loaded pins still show.
		}
	}

	/**
	 * Brings a message of the main line into the loaded page: older pages are read until it is there (at most
	 * `pages`). True when it is loaded now.
	 */
	async reveal(id: string, seq: number, pages = 20): Promise<boolean> {
		for (let i = 0; i < pages && !this.messages.some((m) => m.id === id); i++) {
			const first = this.messages[0];
			if (!this.more || !first || first.seq <= seq) break;
			await this.load(first.seq);
		}
		return this.messages.some((m) => m.id === id);
	}

	/** Sends the composer's message (its text, linked objects as references, and its files); the composer clears once it went. */
	async send(): Promise<boolean> {
		return this.composer.submit(async (message) => {
			await this.post(messageBody(message), message.files);
		});
	}

	/** Posts a message here (the composer's, or an answer to an agent's choice); `@agent` goes to the picked account. */
	async post(body: string, attachments: string[] = [], threadRootId: string | null = this.thread): Promise<ConversationMessageDto> {
		const agentAccountId = this.chat.model?.accountId;
		const sent = await unwrap(api.POST("/v1/conversations/{id}/messages", { params: { path: { id: this.id } }, body: { body, attachments, threadRootId: threadRootId ?? undefined, alsoInChannel: !!this.thread && this.alsoInChannel, agentAccountId } }));
		if (this.belongs(sent)) this.messages = placeMessage(this.messages, sent);
		this.chat.sent(sent);
		return sent;
	}

	/** An agent's choice button: the option goes back to it as a reply in the message's thread. */
	async choose(message: ConversationMessageDto, option: string): Promise<boolean> {
		const handle = message.agent ? agentName(message.agent.provider).toLowerCase() : null;
		try {
			await this.post(choiceReply(option, handle), [], message.threadRootId ?? message.id);
			return true;
		} catch (err) {
			this.chat.deps.notify(errorText(err), "error");
			return false;
		}
	}

	#put(message: ConversationMessageDto): void {
		this.messages = placeMessage(this.messages, message);
		this.chat.changed(message, this);
	}

	async react(id: string, emoji: string): Promise<void> {
		try {
			this.#put(await unwrap(api.POST("/v1/conversation-messages/{id}/reactions", { params: { path: { id } }, body: { emoji } })));
		} catch (err) {
			this.error = errorText(err);
		}
	}

	async edit(id: string, body: string): Promise<void> {
		try {
			this.#put(await unwrap(api.PATCH("/v1/conversation-messages/{id}", { params: { path: { id } }, body: { body } })));
		} catch (err) {
			this.error = errorText(err);
		}
	}

	async pin(id: string, pinned: boolean): Promise<void> {
		try {
			this.#put(await unwrap(api.PATCH("/v1/conversation-messages/{id}", { params: { path: { id } }, body: { pinned } })));
		} catch (err) {
			this.error = errorText(err);
		}
	}

	async remove(id: string): Promise<void> {
		try {
			await unwrap(api.DELETE("/v1/conversation-messages/{id}", { params: { path: { id } } }));
			const gone = this.messages.find((m) => m.id === id);
			if (gone) this.#put({ ...gone, body: "", attachments: [], deletedAt: new Date().toISOString() });
		} catch (err) {
			this.error = errorText(err);
		}
	}

	/** My last message that is not deleted (↑ in an empty composer edits it). */
	get lastOwn(): ConversationMessageDto | null {
		const me = this.chat.deps.me()?.id;
		return [...this.messages].reverse().find((m) => m.author.id === me && !m.deletedAt && !m.byAgent) ?? null;
	}
}

export class ChatSystem {
	conversations = $state.raw<ConversationDto[]>([]);
	agents = $state.raw<ChatAgent[]>([]);
	/** My agent DMs: the workspace chats of before (W37). */
	agentDms = $state.raw<ChatAgentDm[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The org's messages mod is off: Chat shows Agents only. */
	peopleOff = $state(false);
	/** What the address opens. */
	place = $state.raw<ChatPlace>({ kind: "none" });
	/** The open conversation's main line, and its thread when one is open. */
	stream = $state.raw<MessageStream | null>(null);
	thread = $state.raw<MessageStream | null>(null);
	/** Files sent in the open conversation (Files in channel). */
	files = $state.raw<MessageFile[]>([]);
	threads = $state.raw<{ conversation: ConversationDto; message: ConversationMessageDto }[]>([]);
	mentions = $state.raw<InboxItem[]>([]);
	listLoading = $state(false);
	/** My presence status (the sidebar's footer). */
	status = $state<ChatStatus>(null);
	readonly presence: PresenceState;
	readonly deps: ChatDeps;
	#off: (() => void)[] = [];
	#agentDmRequest = 0;

	constructor(deps: ChatDeps) {
		this.deps = deps;
		this.presence = new PresenceState({ me: () => deps.me()?.id ?? null });
		const saved = deps.storage?.getItem(STATUS_KEY);
		this.status = saved === "active" || saved === "focusing" || saved === "away" ? saved : null;
	}

	get sections(): ChatSection[] {
		return chatSections({ conversations: this.conversations, projects: this.deps.projects(), agents: this.agents, me: this.deps.me()?.id ?? "", peopleOn: !this.peopleOff, agentDms: this.agentDms });
	}

	/** The key of what is open (`<conversation id>`, `threads`), as the sidebar marks it. */
	get current(): string | null {
		const p = this.place;
		if (p.kind === "conversation") return p.id;
		if (p.kind === "agent") return agentDmOf(this.conversations, this.deps.me()?.id ?? "", p.accountId)?.id ?? `agent-${p.accountId}`;
		if (p.kind === "agentDm") return agentDmKey(p.chatId);
		if (p.kind === "threads" || p.kind === "mentions") return p.kind;
		return null;
	}

	get open(): ConversationDto | null {
		return this.stream?.conversation ?? null;
	}

	get pinned(): ConversationMessageDto[] {
		if (!this.stream) return [];
		return mergePins(this.stream.pins, [...this.stream.messages, ...(this.thread?.messages ?? [])]);
	}

	/**
	 * Opens a message found by search or in Pinned: a reply only in its thread opens that thread; one of the main line
	 * is loaded (older pages as needed). True when it is in the main line, for the page to scroll to.
	 */
	async openMessage(message: ConversationMessageDto): Promise<boolean> {
		const stream = this.stream;
		if (!stream || message.conversationId !== stream.id) return false;
		const { thread } = messagePlace(message);
		if (thread) {
			this.deps.goto(this.href(stream.id, thread));
			return false;
		}
		return stream.reveal(message.id, message.seq);
	}

	/**
	 * The composer's suggestions. `@`: the org's people and the open conversation's members, then agents. `#`: the org's
	 * objects (items, docs, runs…) from its search, this project's first, linked when picked.
	 */
	suggest(char: TriggerChar, query: string): ComposerSuggestion[] | Promise<ComposerSuggestion[]> {
		if (char === "#") return this.findObjects(query);
		if (char !== "@") return [];
		const q = query.toLowerCase();
		const seen = new Set<string>();
		const people = [...(this.stream?.conversation.members ?? []), ...this.deps.people()].filter((p) => !seen.has(p.id) && (seen.add(p.id), true));
		const rows: ComposerSuggestion[] = people.filter((p) => p.name.toLowerCase().includes(q)).map((p) => ({ id: `p:${p.id}`, label: p.name, token: `@${p.name.replace(/\s+/g, "")} `, icon: "user" }));
		for (const a of this.agents) if (a.label.toLowerCase().includes(q)) rows.push({ id: `a:${a.accountId}`, label: a.label, token: `@${agentName(a.provider).toLowerCase()} `, icon: "bot" });
		return rows;
	}

	/** The org's objects for `q`, as `#` suggestions: this conversation's project first, then other projects, then the rest. */
	async findObjects(query: string, limit = 8): Promise<ComposerSuggestion[]> {
		const slug = this.deps.org()?.slug ?? "";
		return (await this.searchObjects(query, limit)).map(({ hit, group }) => objectSuggestion(slug, hit, group === OBJECT_GROUPS[0]));
	}

	/** The org's objects for `q`, grouped as the `#` menu and the link pickers show them (`OBJECT_GROUPS`). */
	async searchObjects(query: string, limit = 8): Promise<{ hit: ObjectSearchHit; group: string }[]> {
		const org = this.deps.org();
		if (!org) return [];
		const { results } = await unwrap(api.GET("/v1/orgs/{org}/search", { params: { path: { org: org.id }, query: { q: query, limit: limit * 2 } } }));
		const here = this.open?.workspaceId ?? null;
		const rank = (h: ObjectSearchHit) => (here && h.projectId === here ? 0 : h.projectId ? 1 : 2);
		return [...results]
			.sort((a, b) => rank(a) - rank(b))
			.slice(0, limit)
			.map((hit) => ({ hit, group: OBJECT_GROUPS[rank(hit)]! }));
	}

	/** The composer's model: the agent account an `@agent` goes to (null: the active account of that agent). */
	modelAccount = $state<string | null>(null);

	get model(): ChatAgent | null {
		return this.agents.find((a) => a.accountId === this.modelAccount) ?? this.agents[0] ?? null;
	}

	/** The model picker's choices: my signed-in agent accounts. */
	get modelChoices(): AgentAccountChoice[] {
		return this.agents.map((a) => ({ agent: a.provider, account: a.account ?? a.label, owner: "Yours" }));
	}

	pickModel(choice: AgentAccountChoice): void {
		this.modelAccount = this.agents.find((a) => a.provider === choice.agent && (a.account ?? a.label) === choice.account)?.accountId ?? null;
	}

	/** Runs named in messages, read once each (`[[run:…]]` cards). Undefined: not read yet; null: not there. */
	runs = $state.raw<Record<string, Run | null>>({});
	#runAsked = new Set<string>();

	loadRun(id: string): void {
		if (this.#runAsked.has(id)) return;
		this.#runAsked.add(id);
		void unwrap(api.GET("/v1/runs/{id}", { params: { path: { id } } }))
			.then((run) => (this.runs = { ...this.runs, [id]: run }))
			.catch(() => (this.runs = { ...this.runs, [id]: null }));
	}

	/** A run's page, in its project when it has one. */
	runHref(run: Run): string {
		const key = this.deps.projects().find((p) => p.id === run.projectId)?.key ?? "all";
		return `/${this.deps.org()?.slug ?? ""}/${key}/runs/${encodeURIComponent(run.id)}`;
	}

	/** Playtest a build: the project's home opens its playtest (`?playtest`). */
	playtestHref(run: Run): string | null {
		const key = this.deps.projects().find((p) => p.id === run.projectId)?.key;
		return key ? `/${this.deps.org()?.slug ?? ""}/${key}?playtest=${encodeURIComponent(run.id)}` : null;
	}

	/** Notifications in the channel menu: mute it, or every message again. */
	async setMuted(id: string, muted: boolean): Promise<void> {
		try {
			this.#put((await unwrap(api.PATCH("/v1/conversations/{id}/me", { params: { path: { id } }, body: { muted } }))) as ConversationDto);
			this.deps.notify(muted ? "Muted: no alerts or unread counts from it" : "You get every message again");
		} catch (err) {
			this.deps.notify(errorText(err), "error");
		}
	}

	/** Leave channel: it leaves my list unless it is open to me anyway (a project's or the org's channel). */
	async leave(id: string): Promise<void> {
		try {
			await unwrap(api.DELETE("/v1/conversations/{id}/me", { params: { path: { id } } }));
			this.deps.notify("You left the channel");
			this.deps.goto(`/${this.deps.org()?.slug ?? ""}/chat`);
			await this.load();
		} catch (err) {
			this.deps.notify(errorText(err), "error");
		}
	}

	/** Link channel or thread to an object: its reference joins the channel's links (`linkedRefs`). */
	async linkObject(id: string, ref: string): Promise<void> {
		const conv = this.byId(id) ?? (this.open?.id === id ? this.open : null);
		if (!conv) return;
		const refs = conv.linkedRefs ?? [];
		if (refs.includes(ref)) return this.deps.notify("Already linked");
		await this.patch(id, { linkedRefs: [...refs, ref] });
	}

	async unlinkObject(id: string, ref: string): Promise<void> {
		const conv = this.byId(id) ?? (this.open?.id === id ? this.open : null);
		if (conv) await this.patch(id, { linkedRefs: (conv.linkedRefs ?? []).filter((r) => r !== ref) });
	}

	/** Agents in this channel: add one of mine, or take one out. */
	async addAgent(id: string, accountId: string): Promise<void> {
		try {
			const { agents } = await unwrap(api.POST("/v1/conversations/{id}/agents", { params: { path: { id } }, body: { agentAccountId: accountId } }));
			const conv = this.byId(id);
			if (conv) this.#put({ ...conv, agents });
		} catch (err) {
			this.deps.notify(errorText(err), "error");
		}
	}

	async removeAgent(id: string, accountId: string): Promise<void> {
		try {
			const { agents } = await unwrap(api.DELETE("/v1/conversations/{id}/agents/{account}", { params: { path: { id, account: accountId } } }));
			const conv = this.byId(id);
			if (conv) this.#put({ ...conv, agents });
		} catch (err) {
			this.deps.notify(errorText(err), "error");
		}
	}

	get mentionCount(): number {
		return this.mentions.filter((m) => m.unread).length;
	}

	href(key: string, thread?: string | null): string {
		const base = `/${this.deps.org()?.slug ?? ""}/chat/${key}`;
		return thread ? `${base}?thread=${encodeURIComponent(thread)}` : base;
	}

	start(): () => void {
		const org = this.deps.org();
		const me = this.deps.me();
		if (!org || !me) return () => {};
		const on = (event: { name: string; payload: unknown }) => this.#event(event.name, event.payload);
		this.#off = [
			subscribeTopic("user", me.id, ["conversation.changed", "conversation.message", "conversation.reaction"], on, { onReady: () => void this.load() }),
			subscribeTopic("org", org.id, ["conversation.changed", "conversation.message", "conversation.reaction"], on),
		];
		void this.loadAgents();
		void this.loadAgentDms();
		return () => {
			this.#off.splice(0).forEach((off) => off());
			this.presence.leave();
		};
	}

	async load(): Promise<void> {
		const org = this.deps.org();
		if (!org) return;
		try {
			this.conversations = sortConversations(await unwrap(api.GET("/v1/orgs/{org}/conversations", { params: { path: { org: org.id }, query: {} } })));
			this.peopleOff = false;
			this.error = null;
			if (!this.loaded) void this.loadMentions(true);
		} catch (err) {
			if (isOff(err)) this.peopleOff = true;
			else this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	async loadAgents(): Promise<void> {
		try {
			const { accounts } = await unwrap(api.GET("/v1/agent-accounts"));
			this.agents = accounts.filter((a) => a.status === "active").map((a) => ({ accountId: a.id, provider: a.provider, account: a.label, label: `${agentName(a.provider)} · ${a.label}` }));
		} catch {
			this.agents = [];
		}
	}

	/** My agent DMs across the org's projects, for the Agents section. */
	async loadAgentDms(): Promise<void> {
		const me = this.deps.me()?.id;
		if (!me) return;
		// Only the newest call's answer counts (one made before the projects were there answers empty).
		const request = ++this.#agentDmRequest;
		const dms = await loadAgentDms(this.deps.projects(), me);
		if (request === this.#agentDmRequest) this.agentDms = dms.map((d) => ({ id: d.id, title: d.title, working: d.working }));
	}

	byId(id: string): ConversationDto | undefined {
		return this.conversations.find((c) => c.id === id);
	}

	#put(conversation: ConversationDto): void {
		this.conversations = sortConversations([conversation, ...this.conversations.filter((c) => c.id !== conversation.id)]);
	}

	/** The head's conversation: the list's copy (kept live), else the stream's. */
	get head(): ConversationDto | null {
		return this.open ? (this.byId(this.open.id) ?? this.open) : null;
	}

	/** The address changed: opens what it names (and its thread). */
	async select(key: string | null, thread: string | null): Promise<void> {
		const place = placeOfKey(key);
		this.place = place;
		if (place.kind === "conversation" && this.stream?.id !== place.id) this.error = null;
		if (place.kind === "agent") {
			// The DM may be there already: the list first, so opening never makes a second one.
			if (!this.loaded) await this.load();
			const conv = await this.agentDm(place.accountId);
			if (conv) this.deps.goto(this.href(conv.id), { replaceState: true });
			return;
		}
		if (place.kind === "threads") {
			this.#close();
			if (!this.loaded) await this.load();
			await this.loadThreads();
			return;
		}
		if (place.kind === "mentions") {
			this.#close();
			if (!this.loaded) await this.load();
			await this.loadMentions();
			return;
		}
		if (place.kind === "none" || place.kind === "agentDm") {
			// An agent DM is drawn by its own page (`AgentDmSystem`); the sidebar only marks it.
			this.#close();
			return;
		}
		if (this.stream?.id !== place.id) {
			const conv = this.byId(place.id) ?? (await this.#fetch(place.id));
			if (!conv) {
				this.#close();
				this.error = "This conversation is not there, or you cannot read it.";
				return;
			}
			const stream = new MessageStream(this, conv);
			this.stream = stream;
			this.files = [];
			this.presence.join(conv.workspaceId, `conversation:${conv.id}`);
			await stream.load();
			void stream.loadPins();
			void this.markRead(conv.id);
		}
		await this.openThread(thread);
	}

	async #fetch(id: string): Promise<ConversationDto | null> {
		try {
			const conv = await unwrap(api.GET("/v1/conversations/{id}", { params: { path: { id } } }));
			return conv as ConversationDto;
		} catch (err) {
			if (isOff(err)) this.peopleOff = true;
			return null;
		}
	}

	#close(): void {
		this.stream = null;
		this.thread = null;
		this.presence.leave();
	}

	async openThread(root: string | null): Promise<void> {
		if (!root || !this.stream) {
			this.thread = null;
			return;
		}
		if (this.thread?.thread === root && this.thread.id === this.stream.id) return;
		const thread = new MessageStream(this, this.stream.conversation, root);
		this.thread = thread;
		await thread.load();
	}

	/** Esc: the thread closes (the address loses `?thread`). */
	closeThread(): void {
		if (!this.stream) return;
		this.thread = null;
		this.deps.goto(this.href(this.stream.id), { replaceState: true });
	}

	/** ⌥↑/⌥↓ (and with ⇧ the next unread): the conversation above or below in the sidebar. */
	step(by: 1 | -1, unreadOnly = false): void {
		const next = stepRow(flatRows(this.sections), this.current, by, unreadOnly);
		if (next) this.deps.goto(this.href(next.key));
	}

	async markRead(id: string): Promise<void> {
		const c = this.byId(id);
		if (!c || c.lastReadSeq >= c.lastSeq) return;
		this.#put({ ...c, lastReadSeq: c.lastSeq, unread: 0 });
		await api.POST("/v1/conversations/{id}/read", { params: { path: { id } }, body: { seq: c.lastSeq } });
	}

	/** Mark unread from a message: what is read goes back to just before it. */
	async markUnread(message: ConversationMessageDto): Promise<void> {
		const c = this.byId(message.conversationId);
		const seq = Math.max(0, message.seq - 1);
		if (c) this.#put({ ...c, lastReadSeq: seq, unread: Math.max(0, c.lastSeq - seq) });
		await api.POST("/v1/conversations/{id}/read", { params: { path: { id: message.conversationId } }, body: { seq } });
	}

	/** The agent's DM (me and the agent): found, or made and the agent added. */
	async agentDm(accountId: string): Promise<ConversationDto | null> {
		const me = this.deps.me();
		const org = this.deps.org();
		if (!me || !org) return null;
		const found = agentDmOf(this.conversations, me.id, accountId);
		if (found) return found;
		const agent = this.agents.find((a) => a.accountId === accountId);
		try {
			const conv = await unwrap(api.POST("/v1/orgs/{org}/conversations", { params: { path: { org: org.id } }, body: { kind: "dm", members: [], visibility: "members" } }));
			const { agents } = await unwrap(api.POST("/v1/conversations/{id}/agents", { params: { path: { id: conv.id } }, body: { agentAccountId: accountId } }));
			const made = { ...(conv as ConversationDto), name: agent?.label ?? conv.name, agents };
			this.#put(made);
			return made;
		} catch (err) {
			if (isOff(err)) this.peopleOff = true;
			this.deps.notify(`Could not open ${agent?.label ?? "the agent"}: ${errorText(err)}`, "error");
			return null;
		}
	}

	/** New channel (org-wide, or for a project). */
	async createChannel(input: { name: string; description?: string; projectId?: string | null; visibility: "members" | "org" | "project" | "client_shared" }): Promise<ConversationDto | null> {
		const org = this.deps.org();
		if (!org) return null;
		try {
			const conv = (await unwrap(
				api.POST("/v1/orgs/{org}/conversations", {
					params: { path: { org: org.id } },
					body: { kind: "channel", name: input.name.replace(/^#/, "").trim(), members: [], description: input.description || undefined, projectId: input.projectId ?? undefined, visibility: input.visibility, linkedRefs: input.projectId ? [`project:${input.projectId}`] : [] },
				}),
			)) as ConversationDto;
			this.#put(conv);
			this.deps.goto(this.href(conv.id));
			return conv;
		} catch (err) {
			this.deps.notify(errorText(err), "error");
			return null;
		}
	}

	/** New message: a DM (or a group DM) with these people. */
	async createDm(people: string[]): Promise<ConversationDto | null> {
		const org = this.deps.org();
		const me = this.deps.me()?.id;
		if (!org || !people.length) return null;
		const want = [...new Set([me, ...people])].sort().join(",");
		const found = this.conversations.find((c) => c.kind === "dm" && !(c.agents?.length ?? 0) && c.members.map((m) => m.id).sort().join(",") === want);
		if (found) {
			this.deps.goto(this.href(found.id));
			return found;
		}
		try {
			const conv = (await unwrap(api.POST("/v1/orgs/{org}/conversations", { params: { path: { org: org.id } }, body: { kind: "dm", members: people, visibility: "members" } }))) as ConversationDto;
			this.#put(conv);
			this.deps.goto(this.href(conv.id));
			return conv;
		} catch (err) {
			this.deps.notify(errorText(err), "error");
			return null;
		}
	}

	async patch(id: string, body: { name?: string; description?: string | null; archived?: boolean; linkedRefs?: string[] }): Promise<void> {
		try {
			const conv = (await unwrap(api.PATCH("/v1/conversations/{id}", { params: { path: { id } }, body }))) as ConversationDto;
			if (body.archived) {
				this.conversations = this.conversations.filter((c) => c.id !== id);
				this.deps.goto(`/${this.deps.org()?.slug ?? ""}/chat`);
			} else this.#put(conv);
		} catch (err) {
			this.deps.notify(errorText(err), "error");
		}
	}

	async loadFiles(): Promise<void> {
		const conv = this.open;
		if (!conv) return;
		try {
			const { files } = await unwrap(api.GET("/v1/workspaces/{ws}/message-files", { params: { path: { ws: conv.workspaceId } } }));
			this.files = files.filter((f) => f.conversation.id === conv.id);
		} catch {
			this.files = [];
		}
	}

	/** Threads: the thread roots in my newest conversations, newest first. */
	async loadThreads(): Promise<void> {
		this.listLoading = true;
		const recent = this.conversations.filter((c) => c.kind === "channel" || c.kind === "dm" || c.kind === "project").slice(0, 8);
		try {
			const pages = await Promise.all(recent.map(async (conversation) => ({ conversation, messages: (await unwrap(api.GET("/v1/conversations/{id}/messages", { params: { path: { id: conversation.id }, query: { limit: 50 } } }))).messages })));
			this.threads = threadRoots(pages, this.deps.me()?.id ?? "");
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.listLoading = false;
		}
	}

	/** Mentions: of me, in every project's conversations I can read. */
	async loadMentions(quiet = false): Promise<void> {
		if (!quiet) this.listLoading = true;
		const workspaces = [...new Set(this.conversations.map((c) => c.workspaceId))];
		try {
			const lists = await Promise.all(workspaces.map(async (ws) => (await unwrap(api.GET("/v1/workspaces/{ws}/inbox", { params: { path: { ws }, query: { filter: "mentions" } } }))).items.filter((i) => i.ref.startsWith("conversation-message:"))));
			this.mentions = lists.flat().sort((a, b) => b.at.localeCompare(a.at));
		} catch (err) {
			if (!quiet) this.error = errorText(err);
		} finally {
			if (!quiet) this.listLoading = false;
		}
	}

	/** Where a mention opens: its conversation, at its message. */
	mentionHref(item: InboxItem): string {
		const conv = item.place.key.startsWith("conversation:") ? item.place.key.slice("conversation:".length) : null;
		return conv ? this.href(conv) : `/${this.deps.org()?.slug ?? ""}/chat`;
	}

	setStatus(status: ChatStatus): void {
		this.status = status;
		if (status) this.deps.storage?.setItem(STATUS_KEY, status);
		else this.deps.storage?.removeItem(STATUS_KEY);
	}

	/** Copy link: the message's address in Chat (a reply opens its thread). */
	async copyLink(message: ConversationMessageDto): Promise<void> {
		const href = message.threadRootId ? this.href(message.conversationId, message.threadRootId) : `${this.href(message.conversationId)}#m-${message.id}`;
		await this.deps.copy(`${location.origin}${href}`);
		this.deps.notify("Link copied");
	}

	/** Link to an object: the message's reference goes on the clipboard, to paste into an item, a doc or another message. */
	async copyReference(message: ConversationMessageDto): Promise<void> {
		const where = this.open ? (this.open.kind === "dm" ? this.open.name : `#${this.open.name}`) : "Chat";
		await this.deps.copy(messageReference(message, where));
		this.deps.notify("Reference copied: paste it in an item or a doc to link them");
	}

	/** Ask agent about this: the message's reference is copied and the Ask panel opens. */
	async askAbout(message: ConversationMessageDto): Promise<void> {
		const where = this.open ? `#${this.open.name}` : "Chat";
		await this.deps.copy(messageReference(message, where)).catch(() => {});
		this.deps.ask?.();
	}

	/** Make an item from a message, in the conversation's project. */
	async makeItem(message: ConversationMessageDto): Promise<void> {
		const conv = this.open;
		if (!conv) return;
		const where = conv.kind === "dm" ? conv.name : `#${conv.name}`;
		try {
			const item = await unwrap(api.POST("/v1/projects/{project}/items", { params: { path: { project: conv.workspaceId } }, body: { title: taskFromMessage(message, where).title } }));
			this.deps.notify(`Made ${item.key}`);
		} catch (err) {
			this.deps.notify(errorText(err), "error");
		}
	}

	/** My message went out: the list's conversation moves up. */
	sent(message: ConversationMessageDto): void {
		const c = this.byId(message.conversationId);
		if (c && message.seq > c.lastSeq) this.#put({ ...c, lastSeq: message.seq, lastReadSeq: message.seq, unread: 0, lastMessageAt: message.createdAt });
		if (message.threadRootId && this.stream?.id === message.conversationId) this.stream.take(message);
	}

	/** A message changed in one stream: the other one (main line or thread) shows it too. */
	changed(message: ConversationMessageDto, from: MessageStream): void {
		for (const s of [this.stream, this.thread]) if (s && s !== from && s.messages.some((m) => m.id === message.id)) s.messages = placeMessage(s.messages, message);
	}

	#event(name: string, payload: unknown): void {
		if (name === "conversation.changed") {
			if (payload && typeof payload === "object" && "kind" in payload) this.#put(payload as ConversationDto);
			else void this.load();
			return;
		}
		if (name === "conversation.reaction") {
			const { messageId } = payload as { conversationId: string; messageId: string };
			void this.#refresh(messageId);
			return;
		}
		if (name !== "conversation.message") return;
		const message = payload as ConversationMessageDto;
		const c = this.byId(message.conversationId);
		if (!c) void this.load();
		else if (message.seq > c.lastSeq) {
			const mine = message.author.id === this.deps.me()?.id;
			const open = this.stream?.id === c.id && typeof document !== "undefined" && document.visibilityState === "visible";
			const lastReadSeq = mine || open ? message.seq : c.lastReadSeq;
			this.#put({ ...c, lastSeq: message.seq, lastReadSeq, unread: message.seq - lastReadSeq, lastMessageAt: message.createdAt });
			if (open && !mine) void api.POST("/v1/conversations/{id}/read", { params: { path: { id: c.id } }, body: { seq: message.seq } });
		}
		this.stream?.take(message);
		this.thread?.take(message);
	}

	async #refresh(messageId: string): Promise<void> {
		if (![this.stream, this.thread].some((s) => s?.messages.some((m) => m.id === messageId))) return;
		try {
			const message = (await unwrap(api.GET("/v1/conversation-messages/{id}", { params: { path: { id: messageId } } }))) as ConversationMessageDto & { conversation?: unknown };
			for (const s of [this.stream, this.thread]) if (s?.messages.some((m) => m.id === messageId)) s.messages = placeMessage(s.messages, message);
		} catch {
			// gone or out of reach: what is shown stays
		}
	}
}

const STATUS_KEY = "yard.chat.status";

const KEY = Symbol("chat-web");
/** The chat layout hands its system to its pages. */
export const setChat = (chat: ChatSystem): ChatSystem => setContext(KEY, chat);
export const getChat = (): ChatSystem => {
	const chat = getContext<ChatSystem | undefined>(KEY);
	if (!chat) throw new Error("getChat() must be called under the chat layout");
	return chat;
};
