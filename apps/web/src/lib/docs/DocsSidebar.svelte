<script lang="ts">
	import { docHref, type DocNavSection } from "./docs.ts";

	interface Props {
		nav: DocNavSection[];
		/** The page being read, marked in the list. */
		current: string;
	}

	let { nav, current }: Props = $props();
</script>

<nav aria-label="Docs" class="flex flex-col gap-6">
	{#each nav as section (section.section)}
		<section class="flex flex-col gap-1" aria-labelledby="docs-nav-{section.section}">
			<h2 id="docs-nav-{section.section}" class="m-0 px-3 pb-1 text-small font-bold text-fg">{section.section}</h2>
			{#each section.groups as group, g (group.group ?? g)}
				{#if group.group}<h3 class="m-0 px-3 pb-0.5 pt-2 text-small font-medium text-fg-muted">{group.group}</h3>{/if}
				<ul class="m-0 flex list-none flex-col gap-0.5 p-0">
					{#each group.pages as page (page.slug)}
						{@const active = page.slug === current}
						<li>
							<a
								href={docHref(page.slug)}
								aria-current={active ? "page" : undefined}
								class="flex min-h-9 items-center rounded-control px-3 text-body no-underline {active ? 'bg-accent font-bold text-accent-contrast' : 'text-fg-muted hover:bg-surface-hover hover:text-fg'}"
							>
								{page.title}
							</a>
						</li>
					{/each}
				</ul>
			{/each}
		</section>
	{/each}
</nav>
