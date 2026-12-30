<script lang="ts">
	/*
	 * The done criteria's tiles (ported from `lib/container/CriteriaTiles.svelte` to Pane, step W12): one per priority
	 * (Must, Should, Nice to have, or one "Done criteria" for a spec not ranked) with how many are met and a bar; a tile
	 * with all of its criteria met (or skipped) turns green.
	 */
	import type { CriteriaGroup } from "./plan.svelte.ts";

	interface Props {
		groups: CriteriaGroup[];
	}

	let { groups }: Props = $props();
	const left = (g: CriteriaGroup) => Math.max(0, g.total - g.done - g.skipped);
	const share = (g: CriteriaGroup) => (g.total - g.skipped > 0 ? Math.round((g.done / (g.total - g.skipped)) * 100) : 100);
</script>

<div class="tiles" data-criteria-tiles>
	{#each groups as g (g.priority)}
		{@const full = left(g) === 0}
		<div class="tile" class:full data-criteria-tile={g.priority} data-met={`${g.done}/${g.total}`}>
			<span class={["p-badge", full ? "success" : g.priority === "must" ? "danger" : g.priority === "should" ? "warning" : ""]}>{g.label}</span>
			<span class="count"><b>{g.done}</b> <span class="p-c3">of {g.total}{g.skipped ? ` · ${g.skipped} skipped` : ""}</span></span>
			<span class={["p-progress", full && "success"]} style:--v={`${share(g)}%`} role="progressbar" aria-valuenow={share(g)} aria-valuemin={0} aria-valuemax={100} aria-label={`${g.label}: ${g.done} of ${g.total} met`}><span></span></span>
		</div>
	{/each}
</div>

<style>
	.tiles {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		gap: var(--s2);
	}
	.tile {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		min-width: 0;
		padding: var(--s2) var(--s2);
		border-radius: var(--r-3);
		background: var(--raised);
		box-shadow: 0 0 0 1px var(--line);
	}
	.tile.full {
		background: var(--success-soft);
		box-shadow: 0 0 0 1px color-mix(in srgb, var(--success) 40%, transparent);
	}
	.tile > .p-badge {
		align-self: flex-start;
	}
	.count {
		font-variant-numeric: tabular-nums;
	}
	.count b {
		font-size: var(--text-lg);
		font-weight: 600;
	}
</style>
