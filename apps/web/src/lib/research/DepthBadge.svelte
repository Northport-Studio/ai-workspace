<script lang="ts">
	/* A research doc's depth: Overview, Topic or Deep dive, with one to three bars. */
	import type { ResearchLayer } from "@yard/shared/contract";
	import { DEPTH_BARS, DEPTH_LABEL } from "./research.ts";

	let { layer, label }: { layer: ResearchLayer; label?: string } = $props();
</script>

<span class="p-badge outline depth" data-depth={layer}>
	<span class="bars" aria-hidden="true">
		{#each [1, 2, 3] as bar (bar)}<i class:on={bar <= DEPTH_BARS[layer]}></i>{/each}
	</span>{label ?? DEPTH_LABEL[layer]}
</span>

<style>
	.p-badge.depth {
		flex: none;
		gap: 5px;
		height: 20px;
		padding: 0 7px;
		color: var(--text-2);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.bars {
		display: inline-flex;
		gap: 1.5px;
		align-items: center;
	}
	.bars > i {
		width: 3px;
		height: 9px;
		border-radius: 999px;
		background: var(--line-strong);
	}
	.bars > i.on {
		background: var(--accent);
	}
</style>
