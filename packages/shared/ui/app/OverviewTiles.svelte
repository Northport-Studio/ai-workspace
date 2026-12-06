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
		/** Said in place of the count when the number is not a count: "+1,204 −310", "2.5 days", "68%". */
		value?: string;
		/** A muted line under the label, on a tile: "in 3 projects this week". */
		detail?: string;
	}
</script>

<script lang="ts">
	/*
	 * The overview's counts, a tile each: a number (or a value: "2.5 days") and what it counts, with a muted detail
	 * under it; a tile with an address is a link. `line` says them in one quiet line of links instead
	 * ("2 need you · 1 working"), the counts of nothing left out. Stateless.
	 */
	interface Props {
		tiles: OverviewTile[];
		variant?: "tiles" | "line";
		onnavigate: (href: string) => void;
	}

	let { tiles, variant = "tiles", onnavigate }: Props = $props();
	const counted = $derived(tiles.filter((tile) => tile.count > 0));
	const TONE: Record<StatusTone, string> = { ok: "text-ok-text", warn: "text-warn-text", danger: "text-danger-text", info: "text-info-text", neutral: "text-fg" };
	const TILE = "flex min-w-0 flex-col gap-0.5 rounded-panel border border-line bg-surface px-3 py-3 text-fg no-underline";

	function go(event: MouseEvent, href: string) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		event.preventDefault();
		onnavigate(href);
	}
</script>

{#if variant === "line"}
	{#if counted.length}
		<ul class="m-0 flex list-none flex-wrap items-center gap-x-2 gap-y-1 p-0 text-body text-fg-muted" aria-label="At a glance" data-overview-tiles="line">
			{#each counted as tile, index (tile.id)}
				<li class="flex items-center gap-2" data-overview-tile={tile.id}>
					{#if index > 0}<span aria-hidden="true">·</span>{/if}
					{#if tile.href}
						<a href={tile.href} class={["no-underline hover:underline", tile.tone ? TONE[tile.tone] : "text-fg-muted hover:text-fg"]} onclick={(event) => go(event, tile.href!)}><b class="font-bold" data-overview-count>{tile.value ?? tile.count}</b> {tile.label}</a>
					{:else}
						<span><b class="font-bold" data-overview-count>{tile.value ?? tile.count}</b> {tile.label}</span>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
{:else}
<ul class="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-3 p-0" aria-label="At a glance" data-overview-tiles>
	{#each tiles as tile (tile.id)}
		<li class="min-w-0" data-overview-tile={tile.id}>
			{#snippet body()}
				<span class={["truncate text-h2 font-bold tabular-nums", tile.count > 0 && tile.tone ? TONE[tile.tone] : "text-fg"]} data-overview-count>{tile.value ?? tile.count}</span>
				<span class={["truncate text-small", tile.detail ? "text-fg" : "text-fg-muted"]}>{tile.label}</span>
				{#if tile.detail}<span class="truncate text-small text-fg-muted" data-overview-detail>{tile.detail}</span>{/if}
			{/snippet}
			{#if tile.href}
				<a href={tile.href} class={[TILE, "hover:border-line-strong"]} onclick={(event) => go(event, tile.href!)}>{@render body()}</a>
			{:else}
				<div class={TILE}>{@render body()}</div>
			{/if}
		</li>
	{/each}
</ul>
{/if}
