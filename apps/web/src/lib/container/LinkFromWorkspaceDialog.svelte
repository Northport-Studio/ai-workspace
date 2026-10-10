<script lang="ts">
	/*
	 * "Add from a board" on the Context section of a project's page: the board as it is now, small and read-only, to pick blocks from.
	 * Blocks the project already has are greyed out. "Add to project" links the picked ones; "View full board" opens the
	 * board itself in a new tab.
	 */
	import { untrack } from "svelte";
	import { isContextual, type Block } from "@yard/shared/canvas";
	import { Button, DialogFooter, DialogHeader, Icon, IconButton, Modal, Spinner } from "@yard/shared/ui";
	import CanvasBlock from "#lib/canvas/CanvasBlock.svelte";
	import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { MiniBoard } from "./mini-board.svelte.ts";
	import { pickerHost } from "./picker-host.ts";

	interface Props {
		session: WorkspaceSession;
		/** Block ids the project has linked already. */
		linked: string[];
		/** The board's address, for "View full board". */
		boardHref: string;
		busy: boolean;
		onadd: (blockIds: string[]) => void;
		onclose: () => void;
	}

	let { session, linked, boardHref, busy, onadd, onclose }: Props = $props();

	// The workspace's board on screen last, read only, for as long as the dialog is open.
	const canvas = untrack(() => new CanvasState(pickerHost(session.canvasHost)));
	$effect(() => () => canvas.destroy());

	const board = new MiniBoard();
	let area = $state<HTMLElement>();
	$effect(() => {
		const node = area;
		if (!node) return;
		// Not passive: the wheel pans and zooms this view, not the page behind the dialog.
		node.addEventListener("wheel", board.wheel, { passive: false });
		return () => node.removeEventListener("wheel", board.wheel);
	});

	const have = $derived(new Set(linked));
	// A frame's blocks are drawn in it, after it; a frame is picked whole.
	const blocks = $derived(
		canvas.blocks
			.filter((block) => block.type !== "setup")
			.map((block) => ({ block, depth: canvas.depthOf(block) }))
			.sort((a, b) => a.depth - b.depth)
			.map((entry) => entry.block),
	);
	const rects = $derived(blocks.map((block) => canvas.rectOf(block)));
	$effect(() => board.settle(rects));

	let picked = $state.raw<string[]>([]);
	const pickable = (block: Block) => isContextual(block) && !have.has(block.id) && !block.parent;

	function toggle(block: Block) {
		if (board.panned || !pickable(block)) return;
		picked = picked.includes(block.id) ? picked.filter((id) => id !== block.id) : [...picked, block.id];
	}
</script>

<Modal width={1040} height={720} sheet label="Add from workspace" onclose={() => !busy && onclose()}>
	<div class="flex min-h-0 flex-1 flex-col" data-dialog="link-from-workspace">
		<DialogHeader title="Add from workspace" description="Pick the blocks this project should work from. Blocks it already has are greyed out." />
		<div class="relative flex min-h-0 flex-1 border-y border-line">
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				bind:this={area}
				bind:clientWidth={board.size.w}
				bind:clientHeight={board.size.h}
				class="canvas-dots relative min-h-[240px] min-w-0 flex-1 touch-none select-none overflow-hidden bg-bg"
				style="background-position:{board.viewport.x}px {board.viewport.y}px;background-size:{20 * board.viewport.zoom}px {20 * board.viewport.zoom}px"
				data-mini-board
				onpointerdown={board.down}
				onpointermove={board.move}
				onpointerup={board.up}
				onpointercancel={board.up}
			>
				<div class="pointer-events-none absolute left-0 top-0 h-px w-px origin-top-left" style="transform:translate({board.viewport.x}px,{board.viewport.y}px) scale({board.viewport.zoom})" aria-hidden="true">
					{#each blocks as block (block.id)}
						<div class={["contents", have.has(block.id) && "[&>*]:opacity-40"]}>
							<CanvasBlock {canvas} {block} preview={{ picked: picked.includes(block.id) }} />
						</div>
					{/each}
				</div>
				<!-- What is clicked: one button over each block, in screen space so it stays the block's size at any zoom. -->
				{#each blocks as block, i (block.id)}
					{@const rect = rects[i]!}
					{@const already = have.has(block.id)}
					{@const can = pickable(block)}
					<button
						type="button"
						class={["absolute rounded-panel border-2 bg-transparent p-0", picked.includes(block.id) ? "border-focus" : "border-transparent", can ? "cursor-pointer hover:border-line-strong" : "cursor-not-allowed"]}
						style="left:{board.viewport.x + rect.x * board.viewport.zoom}px;top:{board.viewport.y + rect.y * board.viewport.zoom}px;width:{rect.w * board.viewport.zoom}px;height:{rect.h * board.viewport.zoom}px"
						aria-pressed={can ? picked.includes(block.id) : undefined}
						aria-disabled={!can || undefined}
						aria-label="{canvas.titleOf(block) || 'Untitled'}{already ? ', already in this project' : can ? '' : ', cannot be added'}"
						title={already ? "Already in this project" : undefined}
						data-pick-block={block.id}
						data-linked={already || undefined}
						data-picked={picked.includes(block.id) || undefined}
						onclick={() => toggle(block)}
					>
						{#if already}<span class="absolute right-1.5 top-1.5 rounded-control bg-surface px-1.5 py-0.5 text-small text-fg-muted shadow-overlay">In project</span>{/if}
					</button>
				{/each}
				{#if canvas.sync !== "synced" && blocks.length === 0}
					<div class="absolute inset-0 grid place-items-center"><Spinner size={18} /></div>
				{:else if blocks.length === 0}
					<p class="absolute inset-0 m-0 grid place-items-center p-6 text-center text-body text-fg-muted">This board is empty.</p>
				{/if}
				<div class="absolute bottom-3 right-3 flex items-center gap-1 rounded-panel border border-line bg-surface p-1 shadow-overlay">
					<IconButton label="Zoom out" onclick={() => board.zoomBy(1 / 1.25)}><Icon name="minus" size={16} /></IconButton>
					<span class="w-12 text-center font-mono text-small text-fg-muted">{Math.round(board.viewport.zoom * 100)}%</span>
					<IconButton label="Zoom in" onclick={() => board.zoomBy(1.25)}><Icon name="plus" size={16} /></IconButton>
					<Button variant="ghost" size="sm" onclick={() => board.fit(rects)}>Fit</Button>
				</div>
			</div>
		</div>
		<DialogFooter justify="between">
			<Button variant="ghost" size="sm" href={boardHref} external><Icon name="external" size={16} />View full board</Button>
			<div class="flex min-w-0 flex-wrap items-center justify-end gap-[8px]">
				<span class="text-small text-fg-muted" data-picked-count={picked.length}>{picked.length === 0 ? "Nothing picked" : `${picked.length} picked`}</span>
				<Button variant="ghost" size="sm" disabled={busy} onclick={onclose}>Cancel</Button>
				<Button variant="primary" size="sm" loading={busy} disabled={picked.length === 0} onclick={() => onadd(picked)}>Add to project</Button>
			</div>
		</DialogFooter>
	</div>
</Modal>
