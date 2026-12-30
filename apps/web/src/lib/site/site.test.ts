// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { filterChanges, parseChangelog } from "./changelog.ts";
import { menuMove } from "./menu-keys.ts";

describe("mega menu keys", () => {
	const columns = [7, 5, 4];
	test("up and down wrap, Home and End jump", () => {
		expect(menuMove("ArrowDown", -1, columns)).toBe(0);
		expect(menuMove("ArrowDown", 15, columns)).toBe(0);
		expect(menuMove("ArrowUp", 0, columns)).toBe(15);
		expect(menuMove("Home", 9, columns)).toBe(0);
		expect(menuMove("End", 2, columns)).toBe(15);
	});
	test("left and right go to the first row of the next or previous column", () => {
		expect(menuMove("ArrowRight", 3, columns)).toBe(7);
		expect(menuMove("ArrowRight", 13, columns)).toBe(0);
		expect(menuMove("ArrowLeft", 8, columns)).toBe(0);
		expect(menuMove("ArrowLeft", 0, columns)).toBe(12);
		expect(menuMove("ArrowRight", 2, [6])).toBeNull();
	});
	test("other keys are not the menu's", () => {
		expect(menuMove("a", 0, columns)).toBeNull();
		expect(menuMove("ArrowDown", 0, [])).toBeNull();
	});
});

describe("changelog", () => {
	const md = ["# Changelog", "## Decisions", "### Kept", "- Not a release.", "## Built", "### Mods", "- A mod is its **folder**. More words.", "- Fixed `yard mod` (when run twice): it no longer fails.", "### Hosting", "- [Caddy](x.md) in front: one file."].join("\n");
	test("bullets under Built become entries, labelled by section; decisions are left out", () => {
		expect(parseChangelog(md)).toEqual([
			{ title: "A mod is its folder", area: "Mods", kind: "new" },
			{ title: "Fixed yard mod (when run twice)", area: "Mods", kind: "fixed" },
			{ title: "Caddy in front", area: "Hosting", kind: "new" },
		]);
	});
	test("the filter keeps one kind", () => {
		const entries = parseChangelog(md);
		expect(filterChanges(entries, "fixed")).toHaveLength(1);
		expect(filterChanges(entries, "all")).toHaveLength(3);
	});
});
