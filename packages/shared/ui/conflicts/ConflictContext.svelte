<script lang="ts">
	/*
	 * A stretch of a conflicting file between the clashes: unchanged lines, or a
	 * change one side made (or both made alike) that was merged by itself.
	 * Shown folded, with a few of its lines, so the clashes stay in view.
	 */
	import { cx } from "../cx.ts";

	interface Props {
		kind: "same" | "merged";
		/** The lines it has in the result. */
		lines: string[];
		/** For `merged`: who made the change (`Project "Grid dates"`, or `Both sides`). */
		from?: string;
		/** For `merged`: lines it added and removed. */
		added?: number;
		removed?: number;
		/** How many lines to show before folding the rest. */
		preview?: number;
	}

	let { kind, lines, from, added = 0, removed = 0, preview = 2 }: Props = $props();

	/** Blank lines say nothing out of context: the preview shows lines with text. */
	const filled = $derived(lines.map((line) => line.replace(/\n$/, "")).filter((line) => line.trim()));
	const shown = $derived(filled.slice(0, preview));
	const hidden = $derived(Math.max(0, filled.length - preview));
</script>

<div class={cx("flex flex-col gap-0.5 rounded-panel px-3 py-1.5", kind === "merged" ? "border border-line bg-ok-bg" : "bg-transparent")} data-conflict-context={kind}>
	{#if kind === "merged"}
		<span class="text-small text-fg-muted"><span class="font-medium text-ok-text">Merged</span> from {from ?? "one side"}: <span class="text-ok-text">+{added}</span> <span class="text-danger-text">−{removed}</span></span>
	{/if}
	{#each shown as line, i (i)}
		<span class="truncate whitespace-pre font-mono text-small text-fg-muted">{line || " "}</span>
	{/each}
	{#if hidden > 0}
		<span class="text-small text-fg-muted">{hidden} more line{hidden === 1 ? "" : "s"}</span>
	{/if}
</div>
