<script lang="ts">
	/*
	 * A canvas, small and read-only: the quick view of a canvas placed in a doc, and the same view full screen. Fitted to
	 * its blocks once it has a size; a drag pans it, the buttons zoom. Nothing on it can be selected or edited.
	 */
	import { Button, Icon, IconButton, Spinner, EmptyState } from "@yard/shared/ui";
	import CanvasBlock from "./CanvasBlock.svelte";
	import type { CanvasPreviewState } from "./canvas-preview.svelte.ts";

	interface Props {
		preview: CanvasPreviewState;
		/** Told how many blocks it shows, once it knows. */
		oncount?: (count: number) => void;
	}

	let { preview, oncount }: Props = $props();

	const board = $derived(preview.board);
	const blocks = $derived(preview.blocks);
	const rects = $derived(blocks.map((block) => preview.canvas.rectOf(block)));
	/** Moved by hand (a pan, a zoom): it stays where it was put. Until then it is fitted to its frame as that settles (a window that opens grows). */
	let moved = $state(false); // ui-state: the view was panned or zoomed by hand, so it is no longer fitted
	$effect(() => {
		void board.size.w;
		void board.size.h;
		if (!moved) board.fit(rects);
	});
	const zoom = (factor: number) => {
		moved = true;
		board.zoomBy(factor);
	};
	$effect(() => {
		if (!preview.loading) oncount?.(preview.count);
	});
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	bind:clientWidth={board.size.w}
	bind:clientHeight={board.size.h}
	class="canvas-dots relative h-full min-h-0 w-full min-w-0 touch-none select-none overflow-hidden bg-canvas"
	style="background-position:{board.viewport.x}px {board.viewport.y}px;background-size:{20 * board.viewport.zoom}px {20 * board.viewport.zoom}px"
	data-canvas-preview={preview.sheetId}
	data-preview-state={preview.missing ? "missing" : preview.loading ? "loading" : "ready"}
	onpointerdown={(event) => {
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		moved = true;
		board.down(event);
	}}
	onpointermove={board.move}
	onpointerup={board.up}
	onpointercancel={board.up}
>
	{#if preview.missing}
		<div class="grid h-full place-items-center p-4"><EmptyState>The computer is offline and no copy of this canvas was stored.</EmptyState></div>
	{:else if preview.loading}
		<div class="grid h-full place-items-center"><Spinner size={18} /></div>
	{:else if blocks.length === 0}
		<div class="grid h-full place-items-center p-4"><EmptyState data={{ "data-preview-empty": "" }}>Nothing on this canvas yet.</EmptyState></div>
	{:else}
		<div class="pointer-events-none absolute left-0 top-0 h-px w-px origin-top-left" style="transform:translate({board.viewport.x}px,{board.viewport.y}px) scale({board.viewport.zoom})" aria-hidden="true">
			{#each blocks as block (block.id)}
				<CanvasBlock canvas={preview.canvas} {block} preview={{ picked: false }} />
			{/each}
		</div>
		<div class="absolute bottom-2 right-2 flex items-center gap-1 rounded-control border border-line bg-surface p-0.5 shadow-overlay" onpointerdown={(event) => event.stopPropagation()}>
			<IconButton label="Zoom out" onclick={() => zoom(1 / 1.25)}><Icon name="minus" size={16} /></IconButton>
			<span class="w-11 text-center font-mono text-small text-fg-muted">{Math.round(board.viewport.zoom * 100)}%</span>
			<IconButton label="Zoom in" onclick={() => zoom(1.25)}><Icon name="plus" size={16} /></IconButton>
			<Button variant="ghost" size="sm" onclick={() => board.fit(rects)}>Fit</Button>
		</div>
	{/if}
</div>
