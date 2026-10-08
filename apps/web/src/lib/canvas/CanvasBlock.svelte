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
	import Tree from "./blocks/Tree.svelte";
	import type { CanvasState } from "./canvas.svelte.ts";
	import type { Rect } from "./geometry.ts";
	import { startResize } from "./gestures.ts";

	interface Props {
		canvas: CanvasState;
		block: Block;
		/**
		 * Drawn inside a group's window, at `rect` in the group's space: picked there rather than selected, with no
		 * action bar and no resizing (the window moves it), and its badge only says how it is used.
		 */
		nested?: { rect: Rect; picked: boolean; dragging?: boolean };
	}

	let { canvas, block, nested }: Props = $props();

	/** A block whose action bar is open is lifted above its neighbours: the bar reaches past its edges and must not go under them. */
	const ACTION_BAR_LIFT = 10;

	const rect = $derived(nested?.rect ?? canvas.rectOf(block));
	/**
	 * Zoomed out below 50%, a block shows only its title, a tree its top two levels, and a picture stays a picture (it reads
	 * from afar better than its name) (`BlockFrame`). Not inside a group's window.
	 */
	const zoom = $derived(nested ? 1 : canvas.viewport.zoom);
	const far = $derived(zoom < 0.5);
	const selected = $derived(nested ? nested.picked : canvas.selection.has(block.id));
	const conflict = $derived(canvas.conflictOf(block));
	const dragging = $derived(nested ? !!nested.dragging : (canvas.drag?.ids.has(block.id) ?? false));
	// The action bar belongs to a single selection, in Select mode, while nothing is being dragged.
	const actions = $derived(!nested && selected && canvas.selection.size === 1 && canvas.mode === "select" && !canvas.drag && !canvas.resizing ? canvas.actionsFor(block) : []);

	function dblclick(event: MouseEvent) {
		if (event.target instanceof Element && event.target.closest("[data-nodrag], button, input, a[href], [contenteditable='true']")) return;
		// In a group's window a block is opened at the side of the window, which a click already did.
		if (nested) return;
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
	height={canvas.fixedHeight(block) ?? (far && block.type !== "tree" && block.type !== "image" ? rect.h : undefined)}
	{zoom}
	title={canvas.titleOf(block)}
	farContent={block.type === "tree" || block.type === "image"}
	z={zIndexOf(block.type) + (selected ? 1 : 0) + (actions.length ? ACTION_BAR_LIFT : 0)}
	{selected}
	badge={canvas.badgeFor(block)}
	badgeTone={canvas.badgeTone(block)}
	badgeLabel={canvas.badgeTitle(block)}
	onbadge={nested ? undefined : conflict && canvas.host.openConflict ? () => canvas.host.openConflict?.(conflict.id) : !block.localEdit && block.type !== "mirror" && canvas.projectsOf(block.id).length > 0 ? (anchor) => canvas.openProjectMenu([block.id], anchor, "badge") : undefined}
	pinned={!!block.pinned && !canvas.host.container}
	owner={nested ? undefined : (canvas.ownerOf(block) ?? undefined)}
	{dragging}
	resizable={!nested && canvas.canResize(block)}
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
	{#if block.type === "note"}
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
	{:else if block.type === "tree"}
		<Tree {canvas} {block} depth={far ? 2 : undefined} />
	{/if}
</BlockFrame>
