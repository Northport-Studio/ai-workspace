<script lang="ts">
	/* The menu a right-click on an item's row or card opens, at the pointer (`item-menu.ts` says what is in it). */
	import { Menu, MenuDivider, MenuItem, type ContextMenuItem } from "@yard/shared/ui";
	import type { MenuPoint } from "@yard/shared/ui/controls/context-menu.ts";
	import type { ItemMenuAct } from "./item-menu.ts";

	interface Props {
		label: string;
		items: ContextMenuItem[];
		anchor: HTMLElement;
		point?: MenuPoint;
		onpick: (act: ItemMenuAct) => void;
		onclose: () => void;
	}

	let { label, items, anchor, point, onpick, onclose }: Props = $props();
</script>

<Menu {anchor} {point} {label} class="p-ctx" {onclose}>
	{#each items as entry (entry.id)}
		{#if entry.separator}<MenuDivider />
		{:else}<MenuItem icon={entry.icon} shortcut={entry.shortcut} tone={entry.danger ? "danger" : undefined} onselect={() => { onclose(); onpick(entry.id as ItemMenuAct); }}>{entry.label}</MenuItem>{/if}
	{/each}
</Menu>
