<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One action of the sheet. Without `onselect` it is shown disabled (the thing has no such action). */
	export interface ActionSheetItem {
		id: string;
		label: string;
		icon: IconName;
		/** A second line, or why it is disabled. */
		hint?: string;
		/** Opens a list of its own (a place to pick): the label ends in "…" and a chevron follows. */
		more?: boolean;
		onselect?: () => void;
	}
</script>

<script lang="ts">
	/*
	 * What holding a thing on a touch screen opens: a bottom sheet named after the thing, with its actions as large
	 * rows (Copy first). A row that picks a place (`more`) opens a list of its own, drawn by the same sheet with a
	 * back button (`onback`).
	 */
	import Icon from "../Icon.svelte";
	import Sheet from "./Sheet.svelte";

	interface Props {
		/** The thing held, as the sheet's title (or the list's, one level down). */
		title: string;
		/** The thing's icon beside the title. */
		icon?: IconName;
		items: ActionSheetItem[];
		/** One level down (a list of places): goes back to the actions. */
		onback?: () => void;
		/** What a list with no places says. */
		empty?: string;
		onclose: () => void;
		/** Rendered in place, for the catalog. */
		inline?: boolean;
	}

	let { title, icon, items, onback, empty = "Nothing here", onclose, inline = false }: Props = $props();
	const ROW = "flex min-h-12 w-full items-center gap-3 rounded-(--r-2) border-none bg-transparent px-3 text-left text-(length:--text-md)/(--lh) text-fg enabled:hover:bg-(--hover) enabled:active:bg-(--press) disabled:opacity-50";
</script>

<Sheet {title} placement="bottom" {onclose} {inline} data={{ "data-action-sheet": "" }}>
	{#snippet header()}
		{#if icon && !onback}<Icon name={icon} size={16} class="flex-none text-(--text-2)" />{/if}
	{/snippet}
	<ul class="m-0 flex list-none flex-col p-2 pt-0" role="menu" aria-label={title}>
		{#if onback}
			<li class="m-0 p-0"><button type="button" role="menuitem" class={ROW} data-action-sheet-back onclick={onback}><Icon name="chevron-left" size={18} class="flex-none text-(--text-2)" /><span class="truncate text-(--text-2)">Back</span></button></li>
		{/if}
		{#each items as item (item.id)}
			<li class="m-0 p-0">
				<button type="button" role="menuitem" class={ROW} disabled={!item.onselect} data-sheet-action={item.id} onclick={() => item.onselect?.()}>
					<Icon name={item.icon} size={18} class="flex-none text-(--text-2)" />
					<span class="flex min-w-0 flex-1 flex-col">
						<span class="truncate">{item.label}</span>
						{#if item.hint}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{item.hint}</span>{/if}
					</span>
					{#if item.more}<Icon name="chevron-right" size={16} class="flex-none text-(--text-2)" />{/if}
				</button>
			</li>
		{:else}
			<li class="m-0 px-3 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)">{empty}</li>
		{/each}
	</ul>
</Sheet>
