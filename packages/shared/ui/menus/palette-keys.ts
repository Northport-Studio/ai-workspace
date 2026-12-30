/**
 * The keyboard of the palette, the file finder and the menu bar (F23), as pure functions: the components call these
 * from `onkeydown`, the tests call them directly. Finding and ranking results is the host's (F40); these only move.
 */

/** What a key in the palette's input asks for. */
export type PaletteAction =
	| { kind: "move"; index: number }
	| { kind: "run"; index: number; newTab: boolean }
	| { kind: "scope"; index: number }
	| { kind: "close" }
	| null;

export interface PaletteKeyState {
	/** The highlighted row, or -1. */
	active: number;
	count: number;
	query: string;
	/** The scope chips (`>` commands, `#` items) and the one in use, -1 for none. */
	scopes: number;
	scope: number;
}

type Key = Pick<KeyboardEvent, "key" | "shiftKey" | "metaKey" | "ctrlKey">;

/**
 * Up/Down move (wrapping), Enter runs the highlighted row (Mod+Enter in a new tab), Tab on an empty query moves to
 * the next scope (Shift+Tab the previous), Backspace on an empty query drops the scope, Esc closes.
 */
export function paletteKey(e: Key, s: PaletteKeyState): PaletteAction {
	const mod = e.metaKey || e.ctrlKey;
	switch (e.key) {
		case "ArrowDown":
			return s.count ? { kind: "move", index: s.active + 1 >= s.count ? 0 : s.active + 1 } : null;
		case "ArrowUp":
			return s.count ? { kind: "move", index: s.active <= 0 ? s.count - 1 : s.active - 1 } : null;
		case "Enter":
			return s.active >= 0 && s.active < s.count ? { kind: "run", index: s.active, newTab: mod } : null;
		case "Tab":
			if (s.query || !s.scopes) return null;
			return { kind: "scope", index: e.shiftKey ? (s.scope <= 0 ? s.scopes - 1 : s.scope - 1) : (s.scope + 1) % s.scopes };
		case "Backspace":
			return !s.query && s.scope >= 0 ? { kind: "scope", index: -1 } : null;
		case "Escape":
			return { kind: "close" };
		default:
			return null;
	}
}

/** The name cut into plain and matched runs, for bold matched letters (`.p-hit`). Ranges are [start, end) and may overlap. */
export function matchRuns(text: string, matches: readonly (readonly [number, number])[] = []): { text: string; hit: boolean }[] {
	const hit = new Array<boolean>(text.length).fill(false);
	for (const [a, b] of matches) for (let i = Math.max(0, a); i < Math.min(text.length, b); i++) hit[i] = true;
	const runs: { text: string; hit: boolean }[] = [];
	for (let i = 0; i < text.length; i++) {
		const last = runs[runs.length - 1];
		if (last && last.hit === hit[i]) last.text += text[i];
		else runs.push({ text: text[i]!, hit: hit[i]! });
	}
	return runs;
}

/** What a key on the menu bar asks for. */
export type MenuBarAction = { kind: "focus"; menu: number; open: boolean } | { kind: "item"; index: number } | { kind: "run"; index: number } | { kind: "close" } | null;

export interface MenuBarKeyState {
	/** The menu with focus (its button or its open list). */
	menu: number;
	menus: number;
	open: boolean;
	/** The focused item of the open menu, or -1. */
	item: number;
	items: number;
}

/**
 * Left/Right move between menus and keep the open state; Down (or Enter/Space on the bar) opens; inside an open
 * menu Up/Down move (wrapping), Enter runs; Esc closes back to the bar.
 */
export function menuBarKey(key: string, s: MenuBarKeyState): MenuBarAction {
	const wrap = (i: number, n: number) => ((i % n) + n) % n;
	switch (key) {
		case "ArrowRight":
			return s.menus ? { kind: "focus", menu: wrap(s.menu + 1, s.menus), open: s.open } : null;
		case "ArrowLeft":
			return s.menus ? { kind: "focus", menu: wrap(s.menu - 1, s.menus), open: s.open } : null;
		case "ArrowDown":
			if (!s.open) return { kind: "focus", menu: s.menu, open: true };
			return s.items ? { kind: "item", index: wrap(s.item + 1, s.items) } : null;
		case "ArrowUp":
			return s.open && s.items ? { kind: "item", index: s.item <= 0 ? s.items - 1 : s.item - 1 } : null;
		case "Enter":
		case " ":
			if (!s.open) return { kind: "focus", menu: s.menu, open: true };
			return s.item >= 0 ? { kind: "run", index: s.item } : null;
		case "Home":
			return s.open && s.items ? { kind: "item", index: 0 } : null;
		case "End":
			return s.open && s.items ? { kind: "item", index: s.items - 1 } : null;
		case "Escape":
			return s.open ? { kind: "close" } : null;
		default:
			return null;
	}
}

/** Alt alone or F10 focuses the menu bar from anywhere. */
export function focusesMenuBar(e: Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey">): boolean {
	return (e.key === "F10" && !e.shiftKey && !e.ctrlKey && !e.metaKey) || e.key === "Alt";
}
