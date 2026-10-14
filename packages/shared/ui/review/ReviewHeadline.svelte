<script lang="ts">
	import type { ReviewStats } from "../../src/contract/review.ts";

	interface Props {
		stats: ReviewStats;
		/** Files that are new in the pull request. */
		newFiles?: number;
		truncated?: boolean;
	}

	let { stats, newFiles, truncated = false }: Props = $props();

	const n = (v: number) => v.toLocaleString("en-US");
	const noGrammar = $derived(stats.unparsed.filter((u) => u.reason !== "binary"));
</script>

<!-- The first thing a reviewer reads: how big it is, and how much of it needs reading. -->
<div class="flex min-w-0 flex-col gap-1" data-review-headline>
	<h2 class="m-0 text-h3 font-semibold text-fg">{n(stats.linesChanged)} {stats.linesChanged === 1 ? "line" : "lines"} changed. Read {n(stats.linesToRead)} closely.</h2>
	<p class="m-0 text-small text-fg-muted">
		{n(stats.files)} {stats.files === 1 ? "file" : "files"}{#if newFiles !== undefined}, {n(newFiles)} of them new{/if}.
		{#if stats.parsers.length}Read with: {stats.parsers.join(", ")}.{/if}
		{#if noGrammar.length}<span data-review-unparsed>{noGrammar.length} {noGrammar.length === 1 ? "file was" : "files were"} read as lines (no grammar or a parse error).</span>{:else}Every file had a parser.{/if}
		{#if truncated}<span class="text-warn-text">Above the size the digest reads: the rest is listed as lines.</span>{/if}
	</p>
</div>
