<script lang="ts">
	/* The docs' nav tree (`.p-site-docnav`'s list): a disclosure per topic, the one with the page being read open and
	   that page current; the lookups (Reference, Fix a problem) under a label. */
	import { Icon } from "@yard/shared/ui";
	import { docHref, type DocNavSection } from "./docs.ts";

	interface Props {
		nav: DocNavSection[];
		/** The page being read, marked in the list; its topic is open. */
		current: string;
		/** Tells the lists apart when the tree is on the page twice (the narrow window's Menu). */
		idPrefix?: string;
		/** A link was followed (the Menu closes). */
		onnavigate?: () => void;
	}

	let { nav, current, idPrefix = "docs-nav", onnavigate }: Props = $props();

	const goals = $derived(nav.filter((topic) => !topic.lookup));
	const lookups = $derived(nav.filter((topic) => topic.lookup));
</script>

{#snippet group(topic: DocNavSection)}
	{@const here = topic.pages.some((page) => page.slug === current)}
	<details open={here} class="docs-topic" data-docs-topic={topic.id}>
		<summary id="{idPrefix}-{topic.id}" class="p-nav-item">
			<Icon name={topic.icon} size={16} class="p-i" />
			<span class="p-nav-label">{topic.label}</span>
			<Icon name="chevron-right" size={14} class="p-i docs-chevron" />
		</summary>
		<ul aria-labelledby="{idPrefix}-{topic.id}" class="p-nav docs-pages">
			{#each topic.pages as page (page.slug)}
				<li>
					<a href={docHref(page.slug)} class="p-nav-item" aria-current={page.slug === current ? "page" : undefined} onclick={() => onnavigate?.()}>
						<span class="p-nav-label">{page.title}</span>
					</a>
				</li>
			{/each}
		</ul>
	</details>
{/snippet}

<nav aria-label="Docs" class="p-nav" data-docs-nav>
	{#each goals as topic (topic.id)}{@render group(topic)}{/each}
	<div class="p-side-label">Look something up</div>
	{#each lookups as topic (topic.id)}{@render group(topic)}{/each}
</nav>

<style>
	summary {
		cursor: pointer;
		list-style: none;
		font-weight: var(--w-medium);
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary :global(.docs-chevron) {
		color: var(--text-3);
		transition: transform var(--t) var(--ease);
	}
	.docs-topic[open] > summary :global(.docs-chevron) {
		transform: rotate(90deg);
	}
	.docs-pages {
		margin: 0 0 var(--s1) var(--s4);
		padding: 0 0 0 var(--s1);
		list-style: none;
		box-shadow: inset 1px 0 0 var(--line);
	}
	.docs-pages .p-nav-item {
		height: auto;
		min-height: var(--row);
		white-space: normal;
		padding-block: var(--s0);
		color: var(--text-2);
	}
	.docs-pages .p-nav-item[aria-current="page"] {
		color: var(--text);
	}
</style>
