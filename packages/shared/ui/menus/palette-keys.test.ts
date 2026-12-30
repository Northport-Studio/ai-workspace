import { describe, expect, test } from "bun:test";
import { focusesMenuBar, matchRuns, menuBarKey, paletteKey } from "./palette-keys.ts";

const k = (key: string, mods: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean } = {}) => ({ key, shiftKey: false, metaKey: false, ctrlKey: false, ...mods });
const s = { active: 0, count: 3, query: "", scopes: 2, scope: -1 };

describe("paletteKey", () => {
	test("Up and Down move and wrap", () => {
		expect(paletteKey(k("ArrowDown"), s)).toEqual({ kind: "move", index: 1 });
		expect(paletteKey(k("ArrowDown"), { ...s, active: 2 })).toEqual({ kind: "move", index: 0 });
		expect(paletteKey(k("ArrowUp"), s)).toEqual({ kind: "move", index: 2 });
		expect(paletteKey(k("ArrowDown"), { ...s, count: 0 })).toBeNull();
	});

	test("Enter runs, Mod+Enter runs in a new tab", () => {
		expect(paletteKey(k("Enter"), s)).toEqual({ kind: "run", index: 0, newTab: false });
		expect(paletteKey(k("Enter", { metaKey: true }), s)).toEqual({ kind: "run", index: 0, newTab: true });
		expect(paletteKey(k("Enter"), { ...s, active: -1 })).toBeNull();
	});

	test("Tab and Backspace switch scope only on an empty query", () => {
		expect(paletteKey(k("Tab"), s)).toEqual({ kind: "scope", index: 0 });
		expect(paletteKey(k("Tab", { shiftKey: true }), { ...s, scope: 0 })).toEqual({ kind: "scope", index: 1 });
		expect(paletteKey(k("Tab"), { ...s, query: "x" })).toBeNull();
		expect(paletteKey(k("Backspace"), { ...s, scope: 1 })).toEqual({ kind: "scope", index: -1 });
		expect(paletteKey(k("Backspace"), { ...s, scope: 1, query: "a" })).toBeNull();
	});

	test("Esc closes", () => {
		expect(paletteKey(k("Escape"), s)).toEqual({ kind: "close" });
	});
});

describe("matchRuns", () => {
	test("cuts the name into matched and plain runs", () => {
		expect(matchRuns("Sidebar.svelte", [[0, 4]])).toEqual([
			{ text: "Side", hit: true },
			{ text: "bar.svelte", hit: false },
		]);
		expect(matchRuns("abc", [])).toEqual([{ text: "abc", hit: false }]);
		expect(matchRuns("abcd", [[1, 2], [2, 3]])).toEqual([
			{ text: "a", hit: false },
			{ text: "bc", hit: true },
			{ text: "d", hit: false },
		]);
	});
});

describe("menuBarKey", () => {
	const bar = { menu: 0, menus: 3, open: false, item: -1, items: 4 };
	test("Left and Right move between menus and keep the open state", () => {
		expect(menuBarKey("ArrowRight", bar)).toEqual({ kind: "focus", menu: 1, open: false });
		expect(menuBarKey("ArrowLeft", { ...bar, open: true })).toEqual({ kind: "focus", menu: 2, open: true });
	});
	test("Down opens, then moves through the items; Enter runs; Esc closes", () => {
		expect(menuBarKey("ArrowDown", bar)).toEqual({ kind: "focus", menu: 0, open: true });
		const open = { ...bar, open: true };
		expect(menuBarKey("ArrowDown", open)).toEqual({ kind: "item", index: 0 });
		expect(menuBarKey("ArrowUp", { ...open, item: 0 })).toEqual({ kind: "item", index: 3 });
		expect(menuBarKey("Enter", { ...open, item: 2 })).toEqual({ kind: "run", index: 2 });
		expect(menuBarKey("Escape", open)).toEqual({ kind: "close" });
		expect(menuBarKey("Escape", bar)).toBeNull();
	});
	test("F10 and Alt focus the bar", () => {
		expect(focusesMenuBar(k("F10"))).toBe(true);
		expect(focusesMenuBar(k("F10", { shiftKey: true }))).toBe(false);
		expect(focusesMenuBar(k("Alt"))).toBe(true);
	});
});
