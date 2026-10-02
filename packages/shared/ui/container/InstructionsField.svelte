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
	import Icon from "../Icon.svelte";
	import { tick } from "svelte";
	import { cx } from "../cx.ts";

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
	}

	let { value, placeholder = "What should this container do?", attachments, oninput, onformat, onattach, onfiles, onremoveattachment }: Props = $props();

	let field = $state<HTMLTextAreaElement>();
	let dragging = $state(false);

	const TOOL = "rounded-[5px] border-none bg-transparent px-[8px] py-[4px] text-[12px] font-semibold text-fg-3 transition-colors duration-100 hover:bg-hover-2 hover:text-fg";

	async function format(kind: FormatKind) {
		if (!field) return;
		const result = applyFormat(value, field.selectionStart, field.selectionEnd, kind);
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
	class={cx("flex flex-col rounded-[11px] border bg-input transition-colors duration-100 focus-within:border-accent/70", dragging ? "border-accent/45" : "border-line-3")}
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
		<button type="button" class={TOOL} onclick={() => onattach()}><span class="inline-flex items-center gap-[5px]"><Icon name="paperclip" size={12} />Attach</span></button>
	</div>
	<textarea
		bind:this={field}
		rows="6"
		{placeholder}
		{value}
		aria-label="Instructions"
		class="box-border w-full resize-none border-none bg-transparent p-[11px] text-[13.5px] leading-[1.6] text-fg outline-none"
		oninput={(e) => oninput(e.currentTarget.value)}
		onpaste={paste}
	></textarea>
	{#if attachments.length}
		<div class="flex flex-wrap gap-[5px] px-[10px] pb-[10px]">
			{#each attachments as attachment (attachment.id)}
				<span class="flex items-center gap-[6px] rounded-[5px] bg-hover py-[3px] pr-[4px] pl-[8px] font-mono text-[11px] text-fg-2">
					<Icon name="paperclip" size={11} class="flex-none" /><span class="max-w-[220px] truncate">{attachment.name}</span>
					{#if attachment.progress !== undefined && attachment.progress < 1}
						<span class="text-fg-5">{Math.round(attachment.progress * 100)}%</span>
					{/if}
					<button type="button" class="border-none bg-transparent px-[3px] py-0 text-inherit hover:text-fg" aria-label="Remove {attachment.name}" onclick={() => onremoveattachment(attachment.id)}>×</button>
				</span>
			{/each}
		</div>
	{/if}
</div>
