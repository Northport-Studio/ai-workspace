<script lang="ts">
	/*
	 * The right-click (or ⋯) menu of a row that is part of a selection of several: the same actions as the selection
	 * bar (`SelectionBar`), with the same labels and in the same order, so the selection can be acted on where the
	 * pointer is. A head says how many are selected; destructive actions come after a divider, in red; "Clear
	 * selection" ends it. Every item closes the menu; while an action runs, the actions wait.
	 */
	import type { MenuPoint } from "./context-menu.ts";
	import Menu from "./Menu.svelte";
	import MenuDivider from "./MenuDivider.svelte";
	import MenuItem from "./MenuItem.svelte";
	import type { SelectionAction } from "./SelectionBar.svelte";

	interface Props {
		/** The row (or its ⋯ button) the menu hangs from. */
		anchor: HTMLElement | null;
		/** A right-click's pointer: the menu opens there. */
		point?: MenuPoint | null;
		count: number;
		/** The head: "3 projects selected"; "N selected" by default. */
		text?: string;
		/** Names the menu for a screen reader: "Actions for 3 selected projects". */
		label?: string;
		/** The actions that apply to at least one selected thing, as the bar has them. */
		actions: SelectionAction[];
		/** The action going through the selection now: every action waits. */
		running?: string | null;
		width?: number;
		onaction: (id: string, anchor: HTMLElement) => void;
		/** "Clear selection": left out, there is none. */
		onclear?: () => void;
		onclose: () => void;
	}

	let { anchor, point, count, text, label, actions, running = null, width = 240, onaction, onclear, onclose }: Props = $props();

	const plain = $derived(actions.filter((action) => !action.danger));
	const danger = $derived(actions.filter((action) => action.danger));
</script>

{#snippet item(action: SelectionAction)}
	<MenuItem tone={action.danger ? "danger" : "default"} disabled={running !== null || action.disabled} onselect={() => onaction(action.id, anchor ?? document.body)}>
		<span class="block truncate" data-bulk-action={action.id} aria-busy={running === action.id || undefined}>{running === action.id ? "Working…" : action.label}</span>
	</MenuItem>
{/snippet}

<Menu {anchor} {point} placement="bottom-end" {width} label={label ?? `Actions for ${count} selected`} {onclose} data={{ "data-selection-menu": String(count) }}>
	<div class="truncate px-2.5 pt-1.5 pb-1 text-small text-fg-muted" data-selection-menu-count>{text ?? `${count} selected`}</div>
	{#each plain as action (action.id)}{@render item(action)}{/each}
	{#if danger.length}
		{#if plain.length}<MenuDivider />{/if}
		{#each danger as action (action.id)}{@render item(action)}{/each}
	{/if}
	{#if onclear}
		<MenuDivider />
		<MenuItem onselect={onclear}><span data-selection-menu-clear>Clear selection</span></MenuItem>
	{/if}
</Menu>
