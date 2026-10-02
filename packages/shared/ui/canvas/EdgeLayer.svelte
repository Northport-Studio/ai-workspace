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
		/** SVG path data, see `sourceEdgePath` / `linkEdgePath`. */
		d: string;
		/** `source`: repo → extracted file (solid). `link`: container → linked block (dashed). */
		kind: "source" | "link";
	}

	/** Repo → file: from the repo's right edge (30px down) to the file's left edge (22px down). */
	export function sourceEdgePath(from: CanvasRect, to: CanvasRect): string {
		const a = { x: from.x + from.w, y: from.y + 30 };
		const z = { x: to.x, y: to.y + 22 };
		return `M${a.x} ${a.y} C${a.x + 40} ${a.y},${z.x - 40} ${z.y},${z.x} ${z.y}`;
	}

	/** Container → linked block: from the container's top-left corner to the block's top centre. */
	export function linkEdgePath(container: CanvasRect, block: CanvasRect): string {
		const a = { x: container.x + 14, y: container.y + 18 };
		const z = { x: block.x + block.w / 2, y: block.y + 24 };
		return `M${a.x} ${a.y} C${a.x - 80} ${a.y},${z.x + 60} ${z.y - 40},${z.x} ${z.y}`;
	}
</script>

<script lang="ts">
	interface Props {
		edges: CanvasEdge[];
		/** Stacking order: above frames (1), below blocks (3). */
		z?: number;
	}

	let { edges, z = 2 }: Props = $props();
</script>

<svg class="pointer-events-none absolute inset-0 h-full w-full overflow-visible" style="z-index:{z}" aria-hidden="true">
	{#each edges as edge (edge.id)}
		{#if edge.kind === "source"}
			<path d={edge.d} fill="none" stroke-width="1.6" class="stroke-accent/55" />
		{:else}
			<path d={edge.d} fill="none" stroke-width="1.6" stroke-dasharray="5 4" class="stroke-accent-text" />
		{/if}
	{/each}
</svg>
