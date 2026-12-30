<script lang="ts">
	/* One row of the commit graph on Pane's `svg.p-graph` (F27): lanes passing through, the commit's node, a merge curving off. */
	import { laneShapes, lanesWidth, ROW, type Lane } from "./git.ts";

	interface Props {
		lanes: Lane[];
		/** Width in px; by default enough for the lanes, at least 48. */
		width?: number;
		class?: string;
	}

	let { lanes, width, class: klass = "" }: Props = $props();

	const w = $derived(width ?? lanesWidth(lanes));
	const shape = $derived(laneShapes(lanes));
</script>

<svg class="p-graph {klass}" viewBox="0 0 {w} {ROW}" style:--w="{w}px" aria-hidden="true">
	{#each shape.lines as line, i (i)}<path class="ln c{line.color}" d={line.d} />{/each}
	{#each shape.nodes as node, i (i)}<circle class="node c{node.color}" class:head={node.head} cx={node.cx} cy={ROW / 2} r="4" />{/each}
</svg>
