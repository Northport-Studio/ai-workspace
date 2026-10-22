<script lang="ts">
	/*
	 * The context dialog's "Blocks": where blocks are picked from, and what is there. Left: the docs' libraries (the
	 * workspace's own, and a restricted one kept apart), the canvases, and "Whole things" (the pinned blocks, the
	 * repositories, the monitors, the stats). Right: a library as the list of its items, a canvas as itself (its name,
	 * its items, small and read-only: a click picks a block and a drag draws a box around several; an item it links is
	 * picked as the workspace's own), or a whole thing as rows. The dialog's search and "Selected only" filter narrow the
	 * lists and fade what a canvas does not match.
	 */
	import { tick, untrack } from "svelte";
	import { docIds, contextual, linkable, type Block } from "@yard/shared/canvas";
	import { Button, Checkbox, Icon, IconButton, PickerRow, Spinner } from "@yard/shared/ui";
	import CanvasBlock from "#lib/canvas/CanvasBlock.svelte";
	import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import { MiniBoard } from "#lib/container/mini-board.svelte.ts";
	import { pickerHost } from "#lib/container/picker-host.ts";
	import { BLOCK_KIND } from "#lib/container/project-page.ts";
	import { blockIcon } from "#lib/library/library.svelte.ts";
	import { placeName, tabName } from "#lib/state/sheets.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { intersects, WHOLE_THINGS, type ContextChoice, type WholeThing } from "./context-dialog.svelte.ts";
	import { contextRef, workRef, type ContextRef } from "./context-ref.ts";

	interface Props {
		session: WorkspaceSession;
		choice: ContextChoice;
		query: string;
		onlySelected: boolean;
		/** Blocks that are in already (a project's linked blocks), and what to say on them. */
		taken: ReadonlySet<string>;
		takenLabel: string;
		/** Canvases given whole; offered only when `wholeCanvas`. */
		canvasIds: string[];
		wholeCanvas: boolean;
		ontogglecanvas: (id: string) => void;
		onclearsearch: () => void;
	}

	let { session, choice, query, onlySelected, taken, takenLabel, canvasIds, wholeCanvas, ontogglecanvas, onclearsearch }: Props = $props();

	const sheets = $derived(session.sheets);
	/** The documents of docs, whose libraries' items are picked one by one: the workspace's own first. */
	const homes = $derived(sheets?.docHomes ?? []);
	/** The workspace's canvases, each opened as itself. */
	const canvasSheets = $derived((sheets?.canvases ?? []).flatMap((sheet) => (sheet.id ? [{ ...sheet, id: sheet.id }] : [])));
	const index = $derived(session.pinnedIndex);

	const filtering = $derived(query.trim() !== "" || onlySelected);
	const matches = (title: string, id: string) => (!query.trim() || title.toLowerCase().includes(query.trim().toLowerCase())) && (!onlySelected || choice.has(id));
	const pick = (ref: ContextRef) => choice.toggle(workRef(ref));
	const pickAll = (refs: ContextRef[]) => choice.add(refs.map(workRef));

	const view = $derived(choice.view);
	const shownSheet = $derived(view.kind === "whole" ? null : view.kind === "canvas" ? canvasSheets.find((sheet) => sheet.id === view.sheetId) : homes.find((home) => home.id === view.sheetId));

	// ── The library or canvas looked at: its live document, read-only ──
	const board = new MiniBoard();
	let canvas = $state.raw<CanvasState | null>(null);
	$effect(() => {
		if (view.kind === "whole" || !session.workspace) return;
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
	const rects = $derived(canvas && view.kind === "canvas" ? blocks.map((block) => canvas!.rectOf(block)) : []);
	$effect(() => board.settle(rects));

	// Blocks that size to their content are measured, as on the canvas, so a picked block's outline is its real height.
	let layer = $state<HTMLElement>();
	$effect(() => {
		const root = layer;
		const state = canvas;
		void blocks.length;
		if (!root || !state || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver((entries) => {
			for (const entry of entries) {
				const el = entry.target as HTMLElement;
				if (el.dataset.bid && el.offsetHeight > 0) state.measured(el.dataset.bid, el.offsetHeight);
			}
		});
		void tick().then(() => root.querySelectorAll<HTMLElement>("[data-bid]").forEach((el) => observer.observe(el)));
		return () => observer.disconnect();
	});

	/**
	 * A block as the context names it. An item a canvas links (a mirror) is the item itself, in the library it is kept
	 * in; one that cannot be read (no access, removed, loading) is not picked.
	 */
	function refOf(block: Block): ContextRef | null {
		const state = canvas;
		if (!state || view.kind === "whole") return null;
		if (block.type !== "mirror") return contextRef(block, view.sheetId, state.titleOf(block));
		const source = state.mirrors.view(block);
		return source.status === "ok" ? contextRef(source.block, source.sheet.id, state.titleOf(block)) : null;
	}
	const idOf = (block: Block): string => (block.type === "mirror" && canvas?.mirrors.view(block).status === "ok" ? block.source.block : block.id);
	const pickable = (block: Block) => contextual(block) && !block.parent && !taken.has(idOf(block)) && refOf(block) !== null;
	/** A library's items, as its pages list them: what is on its own document, not a project's or a frame's parts. */
	const items = $derived(view.kind === "library" ? blocks.filter((block) => contextual(block) && !block.parent && linkable(block)) : []);
	const titleOf = (block: Block) => canvas?.titleOf(block) || "Untitled";
	/** What the search and the filter keep: a list shows only these, a canvas fades the rest. */
	const kept = (block: Block) => matches(titleOf(block), idOf(block));
	const shownItems = $derived(items.filter(kept));
	const candidates = $derived((view.kind === "library" ? shownItems : blocks).filter((block) => pickable(block) && kept(block)));
	const allOn = $derived(candidates.length > 0 && candidates.every((block) => choice.has(idOf(block))));
	const pickRefs = (list: Block[]) => list.flatMap((block) => refOf(block) ?? []);
	const screen = (rect: { x: number; y: number; w: number; h: number }) => ({ x: board.viewport.x + rect.x * board.viewport.zoom, y: board.viewport.y + rect.y * board.viewport.zoom, w: rect.w * board.viewport.zoom, h: rect.h * board.viewport.zoom });

	/** How many items a canvas holds, as its head says it. */
	const itemCount = $derived(blocks.filter((block) => contextual(block) && !block.parent).length);

	function click(block: Block) {
		if (choice.dragged || !pickable(block)) return;
		const ref = refOf(block);
		if (ref) pick(ref);
	}
	function release() {
		const box = choice.up();
		if (!box) return;
		pickAll(pickRefs(blocks.filter((block, i) => pickable(block) && intersects(box, screen(rects[i]!)))));
	}
	function selectAll() {
		if (allOn) choice.remove(candidates.map(idOf));
		else pickAll(pickRefs(candidates));
	}

	// ── Whole things: every block of one kind, from every tab ──
	/** Every block of a whole thing, those already in included (they are listed, not picked). */
	const wholeRefs = (id: WholeThing): ContextRef[] => {
		const thing = WHOLE_THINGS.find((item) => item.id === id)!;
		const entries = thing.types ? index.contextual.filter((entry) => thing.types!.includes(entry.block.type)) : index.entries;
		return entries.map((entry) => contextRef(entry.block, entry.sheet.id, entry.title));
	};
	const wholeRows = (id: WholeThing): ContextRef[] => wholeRefs(id).filter((ref) => !taken.has(ref.id));
	const whereOf = (id: string): string => {
		const entry = index.contextual.find((item) => item.block.id === id) ?? index.entries.find((item) => item.block.id === id);
		return entry ? `In ${placeName(entry.sheet)}` : "";
	};
	/** The rows shown (those already in too), and those of them that can be picked. */
	const listed = $derived(view.kind === "whole" ? wholeRefs(view.id).filter((ref) => matches(ref.title, ref.id)) : []);
	const rows = $derived(listed.filter((ref) => !taken.has(ref.id)));
	const rowsOn = $derived(rows.length > 0 && rows.every((ref) => choice.has(ref.id)));

	const kindOf = (type: string) => BLOCK_KIND[type] ?? "Block";
	const LEFT = "flex min-h-9 w-full min-w-0 items-center gap-2 rounded-control border-none px-2 text-left text-body text-fg max-sm:min-h-11";
</script>

{#snippet inTag()}
	<span class="inline-flex h-6 flex-none items-center gap-1 whitespace-nowrap rounded-control bg-surface-active px-2 text-small text-fg" data-picker-taken><Icon name="check-circle" size={14} class="flex-none text-ok-text" />{takenLabel}</span>
{/snippet}

{#snippet selectAllButton(all: boolean, total: number, onclick: () => void)}
	<span class="flex flex-none" data-picker-select-all><Button variant="ghost" size="sm" {onclick}>{all ? "Clear these" : `Select all ${total}`}</Button></span>
{/snippet}

{#snippet emptyList(text: string)}
	<div class="flex flex-col items-center gap-2 px-6 py-10 text-center" data-picker-state="empty">
		<Icon name={filtering ? "search" : "layers"} size={20} class="text-fg-muted" />
		<p class="m-0 max-w-[360px] text-body text-fg-muted">{text}</p>
		{#if filtering}<Button variant="ghost" size="sm" onclick={onclearsearch}>Clear the search</Button>{/if}
	</div>
{/snippet}

<nav aria-label="Where to pick from" class="flex w-[212px] flex-none flex-col gap-0.5 overflow-y-auto border-r border-line p-2 max-sm:max-h-[168px] max-sm:w-full max-sm:border-b max-sm:border-r-0" data-picker-places>
	<h3 class="m-0 px-2 pb-1 pt-2 text-small font-semibold text-fg-muted">Docs</h3>
	{#each homes as item (item.id ?? "workspace")}
		{@const on = view.kind === "library" && view.sheetId === item.id}
		{@const chosen = choice.countOn([item.id])}
		<button type="button" class={[LEFT, on ? "bg-surface-active font-semibold" : "bg-transparent hover:bg-surface-hover"]} aria-current={on ? "true" : undefined} data-picker-home={item.id ?? "workspace"} onclick={() => (choice.view = { kind: "library", sheetId: item.id })}>
			<Icon name="file-text" size={16} class="flex-none text-fg-muted" />
			<span class="min-w-0 flex-1 truncate">{item.id ? item.name : "Library"}</span>
			{#if chosen > 0}<span class="flex-none rounded-full bg-accent-subtle px-1.5 text-small font-normal text-fg" data-picker-home-count>{chosen} selected</span>{/if}
		</button>
	{/each}
	{#if canvasSheets.length > 0}
		<h3 class="m-0 px-2 pb-1 pt-4 text-small font-semibold text-fg-muted">Canvases</h3>
		{#each canvasSheets as sheet (sheet.id)}
			{@const on = view.kind === "canvas" && view.sheetId === sheet.id}
			{@const chosen = choice.countOn([sheet.id])}
			<button type="button" class={[LEFT, on ? "bg-surface-active font-semibold" : "bg-transparent hover:bg-surface-hover"]} aria-current={on ? "true" : undefined} data-picker-canvas={sheet.id} onclick={() => (choice.view = { kind: "canvas", sheetId: sheet.id })}>
				<Icon name="grid" size={16} class="flex-none text-fg-muted" />
				<span class="min-w-0 flex-1 truncate">{tabName(sheet)}</span>
				{#if canvasIds.includes(sheet.id)}<span class="flex-none rounded-full bg-accent-subtle px-1.5 text-small font-normal text-fg">Whole</span>{:else if chosen > 0}<span class="flex-none rounded-full bg-accent-subtle px-1.5 text-small font-normal text-fg">{chosen} selected</span>{/if}
			</button>
		{/each}
	{/if}
	<h3 class="m-0 px-2 pb-1 pt-4 text-small font-semibold text-fg-muted">Whole things</h3>
	{#each WHOLE_THINGS as thing (thing.id)}
		{@const on = view.kind === "whole" && view.id === thing.id}
		{@const total = wholeRows(thing.id).length}
		{@const chosen = wholeRows(thing.id).filter((ref) => choice.has(ref.id)).length}
		<button type="button" class={[LEFT, on ? "bg-surface-active font-semibold" : "bg-transparent hover:bg-surface-hover"]} aria-current={on ? "true" : undefined} data-picker-whole={thing.id} onclick={() => (choice.view = { kind: "whole", id: thing.id })}>
			<Icon name={thing.icon} size={16} class="flex-none text-fg-muted" />
			<span class="min-w-0 flex-1 truncate">{thing.label}</span>
			{#if chosen > 0}<span class="flex-none rounded-full bg-accent-subtle px-1.5 text-small font-normal text-fg">{chosen}</span>{/if}
			{#if total > 0}<span class="flex-none text-small font-normal text-fg-muted">{total}</span>{/if}
		</button>
	{/each}
</nav>

<div class="flex min-h-0 min-w-0 flex-1 flex-col">
	{#if view.kind === "library"}
		<div class="flex h-11 flex-none items-center gap-2 border-b border-line px-4" data-picker-head="library">
			<h3 class="m-0 min-w-0 truncate text-body font-semibold">{view.sheetId && shownSheet ? shownSheet.name : "Library"}</h3>
			{#if canvas?.sync === "synced"}<span class="flex-none whitespace-nowrap text-small text-fg-muted">{filtering ? `${shownItems.length} of ${items.length}` : items.length === 1 ? "1 item" : `${items.length} items`}</span>{/if}
			<span class="min-w-0 flex-1"></span>
			{#if candidates.length > 0}{@render selectAllButton(allOn, candidates.length, selectAll)}{/if}
		</div>
		<div class="min-h-0 flex-1 overflow-y-auto p-2" data-picker-library={view.sheetId ?? "workspace"}>
			{#each shownItems as block (block.id)}
				{@const already = taken.has(block.id)}
				{@const on = choice.has(block.id)}
				<PickerRow
					title={titleOf(block)}
					kind={kindOf(block.type)}
					icon={block.type === "context" ? "square-dashed" : blockIcon(block)}
					picked={on}
					taken={already ? takenLabel : undefined}
					data-pick-block={block.id}
					data-linked={already || undefined}
					data-picked={on || undefined}
					ontoggle={() => click(block)}
				/>
			{:else}
				{#if canvas?.sync !== "synced"}
					<div class="grid place-items-center p-6" data-picker-state="loading"><Spinner size={18} /></div>
				{:else if items.length > 0}
					{@render emptyList(query.trim() ? `Nothing in this library matches “${query.trim()}”.` : "Nothing in this library is selected yet.")}
				{:else}
					{@render emptyList("Nothing is in this library yet.")}
				{/if}
			{/each}
		</div>
	{:else if view.kind === "canvas"}
		<div class="flex h-11 flex-none items-center gap-2 border-b border-line px-4" data-picker-head="canvas">
			<h3 class="m-0 min-w-0 truncate text-body font-semibold">{shownSheet ? tabName(shownSheet) : "Canvas"}</h3>
			{#if canvas?.sync === "synced"}<span class="flex-none whitespace-nowrap text-small text-fg-muted" data-canvas-count>{itemCount === 1 ? "1 item" : `${itemCount} items`}</span>{/if}
			<span class="min-w-0 flex-1"></span>
			{#if candidates.length > 0}{@render selectAllButton(allOn, candidates.length, selectAll)}{/if}
			{#if wholeCanvas}
				<span class="h-5 w-px flex-none bg-line" aria-hidden="true"></span>
				<label class="flex flex-none items-center gap-1 text-small text-fg" data-pick-canvas={view.sheetId} data-picked={canvasIds.includes(view.sheetId) || undefined}>
					<Checkbox checked={canvasIds.includes(view.sheetId)} label="Whole canvas" onchange={() => ontogglecanvas(view.sheetId)} />
					<span aria-hidden="true">Whole canvas</span>
				</label>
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
			onpointerdown={(event) => choice.down(event)}
			onpointermove={(event) => choice.move(event)}
			onpointerup={release}
			onpointercancel={() => void choice.up()}
		>
			{#if canvas}
				{@const state = canvas}
				<div bind:this={layer} class="pointer-events-none absolute left-0 top-0 h-px w-px origin-top-left" style="transform:translate({board.viewport.x}px,{board.viewport.y}px) scale({board.viewport.zoom})" aria-hidden="true">
					{#each blocks as block (block.id)}
						<div class={["contents", (taken.has(idOf(block)) || (filtering && !block.parent && !kept(block))) && "[&>*]:opacity-40"]}>
							<CanvasBlock canvas={state} {block} preview={{ picked: choice.has(idOf(block)) }} />
						</div>
					{/each}
				</div>
				<!-- What is clicked: one button over each block, in screen space so it stays the block's size at any zoom. The block draws its own outline when picked. -->
				{#each blocks as block, i (block.id)}
					{@const rect = screen(rects[i]!)}
					{@const id = idOf(block)}
					{@const already = taken.has(id)}
					{@const can = pickable(block)}
					{@const on = choice.has(id)}
					<button
						type="button"
						class={["absolute rounded-panel border-2 border-transparent bg-transparent p-0", can ? "cursor-pointer" : block.parent ? "pointer-events-none" : "cursor-not-allowed", can && !on && "hover:border-line-strong"]}
						style="left:{rect.x}px;top:{rect.y}px;width:{rect.w}px;height:{rect.h}px"
						aria-pressed={can ? on : undefined}
						aria-disabled={!can || undefined}
						tabindex={block.parent ? -1 : 0}
						aria-label="{state.titleOf(block) || 'Untitled'}{already ? `, ${takenLabel.toLowerCase()}` : can ? '' : ', cannot be picked'}"
						data-pick-block={id}
						data-linked={already || undefined}
						data-picked={on || undefined}
						onclick={() => click(block)}
					>
						{#if already}<span class="absolute right-1.5 top-1.5 flex">{@render inTag()}</span>{/if}
					</button>
				{/each}
				{#if state.sync !== "synced" && blocks.length === 0}
					<div class="absolute inset-0 grid place-items-center" data-picker-state="loading"><Spinner size={18} /></div>
				{:else if blocks.length === 0}
					<p class="absolute inset-0 m-0 grid place-items-center p-6 text-center text-body text-fg-muted" data-picker-state="empty">Nothing on this canvas yet.</p>
				{/if}
			{/if}
			{#if choice.box}
				<div class="pointer-events-none absolute rounded-control border border-focus bg-accent-subtle opacity-60" style="left:{choice.box.x}px;top:{choice.box.y}px;width:{choice.box.w}px;height:{choice.box.h}px" data-picker-box></div>
			{/if}
			{#if blocks.length > 0}
				<p class="pointer-events-none absolute bottom-3 left-3 m-0 flex items-center gap-1.5 rounded-panel border border-line bg-surface px-2.5 py-1.5 text-small text-fg-muted shadow-overlay max-sm:hidden" data-picker-hint><Icon name="info" size={14} class="flex-none" />Click a block, or drag a box around several</p>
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
			{#if rows.length > 0}{@render selectAllButton(rowsOn, rows.length, () => (rowsOn ? choice.remove(rows.map((ref) => ref.id)) : pickAll(rows)))}{/if}
		</div>
		<div class="min-h-0 flex-1 overflow-y-auto p-2" data-picker-whole-list={view.id}>
			{#each listed as ref (ref.id)}
				{@const already = taken.has(ref.id)}
				{@const on = choice.has(ref.id)}
				<PickerRow
					mode="checkbox"
					title={ref.title}
					kind={kindOf(ref.type)}
					where={whereOf(ref.id)}
					picked={on}
					taken={already ? takenLabel : undefined}
					data-pick-row={already ? undefined : ref.id}
					data-linked={already || undefined}
					data-picked={on || undefined}
					ontoggle={() => pick(ref)}
				/>
			{:else}
				{@render emptyList(query.trim() ? `Nothing here matches “${query.trim()}”.` : onlySelected ? "Nothing here is selected yet." : thing.empty)}
			{/each}
		</div>
	{/if}
</div>
