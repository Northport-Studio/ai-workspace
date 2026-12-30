<script lang="ts" generics="R">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import { columnWidth, gridMove, moveColumn, nextSort, orderColumns, pinOffsets, rangeIds, sortRows, templateColumns, visibleWindow, type GridCell, type GridColumn, type GridSort } from "./grid.ts";

	interface Props {
		columns: GridColumn[];
		/** Every row; only the visible window renders. */
		rows: R[];
		getId: (row: R) => string;
		/** A cell's value (sorting and the default cell); the default reads `row[columnId]`. */
		value?: (row: R, columnId: string) => unknown;
		/** px per row; Pane's `--row` at the default density. */
		rowHeight?: number;
		sort?: GridSort[];
		/** False: `rows` come sorted already (server side); `sort` only marks the headers. */
		sortLocally?: boolean;
		selection?: string[];
		onSort?: (sort: GridSort[]) => void;
		onResizeColumn?: (id: string, px: number) => void;
		onReorderColumns?: (ids: string[]) => void;
		onPin?: (id: string, side: "left" | "right" | null) => void;
		onSelect?: (ids: string[]) => void;
		/** An editable cell was committed; return a message to mark it invalid and keep editing. */
		onEdit?: (rowId: string, columnId: string, value: string) => string | null | void;
		onRangeChange?: (start: number, end: number) => void;
		cell?: Snippet<[R, GridColumn]>;
		header?: Snippet<[GridColumn]>;
		empty?: Snippet;
		label?: string;
		/** px; the grid scrolls inside it. */
		height?: number;
		class?: string;
	}

	let {
		columns,
		rows,
		getId,
		value = (row, id) => (row as Record<string, unknown>)[id],
		rowHeight = 28,
		sort = [],
		sortLocally = true,
		selection = [],
		onSort,
		onResizeColumn,
		onReorderColumns,
		onPin,
		onSelect,
		onEdit,
		onRangeChange,
		cell,
		header,
		empty,
		label = "Table",
		height = 360,
		class: klass = "",
	}: Props = $props();

	let scrollTop = $state(0); // ui-state: the scroll position, for the row window
	let viewport = $state(0); // ui-state: the scroller's height
	let widths = $state<Record<string, number>>({}); // ui-state: widths dragged since the columns came in
	let order = $state<string[] | undefined>(); // ui-state: column order after a header move
	let pins = $state<Record<string, "left" | "right" | null>>({}); // ui-state: pins changed from the header menu
	let active = $state<GridCell>({ row: 0, col: 0 }); // ui-state: the active cell (one Tab stop)
	let anchor = $state(0); // ui-state: where a Shift range started
	let editing = $state<{ row: number; col: number; text: string; error: string | null } | null>(null); // ui-state: the cell being edited
	let resizing = $state<string | null>(null); // ui-state: the column under a resize drag
	let dragCol = $state<string | null>(null); // ui-state: a header dragged to reorder
	let scroller = $state<HTMLElement>(); // ui-state: to move focus and scroll

	const drawn = $derived(orderColumns(columns, order, pins));
	const pinned = $derived(pinOffsets(drawn, widths));
	const shown = $derived(sortLocally ? sortRows(rows, sort, columns, value) : rows);
	const ids = $derived(shown.map(getId));
	const win = $derived(visibleWindow(scrollTop, viewport || height, rowHeight, shown.length));
	const cols = $derived(templateColumns(drawn, widths));
	const page = $derived(Math.max(1, Math.floor((viewport || height) / rowHeight) - 1));
	const sorted = (id: string) => sort.find((s) => s.id === id)?.dir;

	$effect(() => onRangeChange?.(win.start, win.end));

	function pinStyle(c: GridColumn): string {
		const p = pinned[c.id];
		if (!p) return "";
		return p.side === "left" ? `--pin:${p.offset}px` : `left:auto;right:${p.offset}px`;
	}

	function focusCell(at: GridCell) {
		active = at;
		if (at.row >= 0 && scroller) {
			const head = rowHeight;
			const top = at.row * rowHeight;
			if (top < scroller.scrollTop) scroller.scrollTop = top;
			else if (top + rowHeight > scroller.scrollTop + scroller.clientHeight - head) scroller.scrollTop = top + rowHeight * 2 - scroller.clientHeight;
		}
		queueMicrotask(() => scroller?.querySelector<HTMLElement>(`[data-cell="${at.row}:${at.col}"]`)?.focus({ preventScroll: true }));
	}

	function sortBy(c: GridColumn, multi: boolean) {
		if (c.sortable === false) return;
		onSort?.(nextSort(sort, c.id, multi));
	}

	function startEdit(at: GridCell) {
		const c = drawn[at.col];
		const row = shown[at.row];
		if (!c?.editable || !row || !onEdit) return;
		const v = value(row, c.id);
		editing = { row: at.row, col: at.col, text: v === null || v === undefined ? "" : String(v), error: null };
		queueMicrotask(() => scroller?.querySelector<HTMLInputElement>("[data-grid-editor]")?.select());
	}

	function commit(then: "down" | "right" | "stay") {
		if (!editing) return;
		const { row, col, text } = editing;
		const error = onEdit?.(ids[row]!, drawn[col]!.id, text) ?? null;
		if (error) {
			editing = { ...editing, error };
			return;
		}
		editing = null;
		focusCell(then === "down" ? { row: Math.min(shown.length - 1, row + 1), col } : then === "right" ? { row, col: Math.min(drawn.length - 1, col + 1) } : { row, col });
	}

	function keydown(e: KeyboardEvent) {
		if (editing) return;
		const mod = e.metaKey || e.ctrlKey;
		if (active.row === -1) {
			const c = drawn[active.col];
			if (c && e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
				e.preventDefault();
				const next = moveColumn(
					drawn.map((x) => x.id),
					c.id,
					e.key === "ArrowLeft" ? -1 : 1,
				);
				order = next;
				onReorderColumns?.(next);
				focusCell({ row: -1, col: next.indexOf(c.id) });
				return;
			}
			if (c && (e.key === "Enter" || e.key === " ")) {
				e.preventDefault();
				sortBy(c, e.shiftKey);
				return;
			}
		}
		if (mod && e.key.toLowerCase() === "a") {
			e.preventDefault();
			onSelect?.([...ids]);
			return;
		}
		if (active.row >= 0 && (e.key === "Enter" || e.key === "F2")) {
			e.preventDefault();
			startEdit(active);
			return;
		}
		if (active.row >= 0 && e.key === " ") {
			e.preventDefault();
			const id = ids[active.row]!;
			anchor = active.row;
			onSelect?.(selection.includes(id) ? selection.filter((x) => x !== id) : [...selection, id]);
			return;
		}
		const next = gridMove(e.key, active, { rows: shown.length, cols: drawn.length, page, mod });
		if (!next) return;
		e.preventDefault();
		if (e.shiftKey && next.row >= 0 && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
			if (!selection.length) anchor = active.row;
			onSelect?.(rangeIds(ids, anchor, next.row));
		}
		focusCell(next);
	}

	function editKey(e: KeyboardEvent) {
		if (e.key === "Enter") {
			e.preventDefault();
			commit("down");
		} else if (e.key === "Tab") {
			e.preventDefault();
			commit("right");
		} else if (e.key === "Escape") {
			e.preventDefault();
			const at = editing!;
			editing = null;
			focusCell({ row: at.row, col: at.col });
		}
		e.stopPropagation();
	}

	function startResize(e: PointerEvent, c: GridColumn) {
		e.preventDefault();
		e.stopPropagation();
		const x0 = e.clientX;
		const w0 = columnWidth(c, widths);
		resizing = c.id;
		const move = (ev: PointerEvent) => (widths = { ...widths, [c.id]: Math.max(c.min ?? 48, w0 + ev.clientX - x0) });
		const up = () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			resizing = null;
			onResizeColumn?.(c.id, columnWidth(c, widths));
		};
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
	}

	function dropOn(target: GridColumn) {
		if (!dragCol || dragCol === target.id) return (dragCol = null);
		const list = drawn.map((x) => x.id).filter((x) => x !== dragCol);
		list.splice(list.indexOf(target.id), 0, dragCol);
		dragCol = null;
		order = list;
		onReorderColumns?.(list);
	}

	function togglePin(c: GridColumn) {
		const side = c.pinned ? null : "left";
		pins = { ...pins, [c.id]: side };
		onPin?.(c.id, side);
	}

	const shownText = (row: R, c: GridColumn) => {
		const v = value(row, c.id);
		if (v === null || v === undefined) return "";
		if (c.type === "date") return new Date(v as string).toLocaleDateString();
		if (c.type === "number" && typeof v === "number") return v.toLocaleString();
		return String(v);
	};
	const tab = (r: number, c: number) => (active.row === r && active.col === c ? 0 : -1);
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div
	class="p-grid text-(length:--text-md)/(--lh) {klass}"
	role="grid"
	aria-label={label}
	aria-rowcount={shown.length + 1}
	aria-colcount={drawn.length}
	aria-multiselectable="true"
	style="--cols:{cols};--row:{rowHeight}px;height:{height}px"
	bind:this={scroller}
	bind:clientHeight={viewport}
	onscroll={(e) => (scrollTop = (e.currentTarget as HTMLElement).scrollTop)}
	onkeydown={keydown}
	data-data-grid
>
	<div class="p-grid-head" role="row" aria-rowindex="1">
		{#each drawn as c, ci (c.id)}
			{@const dir = sorted(c.id)}
			{@const pin = pinned[c.id]}
			<!-- Keys reach the header through the grid's keydown handler (roving focus). -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<div
				class="p-grid-hcell"
				class:end={c.align === "end" || c.type === "number"}
				class:is-pinned={!!pin}
				class:last={pin?.last}
				class:is-dragging={dragCol === c.id}
				style={pinStyle(c)}
				role="columnheader"
				aria-colindex={ci + 1}
				aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}
				tabindex={tab(-1, ci)}
				draggable="true"
				data-cell="-1:{ci}"
				data-col={c.id}
				onclick={(e) => {
					active = { row: -1, col: ci };
					sortBy(c, e.shiftKey);
				}}
				ondblclick={() => togglePin(c)}
				ondragstart={() => (dragCol = c.id)}
				ondragover={(e) => e.preventDefault()}
				ondrop={() => dropOn(c)}
			>
				{#if header}{@render header(c)}{:else}<span class="truncate">{c.label}</span>{/if}
				{#if dir}<Icon name={dir === "asc" ? "arrow-up" : "arrow-down"} size={12} />{/if}
				{#if pin}<Icon name="pin" size={12} />{/if}
				<span class="p-grid-resize" class:is-dragging={resizing === c.id} role="presentation" onpointerdown={(e) => startResize(e, c)} onclick={(e) => e.stopPropagation()}></span>
			</div>
		{/each}
	</div>
	{#if shown.length === 0}
		<div class="p-empty" role="row"><div role="gridcell">{#if empty}{@render empty()}{:else}Nothing to show.{/if}</div></div>
	{:else}
		<div class="p-grid-body" role="rowgroup" style="--total:{shown.length * rowHeight}px">
			<div style="transform:translateY({win.start * rowHeight}px)">
				{#each shown.slice(win.start, win.end) as row, i (ids[win.start + i])}
					{@const r = win.start + i}
					{@const id = ids[r]!}
					<div class="p-grid-row" class:is-selected={selection.includes(id)} role="row" aria-rowindex={r + 2} aria-selected={selection.includes(id)} data-row={id}>
						{#each drawn as c, ci (c.id)}
							{@const pin = pinned[c.id]}
							{@const isEdit = editing?.row === r && editing.col === ci}
							<!-- Keys reach the cell through the grid's keydown handler (roving focus). -->
							<!-- svelte-ignore a11y_click_events_have_key_events -->
							<div
								class="p-grid-cell"
								class:end={c.align === "end" || c.type === "number"}
								class:is-pinned={!!pin}
								class:last={pin?.last}
								class:is-active={active.row === r && active.col === ci && !isEdit}
								class:is-editing={isEdit}
								class:is-invalid={isEdit && !!editing?.error}
								style={pinStyle(c)}
								role="gridcell"
								aria-colindex={ci + 1}
								aria-readonly={c.editable ? undefined : "true"}
								tabindex={tab(r, ci)}
								data-cell="{r}:{ci}"
								title={isEdit ? (editing?.error ?? undefined) : undefined}
								onclick={(e) => {
									active = { row: r, col: ci };
									if (e.shiftKey) onSelect?.(rangeIds(ids, anchor, r));
									else anchor = r;
								}}
								ondblclick={() => startEdit({ row: r, col: ci })}
							>
								{#if isEdit && editing}
									<input
										data-grid-editor
										aria-label="{c.label}, editing"
										aria-invalid={!!editing.error}
										value={editing.text}
										oninput={(e) => editing && (editing = { ...editing, text: e.currentTarget.value, error: null })}
										onkeydown={editKey}
										onblur={() => commit("stay")}
									/>
								{:else if cell}
									{@render cell(row, c)}
								{:else}
									<span class="truncate">{shownText(row, c)}</span>
								{/if}
							</div>
						{/each}
					</div>
				{/each}
			</div>
		</div>
	{/if}
</div>
