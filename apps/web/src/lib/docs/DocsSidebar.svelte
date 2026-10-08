<script lang="ts">
	import { docHref } from "./docs.ts";

	interface Props {
		nav: { section: string; pages: { slug: string; title: string }[] }[];
		/** The page being read, highlighted in the list. */
		current: string;
	}

	let { nav, current }: Props = $props();
</script>

<nav aria-label="Docs" class="flex flex-col gap-[22px]">
	{#each nav as group (group.section)}
		<div class="flex flex-col gap-[2px]">
			<span class="mb-[6px] font-mono text-small font-medium text-fg-muted">{group.section}</span>
			{#each group.pages as page (page.slug)}
				{@const active = page.slug === current}
				<a
					href={docHref(page.slug)}
					aria-current={active ? "page" : undefined}
					class="rounded-control px-[10px] py-[5px] text-small {active ? 'bg-surface font-medium text-fg' : 'text-fg-muted hover:bg-surface-hover hover:text-fg'}"
				>
					{page.title}
				</a>
			{/each}
		</div>
	{/each}
</nav>
