<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One of a phone's places along the bottom. */
	export interface PlaceBarItem {
		id: string;
		label: string;
		icon: IconName;
		/** A link goes there; without one the button calls `onpick` (it opens a list). */
		href?: string;
		current?: boolean;
		/** Something there waits for the person: a dot on the icon, said in the name. */
		dot?: string;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";

	interface Props {
		items: PlaceBarItem[];
		onpick: (id: string, href?: string) => void;
	}

	let { items, onpick }: Props = $props();

	function click(event: MouseEvent, item: PlaceBarItem) {
		if (event.metaKey || event.ctrlKey || event.shiftKey) return;
		event.preventDefault();
		onpick(item.id, item.href);
	}
</script>

<!-- A phone's places, along the bottom edge: four of them, each a 56px target, the current one marked by a line on top and its colour. -->
<nav aria-label="Places" class="flex flex-none items-stretch border-t border-line bg-bg pb-[var(--safe-bottom,0px)]" data-place-bar data-no-clip="place bar" data-tap-region="place bar">
	{#each items as item (item.id)}
		{@const klass = ["relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 border-none bg-transparent px-1 text-small no-underline", item.current ? "font-semibold text-accent-text before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-accent-text" : "text-fg-muted"]}
		{#snippet inner()}
			<span class="relative flex"><Icon name={item.icon} size={20} />{#if item.dot}<span class="absolute -right-1 -top-0.5 size-2 rounded-full bg-accent-text" aria-hidden="true"></span>{/if}</span>
			<span class="max-w-full truncate">{item.label}</span>
			{#if item.dot}<span class="sr-only">, {item.dot}</span>{/if}
		{/snippet}
		{#if item.href}
			<a href={item.href} class={klass} aria-current={item.current ? "page" : undefined} data-place={item.id} onclick={(event) => click(event, item)}>{@render inner()}</a>
		{:else}
			<button type="button" class={klass} aria-current={item.current ? "page" : undefined} aria-haspopup="dialog" data-place={item.id} onclick={() => onpick(item.id)}>{@render inner()}</button>
		{/if}
	{/each}
</nav>
