<script lang="ts">
	/*
	 * The one field a comment is written in, wherever it is: a canvas block's and the spec's threads, a prototype's
	 * pins and whole screen, a picture in the lightbox, the note under an agent's questions. Stateless: the text, the
	 * attachments and the people to tell come in as props; what happens goes out through callbacks.
	 *
	 * - It grows with its text (`TextArea`'s `autosize`) from `rows` to `maxRows`.
	 * - ⌘↵ (Ctrl+Enter) sends; with `enterSends`, Enter alone does too (Shift+Enter is a new line). Esc calls `oncancel`.
	 * - With `onfiles`, a file pasted or dropped on it attaches, and the paperclip picks one (or searches the workspace,
	 *   with `attachFind`). Something else dragged in (a sidebar row, a file from Files) goes to `ondropdata` when
	 *   `accepts` takes its types, the same props `Composer` has.
	 * - The attachments show as chips with their upload's progress, error and Retry.
	 * - `@` offers `mentions`: picking one writes `@Name`, which tells that person. With `attachFind`, it offers the
	 *   workspace's things too: picking one attaches it, as the paperclip's search does.
	 * - With `onscreenshot`, the paperclip's menu has "A screenshot"; with `commands`, `/` offers them. Its tool row
	 *   (paperclip, `@`, `/`) is the chat composer's, smaller.
	 *
	 * `field` is a bordered text field with the caller's buttons under it (`actions`); `inline` is one box with the
	 * paperclip and a send button inside it, as in a popover; `row` is one line: `leading`, the field, then `actions`.
	 * This is what `Composer` draws for its `comment` and `question` variants.
	 */
	import { tick, type Snippet } from "svelte";
	import Icon from "../../Icon.svelte";
	import IconButton from "../../IconButton.svelte";
	import TextArea from "../../TextArea.svelte";
	import ComposerSuggest from "../ComposerSuggest.svelte";
	import ComposerAttachMenu, { type ComposerAttachFind } from "./ComposerAttachMenu.svelte";
	import { suggestionsFor, currentMention, applySuggestion, type ComposerCommand, type ComposerRef, type ComposerSuggestion } from "../composer-assist.ts";
	import { dragKinds } from "../../dnd/item.ts";
	import { carriesItems } from "../../dnd/clipboard.ts";
	import { cx } from "../../cx.ts";
	import CommentAttachments from "../../comments/CommentAttachments.svelte";
	import PastedTextNotice from "./PastedTextNotice.svelte";
	import { PastedText, pastedAttachment, type PasteTextRule } from "./pasted-text.svelte.ts";
	import type { CommentAttachmentChip, CommentMention } from "../../comments/comment-item.ts";

	interface Props {
		value: string;
		placeholder?: string;
		/** A visible label over the field. */
		label?: string;
		/** Its accessible name without a visible label; the placeholder when left out. */
		ariaLabel?: string;
		layout?: "field" | "inline" | "row";
		/** Before the field, in the `row` layout: what the words are about. */
		leading?: Snippet;
		rows?: number;
		maxRows?: number;
		autofocus?: boolean;
		disabled?: boolean;
		/** Enter alone sends (a short reply in a popover); otherwise Enter is a new line and ⌘↵ sends. */
		enterSends?: boolean;
		/** Whether it may be sent now; by default when there are words or attachments and every upload is in. */
		canSend?: boolean;
		oninput: (value: string) => void;
		onsend: () => void;
		/** Esc in the field: stop replying, close the popover. Left out, Esc goes on to what is around it (a dialog). */
		oncancel?: () => void;
		/** What it has attached so far. */
		attachments?: CommentAttachmentChip[];
		/** Files picked, pasted or dropped. Left out, it attaches nothing. */
		onfiles?: (files: File[]) => void;
		/** Long pasted text becomes a `.txt` file given to `onfiles`: at `threshold` characters, or past `limit`. */
		pasteText?: PasteTextRule | null;
		/** Takes what is dragged over it besides files (a sidebar row, a block). */
		accepts?: (types: readonly string[]) => boolean;
		ondropdata?: (data: DataTransfer) => void;
		onremoveattachment?: (id: string) => void;
		onretryattachment?: (id: string) => void;
		/** The paperclip's search over the workspace's docs and blocks. */
		attachFind?: ComposerAttachFind | null;
		/** People `@` offers. */
		mentions?: CommentMention[];
		/** "A screenshot" in the paperclip's menu. */
		onscreenshot?: () => void;
		/** What `/` offers. */
		commands?: ComposerCommand[];
		/** Where `@`'s list opens. */
		suggestPlacement?: "above" | "below";
		/** The inline variant's send button. */
		sendLabel?: string;
		/** Set on the text box: `{ "data-screen-comment-field": true }`. */
		data?: Record<string, string | boolean | undefined>;
		/** Receives the text box, to focus it from outside (Reply). */
		onfield?: (field: HTMLTextAreaElement) => void;
		/** The field variant's buttons, under it. */
		actions?: Snippet;
	}

	let {
		value,
		placeholder,
		label,
		ariaLabel,
		layout = "field",
		leading,
		rows,
		maxRows = 8,
		autofocus = false,
		disabled = false,
		enterSends = false,
		canSend,
		oninput,
		onsend,
		oncancel,
		attachments = [],
		onfiles,
		pasteText = null,
		accepts,
		ondropdata,
		onremoveattachment,
		onretryattachment,
		attachFind = null,
		mentions = [],
		onscreenshot,
		commands = [],
		suggestPlacement = "below",
		sendLabel = "Send",
		data = {},
		onfield,
		actions,
	}: Props = $props();

	const inline = $derived(layout === "inline");
	const row = $derived(layout === "row");
	const uploading = $derived(attachments.some((a) => a.progress !== undefined && a.progress < 1 && !a.error));
	const failed = $derived(attachments.some((a) => !!a.error));
	const ready = $derived(!disabled && (canSend ?? ((!!value.trim() || attachments.length > 0) && !uploading && !failed)));

	let field = $state<HTMLTextAreaElement>();
	let picker = $state<HTMLInputElement>();
	let attachButton = $state<HTMLElement>();
	let attachMenu = $state(false);
	let dragDepth = $state(0);
	const sources = $derived([
		{ id: "device", label: "This device", icon: "upload" as const, hint: "Drop or paste", run: () => picker?.click() },
		...(onscreenshot ? [{ id: "screenshot", label: "A screenshot", icon: "image" as const, run: () => onscreenshot() }] : []),
	]);
	/** The paperclip opens its menu when there is more than this device to attach from. */
	const menu = $derived(!!attachFind || !!onscreenshot);
	/** What `@` names a thing by: kept apart from people's ids. */
	const THING = "thing:";

	// ── @ ──────────────────────────────────────────────────────────────
	const uid = $props.id();
	const listId = `comment-suggest-${uid}`;
	let caret = $state(0);
	let active = $state(0);
	let dismissed = $state(true);
	const refs = $derived<ComposerRef[]>([
		...mentions.map((m) => ({ id: m.id, label: m.label, group: `@${m.handle}` })),
		...(attachFind?.items ?? []).map((item) => ({ id: THING + item.id, label: item.label, group: item.badge, icon: item.icon })),
	]);
	const items = $derived(dismissed || disabled || (!refs.length && !commands.length) ? [] : suggestionsFor(value, caret, commands, [], refs));
	$effect(() => {
		void items.length;
		active = 0;
	});

	function track() {
		if (field) caret = field.selectionStart;
	}

	async function place(text: string, next: number) {
		oninput(text);
		await tick();
		field?.focus();
		field?.setSelectionRange(next, next);
		caret = next;
	}

	async function pick(item: ComposerSuggestion) {
		if (item.kind === "command") {
			const applied = applySuggestion(value, caret, item);
			await place(applied.value, applied.caret);
			applied.run?.();
			return;
		}
		if (item.kind !== "ref") return;
		const at = currentMention(value, caret);
		if (!at) return;
		const after = value.slice(caret).replace(/^\s+/, "");
		// A thing: the typed `@query` goes and the thing is attached.
		if (item.ref.id.startsWith(THING)) {
			await place(value.slice(0, at.start) + after, at.start);
			attachFind?.onpick(item.ref.id.slice(THING.length));
			return;
		}
		const person = mentions.find((m) => m.id === item.ref.id);
		if (!person) return;
		const token = `@${person.handle} `;
		await place(value.slice(0, at.start) + token + after, at.start + token.length);
	}

	/** The `@` and `/` buttons: the character goes in at the caret, and its list opens. */
	async function typeAt(char: "@" | "/") {
		const at = field?.selectionStart ?? value.length;
		const before = value.slice(0, at);
		const lead = char === "/" ? "" : before && !/\s$/.test(before) ? " " : "";
		if (char === "/") {
			dismissed = false;
			await place("/" + value, 1);
			return;
		}
		dismissed = false;
		await place(before + lead + "@" + value.slice(at), at + lead.length + 1);
	}

	function keydown(event: KeyboardEvent) {
		if (items.length > 0 && !event.isComposing) {
			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				event.stopPropagation();
				active = (active + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
				return;
			}
			if (event.key === "Enter" || event.key === "Tab") {
				event.preventDefault();
				event.stopPropagation();
				void pick(items[active]!);
				return;
			}
			if (event.key === "Escape") {
				// Only the list closes, not the popover or dialog around the field.
				event.preventDefault();
				event.stopPropagation();
				dismissed = true;
				return;
			}
		}
		if (event.key === "Escape") {
			if (!oncancel) return;
			event.preventDefault();
			event.stopPropagation();
			oncancel();
			return;
		}
		// The board's shortcuts and the arrows between screens are not for text being written here.
		event.stopPropagation();
		if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
		if (!(event.metaKey || event.ctrlKey) && !enterSends) return;
		event.preventDefault();
		if (ready) onsend();
	}

	// ── Files ──────────────────────────────────────────────────────────
	const typesOf = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])];
	const hasFiles = (event: DragEvent) => !disabled && !!onfiles && typesOf(event).includes("Files");
	const takesRef = (event: DragEvent) => !disabled && !hasFiles(event) && !!ondropdata && (accepts ? accepts(typesOf(event)) : dragKinds(typesOf(event)).items);
	const takes = (event: DragEvent) => hasFiles(event) || takesRef(event);

	function dragenter(event: DragEvent) {
		if (!takes(event)) return;
		event.preventDefault();
		event.stopPropagation();
		dragDepth += 1;
	}
	function dragover(event: DragEvent) {
		if (!takes(event)) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
	}
	function dragleave(event: DragEvent) {
		if (!takes(event)) return;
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
		const dropped = [...(event.dataTransfer?.files ?? [])];
		if (files && dropped.length) onfiles?.(dropped);
		else if (event.dataTransfer) ondropdata?.(event.dataTransfer);
	}
	const pastedText = new PastedText();

	function paste(event: ClipboardEvent) {
		// A thing copied in the app does what dropping it here does.
		const data = event.clipboardData;
		if (!disabled && carriesItems(data) && ondropdata && (accepts ? accepts([...data!.types]) : true)) {
			event.preventDefault();
			ondropdata(data!);
			return;
		}
		if (!onfiles) return;
		const pasted = [...(event.clipboardData?.files ?? [])];
		// Long text goes in as a file.
		const file = pasted.length ? null : pastedText.take(event, field, value, pasteText);
		if (!pasted.length && !file) return;
		event.preventDefault();
		onfiles(file ? [file] : pasted);
	}

	/** "Insert as text": the converted paste comes off the attachments and goes back where it was pasted. */
	async function insertPasted() {
		const name = pastedText.notice?.name;
		const next = pastedText.inserted(value);
		if (!name || !next) return;
		const chip = pastedAttachment(attachments.map((item) => ({ id: item.id, name: item.label })), name);
		if (chip) onremoveattachment?.(chip.id);
		oninput(next.value);
		await tick();
		field?.focus();
		field?.setSelectionRange(next.caret, next.caret);
	}
	function picked(event: Event & { currentTarget: HTMLInputElement }) {
		const chosen = [...(event.currentTarget.files ?? [])];
		event.currentTarget.value = "";
		if (chosen.length) onfiles?.(chosen);
	}

	const dropping = $derived(dragDepth > 0);
	const name = $derived(label ? undefined : (ariaLabel ?? placeholder));
</script>

<div
	class={cx("relative flex min-w-0", row ? "items-center gap-2" : "flex-col", inline ? "gap-2" : !row && "gap-1.5")}
	role="group"
	aria-label={label ?? ariaLabel ?? placeholder}
	data-comment-composer={layout}
	data-drop-over={dropping || undefined}
	ondragenter={dragenter}
	ondragover={dragover}
	ondragleave={dragleave}
	ondrop={drop}
>
	{#if label}<span class="text-(length:--text-sm)/(--lh) font-medium text-fg">{label}</span>{/if}
	{#if row && leading}{@render leading()}{/if}
	{#if inline && attachments.length}<CommentAttachments items={attachments} onremove={onremoveattachment} onretry={onretryattachment} />{/if}
	<div
		data-field="box"
		class={cx(
			"flex min-w-0 rounded-(--r-2) border bg-(--panel) transition-colors duration-150", row && "flex-1",
			inline ? "min-h-9 items-end gap-2 px-3 py-[5px] focus-within:border-accent" : "flex-col gap-1.5 px-3 py-2 focus-within:border-accent",
			dropping ? (inline ? "border-accent" : "border-dashed border-accent bg-accent-subtle") : inline ? "border-line-strong" : "border-(--text-3)",
			disabled && "opacity-60",
		)}
	>
		<div class="min-w-0 flex-1">
			<TextArea
				bare
				autosize
				rows={rows ?? (inline ? 1 : 2)}
				{maxRows}
				{value}
				{placeholder}
				{disabled}
				{autofocus}
				ariaLabel={name}
				class="block text-(length:--text-md)/(--lh) max-sm:min-h-11"
				data={{ ...data, "data-comment-text": true, "aria-autocomplete": refs.length ? "list" : undefined, "aria-controls": items.length ? listId : undefined, "aria-activedescendant": items.length ? `${listId}-${active}` : undefined, "aria-keyshortcuts": "Meta+Enter" }}
				onfield={(el) => {
					field = el;
					onfield?.(el);
				}}
				oninput={(text) => {
					dismissed = false;
					pastedText.dismiss();
					track();
					oninput(text);
				}}
				onkeydown={keydown}
				onkeyup={(e) => !["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key) && track()}
				onclick={track}
				onfocus={track}
				onblur={() => (dismissed = true)}
				onpaste={paste}
			/>
		</div>
		{#if !inline && attachments.length}<CommentAttachments items={attachments} onremove={onremoveattachment} onretry={onretryattachment} />{/if}
		{#if inline || onfiles}
			<span class={cx("flex flex-none items-center gap-1", !inline && "-mb-0.5 -mr-1.5 justify-end")}>
				{#if onfiles}
					<span class="contents" data-comment-attach bind:this={attachButton}><IconButton label="Attach a file, doc or block" size={24} {disabled} onclick={() => (menu ? (attachMenu = !attachMenu) : picker?.click())}><Icon name="paperclip" size={12} /></IconButton></span>
					{#if refs.length}<span class="contents" data-comment-mention><IconButton label="Name a person or add a thing (@)" size={24} {disabled} onclick={() => void typeAt("@")}><Icon name="at-sign" size={12} /></IconButton></span>{/if}
					{#if commands.length}<span class="contents" data-comment-commands><IconButton label="Commands (/)" size={24} {disabled} onclick={() => void typeAt("/")}><span class="text-xs">/</span></IconButton></span>{/if}
					<input bind:this={picker} type="file" multiple class="hidden" tabindex="-1" aria-hidden="true" data-comment-picker onchange={picked} />
					{#if attachMenu}<ComposerAttachMenu anchor={attachButton?.querySelector("button") ?? null} {sources} find={attachFind} onclose={() => (attachMenu = false)} />{/if}
				{/if}
				{#if inline}<IconButton label={sendLabel} size={24} disabled={!ready} onclick={onsend}><Icon name="send" size={12} /></IconButton>{/if}
			</span>
		{/if}
	</div>
	{#if onfiles}<PastedTextNotice notice={pastedText.notice} oninsert={() => void insertPasted()} />{/if}
	{#if items.length > 0}
		<ComposerSuggest {items} {active} id={listId} placement={suggestPlacement} onpick={(item) => void pick(item)} onhover={(i) => (active = i)} />
	{/if}
	{#if actions}{@render actions()}{/if}
</div>
