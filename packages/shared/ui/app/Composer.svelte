<script lang="ts" module>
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

	export type { ComposerAttachItem, ComposerAttachSource } from "./composer/ComposerAttachMenu.svelte";
	export type { ComposerChip } from "./composer/ComposerChips.svelte";
	export type { WorkTargetOption } from "./composer/WorkTarget.svelte";

	/** Said under the work composer in Goal mode. */
	export const GOAL_LINE = "The pinned repository is where the goal builds. With none pinned, the goal agent asks for one once the stack is decided, or offers to create a monorepo.";
</script>

<script lang="ts">
	/*
	 * The one composer of the app, in two variants. Both are always rich: the text (it grows; paste and drop attach),
	 * the context chips with "+", the attachments with their progress, the paperclip's menu (this device, a workspace
	 * file, a board, a repository, a screenshot), `@` and `/` suggestions, dictation, the model pill and what the
	 * conversation used, and Queue, Steer and Stop while an agent works.
	 *
	 * - `chat` replies in a chat: Enter sends, with a send button.
	 * - `work` starts something: the modes (Ask, Work, Prototype, Investigate, and Refine on an open prototype round),
	 *   where the project is made, "Create a spec first", the prototype's Specify, and a primary button whose word follows
	 *   the mode. ⌘↵ sends. `head` and `banner` are the caller's rows over it (a title, "not in context").
	 *   Goal mode adds "Always asks, also on autopilot" over the modes, the autonomy in place of the target, and a
	 *   Specify with the board the goal is made on and its agent.
	 */
	import { type Snippet, tick } from "svelte";
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";
	import Spinner from "../Spinner.svelte";
	import Status from "../Status.svelte";
	import ComposerSuggest from "./ComposerSuggest.svelte";
	import QueuedMessages from "./QueuedMessages.svelte";
	import DictationButton from "./DictationButton.svelte";
	import UsageMeter, { type UsageTotals, type UsageWindow } from "./UsageMeter.svelte";
	import { applySuggestion, suggestionsFor, type ComposerCommand, type ComposerRef, type ComposerSuggestion } from "./composer-assist.ts";
	import ComposerAttachMenu, { type ComposerAttachItem, type ComposerAttachSource } from "./composer/ComposerAttachMenu.svelte";
	import type { IconName } from "../icons.ts";
	import ComposerChips, { type ComposerChip } from "./composer/ComposerChips.svelte";
	import SpecFirstToggle from "./composer/SpecFirstToggle.svelte";
	import SpecifyPrefs from "./composer/SpecifyPrefs.svelte";
	import GoalAlwaysAsk, { type GoalAlwaysAskItem } from "./composer/GoalAlwaysAsk.svelte";
	import GoalAutonomy, { type GoalAutonomyValue } from "./composer/GoalAutonomy.svelte";
	import WorkModes from "./composer/WorkModes.svelte";
	import WorkTarget, { type WorkTargetOption } from "./composer/WorkTarget.svelte";
	import { specFirstLine, workAction, type ComposerPrefs, type WorkMode } from "./composer/work.ts";

	interface Props {
		/** `chat` replies in a chat; `work` starts something (Home, the dock, a board, the new-project dialog). */
		variant?: "chat" | "work";
		value: string;
		placeholder: string;
		/**
		 * The agent is running: Send becomes Stop, with Queue beside it while there is something to send. Queue and Enter
		 * call `onsend` (the parent queues it); Steer and ⌘/Ctrl+Enter call `onsteer`, when it is set.
		 */
		working?: boolean;
		disabled?: boolean;
		/** Text of the model button, e.g. `Claude Opus, High`. Left out, there is no model button (the caller picks the agent elsewhere). */
		modelLabel?: string;
		attachments: ComposerAttachment[];
		/** Messages waiting for the agent to finish its current turn. */
		queued?: QueuedMessage[];
		oninput: (value: string) => void;
		onsend: () => void;
		onstop?: () => void;
		onattach: (files: File[]) => void;
		/** More places to attach from, after this device and a workspace file: a board, a repository, a screenshot. */
		attachFrom?: ComposerAttachSource[];
		/** The searchable list under the paperclip's sources: docs, blocks, prototypes, canvases, goals, in this place or elsewhere. */
		attachItems?: ComposerAttachItem[];
		/** Its heading for what is in the place: "In this doc". */
		attachHere?: string;
		onattachitem?: (id: string) => void;
		/** The line under the box: what the chat reads. "Reads **this project**: 2 repositories. Drop anything here to attach it." */
		reads?: { icon: IconName; what: string; rest?: string };
		/** What a drop of something that is not a file does, said over the box while it is dragged over it. */
		dropText?: { title: string; body?: string };
		onremoveattachment: (id: string) => void;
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
		/** What the conversation used and the plan limits, as a ring before the send buttons; left out, there is none. */
		usage?: { totals: UsageTotals | null; windows?: UsageWindow[]; observedAt?: string | null; now: number; open: boolean; ontoggle: (open: boolean) => void; account?: { label: string; email?: string | null } | null };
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
		/** Where the project is made: "New project in <board>". */
		target?: { value: string | null; options: WorkTargetOption[]; onchange: (id: string) => void } | null;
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
		/** The request is being sent: the primary button spins. */
		sending?: boolean;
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
		attachments,
		queued = [],
		oninput,
		onsend,
		onstop,
		onattach,
		attachFrom = [],
		attachItems = [],
		attachHere,
		onattachitem,
		reads,
		dropText,
		onremoveattachment,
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
		chips = [],
		onremovechip,
		onaddchip,
		addChipLabel,
		chipsNote,
		onbranch,
		accepts,
		ondropdata,
		dropHint = false,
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
		target = null,
		roundChip,
		specify = null,
		alwaysAsk = [],
		onalwaysask,
		autonomy = "ask",
		onautonomy,
		sending = false,
		blocked = null,
		line,
		head,
		banner,
	}: Props = $props();

	const work = $derived(variant === "work");
	// 16px × 1.5 line height, plus 10px + 4px padding.
	const LINE = 24;
	const PAD = 14;
	const MAX_ROWS = 10;

	let field: HTMLTextAreaElement | undefined = $state();
	let picker: HTMLInputElement | undefined = $state();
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
		{ id: "device", label: "This device", icon: "upload", run: () => picker?.click() },
		...(canMention ? [{ id: "workspace", label: "A workspace file", icon: "folder" as const, hint: "@", run: () => void startMention() }] : []),
		...attachFrom,
	]);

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
	const canSend = $derived(!disabled && !blocked && !sending && !uploading && (hasContent || (work && (mode === "refine" || (mode === "ask" && chips.length > 0)))));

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
		if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
		const mod = event.metaKey || event.ctrlKey;
		// Work: Enter is a new line, ⌘↵ starts. Chat: Enter sends, ⌘↵ steers while the agent works.
		if (work && !mod) return;
		event.preventDefault();
		if (!canSend) return;
		if (!work && working && onsteer && !editing && mod) onsteer();
		else onsend();
	}

	function paste(event: ClipboardEvent) {
		const pasted = [...(event.clipboardData?.files ?? [])];
		if (pasted.length === 0) return;
		event.preventDefault();
		onattach(pasted);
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
	const showChips = $derived(chips.length > 0 || !!onaddchip || !!chipsNote || (dragging && (dragRef || dropHint)));
</script>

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
		aria-label={work ? "Start work" : "Message composer"}
		data-field="box"
		data-composer-mode-now={work ? mode : undefined}
		data-composer-dropping={dragging ? (dragRef || dropHint ? "ref" : "files") : undefined}
		ondragenter={dragenter}
		ondragover={dragover}
		ondragleave={dragleave}
		ondrop={drop}
		class={cx(
			"@container relative flex flex-none flex-col rounded-panel border transition-colors duration-150",
			dragging ? (dragRef || dropHint ? "border-accent-text bg-surface" : "border-dashed border-focus bg-accent-subtle") : "border-line-strong bg-surface",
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
		{#if dragging && (dragRef || dropHint) && dropText}
			<div class="m-2.5 mb-0 flex items-start gap-2 rounded-control border border-line bg-surface p-2.5 shadow-overlay" role="status" data-composer-drop-text>
				<Icon name="link" size={16} class="mt-0.5 flex-none text-fg-muted" />
				<span class="flex min-w-0 flex-col"><span class="text-small font-semibold text-fg">{dropText.title}</span>{#if dropText.body}<span class="text-small text-fg-muted">{dropText.body}</span>{/if}</span>
			</div>
		{/if}
		{#if showChips || roundChip}
			<div class="flex flex-wrap items-center gap-1.5 px-2.5 pt-2.5">
				{#if roundChip}<span class="inline-flex h-7 flex-none items-center gap-1.5 rounded-control border border-line bg-bg px-2 text-small text-fg" data-composer-round><Icon name="grid" size={13} class="text-fg-muted" />{roundChip}</span>{/if}
				{#if showChips}<ComposerChips {chips} onremove={onremovechip} onadd={onaddchip} addLabel={addChipLabel} {onbranch} note={chipsNote} dropping={dragging && (dragRef || dropHint)} {disabled} />{/if}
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
			{placeholder}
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
			class="box-border w-full resize-none overflow-y-auto border-none bg-transparent px-2.5 pb-1 pt-2.5 text-body text-fg outline-none placeholder:text-fg-muted"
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

		{#if work && specify?.open && mode === "prototype"}
			<div class="px-2.5 pt-1.5">
				<SpecifyPrefs prefs={specify.prefs} summary={specify.summary} onchange={specify.onchange} />
			</div>
		{/if}

		{#if work && mode === "goal" && specify?.open}
			<!-- The goal's prefs: the board it and goal.md are made on, and its agent. -->
			<div class="mx-2.5 mt-1.5 flex flex-col gap-2 rounded-control border border-line bg-bg p-2.5" data-composer-goal-specify>
				<span class="text-small font-semibold text-fg">For this goal</span>
				{#if target}
					<div class="flex items-center gap-2">
						<span class="w-[86px] flex-none text-small text-fg-muted">Made on</span>
						<WorkTarget value={target.value} options={target.options} onchange={target.onchange} {disabled} />
					</div>
				{/if}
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

		{#if work && onmode}
			<!-- What to start, and where the project goes. -->
			<div class="flex flex-wrap items-center gap-2 px-2.5 pt-2" data-composer-work-row>
				<WorkModes {modes} {mode} {onmode} {disabled} />
				<span class="flex-1"></span>
				{#if mode === "goal" && onautonomy}<GoalAutonomy value={autonomy} onchange={onautonomy} {disabled} />
				{:else if target && (mode === "work" || mode === "prototype" || mode === "investigate")}<WorkTarget value={target.value} options={target.options} onchange={target.onchange} {disabled} />{/if}
			</div>
		{/if}

		<div class={cx("flex flex-none flex-wrap items-center gap-1.5 p-1.5", work && "mx-1 mt-2 border-t border-line pt-2")} data-composer-toolbar>
			<button
				bind:this={attachButton}
				type="button"
				{disabled}
				class={cx(tool, attachMenu && "bg-surface-active text-fg")}
				aria-label="Attach"
				title="Attach files, a workspace file, a board or a repository"
				aria-haspopup="menu"
				aria-expanded={attachMenu}
				data-composer-attach
				onclick={() => (sources.length > 1 || (attachItems.length > 0 && onattachitem) ? (attachMenu = !attachMenu) : picker?.click())}
			>
				<Icon name="paperclip" size={16} /><span class="@max-sm:hidden">Attach</span><Icon name="chevron-down" size={12} class="@max-sm:hidden" />
			</button>
			<input bind:this={picker} type="file" multiple class="hidden" tabindex="-1" aria-hidden="true" data-composer-picker onchange={picked} />
			{#if attachMenu}<ComposerAttachMenu anchor={attachButton ?? null} {sources} items={attachItems} hereLabel={attachHere} onitem={onattachitem} onclose={() => (attachMenu = false)} />{/if}
			{#if canMention}
				<button type="button" {disabled} class={cx(tool, "w-8 justify-center px-0")} aria-label="Add with @" title="Add a doc, a block, a repository or a file (@)" data-composer-mention onclick={() => void startMention()}>@</button>
			{/if}
			{#if dictation}<DictationButton listening={dictation.listening} supported={dictation.supported} busy={dictation.busy} {disabled} onclick={dictation.ontoggle} />{/if}
			{#if modelLabel !== undefined && onpickmodel}
				<button
					type="button"
					{disabled}
					aria-haspopup="dialog"
					title="Choose the agent and model"
					data-composer-model
					onclick={(e) => onpickmodel(e.currentTarget)}
					class="inline-flex h-8 min-w-0 max-w-[200px] items-center gap-1 truncate rounded-control border border-line bg-transparent px-2.5 text-small text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg"
				>
					<span class="min-w-0 truncate">{modelLabel}</span><Icon name="chevron-down" size={12} class="flex-none" />
				</button>
			{/if}
			<div class="flex-1"></div>
			{#if work && (mode === "prototype" || mode === "goal") && specify}
				<button type="button" class={cx(secondary, specify.open && "bg-surface-active")} aria-expanded={specify.open} data-composer-specify-toggle onclick={() => specify.ontoggle(!specify.open)}><Icon name="sliders" size={14} />Specify</button>
			{/if}
			{#if work && mode === "work" && onspecfirst}<SpecFirstToggle checked={specFirst} onchange={onspecfirst} {disabled} line={false} />{/if}
			{#if usage}<UsageMeter totals={usage.totals} windows={usage.windows} observedAt={usage.observedAt} now={usage.now} open={usage.open} ontoggle={usage.ontoggle} account={usage.account} placement="top-end" />{/if}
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
			{:else if work}
				<button
					type="button"
					disabled={!canSend}
					title={blocked ?? undefined}
					aria-keyshortcuts="Meta+Enter"
					class="inline-flex h-9 flex-none items-center gap-2 rounded-control border-none bg-accent px-3 text-small font-semibold text-accent-contrast transition-[filter] duration-150 enabled:hover:brightness-95 disabled:cursor-not-allowed disabled:bg-surface-hover disabled:text-fg-muted"
					data-composer-send
					data-composer-submit={mode}
					onclick={onsend}
				>
					{#if sending}<Spinner size={12} />{:else if mode === "goal"}<Icon name="target" size={14} />{/if}{editing ? "Save" : workAction(mode, specFirst)}<span class="text-small font-medium opacity-70 @max-sm:hidden">⌘↵</span>
				</button>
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
		{#if work && (blocked || line || (mode === "work" && onspecfirst) || mode === "goal")}
			<p class={cx("m-0 px-3 pb-2 text-small", blocked ? "text-warn-text" : "text-fg-muted")} role={blocked ? "status" : undefined} data-composer-line>{#if blocked}{blocked}{:else if line}{@render line()}{:else if mode === "goal"}{GOAL_LINE}{:else}{specFirstLine(specFirst)}{/if}</p>
		{/if}
	</div>
	{#if reads}<p class="m-0 px-0.5 text-small text-fg-muted" data-composer-reads><Icon name={reads.icon} size={13} class="mr-1 inline-block align-[-2px]" />Reads <b class="font-medium text-fg">{reads.what}</b>.{#if reads.rest}{" "}{reads.rest}{/if}</p>{/if}
	{#if statusLine}<p class="m-0 flex items-center gap-1.5 px-1 text-small text-fg-muted" role="status" data-composer-sending><Spinner size={10} />{statusLine}</p>{/if}
</div>
