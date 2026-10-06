// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { formatKeys, isTyping, KEYS, matches } from "./hotkey-match.ts";

const press = (key: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "shiftKey" | "altKey", boolean>> = {}) =>
	({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods }) as KeyboardEvent;

describe("matches", () => {
	test("Mod is ⌘ on a Mac", () => {
		expect(matches(KEYS.palette, press("k", { metaKey: true }), true)).toBe(true);
		expect(matches(KEYS.palette, press("K", { metaKey: true }), true)).toBe(true);
		expect(matches(KEYS.palette, press("k", { ctrlKey: true }), true)).toBe(false);
	});

	test("Mod is Ctrl elsewhere", () => {
		expect(matches(KEYS.palette, press("k", { ctrlKey: true }), false)).toBe(true);
		expect(matches(KEYS.palette, press("k", { metaKey: true }), false)).toBe(false);
		expect(matches(KEYS.palette, press("k"), false)).toBe(false);
	});

	test("the other modifiers must match exactly", () => {
		expect(matches(KEYS.palette, press("k", { ctrlKey: true, shiftKey: true }), false)).toBe(false);
		expect(matches(KEYS.palette, press("k", { ctrlKey: true, altKey: true }), false)).toBe(false);
		expect(matches(KEYS.palette, press("k", { ctrlKey: true, metaKey: true }), false)).toBe(false);
		expect(matches("Mod+Shift+Z", press("Z", { ctrlKey: true, shiftKey: true }), false)).toBe(true);
		expect(matches("Mod+Shift+Z", press("z", { ctrlKey: true }), false)).toBe(false);
	});

	test("a sign is whatever key types it, and Space is named", () => {
		expect(matches("?", press("?", { shiftKey: true }), false)).toBe(true);
		expect(matches("Space", press(" "), false)).toBe(true);
		expect(matches("Escape", press("Escape"), false)).toBe(true);
	});

	test("another key does not match", () => {
		expect(matches(KEYS.palette, press("j", { ctrlKey: true }), false)).toBe(false);
	});
});

describe("formatKeys", () => {
	test("as a Mac writes them", () => {
		expect(formatKeys(KEYS.palette, true)).toBe("⌘K");
		expect(formatKeys("Mod+Shift+Z", true)).toBe("⇧⌘Z");
	});

	test("as other machines write them", () => {
		expect(formatKeys(KEYS.palette, false)).toBe("Ctrl K");
		expect(formatKeys("Mod+Shift+Z", false)).toBe("Ctrl Shift Z");
	});
});

describe("isTyping", () => {
	test("nothing that is not an element is typing", () => {
		expect(isTyping(null)).toBe(false);
		expect(isTyping({} as EventTarget)).toBe(false);
	});
});
