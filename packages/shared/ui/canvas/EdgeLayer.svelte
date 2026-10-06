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
		/** SVG path data, see `sourceEdgePath` and `linkEdgePath`. */
		d: string;
		/** `source`: repo → extracted file. `link`: an arrow someone drew, with its head at the end. */
		kind: "source" | "link";
		/** A link's label, drawn at `mid`. */
		label?: string;
		mid?: { x: number; y: number };
	}

	/** Repo → file: from the repo's right edge (30px down) to the file's left edge (22px down). */
	export function sourceEdgePath(from: CanvasRect, to: CanvasRect): string {
		const a = { x: from.x + from.w, y: from.y + 30 };
		const z = { x: to.x, y: to.y + 22 };
		return `M${a.x} ${a.y} C${a.x + 40} ${a.y},${z.x - 40} ${z.y},${z.x} ${z.y}`;
	}

	/**
	 * An arrow from one block to another: out of the side of `from` that faces `to`, into the facing side of `to`, as a
	 * gentle curve. `mid` is where its label goes.
	 */
	export function linkEdgePath(from: CanvasRect, to: CanvasRect): { d: string; mid: { x: number; y: number } } {
		const fc = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
		const tc = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
		const dx = tc.x - fc.x;
		const dy = tc.y - fc.y;
		// Side by side: right edge to left edge (or the other way); stacked: bottom to top.
		const sideways = Math.abs(dx) * from.h >= Math.abs(dy) * from.w;
		const a = sideways ? { x: dx >= 0 ? from.x + from.w : from.x, y: fc.y } : { x: fc.x, y: dy >= 0 ? from.y + from.h : from.y };
		const z = sideways ? { x: dx >= 0 ? to.x : to.x + to.w, y: tc.y } : { x: tc.x, y: dy >= 0 ? to.y : to.y + to.h };
		const pull = Math.max(30, (sideways ? Math.abs(z.x - a.x) : Math.abs(z.y - a.y)) / 2);
		const c1 = sideways ? { x: a.x + Math.sign(dx || 1) * pull, y: a.y } : { x: a.x, y: a.y + Math.sign(dy || 1) * pull };
		const c2 = sideways ? { x: z.x - Math.sign(dx || 1) * pull, y: z.y } : { x: z.x, y: z.y - Math.sign(dy || 1) * pull };
		// The point halfway along a cubic Bézier.
		const mid = { x: (a.x + 3 * c1.x + 3 * c2.x + z.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + z.y) / 8 };
		return { d: `M${a.x} ${a.y} C${c1.x} ${c1.y},${c2.x} ${c2.y},${z.x} ${z.y}`, mid };
	}
</script>

<script lang="ts">
	interface Props {
		edges: CanvasEdge[];
		/** Stacking order: above groups (1), below blocks (3). */
		z?: number;
	}

	let { edges, z = 2 }: Props = $props();
	// One marker per layer: two canvases on a page (the design system) must not share an id.
	const uid = $props.id();
	const arrow = `canvas-arrow-${uid}`;
</script>

<svg class="pointer-events-none absolute inset-0 h-full w-full overflow-visible" style="z-index:{z}" aria-hidden="true">
	<defs>
		<marker id={arrow} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
			<path d="M0 0 L10 5 L0 10 z" class="fill-fg-3" />
		</marker>
	</defs>
	{#each edges as edge (edge.id)}
		{#if edge.kind === "link"}
			<path d={edge.d} fill="none" stroke-width="1.8" class="stroke-fg-3" marker-end="url(#{arrow})" data-edge-link={edge.id} />
			{#if edge.label && edge.mid}
				<text x={edge.mid.x} y={edge.mid.y} dy="-6" text-anchor="middle" class="fill-fg-2 stroke-bg font-mono text-[12px]" stroke-width="4" paint-order="stroke" data-edge-label>{edge.label}</text>
			{/if}
		{:else}
			<path d={edge.d} fill="none" stroke-width="1.6" class="stroke-accent/55" />
		{/if}
	{/each}
</svg>
