<script lang="ts">
	import { cx } from "../cx.ts";
	import { minimapLayout, minimapPan, viewBox, type GroundBox, type GroundViewport } from "./ground.ts";

	/**
	 * The board in a corner (A49): Pane's `.p-minimap` with each block as a small box and the view as an outlined one.
	 * A press or a drag there centres the board on that point (`onPan`); arrows move the view by a tenth of it.
	 */
	interface Props {
		blocks: (GroundBox & { id: string; selected?: boolean })[];
		viewport: GroundViewport;
		/** The board's size on screen, in px. */
		size: { w: number; h: number };
		onPan: (viewport: GroundViewport) => void;
		width?: number;
		height?: number;
		class?: string;
	}

	let { blocks, viewport, size, onPan, width = 140, height = 90, class: klass = "" }: Props = $props();

	const layout = $derived(minimapLayout(blocks, size.w > 0 ? viewBox(viewport, size) : null, width, height));
	let dragging = $state(false); // ui-state: a press on the minimap is being dragged

	function at(e: PointerEvent) {
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		onPan(minimapPan(layout, { x: e.clientX - r.left, y: e.clientY - r.top }, viewport.zoom, size));
	}

	function keydown(e: KeyboardEvent) {
		const step = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
		if (!step) return;
		e.preventDefault();
		onPan({ x: viewport.x + step[0]! * size.w * 0.1, y: viewport.y + step[1]! * size.h * 0.1, zoom: viewport.zoom });
	}
</script>

<div
	class={cx("p-minimap overflow-hidden", klass)}
	style:width="{width}px"
	style:height="{height}px"
	role="application"
	tabindex="0"
	aria-roledescription="minimap"
	aria-label="Minimap at {Math.round(viewport.zoom * 100)}%: press to move the view there, arrows pan"
	data-minimap
	onpointerdown={(e) => {
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		dragging = true;
		at(e);
	}}
	onpointermove={(e) => dragging && at(e)}
	onpointerup={() => (dragging = false)}
	onpointercancel={() => (dragging = false)}
	onkeydown={keydown}
>
	<svg class="absolute inset-0 h-full w-full" viewBox="0 0 {width} {height}" aria-hidden="true">
		{#each layout.blocks as box, i (blocks[i]!.id)}
			<rect x={box.x} y={box.y} width={box.w} height={box.h} rx="1" class={blocks[i]!.selected ? "fill-(--accent)" : "fill-(--line-strong)"} />
		{/each}
		{#if layout.view}
			<rect x={layout.view.x} y={layout.view.y} width={layout.view.w} height={layout.view.h} rx="2" class="fill-(--accent)/8 stroke-(--accent)" stroke-width="1" />
		{/if}
	</svg>
</div>
