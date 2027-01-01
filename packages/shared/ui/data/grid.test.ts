import { describe, expect, test } from "bun:test";
import { html } from "../testing/ssr.ts";
import { gridMove, moveColumn, nextSort, orderColumns, pinOffsets, rangeIds, sortRows, visibleWindow, type GridColumn } from "./grid.ts";

const { default: DataGrid } = await import("./DataGrid.svelte");

const columns: GridColumn[] = [
	{ id: "name", label: "Name", width: 200 },
	{ id: "size", label: "Size", type: "number", width: 80 },
	{ id: "key", label: "Key", pinned: "left", width: 90 },
	{ id: "when", label: "Updated", type: "date", pinned: "right" },
];
const rows = [
	{ id: "a", name: "beta", size: 10, key: "Y-2", when: "2026-01-03" },
	{ id: "b", name: "Alpha", size: 2, key: "Y-10", when: "2026-01-01" },
	{ id: "c", name: "gamma", size: null, key: "Y-1", when: "2026-01-02" },
	{ id: "d", name: "alpha", size: 10, key: "Y-3", when: "2026-01-04" },
];
const value = (r: (typeof rows)[number], id: string) => r[id as keyof typeof r];
const ids = (list: typeof rows) => list.map((r) => r.id).join("");

describe("sort", () => {
	test("header cycles none, ascending, descending, none", () => {
		expect(nextSort([], "name")).toEqual([{ id: "name", dir: "asc" }]);
		expect(nextSort([{ id: "name", dir: "asc" }], "name")).toEqual([{ id: "name", dir: "desc" }]);
		expect(nextSort([{ id: "name", dir: "desc" }], "name")).toEqual([]);
		expect(nextSort([{ id: "name", dir: "asc" }], "size")).toEqual([{ id: "size", dir: "asc" }]);
		expect(nextSort([{ id: "name", dir: "asc" }], "size", true)).toEqual([
			{ id: "name", dir: "asc" },
			{ id: "size", dir: "asc" },
		]);
	});
	test("text is case-insensitive and numeric-aware; stable on ties", () => {
		expect(ids(sortRows(rows, [{ id: "name", dir: "asc" }], columns, value))).toBe("bdac");
		expect(ids(sortRows(rows, [{ id: "key", dir: "asc" }], columns, value))).toBe("cadb");
	});
	test("numbers and dates by value, empty last in both directions", () => {
		expect(ids(sortRows(rows, [{ id: "size", dir: "asc" }], columns, value))).toBe("badc");
		expect(ids(sortRows(rows, [{ id: "size", dir: "desc" }], columns, value))).toBe("adbc");
		expect(ids(sortRows(rows, [{ id: "when", dir: "desc" }], columns, value))).toBe("dacb");
	});
	test("a second key breaks ties", () => {
		expect(
			ids(
				sortRows(
					rows,
					[
						{ id: "size", dir: "desc" },
						{ id: "name", dir: "asc" },
					],
					columns,
					value,
				),
			),
		).toBe("dabc");
	});
});

describe("columns", () => {
	test("pinned left first, right last, order kept", () => {
		expect(orderColumns(columns).map((c) => c.id)).toEqual(["key", "name", "size", "when"]);
		expect(orderColumns(columns, ["size", "name"]).map((c) => c.id)).toEqual(["key", "size", "name", "when"]);
		expect(orderColumns(columns, undefined, { key: null, size: "left" }).map((c) => c.id)).toEqual(["size", "name", "key", "when"]);
	});
	test("pin offsets stack from each edge", () => {
		const drawn = orderColumns([...columns, { id: "x", label: "X", pinned: "left", width: 50 }]);
		const p = pinOffsets(drawn);
		expect(p.key).toEqual({ side: "left", offset: 0, last: false });
		expect(p.x).toEqual({ side: "left", offset: 90, last: true });
		expect(p.when).toEqual({ side: "right", offset: 0, last: true });
		expect(p.name).toBeUndefined();
	});
	test("Alt+arrows move a column, clamped at the ends", () => {
		expect(moveColumn(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
		expect(moveColumn(["a", "b", "c"], "c", 1)).toEqual(["a", "b", "c"]);
	});
});

describe("keyboard", () => {
	const ctx = { rows: 100, cols: 4, page: 10 };
	test("arrows move and stop at the edges; up from row 0 reaches the header", () => {
		expect(gridMove("ArrowRight", { row: 0, col: 3 }, ctx)).toEqual({ row: 0, col: 3 });
		expect(gridMove("ArrowLeft", { row: 5, col: 2 }, ctx)).toEqual({ row: 5, col: 1 });
		expect(gridMove("ArrowUp", { row: 0, col: 1 }, ctx)).toEqual({ row: -1, col: 1 });
		expect(gridMove("ArrowUp", { row: -1, col: 1 }, ctx)).toEqual({ row: -1, col: 1 });
		expect(gridMove("ArrowDown", { row: 99, col: 1 }, ctx)).toEqual({ row: 99, col: 1 });
	});
	test("Home/End the row, with Mod the first and last cell; pages", () => {
		expect(gridMove("Home", { row: 5, col: 2 }, ctx)).toEqual({ row: 5, col: 0 });
		expect(gridMove("End", { row: 5, col: 0 }, ctx)).toEqual({ row: 5, col: 3 });
		expect(gridMove("Home", { row: 50, col: 2 }, { ...ctx, mod: true })).toEqual({ row: 0, col: 0 });
		expect(gridMove("End", { row: 5, col: 0 }, { ...ctx, mod: true })).toEqual({ row: 99, col: 3 });
		expect(gridMove("PageDown", { row: 95, col: 0 }, ctx)).toEqual({ row: 99, col: 0 });
		expect(gridMove("PageUp", { row: 5, col: 0 }, ctx)).toEqual({ row: 0, col: 0 });
		expect(gridMove("x", { row: 5, col: 0 }, ctx)).toBeNull();
	});
	test("Shift ranges include both ends in either direction", () => {
		expect(rangeIds(["a", "b", "c", "d"], 3, 1)).toEqual(["b", "c", "d"]);
	});
});

describe("virtual rows", () => {
	test("the window covers the viewport plus overscan", () => {
		expect(visibleWindow(0, 280, 28, 10_000)).toEqual({ start: 0, end: 17 });
		expect(visibleWindow(28 * 500, 280, 28, 10_000)).toEqual({ start: 494, end: 517 });
		expect(visibleWindow(1e9, 280, 28, 10_000).end).toBe(10_000);
		expect(visibleWindow(0, 280, 28, 0)).toEqual({ start: 0, end: 0 });
	});
	test("10k rows: sorting and rendering the window stay under 50ms", () => {
		const big = Array.from({ length: 10_000 }, (_, i) => ({ id: `r${i}`, name: `Row ${(i * 7919) % 10_000}`, size: (i * 31) % 997, key: `Y-${i}`, when: "2026-01-01" }));
		// warm the compiler and the renderer first
		html(DataGrid, { columns, rows: big.slice(0, 10), getId: (r: { id: string }) => r.id });
		const t0 = performance.now();
		const out = html(DataGrid, { columns, rows: big, getId: (r: { id: string }) => r.id, sort: [{ id: "size", dir: "asc" }], height: 600 });
		const took = performance.now() - t0;
		const rendered = out.match(/role="row" aria-rowindex/g)?.length ?? 0;
		expect(rendered).toBeLessThan(60);
		expect(out).toContain('aria-rowcount="10001"');
		expect(took).toBeLessThan(50);
	});
	test("renders the ARIA grid with sorted header, pins and the active cell", () => {
		const out = html(DataGrid, { columns, rows, getId: (r: { id: string }) => r.id, sort: [{ id: "name", dir: "asc" }], selection: ["d"] });
		expect(out).toContain('role="grid"');
		expect(out).toContain('aria-sort="ascending"');
		expect(out).toMatch(/p-grid-hcell[^"]*is-pinned/);
		expect(out).toMatch(/p-grid-row is-selected[^>]*data-row="d"/);
		expect(out).toMatch(/p-grid-cell[^"]*is-active[^>]*tabindex="0"/);
		expect(out.indexOf('data-row="b"')).toBeLessThan(out.indexOf('data-row="a"'));
	});
});
