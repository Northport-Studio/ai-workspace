// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { placeInOrder, sortByOrder } from "./row-order.ts";

const id = (row: { id: string }) => row.id;
const rows = (...ids: string[]) => ids.map((value) => ({ id: value }));

describe("sortByOrder", () => {
	test("placed rows first, in the person's order; the others after, as given", () => {
		expect(sortByOrder(rows("a", "b", "c", "d"), id, ["c", "a"]).map(id)).toEqual(["c", "a", "b", "d"]);
	});
	test("no order keeps the default", () => {
		expect(sortByOrder(rows("a", "b"), id, []).map(id)).toEqual(["a", "b"]);
	});
});

describe("placeInOrder", () => {
	test("before and after a row", () => {
		expect(placeInOrder(["a", "b", "c"], [], "c", "a", false)).toEqual(["c", "a", "b"]);
		expect(placeInOrder(["a", "b", "c"], [], "a", "c", true)).toEqual(["b", "c", "a"]);
	});
	test("a drop that changes nothing is null", () => {
		expect(placeInOrder(["a", "b"], [], "a", "b", false)).toBeNull();
		expect(placeInOrder(["a", "b"], [], "a", "a", true)).toBeNull();
		expect(placeInOrder(["a", "b"], [], "x", "a", true)).toBeNull();
	});
	test("ids stored before but not shown now keep their places after", () => {
		expect(placeInOrder(["a", "b"], ["z", "b", "a"], "b", "a", false)).toEqual(["b", "a", "z"]);
	});
});
