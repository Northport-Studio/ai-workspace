/**
 * A conversation docked in the side panel, beside whatever page is open (a doc, a cycle, a task, a project): one per
 * workspace, kept across reloads. It can go back into a tab ("Open as a tab"), take a doc passage to quote in the next
 * message, and be the place where a chat's range is chosen: ticking messages or setting where it starts, in the
 * conversation itself (`DockChoosing`).
 */
import type { ConversationRange } from "@yard/shared/entity";
import { ConversationView, conversationLabel, type MessagesState } from "./messages.svelte.ts";

/** A passage of a doc to quote in the docked chat's next message. */
export interface DockQuote {
	text: string;
	docId: string;
	docTitle: string;
}

/** A chat composer's range being chosen in the docked conversation: ticks (`selected`) or a start marker (`from`). */
export interface DockChoosing {
	conversationId: string;
	/** What the messages are chosen for: "Export history page". */
	forLabel: string;
	range: () => ConversationRange;
	/** "From 10:05 · 4 messages" */
	size: () => string;
	onchange: (range: ConversationRange) => void;
	ondone: () => void;
	oncancel: () => void;
}

/** The Markdown a quoted passage writes before the message: the passage as a quote, then the doc it is from. */
export function quoteMarkdown(quote: DockQuote): string {
	const lines = quote.text
		.replace(/\r/g, "")
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean)
		.map((line) => `> ${line}`)
		.join("\n");
	const title = quote.docTitle.replace(/[[\]()]/g, "").trim() || "Doc";
	return `${lines}\n\n[[doc:${quote.docId}]](${title})`;
}

/** What a quote chip says: the passage's first words. */
export const quoteLabel = (quote: DockQuote): string => {
	const text = quote.text.replace(/\s+/g, " ").trim();
	return text.length > 48 ? `${text.slice(0, 47)}…` : text;
};

/** Where the start marker of a `from` range goes and which messages a range ticks, by `seq`. */
export function rangeMarks(range: ConversationRange, seq: number): { start: boolean; included: boolean; ticked: boolean } {
	switch (range.kind) {
		case "from":
			return { start: seq === range.seq, included: seq >= range.seq, ticked: seq >= range.seq };
		case "selected":
			return { start: false, included: range.seqs.includes(seq), ticked: range.seqs.includes(seq) };
		default:
			return { start: false, included: false, ticked: false };
	}
}

/** A tick on one message: it joins or leaves a `selected` range; on a `from` range it moves the start there. */
export function toggled(range: ConversationRange, seq: number): ConversationRange {
	if (range.kind === "from") return { kind: "from", seq };
	if (range.kind === "selected") return { kind: "selected", seqs: range.seqs.includes(seq) ? range.seqs.filter((s) => s !== seq) : [...range.seqs, seq].sort((a, b) => a - b) };
	return { kind: "selected", seqs: [seq] };
}

const storeKey = (workspaceId: string) => `yard.dock.${workspaceId}`;

function readStored(workspaceId: string): string | null {
	try {
		return localStorage.getItem(storeKey(workspaceId));
	} catch {
		return null;
	}
}

function writeStored(workspaceId: string, id: string | null): void {
	try {
		if (id) localStorage.setItem(storeKey(workspaceId), id);
		else localStorage.removeItem(storeKey(workspaceId));
	} catch {
		// Not kept: it is docked until the page reloads.
	}
}

export class ConversationDock {
	id = $state<string | null>(null);
	view = $state.raw<ConversationView | null>(null);
	quote = $state.raw<DockQuote | null>(null);
	choosing = $state.raw<DockChoosing | null>(null);
	/** A message to bring into view (a doc's discussed passage clicked). */
	focus = $state<string | null>(null);
	/** A conversation's tab to close, now that it is docked (the layout closes it and shows the tab before). */
	leaving = $state<string | null>(null);
	#messages = $state.raw<MessagesState | null>(null);
	#stop: (() => void) | null = null;

	/** The workspace's messages: the conversation docked there last time comes back. */
	bind(messages: MessagesState): void {
		if (this.#messages === messages) return;
		this.#messages = messages;
		this.#open(readStored(messages.workspaceId));
	}

	get docked(): boolean {
		return !!this.id;
	}

	/** A conversation's name as the sidebar shows it ("#frontend"), once the list is in. */
	labelOf(id: string): string {
		const found = this.#messages?.byId(id);
		return found ? conversationLabel(found) : "a conversation";
	}

	/** Docks a conversation (another one docked goes back to the sidebar); `at` brings one of its messages into view. */
	dock(id: string, at: string | null = null): void {
		this.focus = at;
		if (this.id === id) return;
		this.choosing = null;
		this.#open(id);
	}

	/** "Dock beside" in a conversation's tab: docked, and its tab closes so the page before it shows with it. */
	dockBeside(id: string): void {
		this.dock(id);
		this.leaving = id;
	}

	close(): void {
		this.choosing?.oncancel();
		this.choosing = null;
		this.quote = null;
		this.#open(null);
	}

	/** A doc passage to quote: the conversation docked (it is offered only then) gets it as a chip on its composer. */
	quotePassage(quote: DockQuote): void {
		if (this.id) this.quote = quote;
	}

	/** Sends the draft, the quoted passage first. */
	async send(): Promise<boolean> {
		const view = this.view;
		if (!view) return false;
		const quote = this.quote;
		if (!quote) return view.send();
		const typed = view.draft;
		view.draft = `${quoteMarkdown(quote)}\n\n${typed}`.trim();
		const sent = await view.send();
		if (sent) this.quote = null;
		else view.draft = typed;
		return sent;
	}

	/** Chooses a chat's range here: the conversation is docked, ticks and a start marker show on its messages. */
	choose(choosing: DockChoosing): void {
		this.dock(choosing.conversationId);
		this.choosing = choosing;
	}

	/** A message's tick or "Start here" while choosing. */
	pick(seq: number): void {
		const choosing = this.choosing;
		if (choosing) choosing.onchange(toggled(choosing.range(), seq));
	}

	done(): void {
		const choosing = this.choosing;
		this.choosing = null;
		choosing?.ondone();
	}

	cancel(): void {
		const choosing = this.choosing;
		this.choosing = null;
		choosing?.oncancel();
	}

	#open(id: string | null): void {
		this.#stop?.();
		this.#stop = null;
		const messages = this.#messages;
		this.id = id;
		if (messages) writeStored(messages.workspaceId, id);
		if (!id || !messages) {
			this.view = null;
			return;
		}
		const view = new ConversationView(messages, id);
		this.view = view;
		this.#stop = view.start();
	}
}

/** The docked conversation, for the layout that draws it, the pages that dock one, and the doc that quotes into it. */
export const conversationDock = new ConversationDock();
