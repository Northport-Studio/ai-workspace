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
	/** "@@ -41,6 +41,7 @@" as words: "Lines 41 to 47" of the new file; the rest of the line (the function it is in) after it. */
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
<div role="region" aria-label="Changes" tabindex="0" class="hljs-host overflow-auto bg-surface font-mono text-small leading-6" style={maxHeight ? `max-height:${maxHeight}px` : undefined}>
	<div class={wrap ? "min-w-0" : "min-w-max"}>
		{#each lines as line, i (i)}
			{@const hunk = line.type === "hunk" ? hunkWords(line.text ?? "") : null}
			{#if hunk}
				<!-- A hunk is a neutral band in the interface's font: which lines, and where they are. -->
				<div class="sticky left-0 flex min-h-8 items-center gap-2 bg-bg-subtle px-3 font-sans text-small text-fg-muted" data-diff-hunk><span class="flex-none">{hunk.lines}</span>{#if hunk.rest}<span class="min-w-0 truncate font-mono">{hunk.rest}</span>{/if}</div>
			{:else}
			<div class={cx("flex gap-2.5 px-3", ROWS[line.type])}>
				{#if numbers}
					{#if !newOnly}<span class={GUTTER}>{line.oldNo ?? ""}</span>{/if}
					<span class={GUTTER}>{line.newNo ?? ""}</span>
				{/if}
				<span class={cx("w-2.5 flex-none select-none", SIGN_TONES[line.type])}>{SIGNS[line.type]}</span>
				<span class={wrap ? "min-w-0 whitespace-pre-wrap break-words" : "whitespace-pre"}>{#if line.html !== undefined}{@html line.html}{:else}{line.text ?? ""}{/if}</span>
			</div>
			{/if}
		{/each}
	</div>
</div>
