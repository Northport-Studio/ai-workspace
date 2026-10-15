<script lang="ts">
	import { page } from "$app/state";
	import { Logo } from "@yard/shared/ui";
	import { CATALOG } from "#lib/catalog/registry.ts";

	// `?section=<id>` shows one section on its own (used by screenshot capture).
	const only = $derived(page.url.searchParams.get("section"));
	const sections = $derived(only ? CATALOG.filter((s) => s.id === only) : CATALOG);
</script>

<svelte:head><title>Design system, Yard</title></svelte:head>

<div class="flex min-h-dvh bg-bg text-fg">
	<nav class="sticky top-0 hidden h-dvh w-[230px] flex-none flex-col gap-[4px] overflow-auto border-r border-line bg-bg p-[14px] md:flex">
		<div class="px-[8px] pb-[14px] pt-[4px]"><Logo href="/" /></div>
		<span class="px-2 pb-1.5 text-small font-medium text-fg-muted">Design system</span>
		{#each CATALOG as section (section.id)}
			<a href="/design-system?section={section.id}" class="rounded-panel px-[10px] py-[8px] text-small {only === section.id ? 'bg-surface-active text-fg' : 'text-fg-muted hover:bg-surface-hover hover:text-fg'}">
				{section.title}
			</a>
			{#if only === section.id}
				{#each section.covers as name (name)}
					<a href="#{name}" class="flex min-h-6 items-center rounded-control pl-[22px] pr-2 text-small text-fg-muted hover:bg-surface-hover hover:text-fg">{name}</a>
				{/each}
			{/if}
		{/each}
		<a href="/design-system" class="mt-[8px] rounded-panel px-[10px] py-[8px] text-small {only ? 'text-fg-muted hover:bg-surface-hover hover:text-fg' : 'bg-surface-active text-fg'}">All sections</a>
	</nav>

	<main class="flex min-w-0 flex-1 flex-col gap-[44px] px-[20px] py-[32px] md:px-[40px]">
		{#each sections as section (section.id)}
			{@const Section = section.component}
			<div class="flex flex-col gap-[18px]" data-section={section.id}>
				<div class="flex flex-col gap-[6px]">
					<h2 class="m-0 text-h2 font-semibold">{section.title}</h2>
					<p class="m-0 text-small text-fg-muted">{section.blurb}</p>
				</div>
				<Section {...section.props} />
			</div>
		{/each}
	</main>
</div>
