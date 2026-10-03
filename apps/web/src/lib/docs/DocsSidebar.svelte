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
			<span class="mb-[6px] font-mono text-[11px] font-medium uppercase tracking-[.08em] text-fg-5">{group.section}</span>
			{#each group.pages as page (page.slug)}
				{@const active = page.slug === current}
				<a
					href={docHref(page.slug)}
					aria-current={active ? "page" : undefined}
					class="rounded-[6px] px-[10px] py-[5px] text-[13.5px] leading-[1.4] {active ? 'bg-surface-2 font-medium text-fg' : 'text-fg-3 hover:bg-hover hover:text-fg'}"
				>
					{page.title}
				</a>
			{/each}
		</div>
	{/each}
</nav>
