<script lang="ts">
	import { zIndexOf, type Block } from "@yard/shared/canvas";
	import { BlockActionBar, BlockFrame, CommentBadge } from "@yard/shared/ui";
	import ChatLog from "./blocks/ChatLog.svelte";
	import Code from "./blocks/Code.svelte";
	import Context from "./blocks/Context.svelte";
	import File from "./blocks/File.svelte";
	import Image from "./blocks/Image.svelte";
	import Link from "./blocks/Link.svelte";
	import Mirror from "./blocks/Mirror.svelte";
	import Note from "./blocks/Note.svelte";
	import Repo from "./blocks/Repo.svelte";
	import Setup from "./blocks/Setup.svelte";
	import type { CanvasState } from "./canvas.svelte.ts";
	import { startResize } from "./gestures.ts";

	interface Props {
		canvas: CanvasState;
		block: Block;
	}

	let { canvas, block }: Props = $props();

	/** A block whose action bar is open is lifted above its neighbours: the bar reaches past its edges and must not go under them. */
	const ACTION_BAR_LIFT = 10;

	const rect = $derived(canvas.rectOf(block));
	const selected = $derived(canvas.selection.has(block.id));
	const conflict = $derived(canvas.conflictOf(block));
	const dragging = $derived(canvas.drag?.ids.has(block.id) ?? false);
	// The action bar belongs to a single selection, in Select mode, while nothing is being dragged.
	const actions = $derived(selected && canvas.selection.size === 1 && canvas.mode === "select" && !canvas.drag && !canvas.resizing ? canvas.actionsFor(block) : []);

	// Zoomed far out: only the title, in a block as tall as it was drawn. About 13 px on screen whatever the zoom, but
	// never so large that a word no longer fits the block's width or three lines its height.
	// A picture stays recognisable small, as text does not: an image keeps showing it.
	const titleOnly = $derived(canvas.titlesOnly && block.type !== "setup" && block.type !== "image");
	const titleSize = $derived(Math.round(Math.max(14, Math.min(13 / Math.max(0.05, canvas.viewport.zoom), rect.w / 7, rect.h / 3.6))));

	function dblclick(event: MouseEvent) {
		if (event.target instanceof Element && event.target.closest("[data-nodrag], button, input, a[href], [contenteditable='true']")) return;
		canvas.activate(block.id);
	}
</script>

{#snippet toolbar()}
	<BlockActionBar {actions} moreOpen={canvas.blockMenu?.blockId === block.id} onaction={(id, anchor) => canvas.runAction(block.id, id, anchor)} />
{/snippet}

<BlockFrame
	id={block.id}
	kind={block.type}
	x={rect.x}
	y={rect.y}
	width={rect.w}
	height={titleOnly ? rect.h : canvas.fixedHeight(block)}
	z={zIndexOf(block.type) + (selected ? 1 : 0) + (actions.length ? ACTION_BAR_LIFT : 0)}
	{selected}
	badge={canvas.badgeFor(block)}
	badgeTone={canvas.badgeTone(block)}
	badgeLabel={canvas.badgeTitle(block)}
	onbadge={conflict && canvas.host.openConflict ? () => canvas.host.openConflict?.(conflict.id) : !block.localEdit && block.type !== "mirror" && canvas.projectsOf(block.id).length > 0 ? (anchor) => canvas.openProjectMenu([block.id], anchor, "badge") : undefined}
	pinned={!!block.pinned && !canvas.host.container}
	{dragging}
	resizable={canvas.canResize(block)}
	ondblclick={dblclick}
	onresizestart={(handle, event) => startResize(canvas, block.id, handle, event)}
	onresizereset={() => canvas.resetSize(block.id)}
	toolbar={actions.length ? toolbar : undefined}
>
	{#if (canvas.comments.openByBlock.get(block.id) ?? 0) > 0}
		<div class="absolute right-[6px] top-[6px] z-10">
			<CommentBadge count={canvas.comments.openByBlock.get(block.id) ?? 0} onclick={(anchor) => canvas.comments.show(block.id, anchor)} />
		</div>
	{/if}
	{#if titleOnly}
		<div class="flex h-full w-full items-center justify-center overflow-hidden px-[6%] text-center font-semibold leading-[1.15] text-fg" style="font-size:{titleSize}px" data-block-title-only>
			<span class="line-clamp-3 hyphens-auto break-words" lang="en">{canvas.titleOf(block)}</span>
		</div>
	{:else if block.type === "note"}
		<Note {canvas} {block} />
	{:else if block.type === "image"}
		<Image {canvas} {block} />
	{:else if block.type === "file"}
		<File {canvas} {block} />
	{:else if block.type === "link"}
		<Link {canvas} {block} />
	{:else if block.type === "context"}
		<Context {canvas} {block} />
	{:else if block.type === "chatlog"}
		<ChatLog {canvas} {block} />
	{:else if block.type === "repo"}
		<Repo {canvas} {block} />
	{:else if block.type === "code"}
		<Code {canvas} {block} />
	{:else if block.type === "setup"}
		<Setup {canvas} {block} />
	{:else if block.type === "mirror"}
		<Mirror {canvas} {block} {selected} />
	{/if}
</BlockFrame>
