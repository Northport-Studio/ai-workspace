<script lang="ts">
	/*
	 * The doc's contents (its headings), beside the text on a wide screen: pressing one scrolls to it. The heading the
	 * caret or the reader is at is marked with a flat 2px rule, as the docs site's contents are (`.p-site-toc`).
	 */
	import type { OutlineEntry } from "./doc-outline.ts";

	interface Props {
		entries: readonly OutlineEntry[];
		current: OutlineEntry | null;
		onjump: (entry: OutlineEntry) => void;
	}

	let { entries, current, onjump }: Props = $props();
</script>

<!-- Not `class="outline"`: that is also Tailwind's outline utility, which drew a stray rule over the label. -->
<nav class="doc-toc" aria-label="Contents" data-doc-outline>
	<div class="hd p-label">Contents</div>
	{#if !entries.length}
		<p class="none">Headings show here.</p>
	{:else}
		{#each entries as entry (entry.pos)}
			<button type="button" class={["row", `l${entry.level}`, { "is-current": current?.pos === entry.pos }]} aria-current={current?.pos === entry.pos ? "location" : undefined} onclick={() => onjump(entry)}>{entry.text}</button>
		{/each}
	{/if}
</nav>

<style>
	.doc-toc {
		display: flex;
		flex-direction: column;
		gap: 1px;
		font-size: var(--text-sm);
	}
	.hd {
		padding: 0 var(--s3) var(--s2);
	}
	.none {
		margin: 0;
		padding: 0 var(--s3);
		color: var(--text-3);
	}
	.row {
		all: unset;
		display: block;
		padding: 4px var(--s3);
		color: var(--text-2);
		line-height: 1.4;
		cursor: pointer;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		box-shadow: inset 1px 0 0 var(--line);
	}
	.row:hover {
		color: var(--text);
		box-shadow: inset 1px 0 0 var(--line-strong);
	}
	.row:focus-visible {
		outline: 2px solid var(--focus, var(--accent));
		outline-offset: -2px;
	}
	.row.l2 {
		padding-left: calc(var(--s3) + 10px);
	}
	.row.l3 {
		padding-left: calc(var(--s3) + 20px);
	}
	/* Flat: the rule is square, no rounded side edge. */
	.row.is-current {
		color: var(--text);
		font-weight: 500;
		box-shadow: inset 2px 0 0 var(--accent);
	}
</style>
