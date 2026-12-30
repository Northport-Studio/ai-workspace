<script lang="ts" module>
	export interface NotePreviewLine {
		/** `h` heading, `p` paragraph, `li` bullet, `ol` numbered item, `todo`, `quote`, `code` (a whole block, with its line breaks), `rule` divider, `row` of a table. */
		kind: "h" | "p" | "li" | "ol" | "todo" | "quote" | "code" | "rule" | "row";
		text: string;
		/** To-dos only. */
		done?: boolean;
		/** Numbered items only: the number it shows. */
		number?: number;
		/** Inside a list: 0 for an item of a list of the note itself, 1 for one nested under it. Text that continues an item has the item's depth. */
		depth?: number;
		/** Table rows only: the text of each cell. */
		cells?: string[];
		/** Table rows only: the header row. */
		header?: boolean;
	}

	/** Lines that are drawn as one thing: the items of a list (with what stands under them), the paragraphs of a quote, the rows of a table. */
	interface Group {
		kind: "list" | "quote" | "table" | "line";
		lines: NotePreviewLine[];
	}

	const groupOf = (line: NotePreviewLine): Group["kind"] => (line.depth !== undefined || line.kind === "li" || line.kind === "ol" || line.kind === "todo" ? "list" : line.kind === "quote" ? "quote" : line.kind === "row" ? "table" : "line");

	function grouped(lines: NotePreviewLine[]): Group[] {
		const out: Group[] = [];
		for (const line of lines) {
			const kind = groupOf(line);
			const last = out[out.length - 1];
			// A second header row starts the next table.
			if (last && kind !== "line" && last.kind === kind && !(kind === "table" && line.header)) last.lines.push(line);
			else out.push({ kind, lines: [line] });
		}
		return out;
	}

	/** Room for the widest number of a list, so its items line up: "10." needs more than "1.". */
	const numberWidth = (lines: NotePreviewLine[]): number => Math.max(1, ...lines.map((line) => (line.kind === "ol" ? String(line.number ?? 1).length : 0))) + 1;

	/** Each level of nesting moves an item this far in. */
	const INDENT_PX = 16;

	/** Height of one body line: 13px × 1.55. */
	const LINE_PX = 20.15;
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Tag from "../Tag.svelte";

	interface Props {
		/** Who wrote it, shown after the "Note" tag. */
		author: string;
		/** When it was made or last changed, e.g. `2 days ago`: shown after the author. */
		time?: string;
		/** Static content, rendered when no children are given. */
		preview?: NotePreviewLine[];
		/** Said, faint, in place of an empty `preview`: a new note's empty title and the line under it. */
		placeholders?: { title: string; body: string } | null;
		/** Clamp the body to this many text lines and fade the cut. */
		maxLines?: number;
		/** Rich-text editor content; replaces `preview`. */
		children?: Snippet;
		onpointerdown?: (event: PointerEvent) => void;
		ondblclick?: (event: MouseEvent) => void;
	}

	let { author, time, preview = [], placeholders = null, maxLines, children, onpointerdown, ondblclick }: Props = $props();

	let body = $state<HTMLDivElement>();
	let bodyWidth = $state(0);
	let clipped = $state(false);

	$effect(() => {
		// Re-measure when the content, the clamp or the block width changes.
		void preview;
		void bodyWidth;
		clipped = maxLines !== undefined && !!body && body.scrollHeight > body.clientHeight + 1;
	});
</script>

{#snippet text(line: NotePreviewLine)}
	{#if line.kind === "rule"}
		<hr class="my-[4px] w-full border-0 border-t border-line" data-note-rule />
	{:else if line.kind === "code"}
		<pre class="m-0 min-w-0 flex-1 overflow-hidden rounded-(--r-2) bg-(--panel) px-2 py-1.5 font-mono text-(length:--text-sm)/(--lh) whitespace-pre-wrap break-words text-fg" data-note-code>{line.text}</pre>
	{:else}
		<span
			class={cx(
				"min-w-0 flex-1 whitespace-pre-wrap break-words",
				line.kind === "h" ? "text-(length:--text-md)/(--lh) font-semibold text-fg" : line.kind === "quote" ? "text-(length:--text-sm)/(--lh) text-(--text-2)" : "text-(length:--text-sm)/(--lh) text-fg",
			)}
		>
			{line.text}
		</span>
	{/if}
{/snippet}

<!-- `h-full`: in a block that was given a height the text takes the room under the label and scrolls. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="paper flex h-full flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) px-[14px] py-3 text-fg" {onpointerdown} {ondblclick}>
	<span class="flex min-w-0 flex-none items-center gap-2" data-note-head>
		<Tag>Note</Tag>
		<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{author}{time ? `, ${time}` : ""}</span>
	</span>
	<!-- The body reaches the card's edges: the editor's block handles sit in that padding and must not be clipped. -->
	<div
		bind:this={body}
		bind:clientWidth={bodyWidth}
		class={cx("relative -mx-[14px] min-h-0 flex-1 px-[14px]", maxLines === undefined ? "overflow-y-auto overflow-x-hidden overscroll-contain" : "overflow-hidden")}
		data-scroll={maxLines === undefined ? "" : undefined}
		style={maxLines === undefined ? undefined : `max-height:${Math.round(maxLines * LINE_PX)}px`}
	>
		{#if children}
			<div class="paper-doc compact">{@render children()}</div>
		{:else if preview.length === 0 && placeholders}
			<div class="flex flex-col gap-[5px] text-(--text-2)" data-note-placeholders>
				<span class="text-(length:--text-md)/(--lh) font-semibold">{placeholders.title}</span>
				<span class="text-(length:--text-sm)/(--lh)">{placeholders.body}</span>
			</div>
		{:else}
			<div class="flex flex-col gap-[5px]">
				{#each grouped(preview) as group, g (g)}
					{#if group.kind === "list"}
						<!-- One list: its numbers share a column, and a nested item stands under the text of the one above it. -->
						{@const digits = numberWidth(group.lines)}
						<div class="flex flex-col gap-[5px]" role="list" data-note-list>
							{#each group.lines as line, i (i)}
								<div class="flex items-start gap-[7px]" role={line.kind === "li" || line.kind === "ol" || line.kind === "todo" ? "listitem" : undefined} style={line.depth ? `padding-left:${line.depth * INDENT_PX}px` : undefined}>
									{#if line.kind === "ol"}
										<span class="flex-none text-right text-(length:--text-sm)/(--lh) text-(--text-2) tabular-nums" style="min-width:{digits}ch" data-note-number>{line.number ?? 1}.</span>
									{:else if line.kind === "todo"}
										<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)" role="img" aria-label={line.done ? "Done" : "To do"}>
											{line.done ? "☑" : "☐"}
										</span>
									{:else if line.kind === "li"}
										<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">•</span>
									{:else}
										<!-- Text that continues the item above: under its text, without a mark of its own. -->
										<span class="flex-none text-(length:--text-sm)/(--lh) text-transparent" aria-hidden="true">•</span>
									{/if}
									{@render text(line)}
								</div>
							{/each}
						</div>
					{:else if group.kind === "quote"}
						<div class="flex flex-col gap-[5px] border-l-2 border-line-strong pl-[10px]" data-note-quote>
							{#each group.lines as line, i (i)}
								<span class="min-w-0 whitespace-pre-wrap break-words text-(length:--text-sm)/(--lh) text-(--text-2)">{line.text}</span>
							{/each}
						</div>
					{:else if group.kind === "table"}
						<div class="paper-doc compact" data-note-table>
							<table>
								<tbody>
									{#each group.lines as line, i (i)}
										<tr>
											{#each line.cells ?? [line.text] as cell, c (c)}
												{#if line.header}<th>{cell}</th>{:else}<td>{cell}</td>{/if}
											{/each}
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{:else}
						{@render text(group.lines[0]!)}
					{/if}
				{/each}
			</div>
		{/if}
		{#if clipped}
			<span class="pointer-events-none absolute inset-x-0 bottom-0 h-[28px] bg-linear-to-t from-(--panel) to-transparent"></span>
		{/if}
	</div>
</div>
