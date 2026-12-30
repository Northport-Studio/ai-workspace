<script lang="ts">
	import { arrowHead, connectorPath, type GroundBox } from "./ground.ts";

	/**
	 * A line between two blocks (A49), drawn inside the board's `svg.p-canvas-conn`: it leaves the side facing the
	 * other block and bends into the side facing back, with an arrow head at `to`.
	 */
	interface Props {
		from: GroundBox;
		to: GroundBox;
		selected?: boolean;
		/** Draw the arrow head (a relation with a direction). */
		arrow?: boolean;
		/** What the line means, for the tooltip ("Spec of", "Shown from"). */
		label?: string;
	}

	let { from, to, selected = false, arrow = true, label }: Props = $props();

	const path = $derived(connectorPath(from, to));
</script>

<g data-connector>
	{#if label}<title>{label}</title>{/if}
	<path d={path.d} class:is-selected={selected} />
	{#if arrow}<path d={arrowHead(path.end)} class="end" />{/if}
</g>
