// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { formatKeys, isTyping, KEYS, matches, sequenceOf } from "./hotkey-match.ts";

/** A key press as the browser reports it; only what the matcher reads. */
const press = (key: string, mods: { shift?: boolean; ctrl?: boolean; meta?: boolean; alt?: boolean; code?: string } = {}) =>
	({ key, code: mods.code ?? "", shiftKey: !!mods.shift, ctrlKey: !!mods.ctrl, metaKey: !!mods.meta, altKey: !!mods.alt }) as KeyboardEvent;

describe("matching a key press", () => {
	test("a plain letter, in either case, without modifiers", () => {
		expect(matches("N", press("n"), false)).toBe(true);
		expect(matches("N", press("N", { shift: true }), false)).toBe(false);
		expect(matches("N", press("n", { ctrl: true }), false)).toBe(false);
		expect(matches("N", press("n", { alt: true }), false)).toBe(false);
	});

	test("Shift+letter needs Shift, and the browser reports the capital", () => {
		expect(matches("Shift+A", press("A", { shift: true }), false)).toBe(true);
		expect(matches("Shift+A", press("a"), false)).toBe(false);
		expect(matches("Shift+R", press("R", { shift: true }), false)).toBe(true);
		expect(matches("Shift+O", press("O", { shift: true, ctrl: true }), false)).toBe(false);
	});

	test("Mod is ⌘ on a Mac", () => {
		expect(matches(KEYS.palette, press("k", { meta: true }), true)).toBe(true);
		expect(matches(KEYS.palette, press("K", { meta: true }), true)).toBe(true);
		expect(matches(KEYS.palette, press("k", { ctrl: true }), true)).toBe(false);
		expect(matches("Mod+Shift+Z", press("Z", { meta: true, shift: true }), true)).toBe(true);
	});

	test("Mod is Ctrl elsewhere", () => {
		expect(matches(KEYS.palette, press("k", { ctrl: true }), false)).toBe(true);
		expect(matches(KEYS.palette, press("k", { meta: true }), false)).toBe(false);
		expect(matches(KEYS.palette, press("k"), false)).toBe(false);
		expect(matches(KEYS.palette, press("j", { ctrl: true }), false)).toBe(false);
	});

	test("the other modifiers must match exactly", () => {
		expect(matches(KEYS.palette, press("k", { ctrl: true, shift: true }), false)).toBe(false);
		expect(matches(KEYS.palette, press("k", { ctrl: true, alt: true }), false)).toBe(false);
		expect(matches(KEYS.palette, press("k", { ctrl: true, meta: true }), false)).toBe(false);
		expect(matches("Mod+Shift+Z", press("Z", { ctrl: true, shift: true }), false)).toBe(true);
		expect(matches("Mod+Shift+Z", press("z", { ctrl: true }), false)).toBe(false);
		expect(matches("Mod+Z", press("z", { ctrl: true, shift: true }), false)).toBe(false);
	});

	test("a sign is whatever key types it, Shift or not", () => {
		expect(matches("?", press("?", { shift: true }), false)).toBe(true);
		expect(matches("?", press("?"), false)).toBe(true);
		expect(matches("?", press("/", { shift: true }), false)).toBe(false);
		expect(matches("1", press("1"), false)).toBe(true);
		expect(matches("1", press("1", { ctrl: true }), false)).toBe(false);
	});

	test("a digit by its physical key, whatever Shift makes it type", () => {
		expect(matches("Shift+Digit1", press("!", { shift: true, code: "Digit1" }), false)).toBe(true);
		expect(matches("Shift+Digit1", press("+", { shift: true, code: "Digit1" }), false)).toBe(true);
		expect(matches("Shift+Digit1", press("1", { code: "Digit1" }), false)).toBe(false);
		expect(matches("Shift+Digit2", press("!", { shift: true, code: "Digit1" }), false)).toBe(false);
		expect(formatKeys("Shift+Digit2", false)).toBe("Shift 2");
	});

	test("Inspect's ⌥I by its physical key: on a Mac ⌥I types a sign", () => {
		expect(matches(KEYS.inspect, press("ˆ", { alt: true, code: "KeyI" }), true)).toBe(true);
		expect(matches(KEYS.inspect, press("i", { alt: true, code: "KeyI" }), false)).toBe(true);
		expect(matches(KEYS.inspect, press("i", { code: "KeyI" }), false)).toBe(false);
		expect(matches(KEYS.inspect, press("i", { alt: true, ctrl: true, code: "KeyI" }), false)).toBe(false);
		expect(formatKeys(KEYS.inspect, true)).toBe("⌥I");
		expect(formatKeys(KEYS.inspect, false)).toBe("Alt I");
	});

	test("named keys", () => {
		expect(matches("Space", press(" "), false)).toBe(true);
		expect(matches("Escape", press("Escape"), false)).toBe(true);
		expect(matches("ArrowLeft", press("ArrowLeft"), false)).toBe(true);
		expect(matches("ArrowLeft", press("ArrowLeft", { shift: true }), false)).toBe(false);
		expect(matches("Shift+ArrowLeft", press("ArrowLeft", { shift: true }), false)).toBe(true);
		expect(matches("Delete", press("Backspace"), false)).toBe(false);
	});
});

describe("writing keys for people", () => {
	test("on a Mac: symbols in the Mac order, no spaces", () => {
		expect(formatKeys(KEYS.palette, true)).toBe("⌘K");
		expect(formatKeys("Mod+Shift+Z", true)).toBe("⇧⌘Z");
		expect(formatKeys("Shift+A", true)).toBe("⇧A");
		expect(formatKeys("Escape", true)).toBe("Esc");
	});

	test("elsewhere: names with spaces", () => {
		expect(formatKeys(KEYS.palette, false)).toBe("Ctrl K");
		expect(formatKeys("Mod+Shift+Z", false)).toBe("Ctrl Shift Z");
		expect(formatKeys("N", false)).toBe("N");
		expect(formatKeys("?", false)).toBe("?");
	});
});

describe("isTyping", () => {
	test("nothing that is not an element is typing", () => {
		expect(isTyping(null)).toBe(false);
		expect(isTyping({} as EventTarget)).toBe(false);
	});
});

describe("a sequence of two keys", () => {
	test("is split into its keys and written with \"then\"", () => {
		expect(sequenceOf(KEYS.settingsMenu)).toEqual(["G", "S"]);
		expect(sequenceOf("Mod+Shift+Z")).toBeNull();
		expect(formatKeys("G S", false)).toBe("G then S");
	});

	test("does not match as one key press", () => {
		expect(matches("G S", press("g"), false)).toBe(false);
	});
});
