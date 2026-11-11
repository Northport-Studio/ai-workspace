import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { contrastFailures } from "../apps/web/scripts/contrast.ts";
import { type E2E, startE2E } from "./harness.ts";
import { journey, keepShot, openDoc } from "./helpers.ts";

/**
 * Light and dark are the only themes. The choice is kept per browser and is on the page before it paints, and a
 * browser that had a since removed skin stored shows the light or dark it was based on, with no trace of the skin.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
const root = (page: Page) => page.evaluate(() => ({ skin: document.documentElement.dataset.skin, theme: document.documentElement.dataset.theme }));

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.waitForTimeout(2000);
}, 180_000);
afterAll(() => e2e?.stop());

describe("themes", () => {
	test(
		"Appearance offers System, Light and Dark only; the choice is on the page before it paints",
		journey("themes-menu", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}/account/appearance`);
			const themeGroup = alex.locator("[data-appearance='theme']");
			await themeGroup.waitFor(T);
			expect(await themeGroup.getByRole("radio").count()).toBe(3);
			expect(await alex.locator("[data-appearance='fun']").count()).toBe(0);
			await keepShot(alex, "themes-menu");

			await themeGroup.getByRole("radio", { name: /^Dark/ }).check({ force: true });
			await alex.waitForFunction(() => document.documentElement.dataset.theme === "dark", undefined, T);
			expect(await alex.evaluate(() => localStorage.getItem("yard:theme"))).toBe("dark");
			await alex.reload({ waitUntil: "domcontentloaded" });
			expect(await root(alex)).toEqual({ skin: undefined, theme: "dark" });

			await alex.locator("[data-appearance='theme']").getByRole("radio", { name: /^System/ }).check({ force: true });
			await alex.waitForFunction(() => document.documentElement.dataset.theme === undefined, undefined, T);
			expect(await alex.evaluate(() => localStorage.getItem("yard:theme"))).toBeNull();
		}),
	);

	test(
		"a stored skin falls back to its light or dark before the page paints, and is rewritten",
		journey("themes-fallback", () => [alex], async () => {
			for (const [skin, theme] of [["win98", "light"], ["web90s", "light"], ["saas", "light"], ["terminal", "dark"]] as const) {
				await alex.evaluate((value) => {
					localStorage.setItem("yard:theme", value);
					localStorage.setItem("yard:theme-variant", "dark");
				}, skin);
				await alex.reload({ waitUntil: "domcontentloaded" });
				expect(await root(alex)).toEqual({ skin: undefined, theme });
				await alex.waitForFunction((value) => localStorage.getItem("yard:theme") === value, theme, T);
				expect(await alex.evaluate(() => localStorage.getItem("yard:theme-variant"))).toBeNull();
				expect(await root(alex)).toEqual({ skin: undefined, theme });
			}
			await alex.evaluate(() => localStorage.removeItem("yard:theme"));
		}),
	);

	test(
		"Light reads: no text in a doc under WCAG AA contrast",
		journey("themes-contrast", () => [alex], async () => {
			await alex.evaluate(() => localStorage.setItem("yard:theme", "light"));
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`);
			await openDoc(alex, "Main");
			expect(await contrastFailures(alex)).toEqual([]);
			await alex.evaluate(() => localStorage.removeItem("yard:theme"));
		}),
	);

	test(
		"the landing page's footer has no theme menu beyond System, Light and Dark",
		journey("themes-landing", () => [alex], async () => {
			const guest = await (await e2e.context(undefined, { width: 1440, height: 900 })).newPage();
			await guest.goto(`${e2e.baseUrl}/`);
			const footer = guest.locator("[data-theme-switch]");
			await footer.waitFor(T);
			expect(await footer.getByRole("button").count()).toBe(3);
			expect(await footer.locator("button[aria-pressed='true']").count()).toBe(1);
			expect(await guest.locator("[data-fun-theme-switch]").count()).toBe(0);
			await guest.context().close();
		}),
	);
});
