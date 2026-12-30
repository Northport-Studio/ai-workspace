<script lang="ts">
	/** A removed row in a short list: Undo brings the item back; "Remove again" takes it out to show the collapse. */
	import { RemovedRow, collapse, flip, type IconName } from "@yard/shared/ui";

	let { text = `"Keep folder structure when exporting" deleted`, icon = "trash", ms = 10000, still = false }: { text?: string; icon?: string; ms?: number; still?: boolean } = $props();

	let removed = $state(true);
	const rows = $derived(["Bulk download stops at 200 assets", removed ? null : "Keep folder structure when exporting", "The spec page loses my place after a reload"]);
</script>

<div class="flex w-full flex-col gap-3" data-story-still={still || undefined}>
	<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-(--r-3) border border-line bg-(--panel) p-0">
		{#each rows as row (row ?? "removed")}
			<li animate:flip out:collapse>
				{#if row}
					<div class="px-3.5 py-3 text-(length:--text-md)/(--lh) text-fg">{row}</div>
				{:else}
					<RemovedRow {text} icon={icon as IconName} {ms} keys="⌘Z" ariaKeys="Meta+Z" onundo={() => (removed = false)} />
				{/if}
			</li>
		{/each}
	</ul>
	{#if !removed}<button type="button" class="self-start text-(length:--text-sm)/(--lh) text-accent-text" onclick={() => (removed = true)}>Remove again</button>{/if}
</div>

<style>
	/* The state with reduced motion: the bar stands still (base.css does this for the whole page when it is asked). */
	[data-story-still] :global([data-removed-bar]) {
		animation: none;
	}
</style>
