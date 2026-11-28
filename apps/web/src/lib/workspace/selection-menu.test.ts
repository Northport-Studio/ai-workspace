// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { actsOnSelection } from "./selection-menu.ts";

describe("actsOnSelection", () => {
	const two = { ids: ["a", "b"], actionable: true };
	test("a row in a selection of two or more gets the selection's menu", () => {
		expect(actsOnSelection("a", two)).toBe(true);
		expect(actsOnSelection("b", { ids: ["a", "b", "c"], actionable: true })).toBe(true);
	});
	test("a row outside the selection keeps its own menu", () => {
		expect(actsOnSelection("c", two)).toBe(false);
	});
	test("a selection of one, or none, keeps the row's own menu", () => {
		expect(actsOnSelection("a", { ids: ["a"], actionable: true })).toBe(false);
		expect(actsOnSelection("a", { ids: [], actionable: true })).toBe(false);
	});
	test("without an action to offer (a viewer) the row keeps its own menu", () => {
		expect(actsOnSelection("a", { ids: ["a", "b"], actionable: false })).toBe(false);
	});
});
