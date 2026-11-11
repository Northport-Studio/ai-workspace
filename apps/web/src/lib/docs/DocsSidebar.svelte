<script lang="ts">
	import { docHref, type DocNavSection } from "./docs.ts";

	interface Props {
		nav: DocNavSection[];
		/** The page being read, marked in the list. */
		current: string;
		/** Tells the lists apart when the sidebar is on the page twice (the narrow window's Menu). */
		idPrefix?: string;
		/** A link was followed (the Menu closes). */
		onnavigate?: () => void;
	}

	let { nav, current, idPrefix = "docs-nav", onnavigate }: Props = $props();
</script>

<!-- Headed lists, one per section (How-to by task), the page being read a lichen fill. -->
<nav aria-label="Docs" class="flex flex-col" data-docs-nav>
	{#each nav as list, i (list.label)}
		<h2 id="{idPrefix}-{i}" class={["m-0 mx-3 mb-1 text-small font-bold text-fg-muted", i > 0 && "mt-4"]}>{list.label}</h2>
		<ul aria-labelledby="{idPrefix}-{i}" class="m-0 flex list-none flex-col gap-0.5 p-0">
			{#each list.pages as page (page.slug)}
				{@const active = page.slug === current}
				<li>
					<a
						href={docHref(page.slug)}
						aria-current={active ? "page" : undefined}
						class="flex min-h-9 items-center rounded-control px-3 py-1.5 text-body no-underline {active ? 'bg-accent font-bold text-accent-contrast' : 'text-fg hover:bg-surface-hover'}"
						onclick={() => onnavigate?.()}
					>
						{page.title}
					</a>
				</li>
			{/each}
		</ul>
	{/each}
</nav>
