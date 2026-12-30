import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { html, text, warnings } from "../testing/ssr.ts";
import { EMPTY_SELECTION, rangeBetween, type Selection, selectionClick, selectionKey, treeKey, type TreeNode, visibleIds } from "./list-context.ts";
import { stepIndex } from "./move.ts";

const order = ["a", "b", "c", "d", "e"];
const at = (id: string): Selection => ({ ids: [id], anchor: id, cursor: id });

describe("selection model: keyboard", () => {
	test("arrows move one row and select it alone", () => {
		expect(selectionKey(EMPTY_SELECTION, { key: "ArrowDown" }, order)).toEqual(at("a"));
		expect(selectionKey(at("b"), { key: "ArrowDown" }, order)).toEqual(at("c"));
		expect(selectionKey(at("b"), { key: "ArrowUp" }, order)).toEqual(at("a"));
		expect(selectionKey(at("a"), { key: "ArrowUp" }, order)).toEqual(at("a"));
		expect(selectionKey(at("e"), { key: "ArrowDown" }, order)).toEqual(at("e"));
		expect(selectionKey(at("c"), { key: "Home" }, order)).toEqual(at("a"));
		expect(selectionKey(at("c"), { key: "End" }, order)).toEqual(at("e"));
	});

	test("Shift+arrows extend a range from the anchor, both ways", () => {
		let s = selectionKey(at("b"), { key: "ArrowDown", shift: true }, order, true)!;
		s = selectionKey(s, { key: "ArrowDown", shift: true }, order, true)!;
		expect(s).toEqual({ ids: ["b", "c", "d"], anchor: "b", cursor: "d" });
		// back past the anchor: the range flips to the other side
		s = selectionKey(s, { key: "ArrowUp", shift: true }, order, true)!;
		s = selectionKey(s, { key: "ArrowUp", shift: true }, order, true)!;
		s = selectionKey(s, { key: "ArrowUp", shift: true }, order, true)!;
		expect(s).toEqual({ ids: ["a", "b"], anchor: "b", cursor: "a" });
		expect(selectionKey(at("c"), { key: "End", shift: true }, order, true)).toEqual({ ids: ["c", "d", "e"], anchor: "c", cursor: "e" });
	});

	test("without multi, Shift does not make a range and Mod+A is not handled", () => {
		expect(selectionKey(at("b"), { key: "ArrowDown", shift: true }, order)).toEqual(at("c"));
		expect(selectionKey(at("b"), { key: "a", mod: true }, order)).toBeNull();
	});

	test("Mod+A selects every row; Escape clears; Space toggles the cursor row", () => {
		expect(selectionKey(at("c"), { key: "a", mod: true }, order, true)).toEqual({ ids: order, anchor: "a", cursor: "c" });
		expect(selectionKey(at("c"), { key: "Escape" }, order, true)).toEqual({ ids: [], anchor: null, cursor: "c" });
		expect(selectionKey(EMPTY_SELECTION, { key: "Escape" }, order, true)).toBeNull();
		const two: Selection = { ids: ["a", "c"], anchor: "c", cursor: "c" };
		expect(selectionKey(two, { key: " " }, order, true)).toEqual({ ids: ["a"], anchor: "c", cursor: "c" });
		expect(selectionKey({ ids: ["d"], anchor: "d", cursor: "b" }, { key: " " }, order, true)).toEqual({ ids: ["b", "d"], anchor: "b", cursor: "b" });
	});

	test("other keys and an empty list are left alone", () => {
		expect(selectionKey(at("a"), { key: "x" }, order, true)).toBeNull();
		expect(selectionKey(EMPTY_SELECTION, { key: "ArrowDown" }, [], true)).toBeNull();
	});
});

describe("selection model: clicks", () => {
	test("Shift-click selects the range from the anchor; Mod-click toggles one row", () => {
		expect(selectionClick(at("b"), "d", { shift: true }, order, true)).toEqual({ ids: ["b", "c", "d"], anchor: "b", cursor: "d" });
		expect(selectionClick(at("d"), "a", { shift: true }, order, true).ids).toEqual(["a", "b", "c", "d"]);
		expect(selectionClick(at("b"), "d", { mod: true }, order, true)).toEqual({ ids: ["b", "d"], anchor: "d", cursor: "d" });
		expect(selectionClick({ ids: ["b", "d"], anchor: "d", cursor: "d" }, "b", { mod: true }, order, true).ids).toEqual(["d"]);
		expect(selectionClick(at("b"), "d", { shift: true }, order)).toEqual(at("d"));
	});

	test("rangeBetween keeps the shown order", () => {
		expect(rangeBetween(order, "d", "b")).toEqual(["b", "c", "d"]);
		expect(rangeBetween(order, "zz", "b")).toEqual(["b"]);
	});
});

describe("tree keys", () => {
	const nodes: TreeNode[] = [
		{ id: "src", label: "src", children: [{ id: "lib", label: "lib", children: [{ id: "a.ts", label: "a.ts" }] }, { id: "main.ts", label: "main.ts" }] },
		{ id: "README.md", label: "README.md" },
	];

	test("visibleIds shows children of open folders only", () => {
		expect(visibleIds(nodes, [])).toEqual(["src", "README.md"]);
		expect(visibleIds(nodes, ["src"])).toEqual(["src", "lib", "main.ts", "README.md"]);
		expect(visibleIds(nodes, ["src", "lib"])).toEqual(["src", "lib", "a.ts", "main.ts", "README.md"]);
	});

	test("Right opens, then steps in; Left closes, then steps out", () => {
		expect(treeKey(nodes, [], "src", "ArrowRight")).toEqual({ toggle: "src" });
		expect(treeKey(nodes, ["src"], "src", "ArrowRight")).toEqual({ select: "lib" });
		expect(treeKey(nodes, ["src"], "main.ts", "ArrowRight")).toBeNull();
		expect(treeKey(nodes, ["src", "lib"], "lib", "ArrowLeft")).toEqual({ toggle: "lib" });
		expect(treeKey(nodes, ["src"], "main.ts", "ArrowLeft")).toEqual({ select: "src" });
		expect(treeKey(nodes, [], "README.md", "ArrowLeft")).toBeNull();
	});

	test("stepIndex clamps and starts from the ends", () => {
		expect(stepIndex("ArrowDown", -1, 3)).toBe(0);
		expect(stepIndex("ArrowUp", -1, 3)).toBe(2);
		expect(stepIndex("ArrowDown", 2, 3)).toBe(2);
		expect(stepIndex("End", 0, 3)).toBe(2);
		expect(stepIndex("Tab", 0, 3)).toBeNull();
	});
});

describe("components", () => {
	test("compile without warnings", () => {
		const files = readdirSync(import.meta.dir).filter((f) => f.endsWith(".svelte"));
		expect(files.length).toBe(7);
		for (const f of files) expect(warnings(join(import.meta.dir, f))).toEqual([]);
	});

	test("List is a focusable listbox; a plain list is not", async () => {
		const { default: List } = await import("./List.svelte");
		const out = html(List, { label: "Issues", multi: true, children: text("rows") });
		expect(out).toContain('role="listbox"');
		expect(out).toContain('aria-multiselectable="true"');
		expect(out).toContain('tabindex="0"');
		expect(out).toMatch(/class="p-list/);
		expect(html(List, { selectable: false, children: text("rows") })).toContain('role="list"');
	});

	test("Row draws its states on Pane's classes", async () => {
		const { default: Row } = await import("./Row.svelte");
		const out = html(Row, { id: "r1", title: "Fix login", sub: "YARD-12", meta: "2h", icon: "circle-dot", tint: "issue", selected: true, checked: false });
		expect(out).toContain('role="option"');
		expect(out).toContain('aria-selected="true"');
		expect(out).toContain('data-id="r1"');
		expect(out).toMatch(/class="p-row[^"]*tall[^"]*is-selected/);
		expect(out).toContain("p-row-sub");
		expect(out).toContain("o-issue");
		expect(out).toContain('aria-label="Select Fix login"');
		expect(html(Row, { title: "Off", disabled: true })).toContain('aria-disabled="true"');
	});

	test("GroupHead shows its count", async () => {
		const { default: GroupHead } = await import("./GroupHead.svelte");
		expect(html(GroupHead, { label: "Today", count: 4 })).toMatch(/p-group-head[\s\S]*Today[\s\S]*class="p-c3">4/);
	});

	test("Table marks sort, selection and the checkbox column", async () => {
		const { default: Table } = await import("./Table.svelte");
		const out = html(Table, {
			label: "Files",
			columns: [
				{ key: "name", label: "Name", sortable: true },
				{ key: "size", label: "Size", align: "end" },
			],
			rows: [
				{ id: "1", name: "a.ts", size: "1 KB" },
				{ id: "2", name: "b.ts", size: "2 KB" },
			],
			sort: { key: "name", dir: "desc" },
			checkable: true,
			selection: { ids: ["2"], anchor: "2", cursor: "2" },
			onselectionchange: () => {},
		});
		expect(out).toContain('role="grid"');
		expect(out).toContain('aria-sort="descending"');
		expect(out).toContain('aria-label="Select all"');
		expect(out).toMatch(/<tr class="is-selected[^"]*" aria-selected="true" data-id="2"/);
		expect(out).toContain('class="r"');
	});

	test("Tree renders open folders' children as treeitems", async () => {
		const { default: Tree } = await import("./Tree.svelte");
		const nodes: TreeNode[] = [{ id: "src", label: "src", children: [{ id: "a", label: "a.ts" }] }];
		const closed = html(Tree, { nodes, expanded: [], label: "Files" });
		expect(closed).toContain('role="tree"');
		expect(closed).toContain('aria-expanded="false"');
		expect(closed).not.toContain("a.ts");
		const open = html(Tree, { nodes, expanded: ["src"], selected: "a" });
		expect(open).toContain('aria-expanded="true"');
		expect(open).toMatch(/class="p-row is-selected"[^>]*aria-level="2"/);
		expect(open).toContain("--lvl: 1");
	});

	test("BulkBar is a toolbar while something is selected", async () => {
		const { default: BulkBar } = await import("./BulkBar.svelte");
		expect(html(BulkBar, { count: 0, actions: [] })).toBe("");
		const out = html(BulkBar, { count: 3, placement: "inline", actions: [{ id: "archive", label: "Archive", icon: "archive" }, { id: "delete", label: "Delete", icon: "trash-2", danger: true }], onclear: () => {} });
		expect(out).toContain('role="toolbar"');
		expect(out).toMatch(/class="p-bulkbar inline/);
		expect(out).toContain("3 selected");
		expect(out).toMatch(/class="p-tbtn danger"/);
		expect(out).toContain('aria-label="Clear selection"');
	});
});
