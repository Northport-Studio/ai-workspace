// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { ProjectSelection as ProjectSelectionType } from "./project-selection.svelte.ts";

let ProjectSelection: typeof ProjectSelectionType;
beforeAll(async () => {
	({ ProjectSelection } = await import("./project-selection.svelte.ts"));
});

const order = ["a", "b", "c", "d", "e"];

describe("ProjectSelection", () => {
	test("Shift-click from the open project selects it and the rows between", () => {
		const selection = new ProjectSelection();
		selection.range(order, "d", "b");
		expect(selection.ids).toEqual(["b", "c", "d"]);
	});

	test("Shift-click upwards from the open project", () => {
		const selection = new ProjectSelection();
		selection.range(order, "a", "c");
		expect(selection.ids).toEqual(["a", "b", "c"]);
	});

	test("the first ⌘-click selects the open project too", () => {
		const selection = new ProjectSelection();
		selection.toggle("d", order, "b");
		expect(selection.ordered(order)).toEqual(["b", "d"]);
		selection.toggle("e", order, "b");
		expect(selection.ordered(order)).toEqual(["b", "d", "e"]);
	});

	test("⌘-clicking the open project itself selects only it", () => {
		const selection = new ProjectSelection();
		selection.toggle("b", order, "b");
		expect(selection.ids).toEqual(["b"]);
	});

	test("an open project that is not listed is left out", () => {
		const selection = new ProjectSelection();
		selection.toggle("d", order, "z");
		expect(selection.ids).toEqual(["d"]);
		selection.clear();
		selection.range(order, "d", "z");
		expect(selection.ids).toEqual(["d"]);
	});

	test("Shift-click after a ⌘-click ranges from the row toggled", () => {
		const selection = new ProjectSelection();
		selection.toggle("d");
		selection.range(order, "e", "a");
		expect(selection.ids).toEqual(["d", "e"]);
	});

	test("once the selection is emptied, Shift-click starts from the open project again", () => {
		const selection = new ProjectSelection();
		selection.toggle("d");
		selection.toggle("d");
		selection.range(order, "c", "a");
		expect(selection.ids).toEqual(["a", "b", "c"]);
	});

	test("the merge queue takes the projects in the order they were picked, not the order they are listed", () => {
		const selection = new ProjectSelection();
		selection.toggle("d");
		selection.toggle("b");
		const rows = order.map((id) => ({ id }));
		expect(selection.ordered(order)).toEqual(["b", "d"]);
		expect(selection.inPickOrder(rows.filter((row) => selection.has(row.id))).map((row) => row.id)).toEqual(["d", "b"]);
	});
});
