<script lang="ts">
	import { formatBytes } from "@yard/shared";
	import { Ground, Icon, ZoomControl, type GroundViewport, type Selection } from "@yard/shared/ui";
	import { BAND_LABEL, layoutCanvas } from "./canvas-layout.ts";
	import type { FolderRow } from "./listing.ts";
	import { bundleType, extLabel, iconOf, nameSplit } from "./row-look.ts";

	/**
	 * One folder on the board's ground (A7): folders, Yard objects, images and other files in bands, an image as its
	 * thumbnail. A look at a folder, not a canvas of its own: nothing here is saved, the layout follows the folder.
	 * Drag the ground (or scroll) to pan, ⌘-scroll or the zoom control to zoom; click selects, double-click opens.
	 * Stateless but for the view: the rows, the selection and the thumbnails come in.
	 */
	let {
		rows,
		selection,
		thumb,
		onselectionchange,
		onopen,
		onvisible,
	}: {
		rows: FolderRow[];
		selection: Selection;
		thumb: (row: FolderRow) => string | null;
		onselectionchange: (selection: Selection) => void;
		onopen: (row: FolderRow) => void;
		onvisible: (row: FolderRow) => void;
	} = $props();

	// ui-state: where the ground is panned and zoomed, and a pan under way.
	let viewport = $state<GroundViewport>({ x: 0, y: 0, zoom: 1 });
	let panning = $state<{ x: number; y: number; vx: number; vy: number } | null>(null); // ui-state: a pan under way
	let width = $state(1200); // ui-state: the ground's width, for the layout

	const layout = $derived(layoutCanvas(rows, Math.max(480, width / viewport.zoom - 80)));

	$effect(() => {
		// Images ask for their thumbnail once they are laid out.
		for (const card of layout.cards) if (card.band === "images") onvisible(card.row);
	});

	function down(event: PointerEvent) {
		if (event.button !== 0 || (event.target as Element).closest("[data-files-card]")) return;
		panning = { x: event.clientX, y: event.clientY, vx: viewport.x, vy: viewport.y };
		(event.currentTarget as Element).setPointerCapture(event.pointerId);
		onselectionchange({ ids: [], anchor: null, cursor: null });
	}
	function move(event: PointerEvent) {
		if (!panning) return;
		viewport = { ...viewport, x: panning.vx + event.clientX - panning.x, y: panning.vy + event.clientY - panning.y };
	}
	function wheel(event: WheelEvent) {
		event.preventDefault();
		if (event.metaKey || event.ctrlKey) {
			const rect = (event.currentTarget as Element).getBoundingClientRect();
			zoomAt(viewport.zoom * Math.exp(-event.deltaY / 300), event.clientX - rect.left, event.clientY - rect.top);
		} else viewport = { ...viewport, x: viewport.x - event.deltaX, y: viewport.y - event.deltaY };
	}
	function zoomAt(zoom: number, px = width / 2, py = 200) {
		const z = Math.min(2, Math.max(0.25, zoom));
		const k = z / viewport.zoom;
		viewport = { zoom: z, x: px - (px - viewport.x) * k, y: py - (py - viewport.y) * k };
	}

	function pick(event: MouseEvent, row: FolderRow) {
		const mod = event.metaKey || event.ctrlKey || event.shiftKey;
		const ids = mod ? (selection.ids.includes(row.id) ? selection.ids.filter((id) => id !== row.id) : [...selection.ids, row.id]) : [row.id];
		onselectionchange({ ids, anchor: row.id, cursor: row.id });
	}
</script>

<div class="wrap" bind:clientWidth={width} data-files-canvas>
	<Ground {viewport} cursor={panning ? "grabbing" : "default"} class="ground" onpointerdown={down} onpointermove={move} onpointerup={() => (panning = null)} onwheel={wheel} role="application" aria-label="Files on a canvas">
		<div class="layer" style:transform="translate({viewport.x}px, {viewport.y}px) scale({viewport.zoom})">
			{#each layout.heads as head (head.band)}
				<div class="head p-c3" style:left="{head.x}px" style:top="{head.y}px">{BAND_LABEL[head.band]} <span class="p-num">{head.count}</span></div>
			{/each}
			{#each layout.cards as card (card.row.id)}
				{@const row = card.row}
				{@const src = card.band === "images" ? thumb(row) : null}
				{@const [name, ext] = nameSplit(row)}
				<button
					type="button"
					class="card"
					class:is-selected={selection.ids.includes(row.id)}
					class:flat={card.band === "folders"}
					style:left="{card.x}px"
					style:top="{card.y}px"
					style:width="{card.w}px"
					style:height="{card.h}px"
					onclick={(e) => pick(e, row)}
					ondblclick={() => onopen(row)}
					title={row.name}
					data-files-card={row.path}
				>
					{#if card.band !== "folders"}
						<span class="thumb p-tile-thumb">
							{#if src}<img {src} alt="" draggable="false" />{:else if row.bundle}<Icon name={iconOf(row)} class="p-i" /><span class="p-bicon" data-type={bundleType(row)}><Icon name={iconOf(row)} size="sm" /></span>{:else}<Icon name={iconOf(row)} class="p-i" />{/if}
							{#if extLabel(row)}<span class="p-tile-ext">{extLabel(row)}</span>{/if}
						</span>
					{:else}
						<Icon name={iconOf(row)} class="folder" />
					{/if}
					<span class="label">
						<span class="p-ell">{name}{#if ext}<span class="p-ext">{ext}</span>{/if}</span>
						{#if card.band !== "folders" && !row.dir}<span class="p-c3 p-sm">{formatBytes(row.size, "0 B")}</span>{/if}
					</span>
				</button>
			{/each}
		</div>
	</Ground>
	<div class="zoom"><ZoomControl zoom={viewport.zoom} onzoomin={() => zoomAt(viewport.zoom * 1.25)} onzoomout={() => zoomAt(viewport.zoom / 1.25)} onreset={() => zoomAt(1)} onfit={() => (viewport = { x: 0, y: 0, zoom: 1 })} /></div>
	<div class="note p-c3 p-sm">A look at this folder: nothing here is saved</div>
</div>

<style>
	.wrap {
		position: relative;
		flex: 1;
		min-height: 420px;
		display: flex;
	}
	.wrap :global(.ground) {
		flex: 1;
		position: relative;
	}
	.layer {
		position: absolute;
		left: 0;
		top: 0;
		transform-origin: 0 0;
	}
	.head {
		position: absolute;
		font-size: var(--text-sm);
		font-weight: 600;
		white-space: nowrap;
	}
	.card {
		position: absolute;
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 6px;
		border-radius: var(--r-3);
		background: var(--raised);
		box-shadow: var(--shadow-1), 0 0 0 1px var(--line);
		text-align: left;
		color: var(--text);
		font: inherit;
		border: 0;
		cursor: default;
	}
	.card.flat {
		flex-direction: row;
		align-items: center;
		padding: 0 12px;
		gap: 10px;
	}
	.card:hover {
		box-shadow: var(--shadow-2), 0 0 0 1px var(--line-strong);
	}
	.card.is-selected {
		box-shadow: var(--shadow-1), 0 0 0 2px var(--accent);
	}
	.card:focus-visible {
		box-shadow: var(--focus);
	}
	.thumb {
		flex: 1;
		height: auto;
		min-height: 0;
	}
	.thumb img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.label {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 6px;
		min-width: 0;
		padding: 0 2px;
	}
	.zoom {
		position: absolute;
		right: 12px;
		bottom: 12px;
	}
	.note {
		position: absolute;
		left: 12px;
		bottom: 12px;
	}
</style>
