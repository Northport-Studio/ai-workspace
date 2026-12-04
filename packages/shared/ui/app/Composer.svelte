<script lang="ts" module>
	import type { ChatRoomKind } from "./ChatHead.svelte";
	import type { WorkRef } from "./composer/work.ts";
	import type { UsageLine, UsageTotalsLine } from "../resource/UsagePopover.svelte";

	export interface ComposerAttachment {
		id: string;
		name: string;
		/** Upload progress 0–1; omit once the file is uploaded. */
		progress?: number;
		/** Why it did not go up: "Too large: 212 MB, 50 MB max", "Upload stopped". It stays out of the message. */
		error?: string;
		/** A picture's thumbnail. */
		thumb?: string;
	}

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
		items: import("./composer/ComposerAttachMenu.svelte").ComposerAttachItem[];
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

	export type { ComposerAttachFind, ComposerAttachItem, ComposerAttachSource } from "./composer/ComposerAttachMenu.svelte";
	export type { ComposerChip } from "./composer/ComposerChips.svelte";

	/** Said under the work composer in Goal mode. */
	export const GOAL_LINE = "The pinned repository is where the goal builds. With none pinned, the goal agent asks for one once the stack is decided, or offers to create a monorepo.";
</script>

<script lang="ts">
	/*
	 * The one composer of the app, stateless, in four variants. All have the text, attachments, `@` and icons of the
	 * same size for attach, mention and commands.
	 *
	 * - `chat` replies in a chat: Enter sends. With `room`, the room's own chip comes first and stays, the placeholder
	 *   names the place, anything dropped is attached and a line under it says what the chat reads. The rings of what
	 *   the chat used and the model come before Send, with Queue, Steer and Stop while an agent works.
	 * - `start` starts something: the modes (Ask, Work, Prototype, Investigate, and Refine on an open prototype round),
	 *   with "Write a spec first" as Project's checkbox in the mode menu, the prototype's Specify, and a primary button whose word follows
	 *   the mode. ⌘↵ sends. `head` and `banner` are the caller's rows over it (a title, "not in context").
	 *   Goal mode adds "Always asks, also on autopilot" over the modes, the autonomy at the end of the row, and a
	 *   Specify with the board the goal is made on and its agent.
	 * - `question` is what goes with an answer to an agent's question: a small field, its files and what was dragged in.
	 * - `comment` is a comment on anything, in a `field`, `inline` or `row` layout.
	 */
	import { type Snippet, tick } from "svelte";
	import Icon from "../Icon.svelte";
	import ModelPill from "./ModelPill.svelte";
	import { cx } from "../cx.ts";
	import Spinner from "../Spinner.svelte";
	import Status from "../Status.svelte";
	import ComposerSuggest from "./ComposerSuggest.svelte";
	import QueuedMessages from "./QueuedMessages.svelte";
	import DictationButton from "./DictationButton.svelte";
	import UsageRing from "../resource/UsageRing.svelte";
	import UsagePopover from "../resource/UsagePopover.svelte";
	import { canvasDrop } from "../dnd/canvas-drop.ts";
	import { dragKinds } from "../dnd/item.ts";
	import { CHAT_SCOPE_ICONS } from "./ChatHead.svelte";
	import { refsOfDrop, WORK_MODES } from "./composer/work.ts";
	import CommentField from "./composer/CommentField.svelte";
	import type { ComponentProps } from "svelte";
	import { applySuggestion, suggestionsFor, type ComposerCommand, type ComposerRef, type ComposerSuggestion } from "./composer-assist.ts";
	import ComposerAttachMenu, { type ComposerAttachFind, type ComposerAttachSource } from "./composer/ComposerAttachMenu.svelte";
	import ComposerChips, { type ComposerChip } from "./composer/ComposerChips.svelte";
	import PastedTextNotice from "./composer/PastedTextNotice.svelte";
	import { PastedText, pastedAttachment, type PasteTextRule } from "./composer/pasted-text.svelte.ts";
	import SpecFirstToggle from "./composer/SpecFirstToggle.svelte";
	import SpecifyPrefs from "./composer/SpecifyPrefs.svelte";
	import GoalAlwaysAsk, { type GoalAlwaysAskItem } from "./composer/GoalAlwaysAsk.svelte";
	import GoalAutonomy, { type GoalAutonomyValue } from "./composer/GoalAutonomy.svelte";
	import Menu from "../controls/Menu.svelte";
	import ComposerPicker from "./composer/ComposerPicker.svelte";
	import AgentLogo from "../resource/AgentLogo.svelte";
	import { workAction, type ComposerPrefs, type WorkMode } from "./composer/work.ts";

	type CommentProps = ComponentProps<typeof CommentField>;

	interface Props extends Partial<Pick<CommentProps, "label" | "ariaLabel" | "layout" | "leading" | "maxRows" | "enterSends" | "canSend" | "oncancel" | "onfiles" | "suggestPlacement" | "data" | "actions">> {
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
		/** "+" after the chips. */
		onaddchip?: (anchor: HTMLElement) => void;
		/** "+"'s words while there are no chips (the work variant): "Drag in docs, files, …". */
		addChipLabel?: string;
		/** Said after the chips: "and 2 pinned". */
		chipsNote?: string;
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
		/** Refine on a prototype's page: "Round 24 · 6 comments". */
		roundChip?: string;
		/** Prototype mode's "Specify": the run's preferences. */
		specify?: { open: boolean; prefs: ComposerPrefs; summary: string; ontoggle: (open: boolean) => void; onchange: (prefs: ComposerPrefs) => void } | null;
		/** Goal mode: what the goal's agent always asks about, also on autopilot. */
		alwaysAsk?: GoalAlwaysAskItem[];
		onalwaysask?: (items: GoalAlwaysAskItem[]) => void;
		/** Goal mode: whether open decisions wait for the person or the agent decides them. */
		autonomy?: GoalAutonomyValue;
		onautonomy?: (value: GoalAutonomyValue) => void;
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

	let {
		variant = "chat",
		value,
		placeholder,
		working = false,
		disabled = false,
		modelLabel,
		modelProvider,
		moreProviders = [],
		modelOpen = false,
		repository = null,
		hint = null,
		attachments: attachmentList = [],
		queued = [],
		oninput,
		onsend,
		onstop,
		onattach: onattachProp,
		pasteText = null,
		attachFrom: attachFromProp = [],
		attachFind: attachFindProp = null,
		onremoveattachment = () => {},
		onretryattachment,
		onpickmodel,
		onremovequeued,
		onclearqueued,
		onsteerqueued,
		oneditqueued,
		editing = false,
		oncanceledit,
		onsteer,
		commands = [],
		files = [],
		onmention,
		mentions = [],
		onmentionref,
		chips: chipsProp = [],
		onremovechip,
		onaddchip,
		addChipLabel,
		chipsNote,
		onbranch,
		accepts: acceptsProp,
		ondropdata: ondropdataProp,
		dropHint: dropHintProp = false,
		dropLabel: dropLabelProp,
		dictation,
		busy = null,
		busyText = "Your message waits until the runner's load comes down.",
		maxHeight,
		sendLabel,
		rows,
		autofocus = false,
		usage,
		offline = false,
		resending = false,
		statusLine = null,
		onescape,
		onfield,
		mode = "work",
		modes = ["ask", "work", "prototype", "investigate"],
		onmode,
		specFirst = false,
		onspecfirst,
		roundChip,
		specify = null,
		alwaysAsk = [],
		onalwaysask,
		autonomy = "ask",
		onautonomy,
		startLabel,
		onempty,
		onstay,
		onlater,
		note,
		sending = false,
		ready = false,
		blocked = null,
		line,
		head,
		banner,
		people,
		room,
		roomShown = false,
		attach = null,
		onscreenshot,
		onrepository,
		sources: roomSources = [],
		onrefs,
		droppable = true,
		ondropblocks,
		label,
		ariaLabel,
		layout,
		leading,
		maxRows,
		enterSends,
		canSend: canSendProp,
		oncancel,
		onfiles,
		suggestPlacement,
		data,
		actions,
	}: Props = $props();

	const attachments = $derived(attachmentList as ComposerAttachment[]);
	const onattach = (files: File[]) => onattachProp?.(files);
	const work = $derived(variant === "start");
	const small = $derived(variant === "comment" || variant === "question");

	// ── A chat's room ──
	const roomChip = $derived<ComposerChip | null>(room && !roomShown ? { id: `room:${room.kind}:${room.id ?? ""}`, label: room.name, icon: CHAT_SCOPE_ICONS[room.kind], accent: true, fixed: true } : null);
	const chips = $derived(roomChip ? [roomChip, ...chipsProp] : chipsProp);
	const attachFrom = $derived<ComposerAttachSource[]>(
		room
			? disabled
				? []
				: [
						...(onscreenshot ? [{ id: "screenshot", label: "A screenshot", icon: "image" as const, hint: "⇧⌘S", run: () => onscreenshot() }] : []),
						...(onrepository ? [{ id: "repository", label: "A repository", icon: "repo" as const, run: () => onrepository(attachButton!) }] : []),
						...roomSources,
					]
			: attachFromProp,
	);
	const attachFind = $derived.by((): ComposerAttachFind | null => {
		if (!room) return attachFindProp;
		if (disabled || !attach || !droppable) return null;
		return {
			place: `In this ${room.tag.toLowerCase()}`,
			items: attach.items,
			onpick: (id: string) => {
				const ref = attach.refOf(id);
				if (ref) onrefs?.([ref]);
			},
		};
	});
	const accepts = $derived(room ? (types: readonly string[]) => droppable && dragKinds(types).items : acceptsProp);
	const ondropdata = $derived(room ? (dropped: DataTransfer) => droppable && onrefs?.(refsOfDrop(dropped)) : ondropdataProp);
	// Blocks dragged from the canvas (pointer drags, not browser ones) are told to it by the canvas (`data-chat-drop`).
	let blocksOver = $state(false);
	const dropHint = $derived(room ? blocksOver && droppable : ondropblocks ? blocksOver : dropHintProp);
	const dropLabel = $derived(room ? "Drop to attach to this message. It stays where it is; the agent reads a link to it." : dropLabelProp);

	// ── The rings ──
	let usageAnchor = $state<HTMLElement | null>(null);
	// 16px × 1.5 line height, plus 10px + 4px padding.
	const LINE = 24;
	const PAD = 14;
	const MAX_ROWS = 10;

	let field: HTMLTextAreaElement | undefined = $state();
	// The attribute alone gives way to whatever has the focus (a canvas that was clicked): asked to take it, it takes it.
	$effect(() => {
		if (autofocus) field?.focus();
	});
	let picker: HTMLInputElement | undefined = $state();
	/** Opens the file picker of this composer (a host's `/attach`), with `bind:this`. */
	export function openPicker(): void {
		picker?.click();
	}
	let attachButton: HTMLButtonElement | undefined = $state();
	let attachMenu = $state(false);
	let dragDepth = $state(0);
	/** What is dragged over is context (a row, a block), not files. */
	let dragRef = $state(false);

	$effect(() => {
		if (field) onfield?.(field);
	});

	/** `@` names a file or adds a doc, a block or a repository. */
	const canMention = $derived((files.length > 0 && !!onmention) || (mentions.length > 0 && !!onmentionref));
	const sources = $derived<ComposerAttachSource[]>([
		{ id: "device", label: "This device", icon: "upload", ...(attachFind ? { hint: "Drop or paste" } : {}), run: () => picker?.click() },
		...(canMention ? [{ id: "workspace", label: "A workspace file", icon: "folder" as const, hint: "@", run: () => void startMention() }] : []),
		...attachFrom,
	]);

	// ── The start composer's bar: +, what it starts, who, where, and Start with its options ──
	let modeAnchor = $state<HTMLElement | null>(null);
	let startAnchor = $state<HTMLElement | null>(null);
	// Research is an Ask: the menu offers no Research of its own (a host may still start one, from `/investigate`).
	const modeItems = $derived(WORK_MODES.filter((item) => modes.includes(item.value) && (item.value !== "investigate" || mode === "investigate")));
	const modeNow = $derived(modeItems.find((item) => item.value === mode) ?? WORK_MODES.find((item) => item.value === mode)!);
	/** The + menu of the start composer: files, context, then the places it attaches from. */
	const addSources = $derived<ComposerAttachSource[]>([
		{ id: "device", label: "Attach files", icon: "paperclip", hint: "⌘U", run: () => picker?.click() },
		...(onaddchip || canMention ? [{ id: "context", label: "Add context", icon: "at" as const, hint: "@", run: () => (onaddchip ? onaddchip(attachButton!) : void startMention()) }] : []),
		...attachFrom,
	]);
	const menuRow = "flex min-h-8 w-full items-center gap-2 rounded-control border-none bg-transparent px-2 py-1.5 text-left text-small text-fg transition-colors duration-150 hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:-outline-offset-2 active:bg-surface-active disabled:opacity-50 max-sm:min-h-10";
	const specOption = $derived(work && mode === "work" && !!onspecfirst);
	/** "Write a spec first" in the mode menu, under Project: offered whenever Project is, whatever mode is picked now. */
	const specItem = $derived(work && !!onspecfirst && modeItems.some((item) => item.value === "work"));
	const specOn = $derived(mode === "work" && specFirst);
	/** Ticks or unticks the spec; ticking it picks Project. The click stays in the row, so the menu shows the tick. */
	function toggleSpec(event: MouseEvent) {
		event.stopPropagation();
		const on = !specOn;
		if (on && mode !== "work") onmode?.("work");
		onspecfirst?.(on);
	}
	/** The arrow menu as drawn: other ways to start the same text (open it, stay here, later). */
	const startWays = $derived(work && (!!onstay || !!onlater));
	const startOptions = $derived(startWays || !!onempty);

	/** The `/` button: a `/` in an empty box opens the commands; with words already there, they stay after it. */
	async function startCommand() {
		const next = value.startsWith("/") ? value : `/${value}`;
		oninput(next);
		dismissed = false;
		await tick();
		field?.focus();
		field?.setSelectionRange(1, 1);
		caret = 1;
	}

	/** "A workspace file" and the `@` button: an `@` at the end of the text opens the list. */
	async function startMention() {
		const next = `${value}${value && !/\s$/.test(value) ? " " : ""}@`;
		oninput(next);
		dismissed = false;
		await tick();
		field?.focus();
		field?.setSelectionRange(next.length, next.length);
		caret = next.length;
	}

	const failed = $derived(attachments.filter((file) => !!file.error).length);
	const uploading = $derived(attachments.some((file) => file.progress !== undefined && file.progress < 1 && !file.error));
	const hasContent = $derived(value.trim().length > 0 || attachments.length > failed);
	// The work variant may start from its context alone (Ask about a doc, Refine with the comments made).
	const canSend = $derived(!disabled && !blocked && !sending && !uploading && (hasContent || (work && ready) || (work && (mode === "refine" || (mode === "ask" && chips.length > 0)))));

	// Grow with the content from `rows` up to the cap (MAX_ROWS, or `maxHeight`), then scroll.
	const cap = $derived(Math.max(LINE + PAD, Math.round(maxHeight ?? MAX_ROWS * LINE + PAD)));
	$effect(() => {
		void value;
		const limit = cap;
		if (!field) return;
		field.style.height = "auto";
		field.style.height = `${Math.min(field.scrollHeight, limit)}px`;
	});

	// ── /commands and @ ─────────────────────────────────────────────────
	const uid = $props.id();
	const listId = `composer-suggest-${uid}`;
	let caret = $state(0);
	let active = $state(0);
	/** Escape closed the list; typing opens it again. */
	let dismissed = $state(false);
	const items = $derived(dismissed || disabled ? [] : suggestionsFor(value, caret, commands, onmention ? files : [], onmentionref ? mentions : []));
	$effect(() => {
		void items.length;
		active = 0;
	});

	function track(target: HTMLTextAreaElement) {
		caret = target.selectionStart;
	}

	async function pick(item: ComposerSuggestion) {
		const next = applySuggestion(value, caret, item);
		oninput(next.value);
		if (item.kind === "file") onmention?.(item.path);
		if (item.kind === "ref") onmentionref?.(item.ref.id);
		next.run?.();
		await tick();
		field?.focus();
		field?.setSelectionRange(next.caret, next.caret);
		caret = next.caret;
	}

	function keydown(event: KeyboardEvent) {
		if (items.length > 0 && !event.isComposing) {
			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				active = (active + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
				return;
			}
			if (event.key === "Enter" || event.key === "Tab") {
				event.preventDefault();
				void pick(items[active]!);
				return;
			}
			if (event.key === "Escape") {
				// Only the list closes, not a dialog around the composer.
				event.preventDefault();
				event.stopPropagation();
				dismissed = true;
				return;
			}
		}
		if (event.key === "Escape" && editing && oncanceledit) {
			event.preventDefault();
			event.stopPropagation();
			oncanceledit();
			return;
		}
		if (event.key === "Escape" && onescape) {
			event.preventDefault();
			event.stopPropagation();
			onescape();
			return;
		}
		const mod = event.metaKey || event.ctrlKey;
		// ⌘U attaches files (the + menu says so); ⌘⇧↵ makes the empty project (the Start menu says so).
		if (mod && !event.shiftKey && event.key.toLowerCase() === "u" && !disabled) {
			event.preventDefault();
			picker?.click();
			return;
		}
		if (work && mod && event.shiftKey && event.key === "Enter" && onempty && !disabled && !blocked && !sending) {
			event.preventDefault();
			onempty();
			return;
		}
		// ⌥↵ starts and stays on this page (the Start menu says so).
		if (work && event.altKey && !mod && !event.shiftKey && event.key === "Enter" && onstay && canSend) {
			event.preventDefault();
			onstay();
			return;
		}
		if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
		// Work: Enter is a new line, ⌘↵ starts. Chat: Enter sends, ⌘↵ steers while the agent works.
		if (work && !mod) return;
		event.preventDefault();
		if (!canSend) return;
		if (!work && working && onsteer && !editing && mod) onsteer();
		else onsend();
	}

	const pastedText = new PastedText();

	function paste(event: ClipboardEvent) {
		const pasted = [...(event.clipboardData?.files ?? [])];
		if (pasted.length > 0) {
			event.preventDefault();
			onattach(pasted);
			return;
		}
		// Long text goes in as a file, when there is somewhere to attach it.
		const file = onattachProp ? pastedText.take(event, field, value, pasteText) : null;
		if (!file) return;
		event.preventDefault();
		onattach([file]);
	}

	/** "Insert as text": the converted paste comes off the attachments and goes back where it was pasted. */
	async function insertPasted() {
		const name = pastedText.notice?.name;
		const next = pastedText.inserted(value);
		if (!name || !next) return;
		const chip = pastedAttachment(attachments, name);
		if (chip) onremoveattachment(chip.id);
		oninput(next.value);
		await tick();
		field?.focus();
		field?.setSelectionRange(next.caret, next.caret);
	}

	const typesOf = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])];
	const hasFiles = (event: DragEvent) => !disabled && typesOf(event).includes("Files");
	const takesRef = (event: DragEvent) => !disabled && !hasFiles(event) && !!ondropdata && !!accepts?.(typesOf(event));

	// The page under the composer (a board) makes a block of a dropped file: a drop here stops before it gets there.
	function dragenter(event: DragEvent) {
		const ref = takesRef(event);
		if (!hasFiles(event) && !ref) return;
		event.preventDefault();
		event.stopPropagation();
		dragRef = ref;
		dragDepth += 1;
	}

	function dragover(event: DragEvent) {
		if (!hasFiles(event) && !takesRef(event)) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
	}

	function dragleave(event: DragEvent) {
		if (!hasFiles(event) && !takesRef(event)) return;
		event.stopPropagation();
		dragDepth = Math.max(0, dragDepth - 1);
	}

	function drop(event: DragEvent) {
		const files = hasFiles(event);
		const ref = takesRef(event);
		if (!files && !ref) return;
		event.preventDefault();
		event.stopPropagation();
		dragDepth = 0;
		if (ref && event.dataTransfer) return ondropdata?.(event.dataTransfer);
		const dropped = [...(event.dataTransfer?.files ?? [])];
		if (dropped.length) onattach(dropped);
	}

	function picked(event: Event & { currentTarget: HTMLInputElement }) {
		const chosen = [...(event.currentTarget.files ?? [])];
		event.currentTarget.value = "";
		if (chosen.length) onattach(chosen);
	}

	const dragging = $derived(dragDepth > 0 || dropHint);
	const tool = "inline-flex h-8 flex-none items-center gap-1.5 rounded-control border-none bg-transparent px-2 text-small text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg disabled:opacity-60";
	const secondary = "flex h-8 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small font-medium text-fg transition-colors duration-150 enabled:hover:bg-surface-hover disabled:opacity-60";
	const showChips = $derived(chips.length > 0 || !!chipsNote || (!work && (!!onaddchip || (dragging && (dragRef || dropHint)))));
</script>

{#snippet workBar()}
	<!-- The start composer's bar: + (context and actions), what it starts, who works on it, where, then Start and its options. -->
	<div class="flex flex-none flex-wrap items-center gap-2 border-t border-line p-2 @sm:flex-nowrap @max-sm:gap-1 @max-sm:gap-y-1" data-composer-toolbar>
		<button
			bind:this={attachButton}
			type="button"
			{disabled}
			class={cx("inline-grid size-9 flex-none place-items-center rounded-control border-none bg-transparent text-fg transition-colors duration-150 hover:bg-surface-hover disabled:opacity-50 max-sm:size-11", attachMenu && "bg-surface-active hover:bg-surface-active")}
			aria-label="Add"
			data-tip="Add"
			aria-haspopup="menu"
			aria-expanded={attachMenu}
			data-composer-attach
			onclick={() => (attachMenu = !attachMenu)}
		>
			<Icon name="plus" size={16} />
		</button>
		<input bind:this={picker} type="file" multiple class="hidden" tabindex="-1" aria-hidden="true" data-composer-picker onchange={picked} />
		<!-- What, who and where stay on one row; on a narrow composer each gives up width and a long name wraps. -->
		<span class="flex min-w-0 flex-wrap items-center gap-2 @max-sm:flex-1 @max-sm:flex-nowrap @max-sm:gap-0.5">
		{#if onmode && modeItems.length > 1}
			<ComposerPicker shrink={false} label={modeNow.label} icon={modeNow.icon} detail={specOn && specItem ? "with spec" : undefined} mono={false} ariaLabel="What it starts: {modeNow.label}{specOn && specItem ? ', with a spec first' : ''}" tip="What it starts" open={!!modeAnchor} {disabled} data-composer-modes="" onpick={(anchor) => (modeAnchor = modeAnchor ? null : anchor)} />
		{/if}
		{#if modelLabel !== undefined && onpickmodel}
			<ComposerPicker label={modelLabel} ariaLabel="Agent: {modelLabel}" tip="Who works on it" open={modelOpen} {disabled} data-composer-model="" onpick={onpickmodel}>
				{#snippet leading()}
					{#each [modelProvider, ...moreProviders].filter((p): p is string => !!p) as provider (provider)}<AgentLogo {provider} size={16} />{/each}
				{/snippet}
			</ComposerPicker>
		{/if}
		{#if repository}
			<ComposerPicker icon="repo" label={repository.label} detail={repository.detail} ariaLabel="Repository: {repository.label}{repository.detail ? ` ${repository.detail}` : ''}" tip="Repository and branch" open={!!repository.open} {disabled} data-composer-repo="" onpick={repository.onpick} />
		{/if}
		</span>
		<span class="flex-1 @max-sm:hidden"></span>
		{#if dragging}<span class="min-w-0 shrink truncate px-1 text-small font-medium text-accent-text @max-sm:hidden" data-composer-drop-hint>{dropLabel ?? "Drop to add as context"}</span>{/if}
		{#if dictation}<span class="contents max-sm:hidden"><DictationButton listening={dictation.listening} supported={dictation.supported} busy={dictation.busy} {disabled} onclick={dictation.ontoggle} /></span>{/if}
		<span class="inline-flex flex-none @max-sm:flex-auto @max-sm:basis-full" data-composer-split>
			<button
				type="button"
				disabled={!canSend}
				title={blocked ?? undefined}
				aria-keyshortcuts="Meta+Enter"
				class={cx(
					"inline-flex h-9 flex-none items-center justify-center gap-2 border-none bg-accent px-3 text-small font-semibold text-accent-contrast transition-colors duration-150 enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-surface-active disabled:text-fg-muted @max-sm:flex-1 max-sm:h-11",
					startOptions ? "rounded-l-control" : "rounded-control",
				)}
				data-composer-send
				data-composer-submit={mode}
				onclick={onsend}
			>
				{#if sending}<Spinner size={12} />{/if}{editing ? "Save" : (startLabel ?? workAction(mode, specFirst))}<span class="font-medium opacity-70 @max-sm:hidden" aria-hidden="true">⌘↵</span>
			</button>
			{#if startOptions}
				<button
					type="button"
					disabled={disabled || sending}
					aria-label="More ways to start"
					data-tip="More ways to start"
					aria-haspopup="menu"
					aria-expanded={!!startAnchor}
					class={cx(
						"inline-grid h-9 w-9 flex-none place-items-center rounded-r-control border-y-0 border-l border-r-0 border-accent-contrast/30 bg-accent text-accent-contrast transition-colors duration-150 enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 max-sm:h-11 max-sm:w-11",
						!canSend && "border-line bg-surface-active text-fg-muted enabled:hover:bg-surface-hover",
					)}
					data-composer-start-menu
					onclick={(event) => (startAnchor = startAnchor ? null : event.currentTarget)}
				>
					<Icon name="chevron-down" size={16} />
				</button>
			{/if}
		</span>
	</div>
{/snippet}

{#snippet specRow()}
	<!-- Project's option in the mode menu, indented under it: ticking it from another mode picks Project too. The menu stays open. -->
	<button type="button" role="menuitemcheckbox" aria-checked={specOn} class={menuRow} data-composer-spec-first-item onclick={toggleSpec}>
		<span class="w-4 flex-none" aria-hidden="true"></span>
		<span class={cx("box-border grid size-4 flex-none place-items-center rounded-check border-[1.5px]", specOn ? "border-accent-text bg-accent-text text-bg" : "border-fg-muted bg-surface")} aria-hidden="true">{#if specOn}<Icon name="check" size={12} />{/if}</span>
		<span class="min-w-0 flex-1 truncate">Write a spec first</span><span class="flex-none whitespace-nowrap text-fg-muted">/spec</span>
	</button>
{/snippet}

{#snippet emptyRow()}
	<button type="button" role="menuitem" class={menuRow} disabled={disabled || !!blocked || sending} data-tip="The project and its worktrees, with no agent turn until your first message" data-composer-empty onclick={() => onempty?.()}>
		<Icon name="layers" size={16} class="flex-none" /><span class="min-w-0 flex-1">Create an empty project</span><span class="flex-none text-fg-muted">⌘⇧↵</span>
	</button>
{/snippet}

{#snippet box()}
<div class="flex min-w-0 flex-col gap-1.5" data-composer={variant}>
	{#if busy}
		<div class="flex items-center gap-1.5 text-small text-fg-muted" data-composer-busy>
			<Status tone="warn" label={busy} />
			<span class="min-w-0 truncate">{busyText}</span>
		</div>
	{/if}
	{#if queued.length > 0}<div data-composer-queued><QueuedMessages {queued} {onremovequeued} {onclearqueued} {onsteerqueued} {oneditqueued} /></div>{/if}

	{#if editing}
		<div class="flex items-center gap-1.5 text-small text-fg-muted" data-composer-editing>
			<Icon name="pencil" size={14} class="flex-none" /><span class="min-w-0 truncate">Editing queued message</span><span aria-hidden="true">·</span>
			{#if oncanceledit}<button type="button" onclick={oncanceledit} class="min-h-6 flex-none rounded-control border-none bg-transparent px-1 text-small font-medium text-fg-muted underline-offset-2 hover:text-fg hover:underline">Cancel</button>{/if}
		</div>
	{/if}
	<div
		role="group"
		aria-label={work ? "New project" : "Message composer"}
		data-field="box"
		data-composer-mode-now={work ? mode : undefined}
		data-composer-dropping={dragging ? (dragRef || dropHint ? "ref" : "files") : undefined}
		data-composer-spec-first={specOption ? (specFirst ? "on" : "off") : undefined}
		ondragenter={dragenter}
		ondragover={dragover}
		ondragleave={dragleave}
		ondrop={drop}
		class={cx(
			"@container relative flex flex-none flex-col rounded-panel border border-gray-9 has-[[data-composer-text]:focus]:outline-2 has-[[data-composer-text]:focus]:outline-offset-2 has-[[data-composer-text]:focus]:outline-focus has-[[data-composer-text]:focus]:outline-solid",
			dragging ? "bg-accent-subtle outline-2 outline-offset-2 outline-focus outline-dashed" : "bg-surface",
			disabled && "opacity-60",
		)}
	>
		{#if head}{@render head()}{/if}
		{#if banner}<div class="px-2.5 pt-2">{@render banner()}</div>{/if}
		{#if offline}
			<p class="m-2.5 mb-0 flex items-center gap-2 rounded-control bg-warn-bg px-2.5 py-1.5 text-small text-warn-text" role="status" data-composer-offline><Icon name="info" size={14} />Offline: kept as a draft, sent when you're back</p>
		{:else if resending}
			<p class="m-2.5 mb-0 flex items-center gap-2 rounded-control bg-surface-hover px-2.5 py-1.5 text-small text-fg-muted" role="status"><Spinner size={12} />Back online: sending the draft…</p>
		{/if}
		{#if showChips || roundChip}
			<div class="flex flex-wrap items-center gap-2 px-3 pt-3">
				{#if roundChip}<span class="inline-flex h-8 flex-none items-center gap-2 rounded-control border border-gray-9 bg-bg-subtle px-2 text-small text-fg" data-composer-round><Icon name="grid" size={16} />{roundChip}</span>{/if}
				{#if showChips}<ComposerChips {chips} onremove={onremovechip} onadd={work ? undefined : onaddchip} addLabel={addChipLabel} {onbranch} note={chipsNote} dropping={!work && dragging && (dragRef || dropHint)} {dropLabel} {disabled} />{/if}
			</div>
		{/if}
		{#if items.length > 0}
			<ComposerSuggest {items} {active} id={listId} onpick={(item) => void pick(item)} onhover={(i) => (active = i)} />
		{/if}
		<!-- svelte-ignore a11y_autofocus -->
		<textarea
			bind:this={field}
			{autofocus}
			rows={rows ?? (work ? 2 : 3)}
			placeholder={placeholder ?? room?.placeholder}
			{disabled}
			{value}
			aria-label={work ? "What do you want to work on" : "Message"}
			aria-autocomplete={commands.length || canMention ? "list" : undefined}
			aria-controls={items.length > 0 ? listId : undefined}
			aria-activedescendant={items.length > 0 ? `${listId}-${active}` : undefined}
			aria-keyshortcuts={work ? "Meta+Enter" : undefined}
			data-composer-text
			oninput={(e) => {
				dismissed = false;
				pastedText.dismiss();
				track(e.currentTarget);
				oninput(e.currentTarget.value);
			}}
			onkeyup={(e) => !["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key) && track(e.currentTarget)}
			onclick={(e) => track(e.currentTarget)}
			onblur={() => (dismissed = true)}
			onfocus={(e) => {
				dismissed = false;
				track(e.currentTarget);
			}}
			onkeydown={keydown}
			onpaste={paste}
			class={cx("box-border w-full resize-none overflow-y-auto border-none bg-transparent text-body text-fg outline-none placeholder:text-fg-muted", work ? "px-4 py-3" : "px-3 pb-1 pt-2.5")}
		></textarea>

		{#if attachments.length > 0}
			<ul class="m-0 flex list-none flex-wrap gap-1.5 px-2.5 pb-0.5 pt-1" aria-label="Attached files" data-composer-attachments>
				{#each attachments as file (file.id)}
					{@const pending = file.progress !== undefined && file.progress < 1 && !file.error}
					<li
						class={cx("relative flex h-7 max-w-full items-center gap-1 overflow-hidden rounded-control border pl-2 pr-0.5 text-small", file.error ? "border-danger bg-danger-bg text-danger-text" : "border-line bg-surface text-fg")}
						data-attachment={file.name}
						data-attachment-state={file.error ? "failed" : pending ? "uploading" : "ready"}
						title={file.error ?? file.name}
					>
						{#if file.thumb}<img src={file.thumb} alt="" class="size-5 flex-none rounded-control object-cover" />{:else}<Icon name="paperclip" size={14} class="flex-none opacity-70" />{/if}
						<span class="min-w-0 truncate">{file.name}</span>
						{#if file.error}<span class="min-w-0 truncate opacity-80">· {file.error}</span>{/if}
						{#if pending}<span class="flex-none tabular-nums text-fg-muted">{Math.round((file.progress ?? 0) * 100)}%</span>{/if}
						{#if file.error && onretryattachment}<button type="button" class="flex-none rounded-control border-none bg-transparent px-1 text-small font-medium text-current hover:bg-surface-hover" data-attachment-retry onclick={() => onretryattachment(file.id)}>Retry</button>{/if}
						<button type="button" aria-label="Remove {file.name}" onclick={() => onremoveattachment(file.id)} class="grid size-6 flex-none place-items-center rounded-control border-none bg-transparent text-current opacity-70 transition-colors duration-150 hover:bg-surface-hover hover:opacity-100"><Icon name="close" size={14} /></button>
						{#if pending}
							<span
								class="absolute bottom-0 left-0 h-[2px] bg-info"
								style="width:{Math.round((file.progress ?? 0) * 100)}%"
								role="progressbar"
								aria-label="Uploading {file.name}"
								aria-valuemin={0}
								aria-valuemax={100}
								aria-valuenow={Math.round((file.progress ?? 0) * 100)}
							></span>
						{/if}
					</li>
				{/each}
			</ul>
			{#if failed > 0}<p class="m-0 px-2.5 text-small text-fg-muted" data-composer-uploads-note>The message can still be sent; failed files stay out.</p>{/if}
		{/if}
		<PastedTextNotice notice={pastedText.notice} oninsert={() => void insertPasted()} class="px-3 pb-0.5 pt-1" />

		{#if work && specify?.open && mode === "prototype"}
			<div class="px-2.5 pt-1.5">
				<SpecifyPrefs prefs={specify.prefs} summary={specify.summary} onchange={specify.onchange} />
			</div>
		{/if}

		{#if work && mode === "goal" && specify?.open}
			<!-- The goal's prefs: the board it and goal.md are made on, and its agent. -->
			<div class="mx-2.5 mt-1.5 flex flex-col gap-2 rounded-control border border-line bg-bg p-2.5" data-composer-goal-specify>
				<span class="text-small font-semibold text-fg">For this goal</span>
				{#if modelLabel !== undefined && onpickmodel}
					<div class="flex items-center gap-2">
						<span class="w-[86px] flex-none text-small text-fg-muted">Agent</span>
						<button type="button" {disabled} aria-haspopup="dialog" class={secondary} data-composer-goal-model onclick={(e) => onpickmodel(e.currentTarget)}>{modelLabel}<Icon name="chevron-down" size={12} class="flex-none text-fg-muted" /></button>
					</div>
				{/if}
				<p class="m-0 flex items-start gap-1.5 border-t border-line pt-2 text-small text-fg-muted"><Icon name="info" size={12} class="mt-0.5 flex-none" />goal.md, the goal's decision doc, is made on this board. The agent picked here interviews, designs and plans the stages.</p>
			</div>
		{/if}

		{#if work && mode === "goal" && onalwaysask}
			<div class="px-2.5 pt-1.5"><GoalAlwaysAsk items={alwaysAsk} onchange={onalwaysask} {disabled} /></div>
		{/if}

		{#if work && (((mode === "prototype" || mode === "goal") && specify) || (mode === "goal" && onautonomy))}
			<!-- What only a prototype or a goal asks for: its Specify, and whether the goal's decisions wait for you. -->
			<div class="flex flex-wrap items-center gap-2 px-3 pt-2" data-composer-work-row>
				{#if specify}<button type="button" class={cx(secondary, specify.open && "bg-surface-active")} aria-expanded={specify.open} data-composer-specify-toggle onclick={() => specify.ontoggle(!specify.open)}><Icon name="sliders" size={14} />Specify</button>{/if}
				<span class="flex-1"></span>
				{#if mode === "goal" && onautonomy}<GoalAutonomy value={autonomy} onchange={onautonomy} {disabled} />{/if}
			</div>
		{/if}

		{#if work}{@render workBar()}{:else}
		<div class="flex flex-none flex-wrap items-center gap-1.5 p-1.5" data-composer-toolbar>
			<button
				bind:this={attachButton}
				type="button"
				{disabled}
				class={cx(tool, "w-8 justify-center px-0", attachMenu && "bg-surface-active text-fg")}
				aria-label="Add"
				data-tip="Add files, a workspace file, a board or a repository"
				aria-haspopup="menu"
				aria-expanded={attachMenu}
				data-composer-attach
				onclick={() => (sources.length > 1 || attachFind ? (attachMenu = !attachMenu) : picker?.click())}
			>
				<Icon name="plus" size={16} />
			</button>
			<input bind:this={picker} type="file" multiple class="hidden" tabindex="-1" aria-hidden="true" data-composer-picker onchange={picked} />

			{#if canMention}
				<button type="button" {disabled} class={cx(tool, "w-8 justify-center px-0")} aria-label="Add with @" title="Add a doc, a block, a repository or a file (@)" data-composer-mention onclick={() => void startMention()}><Icon name="at" size={16} /></button>
			{/if}
			{#if commands.length > 0}
				<button type="button" {disabled} class={cx(tool, "w-8 justify-center px-0")} aria-label="Commands" title="Commands (/)" data-composer-slash onclick={() => void startCommand()}>/</button>
			{/if}
			{#if dictation}<DictationButton listening={dictation.listening} supported={dictation.supported} busy={dictation.busy} {disabled} onclick={dictation.ontoggle} />{/if}
			<div class="flex-1"></div>

			{#if usage?.context?.value != null}<UsageRing value={usage.context.value} label="Context in this chat" onclick={(event) => (usageAnchor = usageAnchor ? null : (event.currentTarget as HTMLElement))} data-usage-context={usage.context.value} />{/if}
			{#if usage?.plan?.value != null}<UsageRing value={usage.plan.value} label="Your subscription" name={usage.plan.name} onclick={(event) => (usageAnchor = usageAnchor ? null : (event.currentTarget as HTMLElement))} data-usage-meter={usage.plan.level} data-usage-percent={usage.plan.value} />{/if}
			{#if modelLabel !== undefined && onpickmodel}
				<ModelPill label={modelLabel} provider={modelProvider} {disabled} onpick={onpickmodel} data-composer-model />
			{/if}
			{#if working && editing}
				<button type="button" disabled={!canSend} onclick={onsend} title="Save the queued message; it keeps its place" class={secondary} data-composer-save>Save</button>
				{#if onstop}<button type="button" onclick={onstop} class={cx(secondary, "text-danger-text hover:bg-danger-bg @max-xs:px-2")} data-composer-stop><Icon name="stop" size={16} class="@max-xs:hidden" />Stop</button>{/if}
			{:else if working}
				{#if canSend && onsteer}
					<button type="button" onclick={onsteer} aria-label="Steer" title="Push into the running turn: the agent reads it at its next step (⌘/Ctrl+Enter)" class={cx(secondary, "@max-sm:px-2")} data-composer-steer>
						<Icon name="steer" size={16} class="@sm:hidden" /><span class="@max-sm:hidden">Steer</span>
					</button>
				{/if}
				{#if canSend}
					<button type="button" onclick={onsend} aria-label="Queue" title="Queue this message to send when the turn ends" class={cx(secondary, "@max-sm:px-2")} data-composer-queue>
						<Icon name="send" size={16} class="@sm:hidden" /><span class="@max-sm:hidden">Queue</span>
					</button>
				{/if}
				{#if onstop}<button type="button" onclick={onstop} class={cx(secondary, "text-danger-text hover:bg-danger-bg @max-xs:px-2")} data-composer-stop><Icon name="stop" size={16} class="@max-xs:hidden" />Stop</button>{/if}
			{:else if sendLabel}
				<button type="button" disabled={!canSend} onclick={onsend} class={secondary} data-composer-send>{editing ? "Save" : sendLabel}</button>
			{:else}
				<button
					type="button"
					disabled={!canSend}
					onclick={onsend}
					aria-label={editing ? "Save" : "Send"}
					title={editing ? "Save the queued message" : "Send (Enter)"}
					class="grid size-8 flex-none place-items-center rounded-control border-none bg-accent text-accent-contrast transition-[filter] duration-150 enabled:hover:brightness-95 disabled:cursor-not-allowed disabled:bg-surface-hover disabled:text-fg-muted"
					data-composer-send
				>
					<Icon name={editing ? "check" : "send"} size={16} />
				</button>
			{/if}
		</div>
		{/if}
	</div>
	{#if work && (blocked || line || note || hint || mode === "goal")}
		<!-- What starting does, under the box: one short line. -->
		<p class={cx("m-0 flex items-start gap-2 px-1 text-small", blocked ? "text-warn-text" : "text-fg-muted")} role={blocked ? "status" : undefined} data-composer-line>
			<Icon name={blocked ? "alert" : "branch"} size={16} class="mt-0.5 flex-none" />
			<span class="min-w-0">{#if blocked}{blocked}{:else if line}{@render line()}{:else if note}{note}{:else if hint}{hint}{:else}{GOAL_LINE}{/if}</span>
		</p>
	{/if}
	{#if statusLine}<p class="m-0 flex items-center gap-1.5 px-1 text-small text-fg-muted" role="status" data-composer-sending><Spinner size={10} />{statusLine}</p>{/if}
</div>
{/snippet}

{#if small}
	<div data-composer={variant} class="contents">
		<CommentField {value} {placeholder} {label} {ariaLabel} {layout} {leading} {rows} {maxRows} {autofocus} {disabled} {enterSends} canSend={canSendProp} {oninput} {onsend} {oncancel} attachments={attachmentList as CommentProps["attachments"]} {onfiles} {pasteText} accepts={acceptsProp} ondropdata={ondropdataProp} {onremoveattachment} {onretryattachment} attachFind={attachFindProp} mentions={people} {suggestPlacement} {sendLabel} {data} {onfield} {actions} />
	</div>
{:else if room}
	<div class="flex min-w-0 flex-col gap-1.5" data-chat-drop data-place-composer={room.kind} use:canvasDrop={{ onover: (on) => (blocksOver = on), ondrop: (refs) => droppable && onrefs?.(refs) }}>
		{@render box()}
		{#if !roomShown}
			<p class="m-0 px-0.5 text-small leading-5 text-fg-muted" data-chat-reads>
				<Icon name={CHAT_SCOPE_ICONS[room.kind]} size={13} class="mr-1 inline-block align-[-2px]" />Reads <b class="font-medium text-fg">{room.reads.what}</b>{room.reads.after}{droppable ? " Drop anything here to attach it." : ""}
			</p>
		{/if}
	</div>
{:else if ondropblocks}
	<div class="contents" data-work-drop use:canvasDrop={{ onover: (on) => (blocksOver = on), ondrop: (refs) => ondropblocks(refs) }}>{@render box()}</div>
{:else}
	{@render box()}
{/if}

{#if work && attachMenu}
	<ComposerAttachMenu anchor={attachButton ?? null} sources={addSources} label="Add" placement="bottom-start" note={null} onclose={() => (attachMenu = false)}>
		{#snippet extra()}
			{#if onempty}
				<div class="my-1 h-px bg-line" role="separator"></div>
				{@render emptyRow()}
			{/if}
		{/snippet}
	</ComposerAttachMenu>
{:else if attachMenu}
	<ComposerAttachMenu anchor={attachButton ?? null} {sources} find={attachFind} onclose={() => (attachMenu = false)} />
{/if}

{#if modeAnchor}
	<Menu anchor={modeAnchor} placement="bottom-start" width={240} label="What it starts" onclose={() => (modeAnchor = null)}>
		{#each modeItems as item (item.value)}
			<button type="button" role="menuitemradio" aria-checked={item.value === mode} class={cx(menuRow, item.value === mode && "bg-surface-active")} data-composer-mode={item.value} onclick={() => onmode?.(item.value)}>
				<Icon name={item.icon} size={16} class="flex-none" /><span class="min-w-0 flex-1">{item.label}</span>
				{#if item.hint}<span class="flex-none text-small text-fg-muted" data-composer-mode-hint>{item.hint}</span>{/if}
				<span class="grid w-4 flex-none place-items-center text-accent-text" aria-hidden="true">{#if item.value === mode}<Icon name="check" size={16} />{/if}</span>
			</button>
			{#if item.value === "work" && specItem}{@render specRow()}{/if}
		{/each}
	</Menu>
{/if}

{#if startAnchor}
	<Menu anchor={startAnchor} placement="bottom-end" width={300} label="More ways to start" onclose={() => (startAnchor = null)}>
		{#if startWays}
			<!-- Other ways to start the same text; Create an empty project stays in the + menu, Write a spec first in the mode menu. -->
			<button type="button" role="menuitem" class={menuRow} disabled={!canSend} data-composer-start-way="open" onclick={() => ((startAnchor = null), onsend())}>
				<Icon name="branch" size={16} class="flex-none" /><span class="min-w-0 flex-1">Start and open the project</span><span class="flex-none text-fg-muted">⌘↵</span>
			</button>
			{#if onstay}
				<button type="button" role="menuitem" class={menuRow} disabled={!canSend} data-tip="The project starts; you stay on this page" data-composer-start-way="stay" onclick={() => ((startAnchor = null), onstay())}>
					<Icon name="eye" size={16} class="flex-none" /><span class="min-w-0 flex-1">Start and stay here</span><span class="flex-none text-fg-muted">⌥↵</span>
				</button>
			{/if}
			{#if onlater}
				<button type="button" role="menuitem" class={menuRow} disabled={disabled || !!blocked || sending} data-tip="Made as a draft: its agent starts with your first message in it" data-composer-start-way="later" onclick={() => ((startAnchor = null), onlater())}>
					<Icon name="clock" size={16} class="flex-none" /><span class="min-w-0 flex-1">Start later</span>
				</button>
			{/if}
		{:else}
			{#if onempty}{@render emptyRow()}{/if}
		{/if}
	</Menu>
{/if}

{#if usage && usageAnchor}
	<UsagePopover anchor={usageAnchor} context={usage.context} subscriptions={usage.subscriptions} totals={usage.totals} account={usage.account} observed={usage.observed} oncompact={usage.oncompact ? () => ((usageAnchor = null), usage.oncompact?.()) : undefined} onclear={usage.onclear ? () => ((usageAnchor = null), usage.onclear?.()) : undefined} onclose={() => (usageAnchor = null)} />
{/if}
