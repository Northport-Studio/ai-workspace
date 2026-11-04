<script lang="ts" module>
	import type { StatusTone } from "../Status.svelte";

	/** One count of the overview: "2 need you". */
	export interface OverviewTile {
		id: string;
		count: number;
		label: string;
		href?: string;
		/** The number in a state's colour when it asks for attention. */
		tone?: StatusTone;
	}
</script>

<script lang="ts">
	/* The overview's counts, a tile each: a number and what it counts; a tile with an address is a link. Stateless. */
	interface Props {
		tiles: OverviewTile[];
		onnavigate: (href: string) => void;
	}

	let { tiles, onnavigate }: Props = $props();
	const TONE: Record<StatusTone, string> = { ok: "text-ok-text", warn: "text-warn-text", danger: "text-danger-text", info: "text-info-text", neutral: "text-fg" };
	const TILE = "flex min-w-0 flex-col gap-0.5 rounded-panel border border-line bg-surface px-3 py-3 text-fg no-underline";

	function go(event: MouseEvent, href: string) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		event.preventDefault();
		onnavigate(href);
	}
</script>

<ul class="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-3 p-0" aria-label="At a glance" data-overview-tiles>
	{#each tiles as tile (tile.id)}
		<li class="min-w-0" data-overview-tile={tile.id}>
			{#snippet body()}
				<span class={["text-h2 font-bold", tile.count > 0 && tile.tone ? TONE[tile.tone] : "text-fg"]} data-overview-count>{tile.count}</span>
				<span class="truncate text-small text-fg-muted">{tile.label}</span>
			{/snippet}
			{#if tile.href}
				<a href={tile.href} class={[TILE, "hover:border-line-strong"]} onclick={(event) => go(event, tile.href!)}>{@render body()}</a>
			{:else}
				<div class={TILE}>{@render body()}</div>
			{/if}
		</li>
	{/each}
</ul>
