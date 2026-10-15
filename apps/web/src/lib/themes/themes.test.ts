// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
import type * as Appearance from "#lib/state/appearance.svelte.ts";
import { aiSlopVoice, onProse } from "./voice.ts";
import { isThemeId, THEMES, themeById } from "./registry.ts";

/*
 * A theme is one registry entry and one stylesheet: the registry must stay consistent with the skins folder, the
 * pre-paint table in app.html, and the stored choice must fall back safely when a theme has been removed.
 */

describe("the registry", () => {
	test("ids are unique, lower case and never collide with the built-in choices", () => {
		const ids = THEMES.map((t) => t.id);
		expect(new Set(ids).size).toBe(ids.length);
		for (const id of ids) expect(id).toMatch(/^[a-z0-9]+$/);
		for (const reserved of ["system", "light", "dark"]) expect(ids).not.toContain(reserved);
	});

	test("every theme has a stylesheet in skins/ and every stylesheet a theme", () => {
		const files = readdirSync(join(here, "skins")).filter((f) => f.endsWith(".css"));
		expect(files.map((f) => f.replace(/\.css$/, "")).sort()).toEqual(THEMES.map((t) => t.id).sort());
	});

	test("a theme with both has a ground for its dark", () => {
		for (const theme of THEMES) if (theme.scheme === "both") expect(theme.ground.dark).toBeTruthy();
	});

	test("lookup and validation", () => {
		expect(themeById("win98")?.label).toBe("Windows 98");
		expect(themeById("vaporwave")).toBeUndefined();
		expect(isThemeId("saas")).toBe(true);
		expect(isThemeId("dark")).toBe(false);
		expect(isThemeId(null)).toBe(false);
	});

	test("app.html's pre-paint table matches the registry, so there is no flash", () => {
		const html = readFileSync(join(here, "../../app.html"), "utf8");
		const table = html.match(/var PREPAINT = \{([\s\S]*?)\};/)?.[1] ?? "";
		const rows = [...table.matchAll(/(\w+):\s*\["(light|dark|both)",\s*"(#[0-9a-f]{6})"(?:,\s*"(#[0-9a-f]{6})")?\]/g)];
		expect(rows.map((r) => r[1]).sort()).toEqual(THEMES.map((t) => t.id).sort());
		for (const [, id, scheme, light, dark] of rows) {
			const theme = themeById(id)!;
			expect(scheme).toBe(theme.scheme);
			expect(light).toBe(theme.ground.light);
			expect(dark).toBe(theme.ground.dark);
		}
	});
});

describe("appearance", () => {
	const storage = new Map<string, string>();
	let listeners: ((event: { matches: boolean }) => void)[] = [];
	let systemDark = false;
	const root = { dataset: {} as Record<string, string>, removeAttribute(name: string) { delete this.dataset[name.replace(/^data-/, "").replace(/-(\w)/g, (_: string, c: string) => c.toUpperCase())]; } };
	let mod: typeof Appearance;

	beforeAll(async () => {
		mod = await import("#lib/state/appearance.svelte.ts");
	});

	function install() {
		const g = globalThis as Record<string, unknown>;
		g.localStorage = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) };
		g.window = { matchMedia: () => ({ matches: systemDark, addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => listeners.push(fn) }), addEventListener: () => {} };
		g.document = { documentElement: root, querySelector: () => ({ content: "" }) };
	}

	afterEach(() => {
		storage.clear();
		listeners = [];
		systemDark = false;
		root.dataset = {};
		const g = globalThis as Record<string, unknown>;
		delete g.localStorage;
		delete g.window;
		delete g.document;
	});

	test("an unknown stored theme (one removed since) is System", () => {
		storage.set(mod.THEME_KEY, "vaporwave");
		install();
		const appearance = new mod.Appearance();
		expect(appearance.theme).toBe("system");
		expect(appearance.skin).toBeUndefined();
	});

	test("a theme sits on a light or dark of its own, and Light and Dark are untouched", () => {
		install();
		const appearance = new mod.Appearance();
		appearance.setTheme("win98");
		expect(root.dataset.skin).toBe("win98");
		expect(root.dataset.theme).toBe("light");
		appearance.setTheme("terminal");
		expect(root.dataset.theme).toBe("dark");
		expect(appearance.resolved).toBe("dark");
		appearance.setTheme("dark");
		expect(root.dataset.skin).toBeUndefined();
		expect(root.dataset.theme).toBe("dark");
		appearance.setTheme("system");
		expect(root.dataset.theme).toBeUndefined();
	});

	test("a theme with both follows System, Light and Dark", () => {
		systemDark = true;
		install();
		const appearance = new mod.Appearance();
		appearance.setTheme("saas");
		expect(appearance.resolved).toBe("dark");
		appearance.setVariant("light");
		expect(appearance.resolved).toBe("light");
		expect(root.dataset.theme).toBe("light");
		appearance.setVariant("dark");
		expect(root.dataset.theme).toBe("dark");
		// a theme with one scheme ignores the variant
		appearance.setTheme("minimal");
		expect(appearance.resolved).toBe("light");
	});

	test("the choice is stored under the same key as Light and Dark", () => {
		install();
		const appearance = new mod.Appearance();
		appearance.setTheme("aqua");
		expect(storage.get("yard:theme")).toBe("aqua");
		appearance.setTheme("system");
		expect(storage.has("yard:theme")).toBe(false);
	});
});

describe("voices", () => {
	test("onProse leaves code, links, paths and hashes alone", () => {
		const text = "Run `bun test` in apps/web/src/lib. See [the docs](https://x.dev/a) and commit 3f2a1c9.\n```ts\nconst a = 1.\n```";
		expect(onProse(text, (p) => p.toUpperCase())).toBe("RUN `bun test` IN apps/web/src/lib. SEE [the docs](https://x.dev/a) AND COMMIT 3f2a1c9.\n```ts\nconst a = 1.\n```");
	});

	test("AI Slop adds emojis to prose and none to code, paths, links or fenced output", () => {
		const text = "Done. I've added the bar in apps/web/src/lib/Bar.svelte and it works. Run `bun test`.\n\n```\nfoo.bar passes.\n```\n\n[spec](https://github.com/o/r/blob/main/spec.md)";
		const out = aiSlopVoice(text);
		expect(out).toMatch(/[✨🚀🎉]/u);
		expect(out).toContain("apps/web/src/lib/Bar.svelte");
		expect(out).toContain("`bun test`");
		expect(out).toContain("```\nfoo.bar passes.\n```");
		expect(out).toContain("[spec](https://github.com/o/r/blob/main/spec.md)");
	});

	test("a text without prose comes back byte for byte", () => {
		const code = "```ts\nlet x = 1.\n```";
		expect(aiSlopVoice(code)).toBe(code);
	});
});
