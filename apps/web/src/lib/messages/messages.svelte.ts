import type { AgentProposalDto, ApproveChoice, Container, ConversationDto, ConversationMessageDto, InboxItem, MessageFile } from "@yard/shared/contract";
import type { DragItem } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { hub } from "#lib/realtime/hub.ts";
import { uploadFile } from "#lib/uploads.ts";
import { ComposerAttachments } from "#lib/chat/composer-attachments.svelte.ts";
import { withQuote } from "./message-cards.svelte.ts";

export type InboxFilter = "all" | "messages" | "mentions" | "comments";

export type ProposalAction = { kind: "confirm" | "cancel" | "undo" } | { kind: "edit"; payload: Record<string, unknown> } | { kind: "decide"; decision: "approve" | "decline"; choice: ApproveChoice };
export const INBOX_FILTERS: { id: InboxFilter; label: string }[] = [
	{ id: "all", label: "All" },
	{ id: "messages", label: "Messages" },
	{ id: "mentions", label: "Mentions" },
	{ id: "comments", label: "Comments" },
];

/** Newest conversation first; the ones never written in by when they were made. */
export function sortConversations(list: ConversationDto[]): ConversationDto[] {
	return [...list].sort((a, b) => (b.lastMessageAt ?? b.createdAt).localeCompare(a.lastMessageAt ?? a.createdAt));
}

/** A conversation as the sidebar names it: `#name` for a channel. */
export function conversationLabel(conversation: Pick<ConversationDto, "kind" | "name">): string {
	return conversation.kind === "channel" ? `#${conversation.name}` : conversation.name;
}

/** `[[kind:id]](label)` shows as its label. */
export const plainMessage = (body: string): string => body.replace(/\[\[[a-z-]+:[^\]]+\]\]\(([^)]*)\)/g, "$1");

/** What a message is called where it is linked: who wrote it, and where. */
const messageLabel = (message: Pick<ConversationMessageDto, "author">, where: string): string => `${message.author.name} in ${where.replace(/[[\]()]/g, "")}`;

/** A reference to one message (a task made from it links back with one): in a doc, a task or a message it links back here. */
export function messageReference(message: Pick<ConversationMessageDto, "id" | "author">, where: string): string {
	return `[[conversation-message:${message.id}]](${messageLabel(message, where)})`;
}

/**
 * The address of one message: its conversation open on it, the message picked out (`m`), or for a reply in a
 * thread, the thread open (`t`). `base` is the workspace's path (`/org/w/workspace`), `origin` the app's.
 */
export function messageUrl(message: Pick<ConversationMessageDto, "id" | "conversationId" | "threadRootId">, origin: string, base: string): string {
	const params = new URLSearchParams({ c: message.conversationId });
	if (message.threadRootId) params.set("t", message.threadRootId);
	else params.set("m", message.id);
	return `${origin}${base}/inbox?${params}`;
}

/**
 * What "Copy link" puts on the clipboard: the message as the app's own item, so a paste in a doc, a task or a message
 * is its reference and links back here, and its address as text, so a paste anywhere else is a link that opens it.
 */
export function messageLinkItem(message: Pick<ConversationMessageDto, "id" | "conversationId" | "threadRootId" | "author">, where: string, origin: string, base: string): DragItem {
	return { type: "conversation-message", id: message.id, label: messageLabel(message, where), source: {}, data: { href: messageUrl(message, origin, base) } };
}

/**
 * The task "Make a task" makes from a message: its first line as the title, the message as the body, and a reference
 * back to the message, so the two link both ways (the task's body is a link writer).
 */
export function taskFromMessage(message: Pick<ConversationMessageDto, "id" | "body" | "author" | "attachments">, where: string): { title: string; body: string } {
	const text = plainMessage(message.body).trim();
	const first = text.split("\n").find((line) => line.trim())?.trim() ?? "";
	const title = first ? (first.length > 120 ? `${first.slice(0, 119).trimEnd()}…` : first) : `Message from ${message.author.name}`;
	const files = message.attachments.map((path) => `- [[file:${path}]](${messageFileName(path)})`);
	const body = [message.body.trim(), ...(files.length ? ["", ...files] : []), "", `From ${messageReference(message, where)}`].join("\n").trim();
	return { title, body };
}

/** A new reply in a thread adds one to the replies of its first message, when that message is in the list; once per reply. */
export function countReply(list: ConversationMessageDto[], message: ConversationMessageDto, counted: Set<string>): ConversationMessageDto[] {
	const root = message.threadRootId;
	if (!root || counted.has(message.id) || message.deletedAt) return list;
	counted.add(message.id);
	return list.map((each) => (each.id === root ? { ...each, replies: each.replies + 1 } : each));
}

/** Puts a message into a page of messages in `seq` order, replacing the one with its id. */
export function placeMessage(list: ConversationMessageDto[], message: ConversationMessageDto): ConversationMessageDto[] {
	const rest = list.filter((other) => other.id !== message.id);
	const at = rest.findIndex((other) => other.seq > message.seq);
	return at < 0 ? [...rest, message] : [...rest.slice(0, at), message, ...rest.slice(at)];
}

/**
 * The signed-in person's conversations in a workspace, with unread counts kept live from their own channel
 * (`user:<id>`) and the workspace's (project conversations). Shared by the sidebar and the Inbox.
 */
export class MessagesState {
	conversations = $state.raw<ConversationDto[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	readonly unread = $derived(this.conversations.reduce((sum, c) => sum + (c.muted ? 0 : c.unread), 0));
	#listeners = new Set<(message: ConversationMessageDto) => void>();
	#off: (() => void)[] = [];

	constructor(
		readonly workspaceId: string,
		readonly userId: string,
	) {}

	/** Starts listening (once, however many views use it); the returned function lets go. */
	start(): () => void {
		if (this.#users++ === 0) {
			hub.start();
			const on = (event: { name: string; payload: unknown }) => this.#event(event.name, event.payload);
			this.#off = [hub.subscribe(`user:${this.userId}`, on, { onReady: () => void this.load() }), hub.subscribe(`ws:${this.workspaceId}`, (event) => event.name === "conversation.message" && on(event))];
		}
		let stopped = false;
		return () => {
			if (stopped) return;
			stopped = true;
			if (--this.#users === 0) this.#off.splice(0).forEach((off) => off());
		};
	}
	#users = 0;

	/** Called for each message that arrives live (the open conversation adds it). */
	onMessage(listener: (message: ConversationMessageDto) => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	async load(): Promise<void> {
		try {
			this.conversations = sortConversations(await unwrap(api.GET("/v1/workspaces/{ws}/conversations", { params: { path: { ws: this.workspaceId } } })));
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	byId(id: string): ConversationDto | undefined {
		return this.conversations.find((c) => c.id === id);
	}

	put(conversation: ConversationDto): void {
		this.conversations = sortConversations([conversation, ...this.conversations.filter((c) => c.id !== conversation.id)]);
	}

	async create(kind: "dm" | "channel", members: string[], name?: string): Promise<ConversationDto> {
		const created = await unwrap(api.POST("/v1/workspaces/{ws}/conversations", { params: { path: { ws: this.workspaceId } }, body: { kind, members, name } }));
		this.put(created);
		return created;
	}

	async markRead(id: string): Promise<void> {
		const conversation = this.byId(id);
		if (!conversation || conversation.lastReadSeq >= conversation.lastSeq) return;
		this.put({ ...conversation, lastReadSeq: conversation.lastSeq, unread: 0 });
		await api.POST("/v1/conversations/{id}/read", { params: { path: { id } }, body: { seq: conversation.lastSeq } });
	}

	#event(name: string, payload: unknown): void {
		if (name === "conversation.changed") {
			if ("kind" in (payload as object)) this.put(payload as ConversationDto);
			else void this.load();
		} else if (name === "conversation.read") {
			const { conversationId, seq } = payload as { conversationId: string; seq: number };
			const conversation = this.byId(conversationId);
			if (conversation) this.put({ ...conversation, lastReadSeq: seq, unread: Math.max(0, conversation.lastSeq - seq) });
		} else if (name === "conversation.message") {
			const message = payload as ConversationMessageDto;
			const conversation = this.byId(message.conversationId);
			if (!conversation) void this.load();
			else if (message.seq > conversation.lastSeq) {
				const mine = message.author.id === this.userId;
				const lastReadSeq = mine ? message.seq : conversation.lastReadSeq;
				this.put({ ...conversation, lastSeq: message.seq, lastReadSeq, unread: message.seq - lastReadSeq, lastMessageAt: message.createdAt });
			}
			for (const listener of this.#listeners) listener(message);
		}
	}
}

const shared = new Map<string, MessagesState>();
/** One state per workspace and person, so the sidebar and the Inbox agree. */
export function messagesFor(workspaceId: string, userId: string): MessagesState {
	const key = `${workspaceId}:${userId}`;
	let state = shared.get(key);
	if (!state) shared.set(key, (state = new MessagesState(workspaceId, userId)));
	return state;
}

/** One conversation's messages (the main line, or one thread), newest at the bottom. */
export class ConversationView {
	messages = $state.raw<ConversationMessageDto[]>([]);
	more = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	draft = $state("");
	/** In a thread: the reply also goes to the channel. */
	alsoInChannel = $state(false);
	/** The files staged for the next message: each with its preview, progress, Remove and Retry. */
	readonly files: ComposerAttachments;
	/** The message the next one quotes (a copied message link pasted or dropped on the composer): `Mara Lind in #launch`. */
	quoting = $state<{ id: string; label: string } | null>(null);
	/** Files dropped on the conversation, on their way up to be sent at once. */
	uploading = $state(0);
	sending = $state(false);
	#off: (() => void) | null = null;
	/** Replies already counted on their thread's first message, so an edit of one is not counted again. */
	#counted = new Set<string>();

	constructor(
		readonly messagesState: MessagesState,
		readonly id: string,
		readonly thread: string | null = null,
	) {
		this.files = new ComposerAttachments(() => messagesState.workspaceId, undefined, { conversation: id });
	}

	/** The paths that go with the next message: what is uploaded, not what failed or is still going up. */
	get attachments(): string[] {
		return this.files.paths;
	}

	start(): () => void {
		this.#off = this.messagesState.onMessage((message) => {
			if (message.conversationId !== this.id) return;
			if (this.#belongs(message) || this.messages.some((m) => m.id === message.id)) this.messages = placeMessage(this.messages, message);
			this.messages = countReply(this.messages, message, this.#counted);
			void this.messagesState.markRead(this.id);
		});
		void this.load();
		return () => this.#off?.();
	}

	#belongs(message: ConversationMessageDto): boolean {
		return this.thread ? message.threadRootId === this.thread || message.id === this.thread : !message.threadRootId || message.alsoInChannel;
	}

	async load(before?: number): Promise<void> {
		try {
			const page = await unwrap(api.GET("/v1/conversations/{id}/messages", { params: { path: { id: this.id }, query: { before, thread: this.thread ?? undefined } } }));
			this.messages = before ? [...page.messages, ...this.messages] : page.messages;
			for (const loaded of page.messages) if (loaded.threadRootId) this.#counted.add(loaded.id);
			this.more = page.more;
			this.error = null;
			void this.messagesState.markRead(this.id);
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** Uploads pasted or dropped files into `uploads/messages/<id>/`; they go with the next message. */
	attach(files: File[], options: { pasted?: boolean } = {}): void {
		this.files.attach(files, options);
	}

	/** Takes an attached file off the draft (the upload stays in the workspace). */
	detach(path: string): void {
		for (const item of this.files.items) if (item.path === path) this.files.remove(item.id);
	}

	async send(): Promise<boolean> {
		const body = this.draft.trim();
		if ((!body && !this.attachments.length) || this.sending || this.files.uploading) return false;
		this.sending = true;
		try {
			const sent = await unwrap(api.POST("/v1/conversations/{id}/messages", { params: { path: { id: this.id } }, body: { body: withQuote(body, this.quoting), attachments: this.attachments, threadRootId: this.thread ?? undefined, alsoInChannel: !!this.thread && this.alsoInChannel } }));
			this.messages = placeMessage(this.messages, sent);
			this.draft = "";
			this.quoting = null;
			this.files.clear();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.sending = false;
		}
	}

	/** Sends what was dropped on the conversation as its own message, leaving the draft and its attachments alone. */
	async post(body: string, files: File[]): Promise<boolean> {
		const attachments: string[] = [];
		this.uploading++;
		try {
			for (const file of files) attachments.push((await uploadFile(this.messagesState.workspaceId, file, { conversation: this.id })).path);
			if (!body.trim() && !attachments.length) return false;
			const sent = await unwrap(api.POST("/v1/conversations/{id}/messages", { params: { path: { id: this.id } }, body: { body: body.trim(), attachments, threadRootId: this.thread ?? undefined, alsoInChannel: false } }));
			this.messages = placeMessage(this.messages, sent);
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.uploading--;
		}
	}

	/** The proposal card an action is running on, and the last refusal, by proposal id. */
	proposalBusy = $state<string | null>(null);
	proposalErrors = $state.raw<Record<string, string>>({});

	/** An action on a message's proposal card (Start project, Edit, Cancel, Approve or Decline, Undo); the card as it is after. */
	async proposal(message: ConversationMessageDto, action: ProposalAction): Promise<void> {
		const card = message.proposal;
		if (!card) return;
		const path = { params: { path: { id: card.id } } };
		this.proposalBusy = card.id;
		try {
			const next: AgentProposalDto =
				action.kind === "edit"
					? await unwrap(api.PATCH("/v1/agent-proposals/{id}", { ...path, body: { payload: action.payload } }))
					: action.kind === "decide"
						? await unwrap(api.POST("/v1/agent-proposals/{id}/decide", { ...path, body: { decision: action.decision, choice: action.choice } }))
						: action.kind === "confirm"
							? await unwrap(api.POST("/v1/agent-proposals/{id}/confirm", path))
							: action.kind === "cancel"
								? await unwrap(api.POST("/v1/agent-proposals/{id}/cancel", path))
								: await unwrap(api.POST("/v1/agent-proposals/{id}/undo", path));
			const now = this.messages.find((m) => m.id === message.id) ?? message;
			this.messages = placeMessage(this.messages, { ...now, proposal: next });
			this.proposalErrors = { ...this.proposalErrors, [card.id]: "" };
		} catch (err) {
			this.proposalErrors = { ...this.proposalErrors, [card.id]: errorText(err) };
		} finally {
			this.proposalBusy = null;
		}
	}

	async edit(id: string, body: string): Promise<void> {
		try {
			this.messages = placeMessage(this.messages, await unwrap(api.PATCH("/v1/conversation-messages/{id}", { params: { path: { id } }, body: { body } })));
		} catch (err) {
			this.error = errorText(err);
		}
	}

	async remove(id: string): Promise<void> {
		try {
			await unwrap(api.DELETE("/v1/conversation-messages/{id}", { params: { path: { id } } }));
			const gone = this.messages.find((m) => m.id === id);
			if (gone) this.messages = placeMessage(this.messages, { ...gone, body: "", attachments: [], deletedAt: new Date().toISOString() });
		} catch (err) {
			this.error = errorText(err);
		}
	}

	async pin(id: string, pinned: boolean): Promise<void> {
		try {
			this.messages = placeMessage(this.messages, await unwrap(api.PATCH("/v1/conversation-messages/{id}", { params: { path: { id } }, body: { pinned } })));
		} catch (err) {
			this.error = errorText(err);
		}
	}

	/** Makes a task of a message (see `taskFromMessage`); answers its number, or null when it could not. */
	async makeTask(message: ConversationMessageDto, where: string): Promise<{ id: string; number: number } | null> {
		try {
			const task = await unwrap(api.POST("/v1/workspaces/{ws}/tasks", { params: { path: { ws: this.messagesState.workspaceId } }, body: taskFromMessage(message, where) }));
			return { id: task.id, number: task.number };
		} catch (err) {
			this.error = errorText(err);
			return null;
		}
	}

	async react(id: string, emoji: string): Promise<void> {
		try {
			this.messages = placeMessage(this.messages, await unwrap(api.POST("/v1/conversation-messages/{id}/reactions", { params: { path: { id } }, body: { emoji } })));
		} catch (err) {
			this.error = errorText(err);
		}
	}
}

/** The Inbox list for one filter. */
export class InboxList {
	items = $state.raw<InboxItem[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	constructor(readonly workspaceId: string) {}
	async load(filter: InboxFilter): Promise<void> {
		try {
			this.items = (await unwrap(api.GET("/v1/workspaces/{ws}/inbox", { params: { path: { ws: this.workspaceId }, query: { filter } } }))).items;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}
}

/** Files sent in the conversations I can read (Files lists them under Messages). */
export class MessageFilesList {
	files = $state.raw<MessageFile[]>([]);
	loaded = $state(false);
	constructor(readonly workspaceId: () => string | undefined) {}
	async load(): Promise<void> {
		const ws = this.workspaceId();
		if (!ws) return;
		try {
			this.files = (await unwrap(api.GET("/v1/workspaces/{ws}/message-files", { params: { path: { ws } } }))).files;
		} catch {
			this.files = [];
		} finally {
			this.loaded = true;
		}
	}
}

/** A message file's name without the upload's id prefix. */
export const messageFileName = (path: string): string => path.split("/").pop()?.replace(/^[a-z0-9]{8}-/, "") ?? path;

/** A project as "Use in…" needs it. */
type UsableProject = Pick<Container, "id" | "title" | "status" | "closedAt" | "createdBy">;

/** The projects "Use in…" offers a reader: their own that are open (not closed, not still being made), newest first. */
export function useInProjects(containers: readonly UsableProject[], me: string): { id: string; title: string }[] {
	return containers
		.filter((c) => c.createdBy?.id === me && !c.closedAt && c.status !== "creating")
		.map((c) => ({ id: c.id, title: c.title }))
		.reverse();
}

/** Attaches a workspace file to a project as a copy; answers whether it was. */
export type AttachToProject = (projectId: string, origin: string, name: string) => Promise<boolean>;

const attachByApi: AttachToProject = async (projectId, origin, name) => {
	const res = await api.POST("/v1/containers/{id}/attachments/from-origin", { params: { path: { id: projectId } }, body: { origin, name, keptAs: "copy", addedBecause: "From a message" } });
	return !!res.data;
};

/**
 * "Use in…" on a message's picture or file: copies it into the project's `.yard/attachments/` (an attachment of the
 * project, which its agent is told about with each turn) and says so.
 */
export class MessageFileUse {
	/** The file being attached, while it is. */
	busy = $state<string | null>(null);

	constructor(
		readonly notify: (text: string, tone?: "default" | "error") => void,
		/** Called after a file was attached, so the project's Context lists it. */
		readonly attached: (projectId: string) => void = () => {},
		readonly attach: AttachToProject = attachByApi,
	) {}

	async use(path: string, project: { id: string; title: string }): Promise<boolean> {
		const name = messageFileName(path);
		this.busy = path;
		try {
			const ok = await this.attach(project.id, path, name).catch(() => false);
			if (ok) this.attached(project.id);
			this.notify(ok ? `Added ${name} to ${project.title}` : `${name} could not be added to ${project.title}`, ok ? "default" : "error");
			return ok;
		} finally {
			this.busy = null;
		}
	}
}
