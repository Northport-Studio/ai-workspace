// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { desktopCommandOf } from "./desktop.ts";

const event = (detail: unknown) => new CustomEvent("yard-command", { detail });

describe("a desktop menu item in the web app", () => {
	test("a menu item the web has runs its command", () => {
		expect(desktopCommandOf(event({ id: "palette.search" }))).toBe("palette.search");
		expect(desktopCommandOf(event({ id: "go.items" }))).toBe("go.items");
	});
	test("Settings… is the desktop app's own page", () => {
		expect(desktopCommandOf(event({ id: "yard.settings" }))).toBeNull();
	});
	test("the desktop's own items and unknown ids run nothing", () => {
		expect(desktopCommandOf(event({ id: "yard.quit" }))).toBeNull();
		expect(desktopCommandOf(event({ id: "run.last" }))).toBeNull();
		expect(desktopCommandOf(event({ id: "signout" }))).toBeNull();
		expect(desktopCommandOf(event({ id: 4 }))).toBeNull();
		expect(desktopCommandOf(event(null))).toBeNull();
	});
});
