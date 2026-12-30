<script lang="ts">
	import { Icon } from "@yard/shared/ui";
	import { docHref, type DocNavSection } from "./docs.ts";

	interface Props {
		nav: DocNavSection[];
		/** The page being read, marked in the list; its topic is open. */
		current: string;
		/** Tells the lists apart when the sidebar is on the page twice (the narrow window's Menu). */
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
	<details open={here} class="group/topic" data-docs-topic={topic.id}>
		<summary
			id="{idPrefix}-{topic.id}"
			class={["flex min-h-9 cursor-pointer list-none items-center gap-2.5 rounded-(--r-2) px-3 py-1.5 text-(length:--text-md)/(--lh) hover:bg-(--hover) [&::-webkit-details-marker]:hidden", topic.lookup ? "font-medium text-(--text-2)" : "font-bold text-fg"]}
		>
			<Icon name={topic.icon} size={16} class="flex-none" />
			<span class="min-w-0 flex-1">{topic.label}</span>
			<Icon name="chevron-right" size={14} class="flex-none text-(--text-2) transition-transform duration-150 group-open/topic:rotate-90" />
		</summary>
		<ul aria-labelledby="{idPrefix}-{topic.id}" class="m-0 mb-2 ml-5 flex list-none flex-col gap-0.5 border-l border-line p-0 pl-2">
			{#each topic.pages as page (page.slug)}
				{@const active = page.slug === current}
				<li>
					<a
						href={docHref(page.slug)}
						aria-current={active ? "page" : undefined}
						class="flex min-h-9 items-center rounded-(--r-2) px-3 py-1.5 text-(length:--text-md)/(--lh) no-underline {active ? 'bg-accent font-bold text-accent-contrast' : 'text-fg hover:bg-(--hover)'}"
						onclick={() => onnavigate?.()}
					>
						{page.title}
					</a>
				</li>
			{/each}
		</ul>
	</details>
{/snippet}

<!-- A group per topic, the one with the page being read open and that page a lichen fill; the lookups under a line. -->
<nav aria-label="Docs" class="flex flex-col gap-0.5" data-docs-nav>
	{#each goals as topic (topic.id)}{@render group(topic)}{/each}
	<hr class="my-3 border-0 border-t border-line" />
	{#each lookups as topic (topic.id)}{@render group(topic)}{/each}
</nav>
