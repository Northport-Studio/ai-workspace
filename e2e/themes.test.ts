import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, keepShot, openDoc } from "./helpers.ts";

/**
 * The "Just for fun" themes (apps/web/src/lib/themes): each one is only a look. With every theme the doc view
 * has the same landmarks as in Light and nothing logs an error; the Windows 98 Recycle Bin asks before it deletes a
 * doc and deletes it on confirm, and exists in no other theme.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
const THEMES = ["win98", "aislop", "minimal", "saas", "web90s", "web2000s", "web2010s", "terminal", "aqua", "enterprise", "xmin"];
const LANDMARKS = ["[data-top-nav]", "[data-sidebar]", "[data-doc-bar]", "[data-doc-page]", "[data-doc-title]", "[data-composer]"];

const counts = (page: Page) => page.evaluate((selectors) => selectors.map((s) => document.querySelectorAll(s).length), LANDMARKS);
const setTheme = async (theme: string | null) => {
	await alex.evaluate((value) => (value ? localStorage.setItem("yard:theme", value) : localStorage.removeItem("yard:theme")), theme);
	await alex.reload();
	await alex.waitForSelector(DOC_READY, T);
};

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	await openDoc(alex, "Main");
}, 180_000);
afterAll(() => e2e?.stop());

describe("themes", () => {
	test(
		"every theme keeps the landmarks of Light and logs no error; Light itself carries no skin",
		journey("themes-landmarks", () => [alex], async () => {
			await setTheme(null);
			expect(await alex.evaluate(() => document.documentElement.dataset.skin)).toBeUndefined();
			const light = await counts(alex);
			expect(light.every((n) => n > 0)).toBe(true);
			const errors: string[] = [];
			alex.on("pageerror", (err) => errors.push(err.message));
			for (const theme of THEMES) {
				await setTheme(theme);
				expect(await alex.evaluate(() => document.documentElement.dataset.skin)).toBe(theme);
				expect(await counts(alex)).toEqual(light);
				// No theme has a Recycle Bin but Windows 98.
				expect(await alex.locator("[data-decor-drop='recycle-bin']").count()).toBe(theme === "win98" ? 1 : 0);
			}
			expect(errors).toEqual([]);
			await keepShot(alex, "themes-last");
			await setTheme(null);
		}),
	);

	test(
		"Windows 98: a doc dropped on the Recycle Bin asks first, and is deleted on confirm; My Computer goes home",
		journey("themes-recycle-bin", () => [alex], async () => {
			await setTheme("win98");
			const bin = alex.locator("[data-decor-drop='recycle-bin']");
			await bin.waitFor(T);
			const rows = alex.locator("[data-nav-doc][data-nav-kind='doc']:not([data-current])");
			const before = await rows.count();
			expect(before).toBeGreaterThan(0);
			const id = (await rows.first().getAttribute("data-nav-doc"))!;

			await alex.locator(`[data-nav-doc="${id}"]`).dragTo(bin);
			const dialog = alex.getByRole("dialog");
			await dialog.waitFor(T);
			// Cancelling deletes nothing.
			await dialog.getByRole("button", { name: /cancel/i }).click();
			expect(await alex.locator(`[data-nav-doc="${id}"]`).count()).toBe(1);

			await alex.locator(`[data-nav-doc="${id}"]`).dragTo(bin);
			await alex.getByRole("dialog").getByRole("button", { name: "Delete doc" }).click();
			await alex.locator(`[data-nav-doc="${id}"]`).waitFor({ state: "detached", ...T });

			await alex.locator("[data-decor-action='my-computer']").click();
			await alex.waitForURL((url) => /\/w\/[^/]+\/?$/.test(url.pathname), T);
			await setTheme(null);
		}),
	);
});
