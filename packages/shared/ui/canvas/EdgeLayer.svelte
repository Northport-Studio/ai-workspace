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
		/** `source`: repo → extracted file. `link`: a connector someone (or an agent) drew between two blocks. */
		kind: "source" | "link";
		/** A connector's label, drawn at `mid`. */
		label?: string;
		mid?: { x: number; y: number };
		/** A connector that starts at a spec or a prototype ("this is about that"): a thinner line with a dot at each end, no arrow and no label. */
		thin?: boolean;
		/** Being dragged out of a block, not stored yet: dashed. */
		pending?: boolean;
		/** Its two ends, for the dots of a thin connector. */
		ends?: [{ x: number; y: number }, { x: number; y: number }];
	}

	/** Repo → file: from the repo's right edge (30px down) to the file's left edge (22px down). */
	export function sourceEdgePath(from: CanvasRect, to: CanvasRect): string {
		const a = { x: from.x + from.w, y: from.y + 30 };
		const z = { x: to.x, y: to.y + 22 };
		return `M${a.x} ${a.y} C${a.x + 40} ${a.y},${z.x - 40} ${z.y},${z.x} ${z.y}`;
	}

	/**
	 * A connector between two blocks: from the middle of the side of one that faces the other to the facing side of the
	 * other, curved along the direction they lie in. Returns the path and its middle, where a label goes.
	 */
	export function linkEdgePath(from: CanvasRect, to: CanvasRect): { d: string; mid: { x: number; y: number }; ends: [{ x: number; y: number }, { x: number; y: number }] } {
		const fc = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
		const tc = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
		const dx = tc.x - fc.x;
		const dy = tc.y - fc.y;
		// Along the axis with the wider gap between the two boxes: side to side when they stand apart, else top to bottom.
		const gapX = Math.max(to.x - (from.x + from.w), from.x - (to.x + to.w));
		const gapY = Math.max(to.y - (from.y + from.h), from.y - (to.y + to.h));
		const sideways = gapX >= gapY;
		const a = sideways ? { x: dx >= 0 ? from.x + from.w : from.x, y: fc.y } : { x: fc.x, y: dy >= 0 ? from.y + from.h : from.y };
		const z = sideways ? { x: dx >= 0 ? to.x : to.x + to.w, y: tc.y } : { x: tc.x, y: dy >= 0 ? to.y : to.y + to.h };
		const bend = Math.max(30, (sideways ? Math.abs(z.x - a.x) : Math.abs(z.y - a.y)) / 2);
		const c1 = sideways ? { x: a.x + Math.sign(dx || 1) * bend, y: a.y } : { x: a.x, y: a.y + Math.sign(dy || 1) * bend };
		const c2 = sideways ? { x: z.x - Math.sign(dx || 1) * bend, y: z.y } : { x: z.x, y: z.y - Math.sign(dy || 1) * bend };
		return { d: `M${a.x} ${a.y} C${c1.x} ${c1.y},${c2.x} ${c2.y},${z.x} ${z.y}`, mid: { x: (a.x + 3 * c1.x + 3 * c2.x + z.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + z.y) / 8 }, ends: [a, z] };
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
	<defs>
		<marker id="edge-link-end" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
			<path d="M0 0.5 L7.5 4 L0 7.5 z" class="fill-fg-muted" />
		</marker>
	</defs>
	{#each edges as edge (edge.id)}
		{#if edge.kind === "link" && edge.thin}
			<path d={edge.d} fill="none" stroke-width="1" stroke-dasharray={edge.pending ? "4 4" : undefined} class="stroke-fg-muted" data-edge="thin" data-edge-pending={edge.pending ? "" : undefined} />
			{#each edge.ends ?? [] as end, i (i)}<circle cx={end.x} cy={end.y} r="2.5" class="fill-fg-muted" />{/each}
		{:else if edge.kind === "link"}
			<path d={edge.d} fill="none" stroke-width="1.5" class="stroke-fg-muted" marker-end="url(#edge-link-end)" data-edge="link" />
			{#if edge.label && edge.mid}
				<text x={edge.mid.x} y={edge.mid.y} dy="-6" text-anchor="middle" class="fill-fg font-sans text-small [paint-order:stroke] stroke-bg stroke-[4px]" data-edge-label>{edge.label}</text>
			{/if}
		{:else}
			<path d={edge.d} fill="none" stroke-width="1.5" class="stroke-fg-muted" />
		{/if}
	{/each}
</svg>
