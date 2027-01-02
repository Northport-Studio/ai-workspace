/**
 * An item's conversation (step W10): one stream of the agent chat's turns and the people's messages in the item's
 * conversation (kind `item`, or the project's when the item has a box), with the chat summaries people shared and a
 * handover line wherever the stream changes hands. The composer at its foot sends "To the agent" (a turn in my chat
 * of the item's box) or "To the team" (a message in the conversation). The route page hands in the systems.
 */
import { type ChatAttachment, messageUploadDir, type ChatSummaryDto, type ConversationDto, type ConversationMessageDto } from "@yard/shared/contract";
import { agentName as nameOfAgent } from "@yard/shared/ui/objects/agent-mark.ts";
import type { ChatMessageDto } from "#lib/chat/chat-model.ts";
import { turnImages } from "#lib/chat/turn-images.ts";
import type { ComposerMessage } from "#lib/composer/types.ts";
import { runCard, type RunCardView } from "#lib/runs/run-card.ts";
import { recall, remember } from "#lib/state/recall.ts";

export type Audience = "agent" | "team";

export interface StreamPerson {
	id: string;
	name: string;
	image?: string | null;
}

export type StreamEntry =
	| { kind: "turn"; id: string; at: string; role: "user" | "agent"; author: StreamPerson | null; text: string; attachments: string[]; chatId: string; steps: number; card: RunCardView | null; images?: string[]; /** The agent that wrote it, or that answered a person's turn (`claude`); null: not known yet. */ provider?: string | null }
	| { kind: "message"; id: string; at: string; author: StreamPerson; text: string; attachments: string[]; agent: string | null }
	| { kind: "handover"; id: string; at: string; text: string; /** What a chat made or was attached to, shown as its card. */ attached?: ChatAttachment & { verb: "made" | "attached" } }
	| { kind: "summary"; id: string; at: string; author: StreamPerson; text: string; mine: boolean; chatId: string };

export interface StreamInput {
	/** The agent chat's messages, each with the chat it is in. */
	turns: (Pick<ChatMessageDto, "id" | "role" | "author" | "text" | "attachments" | "createdAt"> & { chatId: string; activity?: { kind: string; detail?: string }[]; subagents?: unknown; error?: unknown; cancelled?: unknown; agent?: unknown; attached?: ChatAttachment & { verb: "made" | "attached" } })[];
	messages: Pick<ConversationMessageDto, "id" | "author" | "body" | "attachments" | "createdAt" | "deletedAt" | "agent" | "threadRootId">[];
	summaries?: ChatSummaryDto[];
	/** "Claude": how the agent is named in the lines. */
	agentName?: string;
}

const first = (name: string) => name.split(/\s+/)[0] || name;

/** Which agent wrote a turn (`claude`), as its message says. */
export function turnProvider(turn: Pick<StreamInput["turns"][number], "role" | "agent">): string | null {
	const agent = turn.agent as { provider?: unknown } | null | undefined;
	return turn.role === "agent" && typeof agent?.provider === "string" ? agent.provider : null;
}

/**
 * The stream, oldest first. A handover line goes where the talk turns from the team to the agent ("Mia asked the
 * agent"), back ("Back to the team"), or to another person's chat ("Sam's agent took over"); the chat's own system
 * lines (its handovers, stops) are kept as lines. Thread replies and deleted messages stay out.
 */
export function conversationStream(input: StreamInput): StreamEntry[] {
	const agent = input.agentName ?? "the agent";
	const rows: Exclude<StreamEntry, { kind: "summary" }>[] = [];
	// Each turn names its own agent: another one may have answered before, or be picked for the next message.
	const providerOf = (from: number): string | null => {
		const t = input.turns[from]!;
		const by = t.role === "agent" ? t : input.turns.slice(from + 1).find((n) => n.role === "agent" && n.chatId === t.chatId);
		return by ? turnProvider(by) : null;
	};
	for (const [i, t] of input.turns.entries()) {
		if (t.role === "system") {
			// A card goes under the answer of the turn that made it.
			const answer = t.attached && input.turns.slice(i + 1).find((n) => n.role === "agent" && n.chatId === t.chatId);
			if (t.text.trim()) rows.push({ kind: "handover", id: `sys:${t.id}`, at: answer ? answer.createdAt : t.createdAt, text: t.text.trim(), ...(t.attached ? { attached: t.attached } : {}) });
			continue;
		}
		rows.push({ kind: "turn", id: t.id, at: t.createdAt, role: t.role, author: t.author ?? null, text: t.text, attachments: t.attachments, chatId: t.chatId, steps: t.activity?.length ?? 0, card: t.role === "agent" ? runCard(t) : null, images: t.role === "agent" ? turnImages(t.text, t.activity) : [], provider: providerOf(i) });
	}
	for (const m of input.messages) {
		if (m.deletedAt || m.threadRootId) continue;
		rows.push({ kind: "message", id: m.id, at: m.createdAt, author: m.author, text: m.body, attachments: m.attachments, agent: m.agent?.label ?? null });
	}
	rows.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));

	const out: StreamEntry[] = [];
	let side: Audience | null = null;
	let chat: string | null = null;
	let owner: string | null = null;
	for (const row of rows) {
		if (row.kind === "turn") {
			if (side === "team" && row.role === "user") out.push({ kind: "handover", id: `to-agent:${row.id}`, at: row.at, text: `${row.author ? first(row.author.name) : "Someone"} asked ${row.provider ? nameOfAgent(row.provider) : agent}` });
			else if (chat && row.chatId !== chat && row.role === "user" && row.author) out.push({ kind: "handover", id: `chat:${row.id}`, at: row.at, text: owner === row.author.id ? "The work went on in its own folder" : `${first(row.author.name)}'s agent took over` });
			if (row.author) owner = row.author.id;
			side = "agent";
			chat = row.chatId;
		} else if (row.kind === "message") {
			if (side === "agent") out.push({ kind: "handover", id: `to-team:${row.id}`, at: row.at, text: "Back to the team" });
			side = "team";
		}
		out.push(row);
	}
	for (const s of input.summaries ?? []) {
		const entry: StreamEntry = { kind: "summary", id: `summary:${s.chatId}`, at: s.sharedAt, author: s.user, text: s.summary, mine: s.mine, chatId: s.chatId };
		const at = out.findIndex((e) => e.at > s.sharedAt);
		if (at < 0) out.push(entry);
		else out.splice(at, 0, entry);
	}
	return out;
}

/**
 * What the conversation shows as: ready only once the people's thread and, for an item with a box, its agent's chat
 * have both been read. Until then "nothing said" is not known, and what shows would be put together twice.
 */
export function shownStatus(thread: "idle" | "loading" | "ready" | "error", agent: { box: boolean; looked: boolean; chat: { loaded: boolean; failed: boolean } | null }): "idle" | "loading" | "ready" | "error" {
	if (thread !== "ready" || !agent.box) return thread;
	if (!agent.looked) return "loading";
	return agent.chat && !agent.chat.loaded && !agent.chat.failed ? "loading" : "ready";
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
	/** New messages in the conversation, live. Returns the unsubscribe. */
	follow?(conversation: ConversationDto, onmessage: (message: ConversationMessageDto) => void): () => void;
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
	#target: { itemId: string; containerId: string | null } | null = null;
	#off: (() => void) | null = null;

	constructor(
		private readonly deps: ItemConversationDeps,
		private readonly agent: () => ItemAgentChat | null = () => null,
		private readonly agentName: () => string = () => "the agent",
		/** An item nobody works on yet: what starts an agent on it with these words; null when none can be started. */
		private readonly begin: () => ((text: string) => Promise<boolean>) | null = () => null,
		/** The item has a box whose agent chat is not read yet: a message is not turned to the team meanwhile. */
		private readonly expected: () => boolean = () => false,
	) {}

	get hasAgent(): boolean {
		return !!this.agent()?.chatId;
	}

	/** A message to the agent starts the work: the item has no agent yet, and one can be started. */
	get starts(): boolean {
		return !this.agent() && !!this.begin();
	}

	/** Who a message goes to: what the toggle says, else the agent when the item has one or can get one. */
	get audience(): Audience {
		const agent = this.hasAgent || this.starts || this.expected();
		if (this.#picked === "agent" && !this.agent() && !agent) return "team";
		return this.#picked ?? (agent ? "agent" : "team");
	}

	setAudience(to: Audience): void {
		this.#picked = to;
	}

	get live(): ItemAgentChat["live"] {
		return this.agent()?.live ?? null;
	}

	/** Read many times per change by the page (its entries, its last tests): worked out once. */
	readonly stream: StreamEntry[] = $derived.by(() => conversationStream({ turns: this.agent()?.messages ?? [], messages: this.messages, summaries: this.summaries, agentName: this.agentName() }));

	/**
	 * Opens an item's conversation. The same item opened again (its box was made, Try again) is read behind what shows:
	 * the conversation goes back to loading only for another item, and then starts from what it showed last time.
	 */
	async load(target: { itemId: string; containerId: string | null }): Promise<void> {
		const key = `item-conversation:${target.itemId}`;
		if (this.#target?.itemId !== target.itemId) {
			this.#off?.();
			this.#off = null;
			const last = recall<Pick<ItemConversation, "conversation" | "messages" | "summaries">>(key);
			this.conversation = last?.conversation ?? null;
			this.messages = last?.messages ?? [];
			this.summaries = last?.summaries ?? [];
			this.status = last ? "ready" : "loading";
			this.#picked = null;
		} else if (this.status !== "ready") this.status = "loading";
		this.#target = target;
		this.error = null;
		try {
			const conv = await this.deps.open(target);
			if (this.#target !== target) return;
			const [messages, summaries] = await Promise.all([this.deps.messages(conv.id), target.containerId ? this.deps.summaries(target.containerId).catch(() => []) : Promise.resolve([])]);
			if (this.#target !== target) return;
			this.conversation = conv;
			this.messages = messages;
			this.summaries = summaries;
			this.status = "ready";
			remember(key, { conversation: conv, messages, summaries });
			this.#off?.();
			this.#off = this.deps.follow?.(conv, (m) => this.receive(m)) ?? null;
		} catch (err) {
			// A conversation that shows stays when reading it again fails: the next read tries once more.
			if (this.#target !== target || this.conversation) return;
			this.status = "error";
			this.error = errorOf(err);
		}
	}

	/** A message that came live: added once, replaced when edited. */
	receive(message: ConversationMessageDto): void {
		if (!this.conversation || message.conversationId !== this.conversation.id) return;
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
				const begin = chat ? null : this.begin();
				if (begin) return await begin([body, ...message.files.map((path) => `[[file:${path}]](${path.split("/").pop() || path})`)].filter(Boolean).join("\n\n"));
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
		this.#target = null;
	}
}
