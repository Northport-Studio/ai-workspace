/**
 * Ask (plan F39, W39): the right panel's conversation with the person's own agent, about what they are looking at.
 * The API owns which conversation that is (`POST /orgs/{org}/ask`: the caller's newest org channel named `ask` with
 * only them in it, made by the first question) and keeps what it was looking at as the conversation's linked refs.
 * The "Looking at" chips are the page's object (`PanelState.object`) and whatever the page registered with
 * `askContext` (an open thread, a selection); the person can drop any for the next question. A question is posted as
 * `@claude …` with a reference to each chip, so the conversation agents answer it; replies come live on the person's
 * own topic. "Open in Chat" promotes the conversation (it gets a name and stays in Chat) and goes there; "New chat"
 * starts the next question in a new one.
 */
import type { AskSessionDto, ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { subscribeTopic } from "#lib/realtime/topics.ts";
import { askContext, type AskChip, type AskContextRegistry } from "./ask-context.svelte.ts";
import { runConcerns } from "./ask-run-card.ts";

export const ASK_CHANNEL = "ask";

/** What Ask needs from the API. */
export interface AskClient {
	channels(orgId: string): Promise<ConversationDto[]>;
	/** The Ask conversation, made when there is none (or `fresh`), told what the page shows. */
	open(orgId: string, body: { lookingAt: { ref: string; title: string }[]; fresh: boolean; projectId?: string }): Promise<AskSessionDto>;
	promote(conversationId: string, title?: string): Promise<ConversationDto>;
	messages(conversationId: string): Promise<ConversationMessageDto[]>;
	post(conversationId: string, body: string): Promise<ConversationMessageDto>;
	/** New messages in the person's conversations; returns the unsubscribe. */
	listen(userId: string, handler: (message: ConversationMessageDto) => void, onReady: () => void): () => void;
	/** Runs of the org that started or ended (`run.started` / `run.ended`); returns the unsubscribe. */
	runs?(orgId: string, handler: (runId: string) => void): () => void;
}

export const apiAskClient: AskClient = {
	channels: async (orgId) => unwrap(api.GET("/v1/orgs/{org}/conversations", { params: { path: { org: orgId }, query: { kind: "channel" } } })),
	open: async (orgId, body) => unwrap(api.POST("/v1/orgs/{org}/ask", { params: { path: { org: orgId } }, body })),
	promote: async (id, title) => unwrap(api.POST("/v1/ask/{id}/promote", { params: { path: { id } }, body: title ? { title } : {} })),
	messages: async (id) => (await unwrap(api.GET("/v1/conversations/{id}/messages", { params: { path: { id }, query: { limit: 50 } } }))).messages,
	post: async (id, body) => unwrap(api.POST("/v1/conversations/{id}/messages", { params: { path: { id } }, body: { body, attachments: [], alsoInChannel: false } })),
	listen: (userId, handler, onReady) => subscribeTopic("user", userId, ["conversation.message"], (event) => handler(event.payload as ConversationMessageDto), { onReady }),
	runs: (orgId, handler) => subscribeTopic("org", orgId, ["run.started", "run.ended"], (event) => handler(event.payload.runId)),
};

/** The page's object, as a question quotes it. */
export interface AskContext {
	ref?: string;
	title: string;
}

export interface AskDeps {
	org: () => string | null;
	userId: () => string | null;
	/** The project the page is in (a new conversation lives there); null: the org's first. */
	projectId: () => string | null;
	client?: AskClient;
	/**
	 * The agent asked (`@claude`): a handle, or a getter read on each question (the project's default agent, else the
	 * org's, from `askAgent` in `#lib/state/agent-defaults.ts`); `null` falls back to `claude`.
	 */
	agent?: string | (() => string | null | undefined);
	/** What pages registered; tests pass their own. */
	registry?: AskContextRegistry;
	/** Where "Open in Chat" goes. */
	goto?: (href: string) => void;
	/** The org's slug, for the Chat link (defaults to `org`). */
	slug?: () => string | null;
}

/** A message's text with its references (`[[item:ENG-1]](Fix login)`) as their labels. */
export const plainBody = (body: string): string => body.replace(/\[\[[^\]]*\]\]\(([^)]*)\)/g, "$1");

const clean = (s: string) => s.replace(/[[\]()]/g, "");

/** The question as posted: the agent's handle, the text, and what it is about (a context or the chips). */
export function askBody(text: string, context: AskContext | readonly AskChip[] | null, agent = "claude"): string {
	const chips: { ref?: string; label: string }[] = Array.isArray(context) ? context : context ? [{ ref: (context as AskContext).ref, label: (context as AskContext).title }] : [];
	const refs = chips.filter((c) => c.ref);
	const about = refs.length ? `\n\nAbout ${refs.map((c) => `[[${c.ref}]](${clean(c.label)})`).join(", ")}` : "";
	return `@${agent} ${text.trim()}${about}`;
}

/** Puts a message in its place by `seq`, once. */
export function placeAsk(list: readonly ConversationMessageDto[], message: ConversationMessageDto): ConversationMessageDto[] {
	if (list.some((m) => m.id === message.id)) return list.map((m) => (m.id === message.id ? message : m));
	return [...list, message].sort((a, b) => a.seq - b.seq);
}

/** The chip of the page's object (`item:ENG-12` shows its key). */
export function objectChip(context: AskContext | null): AskChip | null {
	if (!context?.ref) return null;
	const [kind, id] = context.ref.split(":");
	const keyed = kind === "item" && id && /^[A-Z][A-Z0-9]*-\d+$/.test(id);
	return { ref: context.ref, label: context.title, id: keyed ? id : undefined, icon: kind === "item" ? "circle-dot" : kind === "file" ? "file" : kind === "doc" ? "file-text" : undefined };
}

export class AskSession {
	conversation = $state.raw<ConversationDto | null>(null);
	messages = $state.raw<ConversationMessageDto[]>([]);
	draft = $state("");
	loading = $state(false);
	loaded = $state(false);
	sending = $state(false);
	/** A question is out and its answer has not come. */
	waiting = $state(false);
	/** Moving it into Chat. */
	promoting = $state(false);
	error = $state<string | null>(null);
	/** The agent picked in the panel's model picker: asked instead of the default until the page reloads. */
	chosen = $state<string | null>(null);

	readonly #deps: AskDeps;
	readonly #client: AskClient;
	readonly registry: AskContextRegistry;
	/** "New chat": the next question makes a new conversation. */
	#fresh = false;

	constructor(deps: AskDeps) {
		this.#deps = deps;
		this.#client = deps.client ?? apiAskClient;
		this.registry = deps.registry ?? askContext;
	}

	/** Who is asked: the picked agent, else the `agent` dep (the project's default), else `claude`. */
	get agent(): string {
		if (this.chosen) return this.chosen;
		return this.defaultAgent;
	}

	/** The `agent` dep: the project's or org's default agent. */
	get defaultAgent(): string {
		const a = this.#deps.agent;
		return (typeof a === "function" ? a() : a) || "claude";
	}

	choose(agent: string | null): void {
		this.chosen = agent;
	}

	/** "Looking at": the page's object first, then what the page registered (dropped ones too, shown struck). */
	chips(context: AskContext | null): AskChip[] {
		const own = objectChip(context);
		return this.registry.chips(own ? [own] : []);
	}

	/** What the next question sends: the chips not dropped. */
	lookingAt(context: AskContext | null): AskChip[] {
		const own = objectChip(context);
		return this.registry.lookingAt(own ? [own] : []);
	}

	/** Finds the newest Ask conversation and reads it (making none). */
	async load(): Promise<void> {
		const org = this.#deps.org();
		const me = this.#deps.userId();
		if (!org || !me || this.loading) return;
		this.loading = true;
		try {
			const mine = (await this.#client.channels(org)).filter((c) => c.name === ASK_CHANNEL && c.members.length === 1 && c.members[0]?.id === me);
			this.conversation = this.#fresh ? null : (mine[0] ?? null);
			this.messages = this.conversation ? await this.#client.messages(this.conversation.id) : [];
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
			this.loaded = true;
		}
	}

	/** Asks `text` (the draft when not given) about what the page shows. */
	async send(context: AskContext | null, text = this.draft): Promise<boolean> {
		const org = this.#deps.org();
		if (!text.trim() || this.sending || !org) return false;
		this.sending = true;
		try {
			const chips = this.lookingAt(context);
			const projectId = this.#deps.projectId();
			const opened = await this.#client.open(org, { lookingAt: chips.map((c) => ({ ref: c.ref, title: c.label })), fresh: this.#fresh || !this.conversation, ...(projectId ? { projectId } : {}) });
			if (!opened.conversation) throw new Error("Ask needs a project first: make one, then ask.");
			if (opened.conversation.id !== this.conversation?.id) this.messages = [];
			this.conversation = opened.conversation;
			this.#fresh = false;
			const sent = await this.#client.post(this.conversation.id, askBody(text, chips, this.agent));
			this.messages = placeAsk(this.messages, sent);
			this.draft = "";
			this.waiting = true;
			this.error = null;
			this.registry.reset();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.sending = false;
		}
	}

	/** A message arrived on the person's topic: kept when it is this conversation's; an agent's ends the wait. */
	received(message: ConversationMessageDto): void {
		if (!this.conversation || message.conversationId !== this.conversation.id) return;
		this.messages = placeAsk(this.messages, message);
		if (message.byAgent) this.waiting = false;
	}

	/** "Open in Chat": the conversation gets a name (the first question) and stays in Chat; the panel starts afresh. */
	async openInChat(): Promise<string | null> {
		const c = this.conversation;
		if (!c || this.promoting) return null;
		this.promoting = true;
		try {
			const first = this.messages.find((m) => !m.byAgent);
			const title = first ? plainBody(first.body).replace(/^@\w+\s*/, "").split("\n")[0]!.slice(0, 60).trim() : undefined;
			const promoted = await this.#client.promote(c.id, title || undefined);
			const slug = this.#deps.slug?.() ?? this.#deps.org();
			const href = `/${slug}/chat/${promoted.id}`;
			this.newChat();
			this.#deps.goto?.(href);
			return href;
		} catch (err) {
			this.error = errorText(err);
			return null;
		} finally {
			this.promoting = false;
		}
	}

	/** The next question starts a new conversation; this one stays where it is. */
	newChat(): void {
		this.#fresh = true;
		this.conversation = null;
		this.messages = [];
		this.waiting = false;
		this.error = null;
	}

	/** Listens for replies while the panel is there; the returned function stops. */
	watch(): () => void {
		const me = this.#deps.userId();
		if (!me) return () => {};
		let joined = false;
		const reload = () => {
			if (this.conversation) void this.#client.messages(this.conversation.id).then((list) => (this.messages = list), () => {});
		};
		const off = this.#client.listen(
			me,
			(m) => this.received(m),
			() => {
				// A reconnect: replies sent meanwhile are only in the list.
				if (joined) reload();
				joined = true;
			},
		);
		// The run cards: a run an answer shows started or ended (its status, the research it used).
		const org = this.#deps.org();
		const offRuns = org && this.#client.runs ? this.#client.runs(org, (runId) => runConcerns(this.messages, runId) && reload()) : () => {};
		return () => {
			off();
			offRuns();
		};
	}
}
