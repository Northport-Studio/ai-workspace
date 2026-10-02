<script lang="ts" module>
	export interface DiffLine {
		type: "add" | "del" | "ctx" | "hunk";
		text?: string;
		/** Pre-highlighted markup (highlight.js); wins over `text`. Must be escaped by the caller. */
		html?: string;
		oldNo?: number;
		newNo?: number;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		lines: DiffLine[];
		/** Show old / new line-number gutters. */
		numbers?: boolean;
		/** Pixel height after which the block scrolls. */
		maxHeight?: number;
	}

	let { lines, numbers = false, maxHeight }: Props = $props();

	const ROWS = {
		add: "bg-green-tint/10 text-fg",
		del: "bg-red-tint/10 text-fg",
		ctx: "text-fg-4",
		hunk: "text-fg-5",
	};
	const SIGNS = { add: "+", del: "-", ctx: " ", hunk: " " };
	const GUTTER = "w-[32px] flex-none select-none text-right text-fg-7";
</script>

<div class="hljs-host overflow-auto bg-ink py-[8px] font-mono text-[12px] leading-[1.75]" style={maxHeight ? `max-height:${maxHeight}px` : undefined}>
	<div class="min-w-max">
		{#each lines as line, i (i)}
			<div class={cx("flex gap-[10px] px-[12px]", ROWS[line.type])}>
				{#if numbers}
					<span class={GUTTER}>{line.oldNo ?? ""}</span>
					<span class={GUTTER}>{line.newNo ?? ""}</span>
				{/if}
				<span class="w-[10px] flex-none select-none">{SIGNS[line.type]}</span>
				<span class="whitespace-pre">{#if line.html !== undefined}{@html line.html}{:else}{line.text ?? ""}{/if}</span>
			</div>
		{/each}
	</div>
</div>
