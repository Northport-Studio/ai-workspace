<script lang="ts">
	/*
	 * The Items views on a phone (W20): what the view switch (List, Board, Cycles, Backlog, Projects, Ready to ship)
	 * holds on a desk, in a bottom sheet of 44px rows, the one shown ticked. Picking one closes the sheet.
	 */
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import BottomSheet from "../layout/BottomSheet.svelte";

	interface Props {
		views: readonly { value: string; label: string; icon?: IconName; hint?: string }[];
		value: string;
		/** Drawn in its parent's box (the design system, a phone mock). */
		inline?: boolean;
		onchange: (value: string) => void;
		onclose: () => void;
	}

	let { views, value, inline = false, onchange, onclose }: Props = $props();
</script>

<BottomSheet label="Views" title="Views" {inline} {onclose} data-views-sheet>
	<div class="rows" role="radiogroup" aria-label="Views">
		{#each views as view (view.value)}
			{@const on = view.value === value}
			<button
				type="button"
				class={["row", on && "on"]}
				role="radio"
				aria-checked={on}
				onclick={() => {
					onchange(view.value);
					onclose();
				}}
				data-views-sheet-row={view.value}
			>
				{#if view.icon}<Icon name={view.icon} class="p-i" />{/if}
				<span class="name">{view.label}{#if view.hint}<span class="p-c3 hint">{view.hint}</span>{/if}</span>
				{#if on}<Icon name="check" class="p-i" />{/if}
			</button>
		{/each}
	</div>
</BottomSheet>

<style>
	.rows {
		display: flex;
		flex-direction: column;
		padding: 0 var(--s2) var(--s2);
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-height: 44px;
		padding: 0 var(--s2);
		border: 0;
		border-radius: var(--r-2);
		background: none;
		color: inherit;
		font: inherit;
		font-size: var(--text-md);
		text-align: left;
		cursor: pointer;
	}
	.row:hover,
	.row.on {
		background: var(--hover);
	}
	.name {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}
	.hint {
		font-size: var(--text-sm);
	}
</style>
