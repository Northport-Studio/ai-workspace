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
	import ComposerSuggest from "../app/ComposerSuggest.svelte";
	import DictationButton from "../app/DictationButton.svelte";
	import { applySuggestion, suggestionsFor, type ComposerCommand, type ComposerSuggestion } from "../app/composer-assist.ts";

	interface Props {
		value: string;
		placeholder?: string;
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

	let { value, placeholder = "What should this project do?", attachments, oninput, onformat, onattach, onfiles, onremoveattachment, commands = [], files = [], onmention, dictation }: Props = $props();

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

	const TOOL = "rounded-[5px] border-none bg-transparent px-[8px] py-[4px] text-[12px] font-semibold text-fg-3 transition-colors duration-100 hover:bg-hover-2 hover:text-fg";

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
	class={cx("relative flex flex-col rounded-[11px] border bg-input transition-colors duration-100 focus-within:border-accent/70", dragging ? "border-accent/45" : "border-line-3")}
	role="group"
	aria-label="Instructions"
	ondragover={dragover}
	ondragleave={() => (dragging = false)}
	ondrop={drop}
>
	<div class="flex gap-[2px] border-b border-line-faint px-[6px] py-[5px]" role="toolbar" aria-label="Formatting">
		<button type="button" class={TOOL} aria-label="Bold" title="Bold" onclick={() => format("bold")}>B</button>
		<button type="button" class={cx(TOOL, "italic")} aria-label="Italic" title="Italic" onclick={() => format("italic")}>I</button>
		<button type="button" class={TOOL} onclick={() => format("list")}>• List</button>
		<button type="button" class={TOOL} onclick={() => format("mention")}>@ Block</button>
		<button type="button" class={TOOL} onclick={() => onattach()}>📎 Attach</button>
		{#if dictation}
			<span class="flex-1"></span>
			<DictationButton listening={dictation.listening} supported={dictation.supported} busy={dictation.busy} onclick={dictation.ontoggle} />
		{/if}
	</div>
	{#if items.length > 0}
		<ComposerSuggest {items} {active} id={listId} placement="below" onpick={(item) => void pick(item)} onhover={(i) => (active = i)} />
	{/if}
	<textarea
		bind:this={field}
		rows="6"
		{placeholder}
		{value}
		aria-label="Instructions"
		aria-autocomplete={commands.length || files.length ? "list" : undefined}
		aria-controls={items.length > 0 ? listId : undefined}
		aria-activedescendant={items.length > 0 ? `${listId}-${active}` : undefined}
		class="box-border w-full resize-none border-none bg-transparent p-[11px] text-[13.5px] leading-[1.6] text-fg outline-none placeholder:text-fg-4"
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
		<div class="flex flex-wrap gap-[5px] px-[10px] pb-[10px]">
			{#each attachments as attachment (attachment.id)}
				<span class="flex items-center gap-[6px] rounded-[5px] bg-hover py-[3px] pr-[4px] pl-[8px] font-mono text-[11px] text-fg-2">
					<span class="max-w-[220px] truncate">📎 {attachment.name}</span>
					{#if attachment.progress !== undefined && attachment.progress < 1}
						<span class="text-fg-5">{Math.round(attachment.progress * 100)}%</span>
					{/if}
					<button type="button" class="border-none bg-transparent px-[3px] py-0 font-sans text-[13.33px] text-inherit hover:text-fg" aria-label="Remove {attachment.name}" onclick={() => onremoveattachment(attachment.id)}>×</button>
				</span>
			{/each}
		</div>
	{/if}
</div>
