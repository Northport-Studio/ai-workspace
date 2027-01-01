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
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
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
		/** A line can be commented on: a + button at its start, shown on hover and keyboard focus. Gets the row's index. */
		oncomment?: (index: number) => void;
		/** What hangs under a row (its comment threads), by the row's index; kept in view when the lines scroll sideways. */
		below?: Snippet<[number]>;
		/** Each `@@` hunk band gets "Revert this change"; gets the band's row index. */
		onrevert?: (index: number) => void;
		/** The row index of the hunk being reverted: its button spins, the others wait. */
		reverting?: number | null;
	}

	let { lines, numbers = false, maxHeight, wrap = false, newOnly = false, oncomment, below, onrevert, reverting = null }: Props = $props();
	/** Bands and threads span the visible width, not the longest line: the block is their container. */
	const fitted = $derived(!!below || !!onrevert);
	const lineNo = (line: DiffLine) => (line.type === "del" ? line.oldNo : (line.newNo ?? line.oldNo));

	const ROWS = {
		add: "bg-ok-bg text-fg",
		del: "bg-danger-bg text-fg",
		ctx: "text-(--text-2)",
		hunk: "text-(--text-2)",
	};
	const SIGNS = { add: "+", del: "−", ctx: " ", hunk: " " };
	const SIGN_TONES = { add: "text-ok-text", del: "text-danger-text", ctx: "", hunk: "" };
	const GUTTER = "w-8 flex-none select-none text-right text-(--text-2)";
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
<div role="region" aria-label="Changes" tabindex="0" class={cx("hljs-host overflow-auto bg-(--panel) font-mono text-(length:--text-sm)/(--lh) leading-6", fitted && "@container")} style={maxHeight ? `max-height:${maxHeight}px` : undefined}>
	<div class={wrap ? "min-w-0" : "min-w-max"}>
		{#each lines as line, i (i)}
			{@const hunk = line.type === "hunk" ? hunkWords(line.text ?? "") : null}
			{#if hunk}
				<!-- A hunk is a neutral band in the interface's font: which lines, and where they are. -->
				<div class={cx("sticky left-0 flex min-h-8 items-center gap-2 bg-bg-subtle px-3 font-sans text-(length:--text-sm)/(--lh) text-(--text-2)", fitted && "w-[100cqw] max-sm:flex-wrap max-sm:py-1")} data-diff-hunk>
					<span class="flex-none">{hunk.lines}</span>{#if hunk.rest}<span class="min-w-0 truncate font-mono">{hunk.rest}</span>{/if}
					{#if onrevert}
						<span class="flex-1"></span>
						<span class="flex flex-none" data-diff-revert><Button size="xs" variant="secondary" class="bg-(--panel)" loading={reverting === i} disabled={reverting !== null && reverting !== i} onclick={() => onrevert(i)}><Icon name="undo-2" size={14} />Revert this change</Button></span>
					{/if}
				</div>
			{:else}
			<div class={cx("flex gap-2.5 px-3", ROWS[line.type], oncomment && "group relative")} data-diff-line={lineNo(line)} data-diff-side={line.type === "del" ? "old" : "new"}>
				{#if oncomment && lineNo(line) !== undefined}
					<!-- On the line's start: hover shows it, Tab reaches it; a touch screen, without hover, shows it faintly. -->
					<button type="button" class="absolute left-0.5 top-0.5 flex size-5 cursor-pointer items-center justify-center rounded-(--r-2) border border-line-strong bg-(--panel) p-0 text-fg opacity-0 hover:bg-(--hover) focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-60" aria-label={`Comment on line ${lineNo(line)}`} data-tip="Comment on this line" data-diff-comment onclick={() => oncomment(i)}><Icon name="plus" size={12} /></button>
				{/if}
				{#if numbers}
					{#if !newOnly}<span class={GUTTER}>{line.oldNo ?? ""}</span>{/if}
					<span class={GUTTER}>{line.newNo ?? ""}</span>
				{/if}
				<span class={cx("w-2.5 flex-none select-none", SIGN_TONES[line.type])}>{SIGNS[line.type]}</span>
				<span class={wrap ? "min-w-0 whitespace-pre-wrap break-words" : "whitespace-pre"}>{#if line.html !== undefined}{@html line.html}{:else}{line.text ?? ""}{/if}</span>
			</div>
			{/if}
			{#if below}<div class="sticky left-0 w-[100cqw] font-sans">{@render below(i)}</div>{/if}
		{/each}
	</div>
</div>
