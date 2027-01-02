<!--
	What agents are making or changing in this app, above its list: one row per item or chat with what it is, whose turn
	it is, and its key; the row opens it. Draws nothing when nobody is at it. Stateless: `AgentWorkState`'s rows.
-->
<script lang="ts">
	import { Icon } from "@yard/shared/ui";
	import { WORK_WORDS, type MakingRow } from "./agent-work.svelte.ts";

	interface Props {
		rows: readonly MakingRow[];
		/** Where a row leads: its item, or its chat; null for someone else's chat. */
		href: (row: MakingRow) => string | null;
	}

	let { rows, href }: Props = $props();
</script>

{#snippet body(r: MakingRow)}
	{#if r.state === "working"}<Icon name="loader-circle" size="sm" class="making-spin p-t-info" />{:else}<Icon name={r.state === "your_turn" ? "message-circle" : r.state === "error" ? "octagon-alert" : "clock"} size="sm" class={r.state === "error" ? "p-t-danger" : r.state === "your_turn" ? "p-t-warning" : "p-c3"} />{/if}
	<span class="p-row-title p-ell"><span class="p-c3">{r.verb === "changing" ? "Changing" : "Being made"}</span> {r.target?.title ?? r.title}</span>
	<span class="p-row-meta">{WORK_WORDS[r.state]}{r.key ? ` · ${r.key}` : ""}</span>
{/snippet}

{#if rows.length}
	<div class="p-card" role="group" aria-label="Being made" data-being-made>
		{#each rows as r (r.id)}
			{@const to = href(r)}
			{#if to}<a class="p-row" href={to} title={r.title} data-making={r.id} data-state={r.state}>{@render body(r)}</a>{:else}<div class="p-row" data-making={r.id} data-state={r.state}>{@render body(r)}</div>{/if}
		{/each}
	</div>
{/if}

<style>
	a {
		color: inherit;
		text-decoration: none;
	}
	.p-row-title {
		flex: 1;
		min-width: 0;
	}
	.p-card :global(.making-spin) {
		animation: p-spin 0.9s linear infinite;
	}
	@media (prefers-reduced-motion: reduce) {
		.p-card :global(.making-spin) {
			animation: none;
		}
	}
</style>
