<script lang="ts">
	import { Badge, Icon } from "@yard/shared/ui";
	import { statusMark } from "../format.ts";
	import type { NavCardRow } from "./nav-card.svelte.ts";

	/**
	 * The Items rail entry's hover card (W24): Needs you, In progress, Planned, each a count and its latest items.
	 * Stateless: `ItemsNavCardState.rows` in; each section heads to the list filtered to it.
	 */
	let {
		rows,
		loading = false,
		href,
		listHref,
	}: {
		rows: NavCardRow[];
		loading?: boolean;
		href: (key: string) => string;
		/** The Items list with a filter. */
		listHref: (q: string) => string;
	} = $props();
</script>

<div class="items-card" data-items-nav-card>
	{#if !rows.length}
		<p class="p-row-meta">{loading ? "Loading…" : "Nothing open"}</p>
	{/if}
	{#each rows as section (section.id)}
		<div class="p-list" role="group" aria-label={section.label}>
			<a class="p-list-head" href={listHref(section.q)}>
				<span class="grow">{section.label}</span>
				<Badge tone={section.id === "needs_you" && section.count ? "warning" : "outline"}>{section.count}</Badge>
			</a>
			{#each section.items as item (item.id)}
				{@const mark = statusMark(item.status)}
				<a class="p-row p-row-tight" href={href(item.key)}>
					<Icon name={mark.icon} size={12} class={`p-i p-t-${mark.tone}`} label={mark.label} />
					<span class="p-row-meta">{item.key}</span>
					<span class="p-row-title">{item.title}</span>
				</a>
			{/each}
		</div>
	{/each}
</div>

<style>
	.items-card {
		display: flex;
		flex-direction: column;
		gap: 6px;
		width: 300px;
	}
	.p-list-head,
	.p-row {
		color: inherit;
		text-decoration: none;
	}
	.grow {
		flex: 1;
	}
</style>
