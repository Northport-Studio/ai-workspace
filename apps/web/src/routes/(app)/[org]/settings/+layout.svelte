<script lang="ts">
	import { page } from "$app/state";
	import { NavRow, PageHeader } from "@horus/shared/ui";
	import { SETTINGS_SECTIONS } from "#lib/state/settings-sections.ts";

	let { children } = $props();

	const base = $derived(`/${page.params.org ?? ""}/settings`);
	const path = $derived(page.url.pathname.replace(/\/$/, ""));
</script>

<PageHeader title="Settings" />

<div class="grid grid-cols-1 gap-[18px] md:grid-cols-[minmax(0,190px)_minmax(0,1fr)] md:gap-[28px]">
	<nav aria-label="Settings" class="-mx-[16px] flex gap-[2px] overflow-x-auto px-[16px] md:mx-0 md:flex-col md:overflow-visible md:px-0">
		{#each SETTINGS_SECTIONS as section (section.id)}
			<div class="flex-none"><NavRow label={section.label} href="{base}/{section.id}" active={path === `${base}/${section.id}`} /></div>
		{/each}
	</nav>
	<div class="flex min-w-0 flex-col gap-[12px]">
		{@render children()}
	</div>
</div>
