<script lang="ts" module>
	export interface SettingsNavItem {
		/** Stable key; also `data-settings-nav` on the link. */
		id: string;
		label: string;
		href: string;
		active: boolean;
		/** Counter after the label. */
		count?: number | string;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import ResourceRow from "../resource/ResourceRow.svelte";

	interface Props {
		/** The sections, one link each: a column on the left, a scrolling row on a phone. */
		items: SettingsNavItem[];
		/** Accessible name of the navigation ("Settings", "Account"). */
		label: string;
		/** The section on screen. */
		children: Snippet;
	}

	let { items, label, children }: Props = $props();

	let nav = $state<HTMLElement>();
	const current = $derived(items.find((item) => item.active)?.id);

	// On a phone the sections are a row that scrolls: the open one stays in sight (without moving the page).
	$effect(() => {
		const active = current && nav?.querySelector<HTMLElement>(`[data-settings-nav="${current}"]`);
		if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
		const left = active.offsetLeft - nav.offsetLeft;
		if (left < nav.scrollLeft) nav.scrollLeft = left - 16;
		else if (left + active.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = left + active.offsetWidth - nav.clientWidth + 16;
	});
</script>

<!-- Organization settings and Account share this: the sections on the left, the open one beside them. -->
<div class="grid grid-cols-1 gap-5 md:grid-cols-[minmax(0,200px)_minmax(0,1fr)] md:gap-7">
	<nav bind:this={nav} aria-label={label} class="-mx-4 flex gap-0.5 overflow-x-auto px-4 md:mx-0 md:flex-col md:overflow-visible md:px-0">
		{#each items as item (item.id)}
			<div class="flex-none" data-settings-nav={item.id}>{#snippet count()}{item.count}{/snippet}<ResourceRow variant="nav" label={item.label} href={item.href} current={item.active} trailing={item.count !== undefined && item.count !== "" ? count : undefined} /></div>
		{/each}
	</nav>
	<div class="flex min-w-0 flex-col gap-3">
		{@render children()}
	</div>
</div>
