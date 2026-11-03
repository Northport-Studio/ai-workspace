<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { WorkRef } from "./composer/work.ts";

	/** A row of a card: a doc, a prototype, a repository, a file. */
	export interface ResourceCardRow {
		key: string;
		title: string;
		detail?: string;
		icon: IconName;
		href: string;
		/** What it stands for: the row drags it (into the context, onto Pinned, a project, a doc). */
		ref?: WorkRef;
		mono?: boolean;
	}

	/** A card of the overview: one kind of resource, its count, its newest rows and All. */
	export interface ResourceCard {
		id: string;
		label: string;
		icon: IconName;
		count: number;
		rows: ResourceCardRow[];
		/** "All": where the whole list is. */
		all?: { href?: string; onselect?: () => void };
		empty?: string;
	}
</script>

<script lang="ts">
	/*
	 * The overview's cards, one per kind of resource (Docs, Prototypes, Sheets, Repositories, Files, Research): a header
	 * with its count and All, then its newest rows. Every row with a ref is a drag source. Stateless.
	 */
	import Icon from "../Icon.svelte";
	import { setRefDrag } from "./composer/work.ts";

	interface Props {
		cards: ResourceCard[];
		onnavigate: (href: string) => void;
	}

	let { cards, onnavigate }: Props = $props();

	function go(event: MouseEvent, href: string) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		event.preventDefault();
		onnavigate(href);
	}
</script>

<div class="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4" data-resource-cards>
	{#each cards as card (card.id)}
		<section class="flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface" aria-label={card.label} data-resource-card={card.id}>
			<header class="flex h-11 flex-none items-center gap-2 border-b border-line px-3">
				<Icon name={card.icon} size={14} class="flex-none text-fg-muted" />
				<h3 class="m-0 min-w-0 truncate text-body font-semibold">{card.label}</h3>
				<span class="flex-none text-small text-fg-muted" data-resource-card-count>{card.count}</span>
				<span class="flex-1"></span>
				{#if card.all?.href}
					<a href={card.all.href} class="flex-none text-small text-accent-text no-underline hover:underline" data-resource-card-all={card.id} onclick={(event) => go(event, card.all!.href!)}>All</a>
				{:else if card.all?.onselect}
					<button type="button" class="flex-none border-none bg-transparent p-0 text-small text-accent-text hover:underline" data-resource-card-all={card.id} onclick={card.all.onselect}>All</button>
				{/if}
			</header>
			{#if card.rows.length}
				<ul class="m-0 flex list-none flex-col divide-y divide-line p-0">
					{#each card.rows as row (row.key)}
						<li class="min-w-0" data-resource-card-row={row.key}>
							<a
								href={row.href}
								class="flex min-w-0 items-start gap-2 px-3 py-2.5 text-fg no-underline hover:bg-surface-hover"
								draggable={row.ref ? "true" : undefined}
								ondragstart={row.ref ? (event) => setRefDrag(event.dataTransfer, row.ref!) : undefined}
								onclick={(event) => go(event, row.href)}
							>
								{#if row.ref}<span class="mt-0.5 flex flex-none cursor-grab text-fg-muted" aria-hidden="true"><Icon name="grip" size={12} /></span>{/if}
								<Icon name={row.icon} size={16} class="mt-0.5 flex-none text-fg-muted" />
								<span class="flex min-w-0 flex-1 flex-col">
									<span class={["truncate text-body", row.mono && "font-mono"]} title={row.title}>{row.title}</span>
									{#if row.detail}<span class="truncate text-small text-fg-muted">{row.detail}</span>{/if}
								</span>
							</a>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="m-0 px-3 py-3 text-small text-fg-muted" data-resource-card-empty>{card.empty ?? "None yet"}</p>
			{/if}
		</section>
	{/each}
</div>
