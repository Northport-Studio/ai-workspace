<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One thing a board can hold, as a tile: its name and one sentence on what it is. */
	export interface AddTile {
		id: string;
		name: string;
		icon: IconName;
		/** One sentence. */
		detail: string;
		/** Pressing the tile adds it. False: the tile only names the kind, and `more` are its ways in. */
		action?: boolean;
		/** Other ways in, as small buttons under the sentence: "Upload files", "Link". */
		more?: { id: string; label: string }[];
		/** A quiet word beside the name: "new". */
		badge?: string;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";

	interface Props {
		tiles: AddTile[];
		/** A tile, or one of its `more` buttons, was pressed. */
		onadd: (id: string) => void;
		/** Smaller kinds that need no sentence, in a row under the tiles: "Frame", "Tree". */
		extras?: { id: string; label: string }[];
		disabled?: boolean;
	}

	let { tiles, onadd, extras = [], disabled = false }: Props = $props();

	/** Arrow keys move between the tiles and their buttons. */
	function keydown(event: KeyboardEvent) {
		if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
		const stops = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("button:not(:disabled)")];
		const at = stops.indexOf(document.activeElement as HTMLElement);
		event.preventDefault();
		stops[Math.min(stops.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
	}
</script>

{#snippet head(tile: AddTile)}
	<span class="flex h-6 flex-none items-center"><Icon name={tile.icon} size={20} class="text-(--text-2)" /></span>
	<span class="flex min-w-0 flex-1 flex-col gap-0.5">
		<span class="flex min-w-0 items-center gap-2"><span class="text-(length:--text-md)/(--lh) font-semibold text-fg">{tile.name}</span>{#if tile.badge}<span class="ml-auto flex-none text-(length:--text-sm)/(--lh) text-(--text-2)" data-add-badge>{tile.badge}</span>{/if}</span>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{tile.detail}</span>
	</span>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="flex flex-col gap-1.5 p-2" data-add-menu onkeydown={keydown}>
	{#each tiles as tile (tile.id)}
		<div class="flex min-w-0 flex-col rounded-(--r-2) bg-(--panel)" data-add-tile={tile.id}>
			{#if tile.action !== false}
				<button
					type="button"
					{disabled}
					class="flex min-h-14 w-full min-w-0 items-start gap-3 rounded-(--r-2) border-none bg-transparent px-3 py-2.5 text-left text-fg transition-colors duration-150 hover:bg-(--hover) disabled:opacity-60"
					data-add={tile.id}
					onclick={() => onadd(tile.id)}
				>
					{@render head(tile)}
				</button>
			{:else}
				<div class="flex min-w-0 items-start gap-3 px-3 py-2.5 text-fg">{@render head(tile)}</div>
			{/if}
			{#if tile.more?.length}
				<div class="-mt-1 flex flex-wrap gap-1.5 pb-2.5 pl-[44px] pr-3">
					{#each tile.more as item (item.id)}
						<button type="button" {disabled} class="h-7 rounded-(--r-2) border border-line bg-(--panel) px-2 text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover) disabled:opacity-60" data-add={item.id} onclick={() => onadd(item.id)}>{item.label}</button>
					{/each}
				</div>
			{/if}
		</div>
	{/each}
	{#if extras.length}
		<div class="flex flex-wrap items-center gap-1.5 px-1 pt-1">
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Also</span>
			{#each extras as item (item.id)}
				<button type="button" {disabled} class="h-7 rounded-(--r-2) border border-line bg-(--panel) px-2 text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover) disabled:opacity-60" data-add={item.id} onclick={() => onadd(item.id)}>{item.label}</button>
			{/each}
		</div>
	{/if}
</div>
