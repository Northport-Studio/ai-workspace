<script lang="ts" module>
	export interface CanvasRect {
		x: number;
		y: number;
		width: number;
		height: number;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import { canvasKey, zoomLabel, zoomStep } from "./keys.ts";

	interface Props {
		/** 0.1 to 4. */
		zoom: number;
		offset: { x: number; y: number };
		grid?: "dots" | "none";
		/** A box selection being drawn, in screen px inside the ground. */
		selection?: CanvasRect | null;
		/** Draw the minimap corner (`minimap` snippet, or an empty frame). */
		minimap?: boolean;
		/** Show the zoom control (bottom right). */
		controls?: boolean;
		onZoom: (zoom: number) => void;
		onPan: (offset: { x: number; y: number }) => void;
		/** A box was drawn on empty ground (screen px); null when it ends. */
		onSelectRect?: (rect: CanvasRect | null) => void;
		/** Arrows on the ground: move the selected blocks. */
		onNudge?: (dx: number, dy: number) => void;
		/** Mod+0 or the zoom control's fit. */
		onFit?: () => void;
		/** Esc on the ground. */
		onClear?: () => void;
		/** The blocks (`.p-canvas-block`, placed with --x/--y/--w). */
		children?: Snippet;
		/** Lines between blocks: paths inside the ground's `svg.p-canvas-conn`. */
		connectors?: Snippet;
		minimapBody?: Snippet;
		label?: string;
		class?: string;
	}

	let { zoom, offset, grid = "dots", selection = null, minimap = false, controls = true, onZoom, onPan, onSelectRect, onNudge, onFit, onClear, children, connectors, minimapBody, label = "Canvas", class: klass = "" }: Props = $props();

	let space = $state(false); // ui-state: Space is held (drag pans)
	let pan = $state<{ x: number; y: number; ox: number; oy: number } | null>(null); // ui-state: a pan drag in progress
	let box = $state<{ x: number; y: number } | null>(null); // ui-state: where a box selection started

	const local = (e: PointerEvent) => {
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		return { x: e.clientX - r.left, y: e.clientY - r.top };
	};

	function down(e: PointerEvent) {
		if (e.button === 1 || (e.button === 0 && space)) {
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
			pan = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
			e.preventDefault();
		} else if (e.button === 0 && e.target === e.currentTarget && onSelectRect) {
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
			box = local(e);
		}
	}

	function move(e: PointerEvent) {
		if (pan) onPan({ x: pan.ox + e.clientX - pan.x, y: pan.oy + e.clientY - pan.y });
		else if (box) {
			const p = local(e);
			onSelectRect?.({ x: Math.min(p.x, box.x), y: Math.min(p.y, box.y), width: Math.abs(p.x - box.x), height: Math.abs(p.y - box.y) });
		}
	}

	function up() {
		if (box) onSelectRect?.(null);
		pan = null;
		box = null;
	}

	function wheel(e: WheelEvent) {
		if (e.metaKey || e.ctrlKey) {
			e.preventDefault();
			onZoom(Math.min(4, Math.max(0.1, +(zoom * Math.exp(-e.deltaY / 300)).toFixed(3))));
		} else {
			e.preventDefault();
			onPan({ x: offset.x - e.deltaX, y: offset.y - e.deltaY });
		}
	}

	function keydown(e: KeyboardEvent) {
		if (e.key === " " && e.target === e.currentTarget) {
			e.preventDefault();
			space = true;
			return;
		}
		const act = canvasKey(e, zoom);
		if (!act) return;
		if (act.kind === "nudge" && !onNudge) return;
		e.preventDefault();
		if (act.kind === "zoom") onZoom(act.zoom);
		else if (act.kind === "nudge") onNudge?.(act.dx, act.dy);
		else if (act.kind === "fit") onFit?.();
		else onClear?.();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
	class="p-canvas h-full {klass}"
	class:no-grid={grid === "none"}
	class:is-panning={!!pan}
	style:--zoom={zoom}
	style:--ox="{offset.x}px"
	style:--oy="{offset.y}px"
	style:cursor={space && !pan ? "grab" : undefined}
	role="application"
	aria-label={label}
	aria-roledescription="canvas"
	tabindex="0"
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={up}
	onwheel={wheel}
	onkeydown={keydown}
	onkeyup={(e) => e.key === " " && (space = false)}
	onblur={() => (space = false)}
>
	<div class="pointer-events-none absolute inset-0 origin-top-left" style:transform="translate({offset.x}px, {offset.y}px) scale({zoom})">
		{#if connectors}<svg class="p-canvas-conn" aria-hidden="true">{@render connectors()}</svg>{/if}
		<div class="pointer-events-auto">{@render children?.()}</div>
	</div>
	{#if selection}<div class="p-canvas-sel" style:--x="{selection.x}px" style:--y="{selection.y}px" style:--w="{selection.width}px" style:--h="{selection.height}px"></div>{/if}
	{#if minimap}<div class="p-minimap" aria-hidden="true">{@render minimapBody?.()}</div>{/if}
	{#if controls}
		<div class="p-canvas-zoom" role="group" aria-label="Zoom">
			<button type="button" class="p-ib" aria-label="Zoom out" onclick={() => onZoom(zoomStep(zoom, -1))}><Icon name="minus" size={14} class="p-i" /></button>
			<button type="button" class="p-tbtn" aria-label="Zoom to 100%" onclick={() => onZoom(1)}>{zoomLabel(zoom)}</button>
			<button type="button" class="p-ib" aria-label="Zoom in" onclick={() => onZoom(zoomStep(zoom, 1))}><Icon name="plus" size={14} class="p-i" /></button>
			{#if onFit}<button type="button" class="p-ib" aria-label="Fit" onclick={onFit}><Icon name="maximize-2" size={14} class="p-i" /></button>{/if}
		</div>
	{/if}
</div>
