<script lang="ts">
	import { page } from "$app/state";
	import { Logo } from "@horus/shared/ui";
	import { CATALOG } from "#lib/catalog/registry.ts";

	// `?section=<id>` shows one section on its own (used by screenshot capture).
	const only = $derived(page.url.searchParams.get("section"));
	const sections = $derived(only ? CATALOG.filter((s) => s.id === only) : CATALOG);
</script>

<svelte:head><title>Design system · Horus</title></svelte:head>

<div class="flex min-h-screen bg-bg text-fg">
	<nav class="sticky top-0 hidden h-screen w-[230px] flex-none flex-col gap-[4px] overflow-auto border-r border-line-faint bg-bg-deep p-[14px] md:flex">
		<div class="px-[8px] pb-[14px] pt-[4px]"><Logo href="/" /></div>
		<span class="px-[8px] pb-[6px] font-mono text-[10px] font-medium tracking-[0.08em] text-fg-4">DESIGN SYSTEM</span>
		{#each CATALOG as section (section.id)}
			<a href="/design-system?section={section.id}" class="rounded-[8px] px-[10px] py-[8px] text-[13.5px] {only === section.id ? 'bg-hover text-fg' : 'text-fg-3 hover:text-fg'}">
				{section.title}
			</a>
			{#if only === section.id}
				{#each section.covers as name (name)}
					<a href="#{name}" class="rounded-[6px] py-[3px] pl-[22px] pr-[8px] font-mono text-[11px] text-fg-5 hover:text-fg-2">{name}</a>
				{/each}
			{/if}
		{/each}
		<a href="/design-system" class="mt-[8px] rounded-[8px] px-[10px] py-[8px] text-[12.5px] {only ? 'text-fg-4 hover:text-fg' : 'bg-hover text-fg'}">All sections</a>
	</nav>

	<main class="flex min-w-0 flex-1 flex-col gap-[44px] px-[20px] py-[32px] md:px-[40px]">
		{#each sections as section (section.id)}
			{@const Section = section.component}
			<div class="flex flex-col gap-[18px]" data-section={section.id}>
				<div class="flex flex-col gap-[6px]">
					<h2 class="m-0 text-[28px] font-semibold tracking-[-0.02em]">{section.title}</h2>
					<p class="m-0 text-[13.5px] text-fg-3">{section.blurb}</p>
				</div>
				<Section />
			</div>
		{/each}
	</main>
</div>
