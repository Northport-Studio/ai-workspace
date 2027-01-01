import { describe, expect, test } from "bun:test";
import { columnCards, focusMove, liftMove, moveCard, overWip, type KanbanColumn } from "./kanban.ts";

const columns: KanbanColumn[] = [
	{ id: "todo", title: "Todo" },
	{ id: "doing", title: "Doing", wip: 1 },
	{ id: "done", title: "Done", collapsed: true },
	{ id: "later", title: "Later" },
];
const cards = [
	{ id: "a", column: "todo" },
	{ id: "b", column: "todo" },
	{ id: "c", column: "doing" },
	{ id: "d", column: "done" },
];
const order = (list: { id: string; column: string }[]) => columnCards(columns, list).map((col) => col.map((c) => c.id).join(""));

describe("moveCard", () => {
	test("reorders inside a column", () => {
		expect(order(moveCard(cards, "a", "todo", 1))).toEqual(["ba", "c", "d", ""]);
		expect(order(moveCard(cards, "b", "todo", 0))).toEqual(["ba", "c", "d", ""]);
	});
	test("moves to another column at an index, and to an empty one", () => {
		expect(order(moveCard(cards, "a", "doing", 0))).toEqual(["b", "ac", "d", ""]);
		expect(order(moveCard(cards, "a", "doing", 9))).toEqual(["b", "ca", "d", ""]);
		expect(order(moveCard(cards, "c", "later", 0))).toEqual(["ab", "", "d", "c"]);
	});
	test("an unknown card changes nothing", () => {
		expect(moveCard(cards, "zz", "todo", 0)).toEqual(cards);
	});
});

describe("overWip", () => {
	test("full past the limit", () => {
		expect(overWip(columns[1]!, 1)).toBe(false);
		expect(overWip(columns[1]!, 2)).toBe(true);
		expect(overWip(columns[0]!, 99)).toBe(false);
	});
});

describe("focusMove", () => {
	const sizes = [2, 1, 1, 0];
	test("Up and Down inside the column, Home and End", () => {
		expect(focusMove("ArrowDown", { column: 0, index: 0 }, columns, sizes)).toEqual({ column: 0, index: 1 });
		expect(focusMove("ArrowDown", { column: 0, index: 1 }, columns, sizes)).toBeNull();
		expect(focusMove("End", { column: 0, index: 0 }, columns, sizes)).toEqual({ column: 0, index: 1 });
	});
	test("Left and Right skip collapsed and empty columns", () => {
		expect(focusMove("ArrowRight", { column: 0, index: 1 }, columns, sizes)).toEqual({ column: 1, index: 0 });
		expect(focusMove("ArrowRight", { column: 1, index: 0 }, columns, sizes)).toBeNull();
		expect(focusMove("ArrowLeft", { column: 1, index: 0 }, columns, sizes)).toEqual({ column: 0, index: 0 });
	});
});

describe("liftMove (Space, arrows, Space)", () => {
	// "a" lifted from todo: todo holds 1 other card.
	const sizes = [1, 1, 1, 0];
	test("Up and Down move one place, down to the end slot", () => {
		expect(liftMove("ArrowDown", { column: 0, index: 0 }, columns, sizes)).toEqual({ column: 0, index: 1 });
		expect(liftMove("ArrowDown", { column: 0, index: 1 }, columns, sizes)).toBeNull();
		expect(liftMove("ArrowUp", { column: 0, index: 0 }, columns, sizes)).toBeNull();
	});
	test("Right goes to the next open column, into an empty one, past a collapsed one", () => {
		expect(liftMove("ArrowRight", { column: 0, index: 1 }, columns, sizes)).toEqual({ column: 1, index: 1 });
		expect(liftMove("ArrowRight", { column: 1, index: 1 }, columns, sizes)).toEqual({ column: 3, index: 0 });
		expect(liftMove("ArrowRight", { column: 3, index: 0 }, columns, sizes)).toBeNull();
	});
	test("a full keyboard move ends where moveCard puts it", () => {
		let at = { column: 0, index: 0 };
		for (const key of ["ArrowRight", "ArrowDown"]) at = liftMove(key, at, columns, sizes) ?? at;
		expect(at).toEqual({ column: 1, index: 1 });
		expect(order(moveCard(cards, "a", columns[at.column]!.id, at.index))).toEqual(["b", "ca", "d", ""]);
	});
});
