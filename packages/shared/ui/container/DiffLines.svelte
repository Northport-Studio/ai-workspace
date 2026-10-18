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
		/** Long lines wrap instead of scrolling sideways (prose, such as a note). */
		wrap?: boolean;
		/** With `numbers`, only the new line number: a phone has no room for both gutters. */
		newOnly?: boolean;
	}

	let { lines, numbers = false, maxHeight, wrap = false, newOnly = false }: Props = $props();

	const ROWS = {
		add: "bg-ok-bg text-fg",
		del: "bg-danger-bg text-fg",
		ctx: "text-fg-muted",
		hunk: "text-fg-muted",
	};
	const SIGNS = { add: "+", del: "−", ctx: " ", hunk: " " };
	const SIGN_TONES = { add: "text-ok-text", del: "text-danger-text", ctx: "", hunk: "" };
	const GUTTER = "w-8 flex-none select-none text-right text-fg-muted";
</script>

<!-- Focusable so the keyboard can scroll it. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div role="region" aria-label="Changes" tabindex="0" class="hljs-host overflow-auto bg-bg-subtle py-2 font-mono text-small" style={maxHeight ? `max-height:${maxHeight}px` : undefined}>
	<div class={wrap ? "min-w-0" : "min-w-max"}>
		{#each lines as line, i (i)}
			<div class={cx("flex gap-2.5 px-3", ROWS[line.type])}>
				{#if numbers}
					{#if !newOnly}<span class={GUTTER}>{line.oldNo ?? ""}</span>{/if}
					<span class={GUTTER}>{line.newNo ?? ""}</span>
				{/if}
				<span class={cx("w-2.5 flex-none select-none", SIGN_TONES[line.type])}>{SIGNS[line.type]}</span>
				<span class={wrap ? "min-w-0 whitespace-pre-wrap break-words" : "whitespace-pre"}>{#if line.html !== undefined}{@html line.html}{:else}{line.text ?? ""}{/if}</span>
			</div>
		{/each}
	</div>
</div>
