// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { formatKeys, matches } from "./hotkey-match.ts";

/** A key press as the browser reports it; only what the matcher reads. */
const press = (key: string, mods: { shift?: boolean; ctrl?: boolean; meta?: boolean; alt?: boolean; code?: string } = {}) =>
	({ key, code: mods.code ?? "", shiftKey: !!mods.shift, ctrlKey: !!mods.ctrl, metaKey: !!mods.meta, altKey: !!mods.alt }) as KeyboardEvent;

describe("matching a key press", () => {
	test("a plain letter, in either case, without modifiers", () => {
		expect(matches("N", press("n"))).toBe(true);
		expect(matches("N", press("N", { shift: true }))).toBe(false);
		expect(matches("N", press("n", { ctrl: true }))).toBe(false);
		expect(matches("N", press("n", { alt: true }))).toBe(false);
	});

	test("Shift+letter needs Shift, and the browser reports the capital", () => {
		expect(matches("Shift+A", press("A", { shift: true }))).toBe(true);
		expect(matches("Shift+A", press("a"))).toBe(false);
		expect(matches("Shift+R", press("R", { shift: true }))).toBe(true);
		expect(matches("Shift+O", press("O", { shift: true, ctrl: true }))).toBe(false);
	});

	test("Mod is Ctrl or ⌘", () => {
		expect(matches("Mod+Z", press("z", { ctrl: true }))).toBe(true);
		expect(matches("Mod+Z", press("z", { meta: true }))).toBe(true);
		expect(matches("Mod+Z", press("z", { meta: true, shift: true }))).toBe(false);
		expect(matches("Mod+Shift+Z", press("Z", { meta: true, shift: true }))).toBe(true);
		expect(matches("Mod+Z", press("z"))).toBe(false);
	});

	test("a sign is whatever key types it, Shift or not", () => {
		expect(matches("?", press("?", { shift: true }))).toBe(true);
		expect(matches("?", press("?"))).toBe(true);
		expect(matches("?", press("/", { shift: true }))).toBe(false);
		expect(matches("1", press("1"))).toBe(true);
		expect(matches("1", press("1", { ctrl: true }))).toBe(false);
	});

	test("a digit by its physical key, whatever Shift makes it type", () => {
		expect(matches("Shift+Digit1", press("!", { shift: true, code: "Digit1" }))).toBe(true);
		expect(matches("Shift+Digit1", press("+", { shift: true, code: "Digit1" }))).toBe(true);
		expect(matches("Shift+Digit1", press("1", { code: "Digit1" }))).toBe(false);
		expect(matches("Shift+Digit2", press("!", { shift: true, code: "Digit1" }))).toBe(false);
		expect(formatKeys("Shift+Digit2", false)).toBe("Shift 2");
	});

	test("named keys", () => {
		expect(matches("Space", press(" "))).toBe(true);
		expect(matches("Escape", press("Escape"))).toBe(true);
		expect(matches("ArrowLeft", press("ArrowLeft"))).toBe(true);
		expect(matches("ArrowLeft", press("ArrowLeft", { shift: true }))).toBe(false);
		expect(matches("Shift+ArrowLeft", press("ArrowLeft", { shift: true }))).toBe(true);
		expect(matches("Delete", press("Backspace"))).toBe(false);
	});
});

describe("writing keys for people", () => {
	test("on a Mac: symbols in the Mac order, no spaces", () => {
		expect(formatKeys("Mod+Shift+Z", true)).toBe("⇧⌘Z");
		expect(formatKeys("Shift+A", true)).toBe("⇧A");
		expect(formatKeys("Escape", true)).toBe("Esc");
	});

	test("elsewhere: names with spaces", () => {
		expect(formatKeys("Mod+Shift+Z", false)).toBe("Ctrl Shift Z");
		expect(formatKeys("N", false)).toBe("N");
		expect(formatKeys("?", false)).toBe("?");
	});
});
