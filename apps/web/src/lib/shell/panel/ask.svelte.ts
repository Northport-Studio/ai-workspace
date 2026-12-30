/**
 * Ask (plan F39): the right panel's conversation with the person's own agent, about what they are looking at. It is
 * an org channel of one (`ask`, only its owner in it, the newest one), made by the first question; a question is
 * posted as `@claude …` with a reference to the page's object, so the conversation agents answer it
 * (`conversation-agents.ts`). Replies come live on the person's own topic. "New chat" starts the next question in a
 * new channel. What the old `PageChat`/`ChatDock` did for a workspace page, for every page of the shell.
 */
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { subscribeTopic } from "#lib/realtime/topics.ts";

export const ASK_CHANNEL = "ask";

/** What Ask needs from the API: the Ask channels, a new one, its messages, a question. */
export interface AskClient {
	channels(orgId: string): Promise<ConversationDto[]>;
	create(orgId: string, projectId: string | null): Promise<ConversationDto>;
	messages(conversationId: string): Promise<ConversationMessageDto[]>;
	post(conversationId: string, body: string): Promise<ConversationMessageDto>;
	/** New messages in the person's conversations; returns the unsubscribe. */
	listen(userId: string, handler: (message: ConversationMessageDto) => void, onReady: () => void): () => void;
}

export const apiAskClient: AskClient = {
	channels: async (orgId) => unwrap(api.GET("/v1/orgs/{org}/conversations", { params: { path: { org: orgId }, query: { kind: "channel" } } })),
	create: async (orgId, projectId) => unwrap(api.POST("/v1/orgs/{org}/conversations", { params: { path: { org: orgId } }, body: { kind: "channel", name: ASK_CHANNEL, members: [], visibility: "members", description: "Questions to my agent", ...(projectId ? { projectId } : {}) } })),
	messages: async (id) => (await unwrap(api.GET("/v1/conversations/{id}/messages", { params: { path: { id }, query: { limit: 50 } } }))).messages,
	post: async (id, body) => unwrap(api.POST("/v1/conversations/{id}/messages", { params: { path: { id } }, body: { body, attachments: [], alsoInChannel: false } })),
	listen: (userId, handler, onReady) => subscribeTopic("user", userId, ["conversation.message"], (event) => handler(event.payload as ConversationMessageDto), { onReady }),
};

/** The page's object, as a question quotes it. */
export interface AskContext {
	ref?: string;
	title: string;
}

export interface AskDeps {
	org: () => string | null;
	userId: () => string | null;
	/** The project the page is in (a new channel lives there); null: the org's first. */
	projectId: () => string | null;
	client?: AskClient;
	/** The agent asked (`@claude`). */
	agent?: string;
}

/** A message's text with its references (`[[item:ENG-1]](Fix login)`) as their labels. */
export const plainBody = (body: string): string => body.replace(/\[\[[^\]]*\]\]\(([^)]*)\)/g, "$1");

/** The question as posted: the agent's handle, the text, and the object it is about. */
export function askBody(text: string, context: AskContext | null, agent = "claude"): string {
	const about = context?.ref ? `\n\nAbout [[${context.ref}]](${context.title.replace(/[[\]()]/g, "")})` : "";
	return `@${agent} ${text.trim()}${about}`;
}

/** Puts a message in its place by `seq`, once. */
export function placeAsk(list: readonly ConversationMessageDto[], message: ConversationMessageDto): ConversationMessageDto[] {
	if (list.some((m) => m.id === message.id)) return list.map((m) => (m.id === message.id ? message : m));
	return [...list, message].sort((a, b) => a.seq - b.seq);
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
	error = $state<string | null>(null);

	readonly #deps: AskDeps;
	readonly #client: AskClient;
	/** "New chat": the next question makes a new channel. */
	#fresh = false;

	constructor(deps: AskDeps) {
		this.#deps = deps;
		this.#client = deps.client ?? apiAskClient;
	}

	get agent(): string {
		return this.#deps.agent ?? "claude";
	}

	/** Finds the newest Ask channel and reads it. */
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

	/** Asks `text` (the draft when not given) about `context`. */
	async send(context: AskContext | null, text = this.draft): Promise<boolean> {
		const org = this.#deps.org();
		if (!text.trim() || this.sending || !org) return false;
		this.sending = true;
		try {
			if (!this.conversation) {
				this.conversation = await this.#client.create(org, this.#deps.projectId());
				this.messages = [];
				this.#fresh = false;
			}
			const sent = await this.#client.post(this.conversation.id, askBody(text, context, this.agent));
			this.messages = placeAsk(this.messages, sent);
			this.draft = "";
			this.waiting = true;
			this.error = null;
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.sending = false;
		}
	}

	/** A message arrived on the person's topic: kept when it is this channel's; an agent's ends the wait. */
	received(message: ConversationMessageDto): void {
		if (!this.conversation || message.conversationId !== this.conversation.id) return;
		this.messages = placeAsk(this.messages, message);
		if (message.byAgent) this.waiting = false;
	}

	/** The next question starts a new channel; this one stays in Chat. */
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
		return this.#client.listen(
			me,
			(m) => this.received(m),
			() => {
				// A reconnect: replies sent meanwhile are only in the list.
				if (joined && this.conversation) void this.#client.messages(this.conversation.id).then((list) => (this.messages = list), () => {});
				joined = true;
			},
		);
	}
}
