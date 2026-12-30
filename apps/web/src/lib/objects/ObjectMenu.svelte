<script lang="ts">
	/*
	 * The ⋯ menu of an object page (plan §2.1): Rename F2, Move…, Share ›, Version history, Show in Files, View raw ⌥R,
	 * Keep on this machine, Default agent ›, Export ›, then Move to Trash… last in the danger colour. The page says
	 * which it offers and handles the choice.
	 */
	import { Icon, IconButton, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import { objectMenuEntries, type ObjectMenuId } from "./object-page.svelte.ts";

	interface Props {
		offered: readonly ObjectMenuId[];
		/** What the object is called in the button's name: "Doc settings". */
		label?: string;
		onselect: (id: ObjectMenuId) => void;
		/** Drawn open in place (the design system's sheet). */
		open?: boolean;
	}

	let { offered, label = "More", onselect, open: initial = false }: Props = $props();

	let open = $state(false); // ui-state: whether the menu hangs open
	let anchor = $state<HTMLElement | null>(null); // ui-state: the button it hangs off
	$effect(() => {
		if (initial) open = true;
	});

	const entries = $derived(objectMenuEntries(offered));
</script>

<span class="object-menu" bind:this={anchor}>
	<IconButton {label} variant="bare" haspopup="menu" expanded={open} onclick={() => (open = !open)} data-object-menu>
		<Icon name="ellipsis" class="p-i" />
	</IconButton>
</span>
{#if open}
	<Menu {anchor} placement="bottom-end" {label} wide onclose={() => (open = false)}>
		{#each entries as entry (entry.id)}
			{#if entry.danger && entries.length > 1}<MenuDivider />{/if}
			<MenuItem icon={entry.icon} tone={entry.danger ? "danger" : "default"} shortcut={entry.shortcut ?? (entry.more ? "›" : undefined)} onselect={() => onselect(entry.id)}>{entry.label}</MenuItem>
		{/each}
	</Menu>
{/if}

<style>
	.object-menu {
		display: inline-flex;
	}
</style>
