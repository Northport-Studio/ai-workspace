<script lang="ts" module>
	/** A block's box in canvas coordinates. */
	export interface CanvasRect {
		x: number;
		y: number;
		w: number;
		h: number;
	}

	export interface CanvasEdge {
		id: string;
		/** SVG path data, see `sourceEdgePath`. */
		d: string;
		/** `source`: repo → extracted file. */
		kind: "source";
	}

	/** Repo → file: from the repo's right edge (30px down) to the file's left edge (22px down). */
	export function sourceEdgePath(from: CanvasRect, to: CanvasRect): string {
		const a = { x: from.x + from.w, y: from.y + 30 };
		const z = { x: to.x, y: to.y + 22 };
		return `M${a.x} ${a.y} C${a.x + 40} ${a.y},${z.x - 40} ${z.y},${z.x} ${z.y}`;
	}
</script>

<script lang="ts">
	interface Props {
		edges: CanvasEdge[];
		/** Stacking order: above groups (1), below blocks (3). */
		z?: number;
	}

	let { edges, z = 2 }: Props = $props();
</script>

<svg class="pointer-events-none absolute inset-0 h-full w-full overflow-visible" style="z-index:{z}" aria-hidden="true">
	{#each edges as edge (edge.id)}
		<path d={edge.d} fill="none" stroke-width="1.6" class="stroke-accent/55" />
	{/each}
</svg>
