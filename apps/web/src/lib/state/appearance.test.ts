// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type * as Appearance from "./appearance.svelte.ts";

/* A browser that stored a theme since removed must land on light or dark, here and in static/theme.js before the first paint. */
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
});

/* Someone who used Yard before keeps the 14px text they had (Comfortable); someone new starts on Pane's 13px (Compact). */
describe("reading and writing the stored appearance", () => {
	let mod: typeof Appearance;

	beforeAll(async () => {
		mod = await import("./appearance.svelte.ts");
	});

	const from = (entries: Record<string, string>) => (key: string) => entries[key] ?? null;

	test("a browser that has seen Yard before is Comfortable; a new one is Compact", () => {
		expect(mod.readStored(from({})).scale).toBe("compact");
		expect(mod.readStored(from({ [mod.OLD_TEXT_SIZE_KEY]: "large" })).scale).toBe("comfortable");
		expect(mod.readStored(from({ [mod.THEME_KEY]: "dark" })).scale).toBe("comfortable");
		expect(mod.readStored(from({ [mod.SEEN_KEY]: "{}" })).scale).toBe("comfortable");
		expect(mod.readStored(from({ [mod.SCALE_KEY]: "compact", [mod.THEME_KEY]: "dark" })).scale).toBe("compact");
	});

	test("the old font names map to Pane's", () => {
		expect(mod.readStored(from({ [mod.FONT_KEY]: "dyslexic" })).font).toBe("opendyslexic");
		expect(mod.readStored(from({ [mod.FONT_KEY]: "default" })).font).toBe("geist");
		expect(mod.readStored(from({ [mod.FONT_KEY]: "atkinson" })).font).toBe("atkinson");
		expect(mod.readStored(from({ [mod.FONT_KEY]: "comic" })).font).toBe("geist");
	});

	test("writing what was read, then reading again, gives the same choice", () => {
		const store: Record<string, string> = { [mod.OLD_TEXT_SIZE_KEY]: "default", [mod.FONT_KEY]: "dyslexic", [mod.THEME_KEY]: "win98" };
		const first = mod.readStored(from(store));
		const { set, remove } = mod.storedEntries(first);
		for (const key of remove) delete store[key];
		for (const [key, value] of set) store[key] = value;
		expect(store[mod.OLD_TEXT_SIZE_KEY]).toBeUndefined();
		expect(store).toEqual({ [mod.SCALE_KEY]: "comfortable", [mod.THEME_KEY]: "light", [mod.FONT_KEY]: "opendyslexic" });
		expect(mod.readStored(from(store))).toEqual(first);
	});

	test("a new person's Compact is written, so they stay Compact once they pick a theme", () => {
		const { set, remove } = mod.storedEntries(mod.readStored(from({})));
		expect(set).toEqual([[mod.SCALE_KEY, "compact"]]);
		expect(remove).toContain(mod.THEME_KEY);
	});
});

/* The pre-paint script is a file the CSP allows ("script-src 'self'"), and it knows the same retired themes. */
describe("static/theme.js", () => {
	const read = (path: string): string => require("node:fs").readFileSync(new URL(path, import.meta.url), "utf8");
	const source = read("../../../static/theme.js");

	test("maps every retired theme as appearance.svelte.ts does", async () => {
		const { RETIRED_THEMES } = await import("./appearance.svelte.ts");
		const table = /var RETIRED_THEMES = (\{[^}]*\})/.exec(source)?.[1];
		expect(table).toBeDefined();
		expect(new Function(`return ${table}`)()).toEqual({ ...RETIRED_THEMES });
	});

	test("app.html loads it and has no inline script of its own", () => {
		const html = read("../../app.html");
		expect(html).toContain('<script src="/theme.js"></script>');
		expect(html).not.toMatch(/<script>/);
	});
});
