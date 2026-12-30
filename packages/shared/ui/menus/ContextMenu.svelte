<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One row of a context menu, as data (Pane's `MenuItem`). A `separator` or `heading` row has no action. */
	export interface ContextMenuItem {
		id: string;
		label?: string;
		icon?: IconName;
		shortcut?: string;
		/** Muted text at the end of the row. */
		meta?: string;
		danger?: boolean;
		/** On/off choice: a check mark when true. */
		checked?: boolean;
		disabled?: boolean;
		separator?: boolean;
		heading?: boolean;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import { contextMenuAt, type MenuPoint } from "../controls/context-menu.ts";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import { opensContextMenu } from "../controls/menu-keys.ts";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "children" | "onselect"> {
		items: ContextMenuItem[];
		/** The menu's accessible name ("Row actions"). */
		label?: string;
		onselect: (id: string) => void;
		/** It opened or closed: the caller may mark the row. */
		onopenchange?: (open: boolean) => void;
		/** The element the menu belongs to: a row, a card, a canvas block. */
		children: Snippet;
	}

	let { items, label = "Actions", onselect, onopenchange, children, class: klass, ...rest }: Props = $props();

	// ui-state: whether the menu is open.
	let open = $state(false);
	// ui-state: the pointer of the right click that opened it; none when the keyboard opened it at the row.
	let point = $state<MenuPoint | null>(null);
	// ui-state: what the menu hangs off: the focused row for the keyboard, the target for the pointer.
	let anchor = $state<HTMLElement | null>(null);
	// ui-state: the target element.
	let root = $state<HTMLDivElement>();

	function show(at: MenuPoint | null) {
		const focused = document.activeElement instanceof HTMLElement && root?.contains(document.activeElement) ? document.activeElement : null;
		anchor = focused ?? root ?? null;
		point = at;
		open = true;
		onopenchange?.(true);
	}

	function hide() {
		open = false;
		onopenchange?.(false);
	}

	function oncontextmenu(event: MouseEvent) {
		const at = contextMenuAt(event);
		if (at) show(at.point ?? null);
	}

	function onkeydown(event: KeyboardEvent) {
		if (!opensContextMenu(event)) return;
		event.preventDefault();
		show(null);
	}
</script>

<!-- The target is drawn as given; while its menu is open it carries Pane's `.is-context` ring. -->
<div {...rest} bind:this={root} class={[klass, open && "is-context"]} role="group" {oncontextmenu} {onkeydown}>
	{@render children()}
</div>
{#if open}
	<Menu {anchor} {point} {label} class="p-ctx" onclose={hide}>
		{#each items as item (item.id)}
			{#if item.separator}
				<MenuDivider />
			{:else if item.heading}
				<div class="p-mhead" role="presentation">{item.label}</div>
			{:else}
				<MenuItem icon={item.icon} tone={item.danger ? "danger" : "default"} checked={item.checked} toggle disabled={item.disabled} shortcut={item.shortcut} hint={item.meta} onselect={() => onselect(item.id)}>{item.label}</MenuItem>
			{/if}
		{/each}
	</Menu>
{/if}
