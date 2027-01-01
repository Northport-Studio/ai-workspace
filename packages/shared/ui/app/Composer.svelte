<script lang="ts" module>
	export type { ComposerAttachment, ComposerUsage, PlaceAttachables, PlaceRoom, QueuedMessage } from "./composer/composer-types.ts";
	export type { ComposerAttachFind, ComposerAttachItem, ComposerAttachSource } from "./composer/ComposerAttachMenu.svelte";
	export type { ComposerChip } from "./composer/ComposerChips.svelte";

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

	 * - `question` is what goes with an answer to an agent's question: a small field, its files and what was dragged in.
	 * - `comment` is a comment on anything, in a `field`, `inline` or `row` layout.
	 */
	import { tick } from "svelte";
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
	import { carriesItems } from "../dnd/clipboard.ts";
	import { CHAT_SCOPE_ICONS } from "./ChatHead.svelte";
	import { refsOfDrop, WORK_MODES } from "./composer/work.ts";
	import CommentField from "./composer/CommentField.svelte";
	import type { CommentProps, ComposerAttachment, ComposerProps } from "./composer/composer-types.ts";
	import { applySuggestion, currentMention, suggestionsFor, type ComposerSuggestion } from "./composer-assist.ts";
	import TokenField from "./composer/TokenField.svelte";
	import { editShown, insertToken, showText, toMarkup, toShown } from "./composer/tokens.ts";
	import ComposerAttachMenu, { type ComposerAttachFind, type ComposerAttachSource } from "./composer/ComposerAttachMenu.svelte";
	import ComposerChips, { type ComposerChip } from "./composer/ComposerChips.svelte";
	import ContextBudgetBar from "./composer/ContextBudgetBar.svelte";
	import ConversationRange from "./composer/ConversationRange.svelte";
	import PastedTextNotice from "./composer/PastedTextNotice.svelte";
	import ComposerAttachmentList from "./composer/ComposerAttachmentList.svelte";
	import { PastedText, pastedAttachment } from "./composer/pasted-text.svelte.ts";
	import SpecifyPrefs from "./composer/SpecifyPrefs.svelte";

	import Menu from "../controls/Menu.svelte";
	import ComposerPicker from "./composer/ComposerPicker.svelte";
	import ComposerModeMenu, { menuRow } from "./composer/ComposerModeMenu.svelte";
	import AgentLogo from "../resource/AgentLogo.svelte";
	import { workAction } from "./composer/work.ts";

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
		machine = null,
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
		onopenchip,
		range = null,
		onaddchip,
		addChipLabel,
		chipsNote,
		suggestedChips = [],
		onsuggestchip,
		budget = null,
		onbranch,
		accepts: acceptsProp,
		ondropdata: ondropdataProp,
		dropHint: dropHintProp = false,
		dropLabel: dropLabelProp,
		dictation,
		busy = null,
		busyText = "Your message waits until the computer's load comes down.",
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
		direct = false,
		ondirect,
		roundChip,
		specify = null,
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
	}: ComposerProps = $props();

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
						...(onrepository ? [{ id: "repository", label: "A repository", icon: "book-marked" as const, run: () => onrepository(attachButton!) }] : []),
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
		...(onaddchip || canMention ? [{ id: "context", label: "Add context", icon: "at-sign" as const, hint: "@", run: () => (onaddchip ? onaddchip(attachButton!) : void startMention()) }] : []),
		...attachFrom,
	]);
	const specOption = $derived(work && mode === "work" && !!onspecfirst);
	/** "Write a spec first" in the mode menu, under Project: offered whenever Project is, whatever mode is picked now. */
	const specItem = $derived(work && !!onspecfirst && modeItems.some((item) => item.value === "work"));
	const specOn = $derived(mode === "work" && specFirst);
	const directItem = $derived(work && !!ondirect && modeItems.some((item) => item.value === "work"));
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
		const end = showText(next).shown.length;
		field?.focus();
		field?.setSelectionRange(end, end);
		caret = end;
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
	/** Places in the box (`caret`) are places in this shown text, where each reference is one `@Label` chip. */
	const shown = $derived(showText(value));
	let caret = $state(0);
	let active = $state(0);
	/** Escape closed the list; typing opens it again. */
	let dismissed = $state(false);
	const items = $derived(dismissed || disabled ? [] : suggestionsFor(shown.masked, caret, commands, onmention ? files : [], onmentionref ? mentions : []));
	$effect(() => {
		void items.length;
		active = 0;
	});

	function track(target: HTMLTextAreaElement) {
		caret = target.selectionStart;
	}

	/** The text with `item` picked: a ref that has a reference is written in as a chip, the rest as before. */
	function withSuggestion(item: ComposerSuggestion): { value: string; caret: number; run?: () => void } {
		const mention = item.kind === "ref" && item.ref.reference ? currentMention(shown.masked, caret) : null;
		const made = mention && item.kind === "ref" && item.ref.reference ? insertToken(value, mention.start, caret, item.ref.reference) : null;
		if (made) return { value: made.markup, caret: made.caret };
		const next = applySuggestion(value, toMarkup(shown, caret), item);
		return { ...next, caret: toShown(showText(next.value), next.caret) };
	}

	async function pick(item: ComposerSuggestion) {
		const next = withSuggestion(item);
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
		// A thing copied in the app (a row, a tab, a block) does what dropping it here does.
		const data = event.clipboardData;
		if (!disabled && carriesItems(data) && ondropdata && accepts?.([...data!.types])) {
			event.preventDefault();
			ondropdata(data!);
			return;
		}
		const pasted = [...(event.clipboardData?.files ?? [])];
		if (pasted.length > 0) {
			event.preventDefault();
			onattach(pasted);
			return;
		}
		// Long text goes in as a file, when there is somewhere to attach it.
		const file = onattachProp ? pastedText.take(event, field, shown.shown, pasteText) : null;
		if (!file) return;
		event.preventDefault();
		onattach([file]);
	}

	/** "Insert as text": the converted paste comes off the attachments and goes back where it was pasted. */
	async function insertPasted() {
		const name = pastedText.notice?.name;
		const back = pastedText.inserted(shown.shown);
		if (!name || !back) return;
		const next = editShown(value, back.value, back.caret);
		const chip = pastedAttachment(attachments, name);
		if (chip) onremoveattachment(chip.id);
		oninput(next.markup);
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
	const tool = "inline-flex h-8 flex-none items-center gap-1.5 rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg disabled:opacity-60";
	const secondary = "flex h-8 flex-none items-center gap-1.5 rounded-(--r-2) border border-line-strong bg-(--panel) px-3 text-(length:--text-sm)/(--lh) font-medium text-fg transition-colors duration-150 enabled:hover:bg-(--hover) disabled:opacity-60";
	const showChips = $derived(chips.length > 0 || !!chipsNote || suggestedChips.length > 0 || (!work && (!!onaddchip || (dragging && (dragRef || dropHint)))));
</script>

{#snippet assistButtons(cls: string)}
	<!-- @ and /: the same two in every composer's bar (the chat's and the start box's); a comment's field has its own row. -->
	{#if canMention}
		<button type="button" {disabled} class={cls} aria-label="Add with @" title="Add a doc, a block, a repository or a file (@)" data-composer-mention onclick={() => void startMention()}><Icon name="at-sign" size={16} /></button>
	{/if}
	{#if commands.length > 0}
		<button type="button" {disabled} class={cls} aria-label="Commands" title="Commands (/)" data-composer-slash onclick={() => void startCommand()}>/</button>
	{/if}
{/snippet}

{#snippet workBar()}
	<!-- The start composer's bar: + (context and actions), what it starts, who works on it, where, then Start and its options. -->
	<div class="flex flex-none flex-wrap items-center gap-2 border-t border-line p-2 @sm:flex-nowrap @max-sm:gap-1 @max-sm:gap-y-1" data-composer-toolbar>
		<button
			bind:this={attachButton}
			type="button"
			{disabled}
			class={cx("inline-grid size-9 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-fg transition-colors duration-150 hover:bg-(--hover) disabled:opacity-50 max-sm:size-11", attachMenu && "bg-(--press) hover:bg-(--press)")}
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
		{@render assistButtons("inline-grid size-9 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-fg transition-colors duration-150 hover:bg-(--hover) disabled:opacity-50 max-sm:hidden")}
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
		{#if machine}
			<ComposerPicker icon="server" label={machine.label} ariaLabel="Runs on: {machine.label}" tip="Runs on" open={!!machine.open} {disabled} data-composer-machine="" onpick={machine.onpick} />
		{/if}
		{#if repository}
			<ComposerPicker icon="book-marked" label={repository.label} detail={repository.detail} ariaLabel="Repository: {repository.label}{repository.detail ? ` ${repository.detail}` : ''}" tip="Repository and branch" open={!!repository.open} {disabled} data-composer-repo="" onpick={repository.onpick} />
		{/if}
		</span>
		<span class="flex-1 @max-sm:hidden"></span>
		{#if dragging}<span class="min-w-0 shrink truncate px-1 text-(length:--text-sm)/(--lh) font-medium text-accent-text @max-sm:hidden" data-composer-drop-hint>{dropLabel ?? "Drop to add as context"}</span>{/if}
		{#if dictation}<span class="contents max-sm:hidden"><DictationButton listening={dictation.listening} supported={dictation.supported} busy={dictation.busy} {disabled} onclick={dictation.ontoggle} /></span>{/if}
		<span class="inline-flex flex-none @max-sm:flex-auto @max-sm:basis-full" data-composer-split>
			<button
				type="button"
				disabled={!canSend}
				title={blocked ?? undefined}
				aria-keyshortcuts="Meta+Enter"
				class={cx(
					"inline-flex h-9 flex-none items-center justify-center gap-2 border-none bg-accent px-3 text-(length:--text-sm)/(--lh) font-semibold text-accent-contrast transition-colors duration-150 enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-(--press) disabled:text-(--text-2) @max-sm:flex-1 max-sm:h-11",
					startOptions ? "rounded-l-(--r-2)" : "rounded-(--r-2)",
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
						"inline-grid h-9 w-9 flex-none place-items-center rounded-r-(--r-2) border-y-0 border-l border-r-0 border-accent-contrast/30 bg-accent text-accent-contrast transition-colors duration-150 enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 max-sm:h-11 max-sm:w-11",
						!canSend && "border-line bg-(--press) text-(--text-2) enabled:hover:bg-(--hover)",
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

{#snippet emptyRow()}
	<button type="button" role="menuitem" class={menuRow} disabled={disabled || !!blocked || sending} data-tip="The project and its worktrees, with no agent turn until your first message" data-composer-empty onclick={() => onempty?.()}>
		<Icon name="layers" size={16} class="flex-none" /><span class="min-w-0 flex-1">Create an empty project</span><span class="flex-none text-(--text-2)">⌘⇧↵</span>
	</button>
{/snippet}

{#snippet box()}
<div class="flex min-w-0 flex-col gap-1.5" data-composer={variant}>
	{#if busy}
		<div class="flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-composer-busy>
			<Status tone="warn" label={busy} />
			<span class="min-w-0 truncate">{busyText}</span>
		</div>
	{/if}
	{#if queued.length > 0}<div data-composer-queued><QueuedMessages {queued} {onremovequeued} {onclearqueued} {onsteerqueued} {oneditqueued} /></div>{/if}

	{#if editing}
		<div class="flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-composer-editing>
			<Icon name="pencil" size={14} class="flex-none" /><span class="min-w-0 truncate">Editing queued message</span><span aria-hidden="true">·</span>
			{#if oncanceledit}<button type="button" onclick={oncanceledit} class="min-h-6 flex-none rounded-(--r-2) border-none bg-transparent px-1 text-(length:--text-sm)/(--lh) font-medium text-(--text-2) underline-offset-2 hover:text-fg hover:underline">Cancel</button>{/if}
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
			"@container relative flex flex-none flex-col rounded-(--r-3) border border-(--text-3) has-[[data-composer-text]:focus]:focus-ring has-[[data-composer-text]:focus]:outline-offset-2",
			dragging ? "bg-accent-subtle outline-2 outline-offset-2 outline-accent outline-dashed" : "bg-(--panel)",
			disabled && "opacity-60",
		)}
	>
		{#if head}{@render head()}{/if}
		{#if banner}<div class="px-2.5 pt-2">{@render banner()}</div>{/if}
		{#if range}<div class="px-2.5 pt-2.5"><ConversationRange {...range} /></div>{/if}
		{#if offline}
			<p class="m-2.5 mb-0 flex items-center gap-2 rounded-(--r-2) bg-warn-bg px-2.5 py-1.5 text-(length:--text-sm)/(--lh) text-warn-text" role="status" data-composer-offline><Icon name="info" size={14} />Offline: kept as a draft, sent when you're back</p>
		{:else if resending}
			<p class="m-2.5 mb-0 flex items-center gap-2 rounded-(--r-2) bg-(--hover) px-2.5 py-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" role="status"><Spinner size={12} />Back online: sending the draft…</p>
		{/if}
		{#if showChips || roundChip}
			<div class="flex flex-wrap items-center gap-2 px-3 pt-3">
				{#if roundChip}<span class="inline-flex h-8 flex-none items-center gap-2 rounded-(--r-2) border border-(--text-3) bg-bg-subtle px-2 text-(length:--text-sm)/(--lh) text-fg" data-composer-round><Icon name="layout-grid" size={16} />{roundChip}</span>{/if}
				{#if showChips}<ComposerChips {chips} onremove={onremovechip} onopen={onopenchip} onadd={work ? undefined : onaddchip} addLabel={addChipLabel} {onbranch} note={chipsNote} suggested={suggestedChips} onsuggest={onsuggestchip} dropping={!work && dragging && (dragRef || dropHint)} {dropLabel} {disabled} />{/if}
			</div>
			{#if budget && chips.length > 0}<ContextBudgetBar used={budget.used} budget={budget.limit} partial={budget.partial} class="px-3 pt-2" />{/if}
		{/if}
		{#if items.length > 0}
			<ComposerSuggest {items} {active} id={listId} onpick={(item) => void pick(item)} onhover={(i) => (active = i)} />
		{/if}
		<TokenField
			onfield={(el) => (field = el)}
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
			oninput={(next, el) => {
				dismissed = false;
				pastedText.dismiss();
				track(el);
				oninput(next);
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
			class={cx("box-border min-h-11 w-full resize-none overflow-y-auto border-none bg-transparent text-(length:--text-md)/(--lh) text-fg outline-none placeholder:text-(--text-2)", work ? "px-4 py-3" : "px-3 pb-1 pt-2.5")}
		/>

		{#if attachments.length > 0}
			<ComposerAttachmentList {attachments} onremove={onremoveattachment} onretry={onretryattachment} />
			{#if failed > 0}<p class="m-0 px-2.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-composer-uploads-note>The message can still be sent; failed files stay out.</p>{/if}
		{/if}
		<PastedTextNotice notice={pastedText.notice} oninsert={() => void insertPasted()} class="px-3 pb-0.5 pt-1" />

		{#if work && specify?.open && mode === "prototype"}
			<div class="px-2.5 pt-1.5">
				<SpecifyPrefs prefs={specify.prefs} summary={specify.summary} onchange={specify.onchange} />
			</div>
		{/if}

		{#if work && mode === "prototype" && specify}
			<!-- What only a prototype asks for: its Specify. -->
			<div class="flex flex-wrap items-center gap-2 px-3 pt-2" data-composer-work-row>
				<button type="button" class={cx(secondary, specify.open && "bg-(--press)")} aria-expanded={specify.open} data-composer-specify-toggle onclick={() => specify.ontoggle(!specify.open)}><Icon name="sliders-horizontal" size={14} />Specify</button>
				<span class="flex-1"></span>
			</div>
		{/if}

		{#if work}{@render workBar()}{:else}
		<div class="flex flex-none flex-wrap items-center gap-1.5 p-1.5" data-composer-toolbar>
			<button
				bind:this={attachButton}
				type="button"
				{disabled}
				class={cx(tool, "w-8 justify-center px-0", attachMenu && "bg-(--press) text-fg")}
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

			{@render assistButtons(cx(tool, "w-8 justify-center px-0"))}
			{#if dictation}<DictationButton listening={dictation.listening} supported={dictation.supported} busy={dictation.busy} {disabled} onclick={dictation.ontoggle} />{/if}
			<div class="flex-1"></div>

			{#if usage?.context?.value != null}<UsageRing value={usage.context.value} label="Context in this chat" onclick={(event) => (usageAnchor = usageAnchor ? null : (event.currentTarget as HTMLElement))} data-usage-context={usage.context.value} />{/if}
			{#if usage?.plan?.value != null}<UsageRing value={usage.plan.value} label="Your subscription" name={usage.plan.name} onclick={(event) => (usageAnchor = usageAnchor ? null : (event.currentTarget as HTMLElement))} data-usage-meter={usage.plan.level} data-usage-percent={usage.plan.value} />{/if}
			{#if modelLabel !== undefined && onpickmodel}
				<ModelPill label={modelLabel} provider={modelProvider} {disabled} onpick={onpickmodel} data-composer-model />
			{/if}
			{#if machine}
				<ComposerPicker icon="server" label={machine.label} ariaLabel="Runs on: {machine.label}" tip="Runs on" open={!!machine.open} {disabled} data-composer-machine="" onpick={machine.onpick} />
			{/if}
			{#if working && editing}
				<button type="button" disabled={!canSend} onclick={onsend} title="Save the queued message; it keeps its place" class={secondary} data-composer-save>Save</button>
				{#if onstop}<button type="button" onclick={onstop} class={cx(secondary, "text-danger-text hover:bg-danger-bg @max-xs:px-2")} data-composer-stop><Icon name="square" size={16} class="@max-xs:hidden" />Stop</button>{/if}
			{:else if working}
				{#if canSend && onsteer}
					<button type="button" onclick={onsteer} aria-label="Steer" title="Push into the running turn: the agent reads it at its next step (⌘/Ctrl+Enter)" class={cx(secondary, "@max-sm:px-2")} data-composer-steer>
						<Icon name="corner-down-right" size={16} class="@sm:hidden" /><span class="@max-sm:hidden">Steer</span>
					</button>
				{/if}
				{#if canSend}
					<button type="button" onclick={onsend} aria-label="Queue" title="Queue this message to send when the turn ends" class={cx(secondary, "@max-sm:px-2")} data-composer-queue>
						<Icon name="send" size={16} class="@sm:hidden" /><span class="@max-sm:hidden">Queue</span>
					</button>
				{/if}
				{#if onstop}<button type="button" onclick={onstop} class={cx(secondary, "text-danger-text hover:bg-danger-bg @max-xs:px-2")} data-composer-stop><Icon name="square" size={16} class="@max-xs:hidden" />Stop</button>{/if}
			{:else if sendLabel}
				<button type="button" disabled={!canSend} onclick={onsend} class={secondary} data-composer-send>{editing ? "Save" : sendLabel}</button>
			{:else}
				<button
					type="button"
					disabled={!canSend}
					onclick={onsend}
					aria-label={editing ? "Save" : "Send"}
					title={editing ? "Save the queued message" : "Send (Enter)"}
					class="grid size-8 flex-none place-items-center rounded-(--r-2) border-none bg-accent text-accent-contrast transition-[filter] duration-150 enabled:hover:brightness-95 disabled:cursor-not-allowed disabled:bg-(--hover) disabled:text-(--text-2)"
					data-composer-send
				>
					<Icon name={editing ? "check" : "send"} size={16} />
				</button>
			{/if}
		</div>
		{/if}
	</div>
	{#if work && (blocked || line || note || hint)}
		<!-- What starting does, under the box: one short line. -->
		<p class={cx("m-0 flex items-start gap-2 px-1 text-(length:--text-sm)/(--lh)", blocked ? "text-warn-text" : "text-(--text-2)")} role={blocked ? "status" : undefined} data-composer-line>
			<Icon name={blocked ? "alert" : "branch"} size={16} class="mt-0.5 flex-none" />
			<span class="min-w-0">{#if blocked}{blocked}{:else if line}{@render line()}{:else if note}{note}{:else if hint}{hint}{/if}</span>
		</p>
	{/if}
	{#if statusLine}<p class="m-0 flex items-center gap-1.5 px-1 text-(length:--text-sm)/(--lh) text-(--text-2)" role="status" data-composer-sending><Spinner size={10} />{statusLine}</p>{/if}
</div>
{/snippet}

{#if small}
	<div data-composer={variant} class="contents">
		<CommentField {value} {placeholder} {label} {ariaLabel} {layout} {leading} {rows} {maxRows} {autofocus} {disabled} {enterSends} canSend={canSendProp} {oninput} {onsend} {oncancel} attachments={attachmentList as CommentProps["attachments"]} {onfiles} {pasteText} accepts={acceptsProp} ondropdata={ondropdataProp} {onremoveattachment} {onretryattachment} attachFind={attachFindProp} mentions={people} {onscreenshot} {commands} {suggestPlacement} {sendLabel} {data} {onfield} {actions} />
	</div>
{:else if room}
	<div class="flex min-w-0 flex-col gap-1.5" data-chat-drop data-place-composer={room.kind} use:canvasDrop={{ onover: (on) => (blocksOver = on), ondrop: (refs) => droppable && onrefs?.(refs) }}>
		{@render box()}
		{#if !roomShown}
			<p class="m-0 px-0.5 text-(length:--text-sm)/(--lh) leading-5 text-(--text-2)" data-chat-reads>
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
	<ComposerModeMenu anchor={modeAnchor} items={modeItems} {mode} {onmode} {specItem} {specOn} {onspecfirst} {directItem} {direct} {ondirect} onclose={() => (modeAnchor = null)} />
{/if}

{#if startAnchor}
	<Menu anchor={startAnchor} placement="bottom-end" width={300} label="More ways to start" onclose={() => (startAnchor = null)}>
		{#if startWays}
			<!-- Other ways to start the same text; Create an empty project stays in the + menu, Write a spec first in the mode menu. -->
			<button type="button" role="menuitem" class={menuRow} disabled={!canSend} data-composer-start-way="open" onclick={() => ((startAnchor = null), onsend())}>
				<Icon name="git-branch" size={16} class="flex-none" /><span class="min-w-0 flex-1">Start and open the project</span><span class="flex-none text-(--text-2)">⌘↵</span>
			</button>
			{#if onstay}
				<button type="button" role="menuitem" class={menuRow} disabled={!canSend} data-tip="The project starts; you stay on this page" data-composer-start-way="stay" onclick={() => ((startAnchor = null), onstay())}>
					<Icon name="eye" size={16} class="flex-none" /><span class="min-w-0 flex-1">Start and stay here</span><span class="flex-none text-(--text-2)">⌥↵</span>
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
