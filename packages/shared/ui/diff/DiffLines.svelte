<script lang="ts">
	/*
	 * A diff's rows on Pane's diff classes (`.p-diff-hunk`, `.p-dl`; A16): the same props as the older
	 * `container/DiffLines`, so a caller switches by changing its import. Hunk bands read "Lines 41 to 47"; a line can
	 * take a comment `+`, a band a "Revert this change", and `below` hangs threads under a row.
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import type { DiffLine } from "../container/DiffLines.svelte";

	interface Props {
		lines: DiffLine[];
		/** Show old / new line-number gutters. */
		numbers?: boolean;
		/** Pixel height after which the block scrolls. */
		maxHeight?: number;
		/** Long lines wrap instead of scrolling sideways (prose, such as a note). */
		wrap?: boolean;
		/** With `numbers`, only the new line number. */
		newOnly?: boolean;
		/** A line can be commented on: a `+` in the gutter. Gets the row's index. */
		oncomment?: (index: number) => void;
		/** What hangs under a row (its comment threads), by the row's index. */
		below?: Snippet<[number]>;
		/** Each hunk band gets "Revert this change"; gets the band's row index. */
		onrevert?: (index: number) => void;
		/** The row index of the hunk being reverted: its button spins, the others wait. */
		reverting?: number | null;
	}

	let { lines, numbers = false, maxHeight, wrap = false, newOnly = false, oncomment, below, onrevert, reverting = null }: Props = $props();

	const lineNo = (line: DiffLine) => (line.type === "del" ? line.oldNo : (line.newNo ?? line.oldNo));
	const span = $derived((numbers ? (newOnly ? 1 : 2) : 0) + 2);

	function hunkWords(text: string): { lines: string; rest: string } | null {
		const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(text);
		if (!match) return null;
		const start = Number(match[1]);
		const count = match[2] === undefined ? 1 : Number(match[2]);
		return { lines: count <= 1 ? `Line ${start}` : `Lines ${start} to ${start + count - 1}`, rest: match[3] ?? "" };
	}
</script>

<!-- Focusable so the keyboard can scroll it. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div role="region" aria-label="Changes" tabindex="0" class="hljs-host overflow-auto bg-(--bg)" style={maxHeight ? `max-height:${maxHeight}px` : undefined}>
	<table class="p-diff-hunk {wrap ? '' : 'min-w-max'}">
		<colgroup>
			{#if numbers}{#if !newOnly}<col class="ln" />{/if}<col class="ln" />{/if}
			<col class="gut" />
			<col />
		</colgroup>
		<tbody>
			{#each lines as line, i (i)}
				{#if line.type === "hunk"}
					{@const hunk = hunkWords(line.text ?? "")}
					<tr class="p-dl hh" data-diff-hunk>
						<td colspan={span} class="tx font-sans">
							<span class="flex items-center gap-2 pr-2">
								<span class="flex-none">{hunk ? hunk.lines : (line.text ?? "")}</span>
								{#if hunk?.rest}<span class="min-w-0 truncate font-mono">{hunk.rest}</span>{/if}
								{#if onrevert}
									<span class="flex-1"></span>
									<button type="button" class="p-btn sm" class:is-loading={reverting === i} disabled={reverting !== null && reverting !== i} data-diff-revert onclick={() => onrevert(i)}><Icon name="undo-2" size={14} />Revert this change</button>
								{/if}
							</span>
						</td>
					</tr>
				{:else}
					<tr class="p-dl {line.type}" data-diff-line={lineNo(line)} data-diff-side={line.type === "del" ? "old" : "new"}>
						{#if numbers}
							{#if !newOnly}<td class="ln">{line.oldNo ?? ""}</td>{/if}
							<td class="ln">{line.newNo ?? ""}</td>
						{/if}
						<td class="p-diff-gut">
							{#if oncomment && lineNo(line) !== undefined}
								<button type="button" class="focus-visible:grid" aria-label="Comment on line {lineNo(line)}" data-tip="Comment on this line" data-diff-comment onclick={() => oncomment(i)}><Icon name="plus" size={12} /></button>
							{/if}
						</td>
						<td class="tx {wrap ? 'whitespace-pre-wrap break-words' : ''}">{#if line.html !== undefined}{@html line.html}{:else}{line.text ?? ""}{/if}</td>
					</tr>
				{/if}
				{#if below}<tr><td colspan={span} class="p-0 font-sans">{@render below(i)}</td></tr>{/if}
			{/each}
		</tbody>
	</table>
</div>
