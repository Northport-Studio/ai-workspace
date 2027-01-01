<script lang="ts">
	/*
	 * A goal block left on a canvas from before Goals were removed: a plain card with the sentence it was last known by.
	 * It opens nothing and has no actions besides the block's own menu.
	 */
	import Icon from "../Icon.svelte";

	interface Props {
		/** The goal's sentence as the block last knew it. */
		title?: string;
		/** The block's "…" menu. Absent: not offered (a preview, or read only). */
		onmore?: (anchor: HTMLElement) => void;
	}

	let { title = "", onmore }: Props = $props();
</script>

<div class="flex h-full min-h-0 flex-col gap-1.5 overflow-hidden rounded-(--r-3) border border-line bg-(--panel) p-3 text-fg" data-component="GoalBlock" data-goal-removed>
	<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
		<Icon name="target" size={14} class="flex-none" />
		<span class="min-w-0 flex-1 truncate">Goal (removed)</span>
		{#if onmore}
			<button type="button" aria-label="More" class="grid size-6 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg" onclick={(e) => onmore?.(e.currentTarget)}>
				<Icon name="ellipsis" size={14} />
			</button>
		{/if}
	</div>
	<p class="m-0 line-clamp-3 text-(length:--text-md)/(--lh)">{title || "A goal"}</p>
	<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Goals were removed from Yard. Plan work with tasks and cycles instead.</p>
</div>
