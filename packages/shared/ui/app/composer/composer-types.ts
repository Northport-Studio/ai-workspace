/** What `Composer.svelte` takes and the shapes it names: its props, a draft's attachments, queued messages, the room. */
import type { ComponentProps, Snippet } from "svelte";
import type { ChatRoomKind } from "../ChatHead.svelte";
import type { UsageLine, UsageTotalsLine } from "../../resource/UsagePopover.svelte";
import type { ComposerCommand, ComposerRef } from "../composer-assist.ts";
import type { AttachmentItem } from "./attachment-kind.ts";
import type CommentField from "./CommentField.svelte";
import type { ComposerAttachFind, ComposerAttachItem, ComposerAttachSource } from "./ComposerAttachMenu.svelte";
import type { ComposerChip } from "./ComposerChips.svelte";
import type ConversationRange from "./ConversationRange.svelte";
import type { PasteTextRule } from "./pasted-text.svelte.ts";
import type { ComposerPrefs, WorkMode, WorkRef } from "./work.ts";

/** One attachment of the draft: a picture tile when it has a `thumb`, else a chip with its kind and size. */
export type ComposerAttachment = AttachmentItem;

export interface QueuedMessage {
	id: string;
	text: string;
	/** Whether this person may take it back. Defaults to true. */
	removable?: boolean;
	/** Whether it can be pushed into the running turn now (steered). Defaults to true when `onsteerqueued` is set. */
	steerable?: boolean;
	/** On its way into the running turn. */
	steering?: boolean;
	/** Whether this person may change its words. Defaults to `removable` when `oneditqueued` is set. */
	editable?: boolean;
	/** Its words are in the box being edited. */
	editing?: boolean;
}

/** What the composer says of the room a chat writes to: its chip, its placeholder, the line on what the chat reads. */
export interface PlaceRoom {
	kind: ChatRoomKind;
	/** The tag's word: "Project", "Doc". */
	tag: string;
	id: string | null;
	name: string;
	placeholder: string;
	/** "Reads **this project**" and what follows (": 2 repositories."). */
	reads: { what: string; after: string };
}

/** The attach menu's search: the workspace's things, the place's first. */
export interface PlaceAttachables {
	items: ComposerAttachItem[];
	refOf: (id: string) => WorkRef | null;
}

/** The rings and the numbers behind them. What has no number is not drawn. */
export interface ComposerUsage {
	/** How full this chat's context is. */
	context: UsageLine | null;
	/** The fullest of the person's plan windows. */
	plan: { value: number | null; name: string; level: "ok" | "high" | "rejected" } | null;
	subscriptions: UsageLine[];
	totals: UsageTotalsLine[];
	account?: string | null;
	observed?: string | null;
	oncompact?: () => void;
	onclear?: () => void;
}

export type CommentProps = ComponentProps<typeof CommentField>;

export interface ComposerProps extends Partial<Pick<CommentProps, "label" | "ariaLabel" | "layout" | "leading" | "maxRows" | "enterSends" | "canSend" | "oncancel" | "onfiles" | "suggestPlacement" | "data" | "actions">> {
	/** `chat` replies in a chat; `start` starts something (Home, a board, the new-project dialog); `question` goes with an answer; `comment` is a comment. */
	variant?: "chat" | "start" | "question" | "comment";
	value: string;
	placeholder?: string;
	/** People `@` offers (`comment`, `question`). */
	people?: CommentProps["mentions"];
	/** The room a chat writes to: its chip, its words, what dropping does (`chat`). */
	room?: PlaceRoom;
	/** The page shows the room's context itself (a project's context row over its chat): no room chip, no "Reads" line. */
	roomShown?: boolean;
	/** The attach menu's search: the workspace's things, the place's first. */
	attach?: PlaceAttachables | null;
	/** "A screenshot": left out where the screen cannot be captured. */
	onscreenshot?: () => void;
	/** "A repository": hung from the attach button. Left out, there is no such row. */
	onrepository?: (anchor: HTMLElement) => void;
	/** Rows only this room has, after the repository: a project's "Blocks into this project". */
	sources?: ComposerAttachSource[];
	/** Something was dropped on the box or picked from the attach menu. */
	onrefs?: (refs: WorkRef[]) => void;
	/** Drops are taken (the chat can be written in). */
	droppable?: boolean;
	/** Blocks dropped from a canvas on the `start` variant. */
	ondropblocks?: (refs: WorkRef[]) => void;
	/**
	 * The agent is running: Send becomes Stop, with Queue beside it while there is something to send. Queue and Enter
	 * call `onsend` (the parent queues it); Steer and ⌘/Ctrl+Enter call `onsteer`, when it is set.
	 */
	working?: boolean;
	disabled?: boolean;
	/** The model the picker names, e.g. `Opus`. Left out, there is no model button (the caller picks the agent elsewhere). */
	modelLabel?: string;
	/** The agent: its logo on the model button. */
	modelProvider?: string | null;
	/** More agents working on it besides `modelProvider` (the start composer's "Claude Code and Codex"): their marks too. */
	moreProviders?: string[];
	/** The agent menu hanging from the agent button is open. */
	modelOpen?: boolean;
	/** The start composer's repository and branch, a picker in its bar: "atlas" and "main". */
	repository?: { label: string; detail?: string; open?: boolean; onpick: (anchor: HTMLElement) => void } | null;
	/** "Runs on", beside who works: the machine a project made from here runs its commands on ("The workspace's machine"). */
	machine?: { label: string; open?: boolean; onpick: (anchor: HTMLElement) => void } | null;
	/** The start composer's line under the box: what starting does ("Project: works on a new branch of atlas…"). */
	hint?: string | null;
	attachments?: ComposerAttachment[] | NonNullable<CommentProps["attachments"]>;
	/** Messages waiting for the agent to finish its current turn. */
	queued?: QueuedMessage[];
	oninput: (value: string) => void;
	onsend: () => void;
	onstop?: () => void;
	onattach?: (files: File[]) => void;
	/**
	 * Long pasted text becomes a `.txt` file given to `onattach` (or `onfiles`): at `threshold` characters, or when
	 * the text would pass `limit`. Left out, or with nothing to attach to, text pastes as text.
	 */
	pasteText?: PasteTextRule | null;
	/** More places to attach from, after this device and a workspace file: a board, a repository, a screenshot. */
	attachFrom?: ComposerAttachSource[];
	/** The attach menu's search over the workspace (the chat variant): the place's things and the rest, attached as links. */
	attachFind?: ComposerAttachFind | null;
	onremoveattachment?: (id: string) => void;
	/** "Retry" on an attachment whose upload stopped. */
	onretryattachment?: (id: string) => void;
	/** Receives the pill element so the parent can anchor the model picker to it. */
	onpickmodel?: (anchor: HTMLElement) => void;
	onremovequeued?: (id: string) => void;
	/** Takes back every removable queued message; offered when there are two or more. */
	onclearqueued?: () => void;
	/** Pushes a queued message into the running turn: the agent reads it at its next step. */
	onsteerqueued?: (id: string) => void;
	/** "Edit" on a queued message: its words go into the box, and Send saves them in its place (`editing`). */
	oneditqueued?: (id: string) => void;
	/** A queued message is being edited in the box: Send saves it, and a line above the box offers Cancel. */
	editing?: boolean;
	oncanceledit?: () => void;
	/** Sends the draft straight into the running turn instead of queueing it. Left out, only Queue is offered. */
	onsteer?: () => void;
	/** Offered when the text starts with `/`. */
	commands?: ComposerCommand[];
	/** Paths offered after `@`. */
	files?: string[];
	/** An `@file` was picked from the list. */
	onmention?: (path: string) => void;
	/** Things `@` adds to the context as chips (docs, blocks, repositories), offered before the files. */
	mentions?: ComposerRef[];
	onmentionref?: (id: string) => void;
	/** The context: a chip per thing the message reads. */
	chips?: ComposerChip[];
	onremovechip?: (id: string) => void;
	/** A chip that has a choice (a conversation's range) was clicked: reopen it. */
	onopenchip?: (id: string) => void;
	/** A conversation dropped on the box: which of its messages go in, chosen above the box. */
	range?: ComponentProps<typeof ConversationRange> | null;
	/** "+" after the chips. */
	onaddchip?: (anchor: HTMLElement) => void;
	/** "+"'s words while there are no chips (the work variant): "Drag in docs, files, …". */
	addChipLabel?: string;
	/** Said after the chips: "and 2 pinned". */
	chipsNote?: string;
	/** Chips offered, not added ("Suggested: atlas"): one clicked is added (`onsuggestchip`). */
	suggestedChips?: { id: string; label: string }[];
	onsuggestchip?: (id: string) => void;
	/** How much of the model's context the chips take (`POST …/context/preview`): a slim bar under them. */
	budget?: { used: number; limit: number; partial?: boolean } | null;
	onbranch?: (chipId: string, anchor: HTMLElement) => void;
	/** Takes what is dragged over it besides files (a sidebar row, a block): shows "Drop to add as context". */
	accepts?: (types: readonly string[]) => boolean;
	ondropdata?: (data: DataTransfer) => void;
	/** Context is dragged over it some other way than a browser drag (blocks from the canvas): shows "Drop to add as context". */
	dropHint?: boolean;
	/** What the box says while context is dragged over it: "Attach to this message. It stays where it is." */
	dropLabel?: string;
	/** The mic button; left out, there is none. */
	dictation?: { listening: boolean; supported: boolean; busy?: boolean; ontoggle: () => void };
	/** Said above the box while the agent's turn waits for the runner's load: `Runner busy`. */
	busy?: string | null;
	/** The sentence beside `busy`: why a message waits now. */
	busyText?: string;
	/** The tallest the text box grows (px) before it scrolls; ten lines when left out. The toolbar below it always shows. */
	maxHeight?: number;
	/** The word on the send button (the chat variant without an icon): `Create`. */
	sendLabel?: string;
	/** Rows the empty box starts with. */
	rows?: number;
	/** Focus the text box when it appears (the first field of a dialog). */
	autofocus?: boolean;
	/** What the chat used and the person's plan limits, as two rings before the model; what has no data is not drawn. */
	usage?: ComposerUsage | null;
	/** Offline: what is written is kept as a draft and sent when the connection is back. */
	offline?: boolean;
	/** Back online with a kept draft: it is being sent. */
	resending?: boolean;
	/** Under the box while an answer is on its way: "Answering in the chat · Pain points". */
	statusLine?: string | null;
	/** Escape with no list open (the dock minimises). */
	onescape?: () => void;
	/** Receives the text box, to focus it from outside (⌘J). */
	onfield?: (field: HTMLTextAreaElement) => void;

	// ── The work variant ──
	mode?: WorkMode;
	/** The modes offered: Ask, Work, Prototype, Investigate, and Refine while a prototype round is open. */
	modes?: WorkMode[];
	onmode?: (mode: WorkMode) => void;
	specFirst?: boolean;
	onspecfirst?: (on: boolean) => void;
	/** Work mode: the project works in the repository's own checkout (no worktree). */
	direct?: boolean;
	ondirect?: (on: boolean) => void;
	/** Refine on a prototype's page: "Round 24 · 6 comments". */
	roundChip?: string;
	/** Prototype mode's "Specify": the run's preferences. */
	specify?: { open: boolean; prefs: ComposerPrefs; summary: string; ontoggle: (open: boolean) => void; onchange: (prefs: ComposerPrefs) => void } | null;

	/** The primary button's word, instead of what the mode says. */
	startLabel?: string;
	/** "Create empty" beside it: the project with no agent turn yet. */
	onempty?: () => void;
	/** Start's arrow menu: "Start and stay here" (⌥↵), the project starts and the page on screen stays. */
	onstay?: () => void;
	/** Start's arrow menu: "Start later", the project is made as a draft and starts with its first message. */
	onlater?: () => void;
	/** Said under the toolbar. */
	note?: string;
	/** The request is being sent: the primary button spins. */
	sending?: boolean;
	/** It can be started with nothing typed: what it sends is given another way (the Feedback dialog's "One per entry"). */
	ready?: boolean;
	/** Nothing can be started, and why (a viewer, the runner offline). */
	blocked?: string | null;
	/** The line under the toolbar: where the branches go. */
	line?: Snippet;
	/** A row over everything: a title, minimise and close. */
	head?: Snippet;
	/** A band under the head: "“Doc” is not in context". */
	banner?: Snippet;
}
