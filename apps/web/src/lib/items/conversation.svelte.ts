/**
 * An item's conversation (step W10): one stream of the agent chat's turns and the people's messages in the item's
 * conversation (kind `item`, or the project's when the item has a box), with the chat summaries people shared and a
 * handover line wherever the stream changes hands. The composer at its foot sends "To the agent" (a turn in my chat
 * of the item's box) or "To the team" (a message in the conversation). The route page hands in the systems.
 */
import { messageUploadDir, type ChatSummaryDto, type ConversationDto, type ConversationMessageDto } from "@yard/shared/contract";
import type { ChatMessageDto } from "#lib/chat/chat-model.ts";
import { turnImages } from "#lib/chat/turn-images.ts";
import type { ComposerMessage } from "#lib/composer/types.ts";
import { runCard, type RunCardView } from "#lib/runs/run-card.ts";

export type Audience = "agent" | "team";

export interface StreamPerson {
	id: string;
	name: string;
	image?: string | null;
}

export type StreamEntry =
	| { kind: "turn"; id: string; at: string; role: "user" | "agent"; author: StreamPerson | null; text: string; attachments: string[]; chatId: string; steps: number; card: RunCardView | null; images?: string[] }
	| { kind: "message"; id: string; at: string; author: StreamPerson; text: string; attachments: string[]; agent: string | null }
	| { kind: "handover"; id: string; at: string; text: string }
	| { kind: "summary"; id: string; at: string; author: StreamPerson; text: string; mine: boolean; chatId: string };

export interface StreamInput {
	/** The agent chat's messages, each with the chat it is in. */
	turns: (Pick<ChatMessageDto, "id" | "seq" | "role" | "author" | "text" | "attachments" | "createdAt"> & { chatId: string; activity?: { kind: string; detail?: string }[]; subagents?: unknown; error?: unknown; cancelled?: unknown; agent?: unknown })[];
	messages: Pick<ConversationMessageDto, "id" | "seq" | "author" | "body" | "attachments" | "createdAt" | "deletedAt" | "agent" | "threadRootId">[];
	summaries?: ChatSummaryDto[];
	/** "Claude": how the agent is named in the lines. */
	agentName?: string;
}

const first = (name: string) => name.split(/\s+/)[0] || name;

/** A row with its place in the stream: when, whose (a chat's id; "" for the people's messages), and its number there. */
interface Placed {
	row: Exclude<StreamEntry, { kind: "summary" }>;
	when: string;
	source: string;
	seq: number;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byPlace = (a: Placed, b: Placed) => compare(a.when, b.when) || compare(a.source, b.source) || a.seq - b.seq || compare(a.row.id, b.row.id);

/**
 * The stream, oldest first, the same for the same input. A chat's turns keep their order in the chat (`seq`): one
 * whose clock says earlier than the turn before it goes right after that turn. The people's messages go between by
 * time. A handover line goes where the talk turns from the team to the agent ("Mia asked the
 * agent"), back ("Back to the team"), or to another person's chat ("Sam's agent took over"); the chat's own system
 * lines (its handovers, stops) are kept as lines. Thread replies and deleted messages stay out.
 */
export function conversationStream(input: StreamInput): StreamEntry[] {
	const agent = input.agentName ?? "the agent";
	const placed: Placed[] = [];
	const reached = new Map<string, string>();
	for (const t of [...input.turns].sort((a, b) => a.seq - b.seq)) {
		const before = reached.get(t.chatId) ?? "";
		const when = t.createdAt > before ? t.createdAt : before;
		reached.set(t.chatId, when);
		const add = (row: Placed["row"]) => placed.push({ row, when, source: t.chatId, seq: t.seq });
		if (t.role === "system") {
			if (t.text.trim()) add({ kind: "handover", id: `sys:${t.id}`, at: t.createdAt, text: t.text.trim() });
			continue;
		}
		add({ kind: "turn", id: t.id, at: t.createdAt, role: t.role, author: t.author ?? null, text: t.text, attachments: t.attachments, chatId: t.chatId, steps: t.activity?.length ?? 0, card: t.role === "agent" ? runCard(t) : null, images: t.role === "agent" ? turnImages(t.text, t.activity) : [] });
	}
	for (const m of input.messages) {
		if (m.deletedAt || m.threadRootId) continue;
		placed.push({ row: { kind: "message", id: m.id, at: m.createdAt, author: m.author, text: m.body, attachments: m.attachments, agent: m.agent?.label ?? null }, when: m.createdAt, source: "", seq: m.seq });
	}
	const rows = placed.sort(byPlace).map((p) => p.row);

	const out: StreamEntry[] = [];
	let side: Audience | null = null;
	let chat: string | null = null;
	for (const row of rows) {
		if (row.kind === "turn") {
			if (side === "team" && row.role === "user") out.push({ kind: "handover", id: `to-agent:${row.id}`, at: row.at, text: `${row.author ? first(row.author.name) : "Someone"} asked ${agent}` });
			else if (chat && row.chatId !== chat && row.role === "user" && row.author) out.push({ kind: "handover", id: `chat:${row.id}`, at: row.at, text: `${first(row.author.name)}'s agent took over` });
			side = "agent";
			chat = row.chatId;
		} else if (row.kind === "message") {
			if (side === "agent") out.push({ kind: "handover", id: `to-team:${row.id}`, at: row.at, text: "Back to the team" });
			side = "team";
		}
		out.push(row);
	}
	for (const s of [...(input.summaries ?? [])].sort((a, b) => compare(a.sharedAt, b.sharedAt) || compare(a.chatId, b.chatId))) {
		const entry: StreamEntry = { kind: "summary", id: `summary:${s.chatId}`, at: s.sharedAt, author: s.user, text: s.summary, mine: s.mine, chatId: s.chatId };
		const at = out.findIndex((e) => e.at > s.sharedAt);
		if (at < 0) out.push(entry);
		else out.splice(at, 0, entry);
	}
	return out;
}

/** A message's text with its linked objects as references (`[[item:NORTH-1]](Title)`, `[title](https://…)`). */
export function messageBody(message: ComposerMessage): string {
	const refs = message.links.map((l) => (l.type === "link" ? `[${l.title}](${l.href ?? l.ref})` : `[[${l.ref.includes(":") ? l.ref : `${l.type}:${l.ref}`}]](${l.title})`));
	const text = message.text.trim();
	return [text, refs.join("\n")].filter(Boolean).join("\n\n");
}

/** The agent chat of the item's box, as far as the conversation needs it. Null: the item has no box (or chat) yet. */
export interface ItemAgentChat {
	chatId: string | null;
	messages: StreamInput["turns"];
	/**
	 * A turn is running: what it has said so far, the step it is on ("Reading src/app.ts", "Running bun test"), and
	 * its run card from the activity streamed so far (null until it used a tool).
	 */
	live: { text: string; step: string | null; card?: RunCardView | null } | null;
	send(text: string, attachments: string[]): Promise<boolean>;
}

export interface ItemConversationDeps {
	/** The conversation of the item's people: the project's when it has a box, else the item's own (made once). */
	open(target: { itemId: string; containerId: string | null }): Promise<ConversationDto>;
	messages(conversationId: string): Promise<ConversationMessageDto[]>;
	post(conversationId: string, body: { body: string; attachments: string[] }): Promise<ConversationMessageDto>;
	summaries(containerId: string): Promise<ChatSummaryDto[]>;
	/**
	 * New messages in the conversation, live. `onready` each time the connection is there, after a break too: what was
	 * written before it may have been missed. Returns the unsubscribe.
	 */
	follow?(conversation: ConversationDto, onmessage: (message: ConversationMessageDto) => void, onready: () => void): () => void;
}

export interface ConversationTarget {
	itemId: string;
	containerId: string | null;
}

const errorOf = (err: unknown) => (err instanceof Error ? err.message : typeof err === "string" ? err : "Something went wrong.");

export class ItemConversation {
	conversation = $state.raw<ConversationDto | null>(null);
	messages = $state.raw<ConversationMessageDto[]>([]);
	summaries = $state.raw<ChatSummaryDto[]>([]);
	status = $state<"idle" | "loading" | "ready" | "error">("idle");
	error = $state<string | null>(null);
	/** Picked with the toggle; until then it follows whether there is an agent. */
	#picked = $state<Audience | null>(null);
	#target: ConversationTarget | null = null;
	/** The conversation followed live, and its unsubscribe. */
	#followed: string | null = null;
	#off: (() => void) | null = null;
	/** The read that is out, with the messages that came meanwhile. A later read or another item takes its place. */
	#reading: { came: Map<string, ConversationMessageDto> } | null = null;
	/** What is on screen may lack something: a read over it failed, or the live connection came back during one. */
	#behind = false;

	constructor(
		private readonly deps: ItemConversationDeps,
		private readonly agent: () => ItemAgentChat | null = () => null,
		private readonly agentName: () => string = () => "the agent",
	) {}

	get hasAgent(): boolean {
		return !!this.agent()?.chatId;
	}

	/** Who a message goes to: what the toggle says, else the agent when the item has one. */
	get audience(): Audience {
		if (this.#picked === "agent" && !this.agent()) return "team";
		return this.#picked ?? (this.hasAgent ? "agent" : "team");
	}

	setAudience(to: Audience): void {
		this.#picked = to;
	}

	get live(): ItemAgentChat["live"] {
		return this.agent()?.live ?? null;
	}

	get stream(): StreamEntry[] {
		return conversationStream({ turns: this.agent()?.messages ?? [], messages: this.messages, summaries: this.summaries, agentName: this.agentName() });
	}

	/**
	 * Opens an item's conversation. Another item starts empty and is drawn once, when its messages and the agent's chat
	 * (`agent`: settled when that is read, or could not be) are both in. The same item again (Start work gave it a box)
	 * keeps what is on screen and adds to it.
	 */
	async load(target: ConversationTarget, agent: Promise<unknown> = Promise.resolve()): Promise<void> {
		if (target.itemId !== this.#target?.itemId) this.clear();
		this.#target = target;
		if (this.status !== "ready") {
			this.status = "loading";
			this.error = null;
		}
		await this.#read(target, agent);
	}

	async #read(target: ConversationTarget, agent: Promise<unknown>): Promise<void> {
		const read = { came: new Map<string, ConversationMessageDto>() };
		this.#reading = read;
		this.#behind = false;
		try {
			const conv = await this.deps.open(target);
			if (this.#reading !== read) return;
			this.conversation = conv;
			// Followed before it is read, so nothing written in between is missed.
			this.#follow(conv);
			const [messages, summaries] = await Promise.all([
				this.deps.messages(conv.id),
				target.containerId ? this.deps.summaries(target.containerId).catch(() => null) : [],
				this.status === "ready" ? null : agent,
			]);
			if (this.#reading !== read) return;
			this.#reading = null;
			const listed = new Set(messages.map((m) => m.id));
			this.messages = [...messages.map((m) => read.came.get(m.id) ?? m), ...this.messages.filter((m) => !listed.has(m.id))];
			if (summaries) this.summaries = summaries;
			this.status = "ready";
			if (this.#behind) void this.#read(target, agent);
		} catch (err) {
			if (this.#reading !== read) return;
			this.#reading = null;
			this.#behind = true;
			if (this.status === "ready") return;
			this.status = "error";
			this.error = errorOf(err);
		}
	}

	#follow(conv: ConversationDto): void {
		if (this.#followed === conv.id) return;
		this.#off?.();
		this.#followed = conv.id;
		// A connection that is there already says so at once; the read comes after that anyway.
		let starting = true;
		this.#off =
			this.deps.follow?.(
				conv,
				(m) => this.receive(m),
				() => {
					if (starting || this.#followed !== conv.id) return;
					this.#behind = true;
					if (!this.#reading) void this.catchUp();
				},
			) ?? null;
		starting = false;
	}

	/** The item was read again: the summaries people shared since (no event carries them), and a failed read once more. */
	async catchUp(): Promise<void> {
		const target = this.#target;
		if (!target || this.#reading) return;
		if (this.#behind) return this.#read(target, Promise.resolve());
		if (this.status !== "ready" || !target.containerId) return;
		const summaries = await this.deps.summaries(target.containerId).catch(() => null);
		if (summaries && this.#target === target) this.summaries = summaries;
	}

	/** No item is open, or another one: nothing of this one stays. */
	clear(): void {
		this.#off?.();
		this.#off = null;
		this.#followed = null;
		this.#target = null;
		this.#reading = null;
		this.#behind = false;
		this.conversation = null;
		this.messages = [];
		this.summaries = [];
		this.status = "idle";
		this.error = null;
	}

	/** A message that came live: added once, replaced when edited. */
	receive(message: ConversationMessageDto): void {
		if (!this.conversation || message.conversationId !== this.conversation.id) return;
		this.#reading?.came.set(message.id, message);
		const at = this.messages.findIndex((m) => m.id === message.id);
		this.messages = at < 0 ? [...this.messages, message] : this.messages.map((m, i) => (i === at ? message : m));
	}

	/** Sends the composer's message to whom the toggle says. False (and `error`) when it did not go. */
	async send(message: ComposerMessage): Promise<boolean> {
		const body = messageBody(message);
		this.error = null;
		try {
			if (this.audience === "agent") {
				const chat = this.agent();
				if (!chat) throw new Error("This item has no agent yet: Start work first, or write to the team.");
				const ok = await chat.send(body, message.files);
				if (!ok) throw new Error("The agent did not take the message.");
				return true;
			}
			const conv = this.conversation;
			if (!conv) throw new Error("The conversation is not open yet.");
			// Files of the conversation go as its attachments; a workspace file picked from Files goes as a reference.
			const dir = messageUploadDir(conv.id);
			const own = message.files.filter((path) => path.startsWith(dir));
			const refs = message.files.filter((path) => !path.startsWith(dir)).map((path) => `[[file:${path}]](${path.split("/").pop() || path})`);
			this.receive(await this.deps.post(conv.id, { body: [body, ...refs].filter(Boolean).join("\n"), attachments: own }));
			return true;
		} catch (err) {
			this.error = errorOf(err);
			return false;
		}
	}

	/** A line in the people's thread, whoever the toggle says messages go to (a follow-up made, W13). */
	async note(text: string): Promise<boolean> {
		const conv = this.conversation;
		if (!conv) return false;
		this.receive(await this.deps.post(conv.id, { body: text, attachments: [] }));
		return true;
	}

	dispose(): void {
		this.#off?.();
		this.#off = null;
		this.#followed = null;
		this.#target = null;
		this.#reading = null;
	}
}
