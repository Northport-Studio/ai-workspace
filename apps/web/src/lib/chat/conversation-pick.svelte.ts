/**
 * Choosing which messages of a conversation go in, after it was dropped on a chat composer (or its chip clicked):
 * the latest page of its messages read once, the range being chosen, and its size. Add keeps it on the chip, Cancel
 * takes a just-dropped conversation back out (a reopened one stays as it was). `ConversationRange` draws it.
 */
import { DEFAULT_RANGE, rangeSize, rangeWords, type ConversationRange } from "@yard/shared/entity";
import type { RangeOption } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { conversationDock } from "#lib/messages/dock.svelte.ts";
import type { ChatController, ChatDroppedDoc } from "./chat.svelte.ts";

/** A message's text as one line: references by their labels. */
export const plainLine = (body: string): string =>
	body
		.replace(/\[\[[^\]]+\]\]\(([^)]*)\)/g, "$1")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 140);

/** What a dropped conversation's chip says: its name and how much of it goes in. */
export const conversationChipLabel = (d: Pick<ChatDroppedDoc, "label" | "range" | "size">): string => `${d.label} · ${rangeWords(d.range ?? DEFAULT_RANGE, d.range?.kind === "recent" || d.range?.kind === "selected" ? undefined : d.size)}`;

interface Choosing {
	chat: ChatController;
	id: string;
	name: string;
	range: ConversationRange;
	/** Reopened from its chip: Cancel leaves it as it was. */
	editing: boolean;
}

/** The messages read per conversation, once per page load of the picker. */
const pages = new Map<string, Promise<RangeOption[]>>();

async function optionsOf(id: string): Promise<RangeOption[]> {
	const page = await unwrap(api.GET("/v1/conversations/{id}/messages", { params: { path: { id }, query: { limit: 200 } } }));
	return page.messages.flatMap((m) => (m.threadRootId || m.deletedAt ? [] : [{ id: m.id, seq: m.seq, threadRootId: null, createdAt: m.createdAt, author: m.author.name, text: plainLine(m.body) || (m.attachments.length ? `${m.attachments.length} file${m.attachments.length === 1 ? "" : "s"}` : ""), replies: m.replies }]));
}

export class ConversationPick {
	choosing = $state<Choosing | null>(null);
	messages = $state.raw<RangeOption[]>([]);
	loading = $state(false);

	/** Opens the picker over a conversation that is on the chat's chips. */
	open(chat: ChatController, id: string, editing: boolean): void {
		const dropped = chat.dropped.find((d) => d.id === id && d.kind === "conversation");
		if (!dropped) return;
		this.choosing = { chat, id, name: dropped.label, range: dropped.range ?? DEFAULT_RANGE, editing };
		this.loading = true;
		let page = pages.get(id);
		if (!page) {
			page = optionsOf(id).catch(() => []);
			pages.set(id, page);
		}
		void page.then((messages) => {
			if (this.choosing?.id !== id) return;
			this.messages = messages;
			this.loading = false;
			// Read again next time it is opened: new messages may have come.
			pages.delete(id);
		});
	}

	get size(): number {
		return this.choosing ? rangeSize(this.messages, this.choosing.range).messages : 0;
	}

	change(range: ConversationRange): void {
		if (this.choosing) this.choosing = { ...this.choosing, range };
	}

	add(): void {
		const c = this.choosing;
		if (!c) return;
		c.chat.setDroppedRange(c.id, c.range, this.size);
		this.choosing = null;
	}

	cancel(): void {
		const c = this.choosing;
		if (!c) return;
		if (!c.editing) c.chat.removeContext(c.id);
		this.choosing = null;
	}

	/** What the range holds, as the docked chat's bar says it: "From 10:05 · 4 messages". */
	get sizeWords(): string {
		const c = this.choosing;
		if (!c) return "";
		const start = c.range.kind === "from" ? this.messages.find((m) => m.seq === (c.range as { seq: number }).seq)?.createdAt : undefined;
		const words = rangeWords(c.range, this.size, start);
		const text = words.includes("message") ? words : `${words} · ${this.size} message${this.size === 1 ? "" : "s"}`;
		return text.charAt(0).toUpperCase() + text.slice(1);
	}

	/**
	 * "Choose in the chat": the conversation docks beside the page with a tick on each message (or "Start here"), and
	 * Done there adds the range to the chip; Cancel there leaves the picker as it was.
	 */
	chooseInChat(): void {
		const c = this.choosing;
		if (!c) return;
		if (c.range.kind !== "from" && c.range.kind !== "selected") this.change(c.range.kind === "thread" ? { kind: "from", seq: c.range.seq } : { kind: "selected", seqs: [] });
		conversationDock.choose({
			conversationId: c.id,
			forLabel: "this chat",
			range: () => this.choosing?.range ?? DEFAULT_RANGE,
			size: () => this.sizeWords,
			onchange: (range) => this.change(range),
			ondone: () => this.add(),
			oncancel: () => {},
		});
	}

	/** What `Composer` draws above the box, or null. */
	get props() {
		const c = this.choosing;
		// Its chip taken off while choosing: nothing left to choose for.
		if (!c || !c.chat.dropped.some((d) => d.id === c.id)) return null;
		return {
			name: c.name,
			range: c.range,
			messages: this.messages,
			size: this.size,
			loading: this.loading,
			editing: c.editing,
			onchange: (range: ConversationRange) => this.change(range),
			onadd: () => this.add(),
			oncancel: () => this.cancel(),
			onchooseinchat: () => this.chooseInChat(),
		};
	}
}
