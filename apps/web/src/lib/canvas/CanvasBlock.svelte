<script lang="ts">
	import { zIndexOf, type Block } from "@yard/shared/canvas";
	import { BlockActionBar, BlockFrame, CommentBadge, Icon } from "@yard/shared/ui";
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
	import Report from "./blocks/Report.svelte";
	import Goal from "./blocks/Goal.svelte";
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
	/** Blocks are held over this block, which stands for a project: letting go links them in (⌥: attaches them to its chat). */
	const projectDrop = $derived(canvas.projectBlockDrop?.blockId === block.id ? canvas.projectBlockDrop : null);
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
	height={canvas.fixedHeight(block)}
	maxHeight={preview ? undefined : canvas.autoCap(block)}
	moreLabel={block.type === "note" ? `Show all ${canvas.noteLines(block.id).length} lines` : "Show all"}
	onshowall={(full) => canvas.showWhole(block.id, full)}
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
	dropTarget={canvas.specs.drag?.over === block.id || projectDrop !== null}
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
	{:else if block.type === "report"}
		<Report {canvas} {block} />
	{:else if block.type === "repo"}
		<Repo {canvas} {block} />
	{:else if block.type === "code"}
		<Code {canvas} {block} />
	{:else if block.type === "setup"}
		<Setup {canvas} {block} />
	{:else if block.type === "mirror"}
		<Mirror {canvas} {block} {selected} />
	{:else if block.type === "tree"}
		<Tree {canvas} {block} />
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
	{:else if block.type === "goal"}
		<Goal {canvas} {block} preview={!!preview} />
	{/if}
</BlockFrame>

{#if projectDrop}
	<!-- Blocks are held over this project's block: what letting go does. Above the block, so it never covers where they land. -->
	<div class="pointer-events-none absolute flex flex-col gap-1 rounded-panel border border-accent-text bg-surface p-3 text-small text-fg shadow-overlay" style="left:{rect.x}px;top:{rect.y - 12}px;width:{Math.max(rect.w, 260)}px;transform:translateY(-100%);z-index:40" role="status" data-project-drop={projectDrop.containerId} data-project-drop-attach={projectDrop.attach ? "" : undefined}>
		<span class="flex items-center gap-1.5 font-bold"><Icon name={projectDrop.attach ? "chat" : "link"} size={14} class="flex-none text-accent-text" />{projectDrop.attach ? `Attach to ${projectDrop.title}'s next message` : projectDrop.fresh === 0 ? `Already in ${projectDrop.title}` : `Add ${projectDrop.count === 1 ? "it" : `${projectDrop.count} blocks`} to ${projectDrop.title}`}</span>
		<span class="text-fg-muted">{projectDrop.attach ? "Not added to the project: the agent reads a link to it with the next message in its chat." : "It is linked, not moved: it stays on this canvas, and the project's agent is told it was added."}</span>
		{#if !projectDrop.attach}<span class="text-fg-muted">Hold <kbd class="rounded-control border border-line px-1 font-mono">⌥</kbd> to attach it to the next message only.</span>{/if}
	</div>
{/if}

{#if frame && actions.length}
	<!--
		A frame lies under the blocks around it too: its bar is drawn over everything, above its top edge (and its badge), so no block
		covers it. Not part of the frame's own box, so it neither lifts the frame over its blocks nor takes their clicks.
	-->
	<div class="absolute cursor-default" style="left:{rect.x}px;top:{rect.y - 50}px;z-index:20" data-nodrag="1" data-frame-bar={block.id}>{@render toolbar()}</div>
{/if}
