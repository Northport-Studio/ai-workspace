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

<div class="hljs-host overflow-auto py-[8px] font-mono text-[12.5px] leading-[1.85] text-fg-3">
	<div class={wrap ? "" : "w-max min-w-full"}>
		{#each lines as line (line.n)}
			{@const selected = selection !== null && within(line.n, selection)}
			{@const marked = !selected && highlighted.some((range) => within(line.n, range))}
			<div
				class={cx(
					"flex gap-[14px] px-[14px]",
					selected && "bg-accent/14 shadow-[inset_3px_0_0_var(--color-accent)]",
					marked && "bg-accent/8 shadow-[inset_2px_0_0_color-mix(in_srgb,var(--color-accent-text)_50%,transparent)]",
				)}
			>
				<button
					type="button"
					aria-label="Line {line.n}"
					aria-pressed={selected}
					class={cx("flex-none border-none bg-transparent p-0 text-right font-mono text-[12px]", selected ? "text-accent-text" : "text-fg-8 hover:text-fg-4")}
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
