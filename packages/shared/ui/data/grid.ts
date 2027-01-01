/**
 * DataGrid's pure parts (F plan F25): the virtual row window, sorting, column order with pins, pin offsets and the
 * ARIA grid keyboard moves. The component (DataGrid.svelte) only draws what these say.
 */

export interface GridColumn {
	id: string;
	label: string;
	/** px; the default is 160 (120 for numbers and dates). */
	width?: number;
	/** px the column may not be resized below (48). */
	min?: number;
	pinned?: "left" | "right";
	sortable?: boolean;
	editable?: boolean;
	align?: "start" | "end";
	type?: "text" | "number" | "date" | "chip";
}

export interface GridSort {
	id: string;
	dir: "asc" | "desc";
}

/** A cell by its row index (among the shown rows) and column index (in drawn order). Row -1 is the header. */
export interface GridCell {
	row: number;
	col: number;
}

export const MIN_WIDTH = 48;

export const columnWidth = (c: GridColumn, widths: Record<string, number> = {}): number =>
	Math.max(c.min ?? MIN_WIDTH, widths[c.id] ?? c.width ?? (c.type === "number" || c.type === "date" ? 120 : 160));

/** The rows to render for a scroll position: `[start, end)` with `overscan` rows either side. */
export function visibleWindow(scrollTop: number, viewport: number, rowHeight: number, total: number, overscan = 6): { start: number; end: number } {
	if (total <= 0 || rowHeight <= 0) return { start: 0, end: 0 };
	const first = Math.floor(Math.max(0, scrollTop) / rowHeight);
	const count = Math.ceil(Math.max(0, viewport) / rowHeight) + 1;
	const start = Math.max(0, Math.min(total - 1, first) - overscan);
	const end = Math.min(total, first + count + overscan);
	return { start, end: Math.max(start, end) };
}

/** Header click or Enter: none, then ascending, then descending, then none. `multi` (Shift) keeps the other keys. */
export function nextSort(sort: GridSort[], id: string, multi = false): GridSort[] {
	const now = sort.find((s) => s.id === id);
	const rest = multi ? sort.filter((s) => s.id !== id) : [];
	if (!now) return [...rest, { id, dir: "asc" }];
	if (now.dir === "asc") return multi ? sort.map((s) => (s.id === id ? { id, dir: "desc" } : s)) : [{ id, dir: "desc" }];
	return rest;
}

/** Compares two cell values for a column type; empty values sort last either way (handled by sortRows). */
export function compareValues(a: unknown, b: unknown, type: GridColumn["type"] = "text"): number {
	if (type === "number") return Number(a) - Number(b);
	if (type === "date") return new Date(a as string | number | Date).getTime() - new Date(b as string | number | Date).getTime();
	return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

const empty = (v: unknown) => v === null || v === undefined || v === "";

/** The rows in `sort` order (stable); a row's value is `value(row, columnId)`. */
export function sortRows<R>(rows: readonly R[], sort: readonly GridSort[], columns: readonly GridColumn[], value: (row: R, id: string) => unknown): R[] {
	if (!sort.length) return [...rows];
	const keys = sort.map((s) => ({ ...s, type: columns.find((c) => c.id === s.id)?.type })).filter((k) => columns.some((c) => c.id === k.id));
	return rows
		.map((row, i) => ({ row, i }))
		.sort((x, y) => {
			for (const k of keys) {
				const a = value(x.row, k.id);
				const b = value(y.row, k.id);
				if (empty(a) || empty(b)) {
					if (empty(a) && empty(b)) continue;
					return empty(a) ? 1 : -1;
				}
				const d = compareValues(a, b, k.type);
				if (d) return k.dir === "asc" ? d : -d;
			}
			return x.i - y.i;
		})
		.map((x) => x.row);
}

/** Drawn order: left-pinned columns, then the rest, then right-pinned, each keeping `order`. */
export function orderColumns(columns: readonly GridColumn[], order?: readonly string[], pins: Record<string, GridColumn["pinned"] | null> = {}): GridColumn[] {
	const byId = new Map(columns.map((c) => [c.id, c]));
	const ids = [...(order ?? []).filter((id) => byId.has(id)), ...columns.map((c) => c.id).filter((id) => !order?.includes(id))];
	const list = ids.map((id) => {
		const c = byId.get(id)!;
		const pin = id in pins ? (pins[id] ?? undefined) : c.pinned;
		return { ...c, pinned: pin };
	});
	return [...list.filter((c) => c.pinned === "left"), ...list.filter((c) => !c.pinned), ...list.filter((c) => c.pinned === "right")];
}

/** Sticky offsets for pinned columns (drawn order); `last` marks the edge that gets the divider. */
export function pinOffsets(columns: readonly GridColumn[], widths: Record<string, number> = {}): Record<string, { side: "left" | "right"; offset: number; last: boolean }> {
	const out: Record<string, { side: "left" | "right"; offset: number; last: boolean }> = {};
	let left = 0;
	const lefts = columns.filter((c) => c.pinned === "left");
	lefts.forEach((c, i) => {
		out[c.id] = { side: "left", offset: left, last: i === lefts.length - 1 };
		left += columnWidth(c, widths);
	});
	let right = 0;
	const rights = columns.filter((c) => c.pinned === "right");
	[...rights].reverse().forEach((c, i) => {
		out[c.id] = { side: "right", offset: right, last: i === rights.length - 1 };
		right += columnWidth(c, widths);
	});
	return out;
}

/** Moves column `id` by `delta` places (Alt+Left/Right on a header); unknown ids or the ends change nothing. */
export function moveColumn(ids: readonly string[], id: string, delta: number): string[] {
	const from = ids.indexOf(id);
	if (from < 0) return [...ids];
	const to = Math.max(0, Math.min(ids.length - 1, from + delta));
	const out = ids.filter((x) => x !== id);
	out.splice(to, 0, id);
	return out;
}

export interface MoveContext {
	rows: number;
	cols: number;
	/** Rows per page (PageUp/PageDown). */
	page: number;
	/** Mod (Ctrl or Cmd) is held. */
	mod?: boolean;
}

/**
 * Where the active cell goes for a key (the ARIA grid pattern): arrows, Home/End (row start and end; with Mod the
 * first and last cell), PageUp/PageDown. Row -1 is the header row. Null: the key is not a move.
 */
export function gridMove(key: string, at: GridCell, ctx: MoveContext): GridCell | null {
	const lastRow = ctx.rows - 1;
	const lastCol = Math.max(0, ctx.cols - 1);
	const clampRow = (r: number) => Math.max(-1, Math.min(lastRow, r));
	switch (key) {
		case "ArrowUp":
			return { row: clampRow(at.row - 1), col: at.col };
		case "ArrowDown":
			return { row: clampRow(at.row + 1), col: at.col };
		case "ArrowLeft":
			return { row: at.row, col: Math.max(0, at.col - 1) };
		case "ArrowRight":
			return { row: at.row, col: Math.min(lastCol, at.col + 1) };
		case "Home":
			return ctx.mod ? { row: Math.min(0, lastRow), col: 0 } : { row: at.row, col: 0 };
		case "End":
			return ctx.mod ? { row: lastRow, col: lastCol } : { row: at.row, col: lastCol };
		case "PageUp":
			return { row: Math.max(Math.min(0, lastRow), at.row - ctx.page), col: at.col };
		case "PageDown":
			return { row: clampRow(Math.max(0, at.row) + ctx.page), col: at.col };
		default:
			return null;
	}
}

/** Shift+arrow selection: the ids between the anchor row and the active row, inclusive. */
export function rangeIds(ids: readonly string[], from: number, to: number): string[] {
	const [a, b] = from <= to ? [from, to] : [to, from];
	return ids.slice(Math.max(0, a), b + 1);
}

/** `grid-template-columns` for the drawn columns. */
export const templateColumns = (columns: readonly GridColumn[], widths: Record<string, number> = {}): string => columns.map((c) => `${columnWidth(c, widths)}px`).join(" ");
