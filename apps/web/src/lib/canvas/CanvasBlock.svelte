<script lang="ts">
	import { zIndexOf, type Block } from "@yard/shared/canvas";
	import { BlockActionBar, BlockFrame, CommentBadge, FAR_ZOOM } from "@yard/shared/ui";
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
	import Tree from "./blocks/Tree.svelte";
	import Flow from "./blocks/Flow.svelte";
	import Cron from "./blocks/Cron.svelte";
	import Insight from "./blocks/Insight.svelte";
	import Environment from "./blocks/Environment.svelte";
	import Spec from "./blocks/Spec.svelte";
	import Stat from "./blocks/Stat.svelte";
	import Prototype from "./blocks/Prototype.svelte";
	import type { CanvasState } from "./canvas.svelte.ts";
	import { startResize } from "./gestures.ts";

	interface Props {
		canvas: CanvasState;
		block: Block;
		/** Drawn small to be picked from (a dialog's copy of the board): picked rather than selected, with no action bar, no resizing and no menus. */
		preview?: { picked: boolean };
	}

	let { canvas, block, preview }: Props = $props();

	/** A block whose action bar is open is lifted above its neighbours: the bar reaches past its edges and must not go under them. */
	const ACTION_BAR_LIFT = 10;

	const rect = $derived(canvas.rectOf(block));
	/**
	 * Zoomed out past `FAR_ZOOM` (35%), a block shows only its title, a tree its top two levels, and a picture stays a picture (it reads
	 * from afar better than its name) (`BlockFrame`). A frame stays a frame.
	 */
	const zoom = $derived(preview ? 1 : canvas.viewport.zoom);
	const far = $derived(zoom < FAR_ZOOM);
	const frame = $derived(block.type === "context");
	const selected = $derived(preview ? preview.picked : canvas.selection.has(block.id));
	const conflict = $derived(canvas.conflictOf(block));
	const dragging = $derived(canvas.drag?.ids.has(block.id) ?? false);
	// The action bar belongs to a single selection, in Select mode, while nothing is being dragged.
	// Not while a frame's name is being typed: the field is where its bar would be.
	const actions = $derived(!preview && selected && canvas.selection.size === 1 && canvas.mode === "select" && !canvas.drag && !canvas.resizing && canvas.renamingId !== block.id ? canvas.actionsFor(block) : []);
	/** A frame's bar names it and counts what it holds. */
	const label = $derived(frame ? `${canvas.titleOf(block)} · ${canvas.childrenOf(block.id).length} ${canvas.childrenOf(block.id).length === 1 ? "block" : "blocks"}` : undefined);
	/**
	 * A frame lies under the blocks in it, also when selected (its bar floats above its top edge, outside it): lifted over
	 * them it would take the clicks meant for them.
	 */
	const z = $derived(zIndexOf(block.type) + (selected ? 1 : 0) + (actions.length && !frame ? ACTION_BAR_LIFT : 0));

	/** The expand button opens the block as a double-click does; not in a picker's copy of the board, nor for a block with nothing to open. */
	const expandLabel = $derived(preview ? null : canvas.expandLabelOf(block));

	function dblclick(event: MouseEvent) {
		if (event.target instanceof Element && event.target.closest("[data-nodrag], button, input, a[href], [contenteditable='true']")) return;
		if (!preview) canvas.activate(block.id);
	}
</script>

{#snippet toolbar()}
	<BlockActionBar {actions} {label} moreOpen={canvas.blockMenu?.blockId === block.id} onaction={(id, anchor) => canvas.runAction(block.id, id, anchor)} />
{/snippet}

<BlockFrame
	id={block.id}
	kind={block.type}
	x={rect.x}
	y={rect.y}
	width={rect.w}
	height={canvas.fixedHeight(block) ?? (far && block.type !== "tree" && block.type !== "image" ? rect.h : undefined)}
	maxHeight={preview ? undefined : canvas.autoCap(block)}
	moreLabel={block.type === "note" ? `Show all ${canvas.noteLines(block.id).length} lines` : "Show all"}
	onshowall={(full) => canvas.showWhole(block.id, full)}
	{zoom}
	title={canvas.titleOf(block)}
	farContent={block.type === "tree" || block.type === "image" || frame}
	plain={frame}
	member={block.parent}
	{z}
	{selected}
	badge={canvas.badgeFor(block)}
	badgeTone={canvas.badgeTone(block)}
	badgeLabel={canvas.badgeTitle(block)}
	onbadge={preview ? undefined : conflict && canvas.host.openConflict ? () => canvas.host.openConflict?.(conflict.id) : !block.localEdit && block.type !== "mirror" && canvas.projectsOf(block.id).length > 0 ? (anchor) => canvas.openProjectMenu([block.id], anchor, "badge") : undefined}
	pinned={!!block.pinned && !canvas.host.container}
	owner={preview ? undefined : (canvas.ownerOf(block) ?? undefined)}
	{dragging}
	dropTarget={canvas.specs.drag?.over === block.id}
	resizable={!preview && canvas.canResize(block)}
	ondblclick={dblclick}
	onexpand={expandLabel ? () => canvas.activate(block.id) : undefined}
	expandLabel={expandLabel ?? undefined}
	onresizestart={(handle, event) => startResize(canvas, block.id, handle, event)}
	onresizereset={() => canvas.resetSize(block.id)}
	toolbar={actions.length && !frame ? toolbar : undefined}
>
	{#if (canvas.comments.openByBlock.get(block.id) ?? 0) > 0}
		<div class="absolute right-[6px] top-[6px] z-10">
			<CommentBadge count={canvas.comments.openByBlock.get(block.id) ?? 0} onclick={(anchor) => canvas.comments.show(block.id, anchor)} />
		</div>
	{/if}
	{#if block.type === "note"}
		<Note {canvas} {block} />
	{:else if block.type === "image"}
		<Image {canvas} {block} />
	{:else if block.type === "file"}
		<File {canvas} {block} />
	{:else if block.type === "link"}
		<Link {canvas} {block} />
	{:else if block.type === "context"}
		<Context {canvas} {block} {selected} />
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
	{:else if block.type === "tree"}
		<Tree {canvas} {block} depth={far ? 2 : undefined} />
	{:else if block.type === "flow"}
		<Flow {canvas} {block} />
	{:else if block.type === "cron"}
		<Cron {canvas} {block} />
	{:else if block.type === "insight"}
		<Insight {canvas} {block} />
	{:else if block.type === "environment"}
		<Environment {canvas} {block} />
	{:else if block.type === "spec"}
		<Spec {canvas} {block} preview={!!preview} />
	{:else if block.type === "stat"}
		<Stat {canvas} {block} preview={!!preview} />
	{:else if block.type === "prototype"}
		<Prototype {canvas} {block} preview={!!preview} />
	{/if}
</BlockFrame>

{#if frame && actions.length}
	<!--
		A frame lies under the blocks around it too: its bar is drawn over everything, above its top edge (and its badge), so no block
		covers it. Not part of the frame's own box, so it neither lifts the frame over its blocks nor takes their clicks.
	-->
	<div class="absolute cursor-default" style="left:{rect.x}px;top:{rect.y - 50}px;z-index:20" data-nodrag="1" data-frame-bar={block.id}>{@render toolbar()}</div>
{/if}
