// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type * as Appearance from "./appearance.svelte.ts";

/* A browser that stored a theme since removed must land on light or dark, here and in app.html's pre-paint script. */
describe("a stored theme that no longer exists", () => {
	const storage = new Map<string, string>();
	let mod: typeof Appearance;

	beforeAll(async () => {
		mod = await import("./appearance.svelte.ts");
	});

	function open(stored: string): Appearance.Appearance {
		storage.set(mod.THEME_KEY, stored);
		const g = globalThis as Record<string, unknown>;
		g.localStorage = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) };
		g.window = { matchMedia: () => ({ matches: false, addEventListener: () => {} }), addEventListener: () => {} };
		return new mod.Appearance();
	}

	afterEach(() => {
		storage.clear();
		const g = globalThis as Record<string, unknown>;
		delete g.localStorage;
		delete g.window;
	});

	test("falls back to the light or dark it was based on, over the old value", () => {
		storage.set("yard:theme-variant", "dark");
		expect(open("win98").theme).toBe("light");
		expect(storage.get(mod.THEME_KEY)).toBe("light");
		expect(storage.has("yard:theme-variant")).toBe(false);
		expect(open("saas").resolved).toBe("light");
		expect(open("terminal").theme).toBe("dark");
		expect(storage.get(mod.THEME_KEY)).toBe("dark");
	});

	test("anything else is cleared and is System, including names on Object.prototype", () => {
		for (const junk of ["vaporwave", "constructor"]) {
			expect(open(junk).theme).toBe("system");
			expect(storage.has(mod.THEME_KEY)).toBe(false);
		}
	});

	test("a current choice is left as it is", () => {
		expect(open("dark").theme).toBe("dark");
		expect(storage.get(mod.THEME_KEY)).toBe("dark");
	});

	test("app.html's pre-paint table is the same", () => {
		const html = readFileSync(fileURLToPath(new URL("../../app.html", import.meta.url)), "utf8");
		const table = html.match(/var RETIRED_THEMES = (\{[^}]*\});/)?.[1] ?? "{}";
		expect(new Function(`return ${table}`)()).toEqual(mod.RETIRED_THEMES);
		expect(html).not.toContain("data-skin");
	});
});
