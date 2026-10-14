<script lang="ts">
	/*
	 * The one picker of blocks: "Edit context" on the request field, and "Add from a board" on a project. Left: the
	 * boards (each with how many of its blocks are chosen) and "Whole things" (the pinned blocks, the repositories, the
	 * monitors, the stats). Right: the tabs of the chosen board and the tab as it is now, small and read-only; a click
	 * picks a block and a drag draws a box around several. The foot lists what is in the context.
	 */
	import { untrack, type Snippet } from "svelte";
	import { docIds, isContextual, type Block } from "@yard/shared/canvas";
	import { Button, Checkbox, DialogFooter, DialogHeader, Icon, IconButton, Modal, Spinner } from "@yard/shared/ui";
	import CanvasBlock from "#lib/canvas/CanvasBlock.svelte";
	import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import { MiniBoard } from "#lib/container/mini-board.svelte.ts";
	import { pickerHost } from "#lib/container/picker-host.ts";
	import { BLOCK_KIND } from "#lib/container/project-page.ts";
	import { tabName } from "#lib/state/sheets.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { ContextPicker, intersects, WHOLE_THINGS, type WholeThing } from "./context-picker.svelte.ts";
	import { contextRef, type ContextRef } from "./context-ref.ts";

	interface Props {
		session: WorkspaceSession;
		title: string;
		description?: string;
		/** What is in the context when the picker opens. */
		initial: ContextRef[];
		/** Blocks that cannot be picked because they are in already (a project's linked blocks), and what to say on them. */
		taken?: string[];
		takenLabel?: string;
		/** The primary button's words for a count: "Use 4 blocks". */
		confirm: (count: number) => string;
		busy?: boolean;
		/** Shown between the heading and the boards: what the blocks are picked for (the request a prototype is asked with). */
		above?: Snippet;
		/** Canvases (sheets of kind `canvas`) in the context when it opens; picked whole. Offered only with `oncanvases`. */
		canvases?: string[];
		oncanvases?: (ids: string[]) => void;
		onconfirm: (refs: ContextRef[]) => void;
		onclose: () => void;
	}

	let { session, title, description = "Select the blocks the agent should read. Your pinned blocks are in by default.", initial, taken = [], takenLabel = "In project", confirm, busy = false, above, canvases = [], oncanvases, onconfirm, onclose }: Props = $props();

	const sheets = $derived(session.sheets);
	const boards = $derived(sheets?.boards ?? []);
	const index = $derived(session.pinnedIndex);
	const have = $derived(new Set(taken));
	const picker = untrack(() => new ContextPicker(initial));

	// It opens on the board on screen (the first one from Home).
	untrack(() => {
		const board = (session.view === "canvas" ? sheets?.boardOf(session.sheetId) : undefined) ?? sheets?.firstBoard;
		if (board) picker.view = { kind: "tab", boardId: board.id, sheetId: session.view === "canvas" && sheets?.boardOf(session.sheetId)?.id === board.id ? session.sheetId : (sheets!.tabsOf(board.id)[0]?.id ?? null) };
	});

	// ── Canvases: picked whole, never block by block ──
	let showCanvases = $state(false);
	let canvasIds = $state<string[]>(untrack(() => [...canvases]));
	const allCanvases = $derived((sheets?.items ?? []).flatMap((sheet) => (sheet.kind === "canvas" && sheet.id ? [{ ...sheet, id: sheet.id }] : [])));
	const toggleCanvas = (id: string) => (canvasIds = canvasIds.includes(id) ? canvasIds.filter((item) => item !== id) : [...canvasIds, id]);
	const confirmAll = () => {
		oncanvases?.(canvasIds);
		onconfirm(picker.chosen);
	};

	const view = $derived(picker.view);
	const tabs = $derived(view.kind === "tab" ? (sheets?.tabsOf(view.boardId) ?? []) : []);

	// ── The tab looked at: its live document, small and read-only ──
	const board = new MiniBoard();
	let canvas = $state.raw<CanvasState | null>(null);
	$effect(() => {
		if (view.kind !== "tab" || !session.workspace) return;
		const docId = docIds.sheet(session.workspace.id, view.sheetId);
		const state = untrack(() => new CanvasState(pickerHost(session.canvasHost, docId)));
		canvas = state;
		untrack(() => board.refit());
		return () => {
			state.destroy();
			canvas = null;
		};
	});
	let area = $state<HTMLElement>();
	$effect(() => {
		const node = area;
		if (!node) return;
		// Not passive: the wheel pans and zooms this view, not the page behind the dialog.
		node.addEventListener("wheel", board.wheel, { passive: false });
		return () => node.removeEventListener("wheel", board.wheel);
	});
	// A frame's blocks are drawn in it, after it; a frame is picked whole.
	const blocks = $derived(
		canvas
			? canvas.blocks
					.filter((block) => block.type !== "setup")
					.map((block) => ({ block, depth: canvas!.depthOf(block) }))
					.sort((a, b) => a.depth - b.depth)
					.map((entry) => entry.block)
			: [],
	);
	const rects = $derived(canvas ? blocks.map((block) => canvas!.rectOf(block)) : []);
	$effect(() => board.settle(rects));
	const pickable = (block: Block) => isContextual(block) && !have.has(block.id) && !block.parent;
	const refOf = (block: Block): ContextRef => contextRef(block, view.kind === "tab" ? view.sheetId : null, canvas?.titleOf(block) ?? "");
	const candidates = $derived(blocks.filter(pickable));
	const allOn = $derived(candidates.length > 0 && candidates.every((block) => picker.has(block.id)));
	const screen = (rect: { x: number; y: number; w: number; h: number }) => ({ x: board.viewport.x + rect.x * board.viewport.zoom, y: board.viewport.y + rect.y * board.viewport.zoom, w: rect.w * board.viewport.zoom, h: rect.h * board.viewport.zoom });

	function click(block: Block) {
		if (picker.dragged || !pickable(block)) return;
		picker.toggle(refOf(block));
	}
	function release() {
		const box = picker.up();
		if (!box) return;
		picker.add(blocks.filter((block, i) => pickable(block) && intersects(box, screen(rects[i]!))).map(refOf));
	}
	function selectAll() {
		if (allOn) picker.remove(candidates.map((block) => block.id));
		else picker.add(candidates.map(refOf));
	}

	// ── Whole things: every block of one kind, from every tab ──
	const wholeRows = (id: WholeThing): ContextRef[] => {
		const thing = WHOLE_THINGS.find((item) => item.id === id)!;
		const entries = thing.types ? index.contextual.filter((entry) => thing.types!.includes(entry.block.type)) : index.entries;
		return entries.filter((entry) => !have.has(entry.block.id)).map((entry) => contextRef(entry.block, entry.sheet.id, entry.title));
	};
	const whereOf = (id: string): string => {
		const entry = index.contextual.find((item) => item.block.id === id) ?? index.entries.find((item) => item.block.id === id);
		return entry ? `On ${entry.board?.name ?? "a board"}${entry.board && (sheets?.tabsOf(entry.board.id).length ?? 0) > 1 ? `, tab ${entry.tab}` : ""}` : "";
	};
	const rows = $derived(view.kind === "whole" ? wholeRows(view.id) : []);
	const rowsOn = $derived(rows.length > 0 && rows.every((ref) => picker.has(ref.id)));
	const pinnedIds = $derived(new Set(index.entries.map((entry) => entry.block.id)));

	const LEFT = "flex min-h-9 w-full min-w-0 items-center gap-2 rounded-control border-none px-2 text-left text-body text-fg max-sm:min-h-11";
	const count = $derived(picker.chosen.length);
</script>

<Modal width={1080} height={660} sheet label={title} onclose={() => !busy && onclose()}>
	<div class="flex min-h-0 flex-1 flex-col" data-dialog="context-picker">
		<DialogHeader {title} {description} />
		{#if above}<div class="flex-none px-5 pb-3" data-picker-above>{@render above()}</div>{/if}
		<div class="flex min-h-0 flex-1 border-y border-line max-sm:flex-col">
			<nav aria-label="Where to pick from" class="flex w-[212px] flex-none flex-col gap-0.5 overflow-y-auto border-r border-line p-2 max-sm:max-h-[168px] max-sm:w-full max-sm:border-b max-sm:border-r-0" data-picker-places>
				<h3 class="m-0 px-2 pb-1 pt-2 text-small font-semibold text-fg-muted">Boards</h3>
				{#each boards as item (item.id)}
					{@const on = view.kind === "tab" && view.boardId === item.id}
					{@const chosen = picker.countOn((sheets?.tabsOf(item.id) ?? []).map((sheet) => sheet.id))}
					<button type="button" class={[LEFT, on ? "bg-surface-active font-semibold" : "bg-transparent hover:bg-surface-hover"]} aria-current={on ? "true" : undefined} data-picker-board={item.id} onclick={() => ((showCanvases = false), (picker.view = { kind: "tab", boardId: item.id, sheetId: sheets?.tabsOf(item.id)[0]?.id ?? null }))}>
						<Icon name="board" size={16} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 truncate">{item.name}</span>
						{#if chosen > 0}<span class="flex-none text-small font-normal text-fg-muted" data-picker-board-count>{chosen} selected</span>{/if}
					</button>
				{/each}
				{#if oncanvases}
					<h3 class="m-0 px-2 pb-1 pt-4 text-small font-semibold text-fg-muted">Canvases</h3>
					<button type="button" class={[LEFT, showCanvases ? "bg-surface-active font-semibold" : "bg-transparent hover:bg-surface-hover"]} aria-current={showCanvases ? "true" : undefined} data-picker-canvases onclick={() => (showCanvases = true)}>
						<Icon name="grid" size={16} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 truncate">All canvases</span>
						{#if canvasIds.length > 0}<span class="flex-none text-small font-normal text-fg-muted">{canvasIds.length} selected</span>{/if}
					</button>
				{/if}
				<h3 class="m-0 px-2 pb-1 pt-4 text-small font-semibold text-fg-muted">Whole things</h3>
				{#each WHOLE_THINGS as thing (thing.id)}
					{@const on = view.kind === "whole" && view.id === thing.id}
					{@const total = wholeRows(thing.id).length}
					<button type="button" class={[LEFT, on ? "bg-surface-active font-semibold" : "bg-transparent hover:bg-surface-hover"]} aria-current={on ? "true" : undefined} data-picker-whole={thing.id} onclick={() => ((showCanvases = false), (picker.view = { kind: "whole", id: thing.id }))}>
						<Icon name={thing.icon} size={16} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 truncate">{thing.label}</span>
						{#if total > 0}<span class="flex-none text-small font-normal text-fg-muted">{total}</span>{/if}
					</button>
				{/each}
			</nav>

			<div class="flex min-h-0 min-w-0 flex-1 flex-col">
				{#if showCanvases}
					<div class="flex h-11 flex-none items-center gap-2 border-b border-line px-4">
						<h3 class="m-0 min-w-0 flex-1 truncate text-body font-semibold">Canvases</h3>
						<span class="text-small text-fg-muted">A canvas is read whole, not block by block</span>
					</div>
					<div class="min-h-0 flex-1 overflow-y-auto p-2" data-picker-canvas-list>
						{#each allCanvases as sheet (sheet.id)}
							<div class="flex min-h-11 items-center gap-3 rounded-control px-2 hover:bg-surface-hover" data-pick-canvas={sheet.id} data-picked={canvasIds.includes(sheet.id) || undefined}>
								<span class="min-w-0 flex-1 truncate"><Checkbox checked={canvasIds.includes(sheet.id)} label={tabName(sheet)} onchange={() => toggleCanvas(sheet.id)} /></span>
								<span class="flex-none truncate text-small text-fg-muted max-sm:hidden">{sheets?.boardOf(sheet.id)?.name ?? ""}</span>
							</div>
						{:else}
							<p class="m-0 p-4 text-body text-fg-muted" data-picker-state="empty">No canvases yet.</p>
						{/each}
					</div>
				{:else if view.kind === "tab"}
					<div class="flex h-11 flex-none items-stretch gap-1 border-b border-line px-2" data-picker-tabs>
						<div class="flex min-w-0 flex-1 items-stretch gap-0.5 overflow-x-auto" role="tablist" aria-label="Tabs of this board">
							{#each tabs as sheet (sheet.id ?? "first")}
								{@const on = sheet.id === view.sheetId}
								{@const chosen = picker.countOn([sheet.id])}
								<button type="button" role="tab" aria-selected={on} class={["relative flex flex-none items-center gap-1.5 whitespace-nowrap border-none bg-transparent px-3 text-body", on ? "font-semibold text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent-text" : "text-fg hover:bg-surface-hover"]} data-picker-tab={sheet.id ?? "first"} onclick={() => (picker.view = { kind: "tab", boardId: view.boardId, sheetId: sheet.id })}>
									{tabName(sheet)}{#if chosen > 0}<span class="text-small font-normal text-fg-muted">{chosen}</span>{/if}
								</button>
							{/each}
						</div>
						<span class="flex flex-none items-center text-small text-fg-muted max-md:hidden">Click a block, or drag a box around several</span>
						{#if candidates.length > 0}
							<span class="flex flex-none items-center" data-picker-select-all><Button variant="ghost" size="sm" onclick={selectAll}>{allOn ? "Clear these" : `Select all ${candidates.length}`}</Button></span>
						{/if}
					</div>
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div
						bind:this={area}
						bind:clientWidth={board.size.w}
						bind:clientHeight={board.size.h}
						class="canvas-dots relative min-h-[200px] min-w-0 flex-1 touch-none select-none overflow-hidden bg-canvas"
						style="background-position:{board.viewport.x}px {board.viewport.y}px;background-size:{20 * board.viewport.zoom}px {20 * board.viewport.zoom}px"
						data-mini-board
						onpointerdown={(event) => picker.down(event)}
						onpointermove={(event) => picker.move(event)}
						onpointerup={release}
						onpointercancel={() => void picker.up()}
					>
						{#if canvas}
							{@const state = canvas}
							<div class="pointer-events-none absolute left-0 top-0 h-px w-px origin-top-left" style="transform:translate({board.viewport.x}px,{board.viewport.y}px) scale({board.viewport.zoom})" aria-hidden="true">
								{#each blocks as block (block.id)}
									<div class={["contents", have.has(block.id) && "[&>*]:opacity-40"]}>
										<CanvasBlock canvas={state} {block} preview={{ picked: picker.has(block.id) }} />
									</div>
								{/each}
							</div>
							<!-- What is clicked: one button over each block, in screen space so it stays the block's size at any zoom. -->
							{#each blocks as block, i (block.id)}
								{@const rect = screen(rects[i]!)}
								{@const already = have.has(block.id)}
								{@const can = pickable(block)}
								{@const on = picker.has(block.id)}
								<button
									type="button"
									class={["absolute rounded-panel border-2 bg-transparent p-0", on ? "border-focus" : "border-transparent", can ? "cursor-pointer hover:border-line-strong" : block.parent ? "pointer-events-none" : "cursor-not-allowed"]}
									style="left:{rect.x}px;top:{rect.y}px;width:{rect.w}px;height:{rect.h}px"
									aria-pressed={can ? on : undefined}
									aria-disabled={!can || undefined}
									tabindex={block.parent ? -1 : 0}
									aria-label="{state.titleOf(block) || 'Untitled'}{already ? `, ${takenLabel.toLowerCase()}` : can ? '' : ', cannot be picked'}"
									data-pick-block={block.id}
									data-linked={already || undefined}
									data-picked={on || undefined}
									onclick={() => click(block)}
								>
									{#if already}<span class="absolute right-1.5 top-1.5 rounded-control bg-surface px-1.5 py-0.5 text-small text-fg-muted shadow-overlay">{takenLabel}</span>{/if}
								</button>
							{/each}
							{#if state.sync !== "synced" && blocks.length === 0}
								<div class="absolute inset-0 grid place-items-center" data-picker-state="loading"><Spinner size={18} /></div>
							{:else if blocks.length === 0}
								<p class="absolute inset-0 m-0 grid place-items-center p-6 text-center text-body text-fg-muted" data-picker-state="empty">This tab is empty.</p>
							{/if}
						{/if}
						{#if picker.box}
							<div class="pointer-events-none absolute rounded-control border border-focus bg-accent-subtle opacity-60" style="left:{picker.box.x}px;top:{picker.box.y}px;width:{picker.box.w}px;height:{picker.box.h}px" data-picker-box></div>
						{/if}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div class="absolute bottom-3 right-3 flex items-center gap-1 rounded-panel border border-line bg-surface p-1 shadow-overlay" onpointerdown={(event) => event.stopPropagation()}>
							<IconButton label="Zoom out" onclick={() => board.zoomBy(1 / 1.25)}><Icon name="minus" size={16} /></IconButton>
							<span class="w-12 text-center font-mono text-small text-fg-muted">{Math.round(board.viewport.zoom * 100)}%</span>
							<IconButton label="Zoom in" onclick={() => board.zoomBy(1.25)}><Icon name="plus" size={16} /></IconButton>
							<Button variant="ghost" size="sm" onclick={() => board.fit(rects)}>Fit</Button>
						</div>
					</div>
				{:else}
					{@const thing = WHOLE_THINGS.find((item) => item.id === view.id)!}
					<div class="flex h-11 flex-none items-center gap-2 border-b border-line px-4">
						<h3 class="m-0 min-w-0 flex-1 truncate text-body font-semibold">{thing.label}</h3>
						{#if rows.length > 0}
							<span class="flex flex-none" data-picker-select-all><Button variant="ghost" size="sm" onclick={() => (rowsOn ? picker.remove(rows.map((ref) => ref.id)) : picker.add(rows))}>{rowsOn ? "Clear these" : `Select all ${rows.length}`}</Button></span>
						{/if}
					</div>
					<div class="min-h-0 flex-1 overflow-y-auto p-2" data-picker-whole-list={view.id}>
						{#each rows as ref (ref.id)}
							<div class="flex min-h-11 items-center gap-3 rounded-control px-2 hover:bg-surface-hover" data-pick-row={ref.id} data-picked={picker.has(ref.id) || undefined}>
								<span class={["min-w-0 flex-1 truncate", (ref.type === "repo" || ref.type === "code") && "font-mono"]}><Checkbox checked={picker.has(ref.id)} label={ref.title} onchange={() => picker.toggle(ref)} /></span>
								<span class="flex-none text-small text-fg-muted">{BLOCK_KIND[ref.type] ?? "Block"}</span>
								<span class="flex-none truncate text-small text-fg-muted max-sm:hidden">{whereOf(ref.id)}</span>
							</div>
						{:else}
							<p class="m-0 p-4 text-body text-fg-muted" data-picker-state="empty">{thing.empty}</p>
						{/each}
					</div>
				{/if}
			</div>
		</div>
		<DialogFooter justify="between">
			<div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5" data-picker-chosen={count}>
				<span class="text-small text-fg-muted">In context</span>
				{#each picker.chosen as ref (ref.id)}
					<span class="inline-flex h-7 min-w-0 max-w-full flex-none items-center gap-1.5 rounded-control border border-line bg-bg-subtle pl-2 pr-1 text-small text-fg" data-picker-chip={ref.id}>
						{#if pinnedIds.has(ref.id)}<Icon name="pin" size={14} class="flex-none text-fg-muted" label="Pinned" />{/if}
						<span class="flex-none text-fg-muted">{BLOCK_KIND[ref.type] ?? "Block"}</span>
						<span class="max-w-[180px] truncate">{ref.title}</span>
						<button type="button" aria-label="Remove {ref.title}" class="grid size-5 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg max-sm:size-7" onclick={() => picker.remove([ref.id])}><Icon name="close" size={14} /></button>
					</span>
				{:else}
					<span class="text-small text-fg-muted">Nothing yet</span>
				{/each}
			</div>
			<div class="flex flex-none items-center gap-2">
				<Button variant="ghost" size="sm" disabled={busy} onclick={onclose}>Cancel</Button>
				<span class="flex" data-picker-confirm><Button variant="primary" size="sm" loading={busy} disabled={taken.length > 0 && count === 0 && canvasIds.length === 0} onclick={confirmAll}>{confirm(count + canvasIds.length)}</Button></span>
			</div>
		</DialogFooter>
	</div>
</Modal>
