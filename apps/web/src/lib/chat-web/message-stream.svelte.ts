/**
 * One stream of Chat web: a conversation's main line, or one thread of it, with its own composer, pins and the
 * message actions (react, edit, pin, delete, an agent's choice). `ChatSystem` (`chat.svelte.ts`) makes one for the
 * open conversation and one for its open thread. Also the address and the kind of a message's attachment.
 */
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import { agentName } from "@yard/shared/ui";
import { choiceReply } from "./message-cards.ts";
import { api, unwrap } from "#lib/api.ts";
import { API_URL } from "#lib/env.ts";
import { errorText } from "#lib/format/nav.ts";
import { placeMessage } from "#lib/messages/messages.svelte.ts";
import { appComposer } from "#lib/composer/composer-app.ts";
import { ComposerState } from "#lib/composer/composer.svelte.ts";
import { messageBody } from "#lib/items/conversation.svelte.ts";
import { recall, remember } from "#lib/state/recall.ts";
import type { ChatSystem } from "./chat.svelte.ts";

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
		const key = `chat.messages.${this.id}.${this.thread ?? ""}`;
		type Page = { messages: ConversationMessageDto[]; more: boolean };
		const had = before || this.loaded ? undefined : recall<Page>(key);
		// A conversation read before opens with what it had; the newest messages come behind it.
		if (had) {
			this.messages = had.messages;
			this.more = had.more;
			this.loaded = true;
		}
		try {
			const page = await unwrap(api.GET("/v1/conversations/{id}/messages", { params: { path: { id: this.id }, query: { before, thread: this.thread ?? undefined } } }));
			if (!before) remember<Page>(key, page);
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
