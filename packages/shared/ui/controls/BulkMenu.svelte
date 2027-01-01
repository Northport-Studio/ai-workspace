<script lang="ts">
	/*
	 * The right-click (or ⋯) menu of a row that is part of a selection of several: the same actions as the selection
	 * bar (`SelectionBar`), with the same labels and in the same order, so the selection can be acted on where the
	 * pointer is. A head says how many are selected; destructive actions come after a divider, in red; "Clear
	 * selection" ends it, after "Deselect" (this row only) when it is given:
	 * a touch screen has no ⌘/Ctrl-click to take one row out. Every item closes the menu; while an action runs, the actions wait.
	 * Pane's `.p-menu` rows and `.p-mhead` (F52); on a phone the Menu is a bottom sheet.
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
		/** "Deselect": takes the row the menu opened on out of the selection. Left out, there is none. */
		ondeselect?: () => void;
		/** "Clear selection": left out, there is none. */
		onclear?: () => void;
		onclose: () => void;
	}

	let { anchor, point, count, text, label, actions, running = null, width = 240, onaction, ondeselect, onclear, onclose }: Props = $props();

	const plain = $derived(actions.filter((action) => !action.danger));
	const danger = $derived(actions.filter((action) => action.danger));
</script>

{#snippet item(action: SelectionAction)}
	<MenuItem tone={action.danger ? "danger" : "default"} disabled={running !== null || action.disabled} onselect={() => onaction(action.id, anchor ?? document.body)}>
		<span class="label" data-bulk-action={action.id} aria-busy={running === action.id || undefined}>{running === action.id ? "Working…" : action.label}</span>
	</MenuItem>
{/snippet}

<Menu {anchor} {point} placement="bottom-end" {width} label={label ?? `Actions for ${count} selected`} {onclose} data={{ "data-selection-menu": String(count) }}>
	<div class="p-mhead head" data-selection-menu-count>{text ?? `${count} selected`}</div>
	{#each plain as action (action.id)}{@render item(action)}{/each}
	{#if danger.length}
		{#if plain.length}<MenuDivider />{/if}
		{#each danger as action (action.id)}{@render item(action)}{/each}
	{/if}
	{#if ondeselect || onclear}
		<MenuDivider />
		{#if ondeselect}<MenuItem onselect={ondeselect}><span data-selection-menu-deselect>Deselect</span></MenuItem>{/if}
		{#if onclear}<MenuItem onselect={onclear}><span data-selection-menu-clear>Clear selection</span></MenuItem>{/if}
	{/if}
</Menu>

<style>
	.label,
	.head {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.head {
		color: var(--text-2);
	}
</style>
