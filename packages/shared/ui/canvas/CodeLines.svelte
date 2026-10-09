<script lang="ts" module>
	export interface CodeLinesRow {
		/** 1-based line number. */
		n: number;
		/** Plain text of the line. */
		text?: string;
		/** Pre-highlighted markup of the line (highlight.js); wins over `text`. */
		html?: string;
	}

	/** Inclusive line range. */
	export interface CodeLinesRange {
		from: number;
		to: number;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		lines: CodeLinesRow[];
		/** The range being picked for a new highlight. */
		selection: CodeLinesRange | null;
		/** Ranges that already have a highlight. */
		highlighted?: CodeLinesRange[];
		/** A line number was clicked; the event carries shift for range picking. */
		onlineclick: (n: number, event: MouseEvent) => void;
		/** Wrap long lines instead of scrolling sideways. */
		wrap?: boolean;
	}

	let { lines, selection, highlighted = [], onlineclick, wrap = false }: Props = $props();

	const within = (n: number, range: CodeLinesRange) => n >= Math.min(range.from, range.to) && n <= Math.max(range.from, range.to);
	// Line numbers are 24px wide until they need more digits.
	const numberWidth = $derived(`max(24px, ${String(lines[lines.length - 1]?.n ?? 1).length}ch)`);
</script>

<div class="hljs-host overflow-auto py-2 font-mono text-small text-fg-muted">
	<div class={wrap ? "" : "w-max min-w-full"}>
		{#each lines as line (line.n)}
			{@const selected = selection !== null && within(line.n, selection)}
			{@const marked = !selected && highlighted.some((range) => within(line.n, range))}
			<div
				class={cx(
					// 24px lines: each line number is a button, and a target is at least 24px tall.
					"flex gap-[14px] px-[14px] leading-6",
					selected && "bg-accent-subtle",
					marked && "bg-surface-active",
				)}
			>
				<button
					type="button"
					aria-label="Line {line.n}"
					aria-pressed={selected}
					class={cx("min-h-6 flex-none border-none bg-transparent p-0 text-right font-mono text-small leading-6", selected ? "text-accent-text" : "text-fg-muted hover:text-fg")}
					style="width:{numberWidth}"
					onclick={(event) => onlineclick(line.n, event)}
				>
					{line.n}
				</button>
				<span class={wrap ? "min-w-0 flex-1 whitespace-pre-wrap break-words" : "whitespace-pre"}>
					{#if line.html !== undefined}{@html line.html || " "}{:else}{line.text || " "}{/if}
				</span>
			</div>
		{/each}
	</div>
</div>
