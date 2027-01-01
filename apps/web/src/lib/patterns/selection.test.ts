// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { bulkActions, Selection, type BulkSpec } from "./selection.svelte.ts";

const order = ["a", "b", "c", "d", "e"];

describe("Selection", () => {
	test("toggle adds and takes out one row", () => {
		const s = new Selection();
		s.toggle("b");
		s.toggle("d");
		expect(s.inOrder(order)).toEqual(["b", "d"]);
		s.toggle("b");
		expect(s.inOrder(order)).toEqual(["d"]);
	});

	test("Shift-click selects the range from the last row clicked, either way", () => {
		const s = new Selection();
		s.pick("b", order);
		s.pick("d", order, { shiftKey: true });
		expect(s.inOrder(order)).toEqual(["b", "c", "d"]);
		s.clear();
		s.pick("e", order);
		s.pick("c", order, { shiftKey: true });
		expect(s.inOrder(order)).toEqual(["c", "d", "e"]);
	});

	test("a range with no anchor is one row", () => {
		const s = new Selection();
		s.pick("c", order, { shiftKey: true });
		expect(s.inOrder(order)).toEqual(["c"]);
	});

	test("⌘A selects all, Esc clears, other keys pass", () => {
		const s = new Selection();
		expect(s.keydown({ key: "a", metaKey: true, ctrlKey: false }, order)).toBe(true);
		expect(s.count).toBe(5);
		expect(s.keydown({ key: "x", metaKey: false, ctrlKey: false }, order)).toBe(false);
		expect(s.keydown({ key: "Escape", metaKey: false, ctrlKey: false }, order)).toBe(true);
		expect(s.any).toBe(false);
		expect(s.keydown({ key: "Escape", metaKey: false, ctrlKey: false }, order)).toBe(false);
	});

	test("prune keeps only the rows still listed", () => {
		const s = new Selection();
		s.set(["a", "c", "e"]);
		s.anchor = "e";
		s.prune(["a", "b", "c"]);
		expect(s.inOrder(order)).toEqual(["a", "c"]);
		expect(s.anchor).toBeNull();
	});
});

describe("bulk actions", () => {
	type Row = { id: string; open: boolean };
	const rows: Record<string, Row> = { a: { id: "a", open: true }, b: { id: "b", open: false }, c: { id: "c", open: true } };
	const specs: BulkSpec<Row>[] = [
		{ id: "close", label: "Close", applies: (r) => r.open },
		{ id: "reopen", label: "Reopen", applies: (r) => !r.open },
		{ id: "delete", label: "Delete", danger: true },
	];

	test("only what applies to one at least, with its count when not all", () => {
		expect(bulkActions(specs, [rows.a!, rows.c!]).map((a) => a.id)).toEqual(["close", "delete"]);
		const mixed = bulkActions(specs, [rows.a!, rows.b!]);
		expect(mixed.map((a) => [a.id, a.count, a.label])).toEqual([
			["close", 1, "Close (1)"],
			["reopen", 1, "Reopen (1)"],
			["delete", undefined, "Delete"],
		]);
		expect(bulkActions(specs, [])).toEqual([]);
	});

	test("bar and menu wire the selection", () => {
		const s = new Selection();
		s.set(["a", "b"]);
		const bar = s.bar(specs, (k) => rows[k]);
		expect(bar.count).toBe(2);
		expect(bar.actions).toHaveLength(3);
		const menu = s.menu("b", specs, (k) => rows[k]);
		menu.ondeselect();
		expect(s.inOrder(order)).toEqual(["a"]);
		bar.onclear();
		expect(s.count).toBe(0);
	});
});
