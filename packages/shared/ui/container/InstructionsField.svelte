<script lang="ts" module>
	export type FormatKind = "bold" | "italic" | "list" | "mention";

	export interface InstructionsAttachment {
		id: string;
		name: string;
		/** Upload progress from 0 to 1; leave undefined once uploaded. */
		progress?: number;
	}

	export interface FormatResult {
		value: string;
		selectionStart: number;
		selectionEnd: number;
	}

	/**
	 * Applies a toolbar format to a plain-text value: wraps the selection in
	 * `**` / `_` (inserting a placeholder word when nothing is selected),
	 * prefixes the selected lines with `- `, or inserts `@` at the caret.
	 */
	export function applyFormat(value: string, selectionStart: number, selectionEnd: number, kind: FormatKind): FormatResult {
		const start = Math.max(0, Math.min(selectionStart, selectionEnd, value.length));
		const end = Math.min(value.length, Math.max(selectionStart, selectionEnd));
		const before = value.slice(0, start);
		const picked = value.slice(start, end);
		const after = value.slice(end);

		if (kind === "bold" || kind === "italic") {
			const mark = kind === "bold" ? "**" : "_";
			const inner = picked || kind;
			return { value: before + mark + inner + mark + after, selectionStart: start + mark.length, selectionEnd: start + mark.length + inner.length };
		}
		if (kind === "mention") {
			return { value: `${before}@${after}`, selectionStart: start + 1, selectionEnd: start + 1 };
		}
		// list: prefix every line the selection touches
		const lineStart = value.lastIndexOf("\n", start - 1) + 1;
		const nextBreak = value.indexOf("\n", end);
		const lineEnd = nextBreak === -1 ? value.length : nextBreak;
		const block = value
			.slice(lineStart, lineEnd)
			.split("\n")
			.map((line) => (line.startsWith("- ") ? line : `- ${line}`))
			.join("\n");
		const next = value.slice(0, lineStart) + block + value.slice(lineEnd);
		if (start === end) {
			const caret = start + (next.length - value.length);
			return { value: next, selectionStart: caret, selectionEnd: caret };
		}
		return { value: next, selectionStart: lineStart, selectionEnd: lineStart + block.length };
	}
</script>

<script lang="ts">
	import { tick } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import ComposerSuggest from "../app/ComposerSuggest.svelte";
	import DictationButton from "../app/DictationButton.svelte";
	import { applySuggestion, suggestionsFor, type ComposerCommand, type ComposerSuggestion } from "../app/composer-assist.ts";

	interface Props {
		value: string;
		placeholder?: string;
		/** The field takes the focus when its dialog opens. */
		autofocus?: boolean;
		attachments: InstructionsAttachment[];
		oninput: (value: string) => void;
		/** Fired after a toolbar format was applied; the new value has already gone out through `oninput`. */
		onformat?: (kind: FormatKind) => void;
		/** The Attach button: open a file picker. */
		onattach: () => void;
		/** Files pasted into or dropped on the field. */
		onfiles: (files: File[]) => void;
		onremoveattachment: (id: string) => void;
		/** Offered when the text starts with `/`. */
		commands?: ComposerCommand[];
		/** Paths offered after `@`. */
		files?: string[];
		/** An `@file` was picked from the list. */
		onmention?: (path: string) => void;
		/** The mic button; left out, there is none. */
		dictation?: { listening: boolean; supported: boolean; busy?: boolean; ontoggle: () => void };
	}

	let { value, placeholder = "What should this project do?", autofocus = false, attachments, oninput, onformat, onattach, onfiles, onremoveattachment, commands = [], files = [], onmention, dictation }: Props = $props();

	// ── /commands and @files ────────────────────────────────────────────
	const uid = $props.id();
	const listId = `instructions-suggest-${uid}`;
	let caret = $state(0);
	let active = $state(0);
	/** Escape closed the list; typing opens it again. */
	let dismissed = $state(false);
	const items = $derived(dismissed ? [] : suggestionsFor(value, caret, commands, files));
	$effect(() => {
		void items.length;
		active = 0;
	});

	async function pick(item: ComposerSuggestion) {
		const next = applySuggestion(value, caret, item);
		oninput(next.value);
		if (item.kind === "file") onmention?.(item.path);
		next.run?.();
		await tick();
		field?.focus();
		field?.setSelectionRange(next.caret, next.caret);
		caret = next.caret;
	}

	function keydown(event: KeyboardEvent) {
		if (items.length === 0 || event.isComposing) return;
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			active = (active + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
		} else if ((event.key === "Enter" && !event.metaKey && !event.ctrlKey) || event.key === "Tab") {
			event.preventDefault();
			event.stopPropagation();
			void pick(items[active]!);
		} else if (event.key === "Escape") {
			// Only the list closes, not the dialog around the field.
			event.preventDefault();
			event.stopPropagation();
			dismissed = true;
		}
	}

	let field = $state<HTMLTextAreaElement>();
	let dragging = $state(false);

	const TOOL = "flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-control border-none bg-transparent px-2 text-small font-medium text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg";

	async function format(kind: FormatKind) {
		if (!field) return;
		const result = applyFormat(value, field.selectionStart, field.selectionEnd, kind);
		// "@ Block" names a block: the file list is not wanted for it.
		dismissed = true;
		oninput(result.value);
		onformat?.(kind);
		await tick();
		field.focus();
		field.setSelectionRange(result.selectionStart, result.selectionEnd);
	}

	function paste(event: ClipboardEvent) {
		const files = [...(event.clipboardData?.files ?? [])];
		if (!files.length) return;
		event.preventDefault();
		onfiles(files);
	}

	function drop(event: DragEvent) {
		event.preventDefault();
		dragging = false;
		const files = [...(event.dataTransfer?.files ?? [])];
		if (files.length) onfiles(files);
	}

	function dragover(event: DragEvent) {
		if (!event.dataTransfer?.types.includes("Files")) return;
		event.preventDefault();
		dragging = true;
	}
</script>

<div
	class={cx("relative flex flex-col rounded-control border bg-surface transition-colors duration-150 focus-within:border-focus has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-focus", dragging ? "border-focus bg-accent-subtle" : "border-gray-9")}
	role="group"
	aria-label="Instructions"
	ondragover={dragover}
	ondragleave={() => (dragging = false)}
	ondrop={drop}
>
	<div class="flex gap-0.5 border-b border-line p-1" role="toolbar" aria-label="Formatting">
		<button type="button" class={TOOL} aria-label="Bold" data-tip="Bold" onclick={() => format("bold")}><span class="font-bold">B</span></button>
		<button type="button" class={cx(TOOL, "italic")} aria-label="Italic" data-tip="Italic" onclick={() => format("italic")}>I</button>
		<button type="button" class={TOOL} onclick={() => format("list")}><Icon name="list" size={16} />List</button>
		<button type="button" class={TOOL} onclick={() => format("mention")}>@ Block</button>
		<button type="button" class={TOOL} onclick={() => onattach()}><Icon name="paperclip" size={16} />Attach</button>
		{#if dictation}
			<span class="flex-1"></span>
			<DictationButton listening={dictation.listening} supported={dictation.supported} busy={dictation.busy} onclick={dictation.ontoggle} />
		{/if}
	</div>
	{#if items.length > 0}
		<ComposerSuggest {items} {active} id={listId} placement="below" onpick={(item) => void pick(item)} onhover={(i) => (active = i)} />
	{/if}
	<textarea
		data-autofocus={autofocus || undefined}
		bind:this={field}
		rows="6"
		{placeholder}
		{value}
		aria-label="Instructions"
		aria-autocomplete={commands.length || files.length ? "list" : undefined}
		aria-controls={items.length > 0 ? listId : undefined}
		aria-activedescendant={items.length > 0 ? `${listId}-${active}` : undefined}
		class="box-border w-full resize-none border-none bg-transparent px-3 py-2 text-body text-fg outline-none! placeholder:text-fg-muted"
		oninput={(e) => {
			dismissed = false;
			caret = e.currentTarget.selectionStart;
			oninput(e.currentTarget.value);
		}}
		onkeydown={keydown}
		onkeyup={(e) => !["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key) && (caret = e.currentTarget.selectionStart)}
		onclick={(e) => (caret = e.currentTarget.selectionStart)}
		onblur={() => (dismissed = true)}
		onfocus={(e) => {
			dismissed = false;
			caret = e.currentTarget.selectionStart;
		}}
		onpaste={paste}
	></textarea>
	{#if attachments.length}
		<div class="flex flex-wrap gap-1.5 px-3 pb-3">
			{#each attachments as attachment (attachment.id)}
				<span class="flex h-8 items-center gap-1.5 rounded-control border border-line bg-bg-subtle pr-1 pl-2 text-small text-fg">
					<Icon name="paperclip" size={14} class="flex-none text-fg-muted" /><span class="max-w-[220px] truncate font-mono">{attachment.name}</span>
					{#if attachment.progress !== undefined && attachment.progress < 1}
						<span class="text-fg-muted">{Math.round(attachment.progress * 100)}%</span>
					{/if}
					<button type="button" class="grid h-6 w-6 place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg" aria-label="Remove {attachment.name}" onclick={() => onremoveattachment(attachment.id)}><Icon name="close" size={14} /></button>
				</span>
			{/each}
		</div>
	{/if}
</div>
