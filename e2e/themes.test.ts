import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { contrastFailures } from "../apps/web/scripts/contrast.ts";
import { type E2E, startE2E } from "./harness.ts";
import { journey, keepShot } from "./helpers.ts";

/**
 * The "Just for fun" themes (apps/web/src/lib/themes): each one is only a look. With every theme the doc view
 * has the same landmarks as in Light and nothing logs an error; the Windows 98 Recycle Bin asks before it deletes a
 * doc and deletes it on confirm, and exists in no other theme. A theme's decoration stays in the strips its skin
 * reserves, never over the page, and every theme's text reads on its background as well as Light's does.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
const THEMES = ["win98", "aislop", "minimal", "saas", "web90s", "web2000s", "web2010s", "terminal", "aqua", "enterprise", "xmin"];
const LANDMARKS = ["[data-top-nav]", "[data-sidebar]", "[data-doc-bar]", "[data-doc-page]", "[data-doc-title]", "[data-composer]"];

/** Visible pieces of the decoration that lie over the page column (the content frame, or the panel under it). */
const decorOverPage = (page: Page) =>
	page.evaluate(() => {
		const decor = document.querySelector("[data-theme-decor]");
		if (!decor) return [];
		const around = [...decor.parentElement!.children].filter((el) => el !== decor).map((el) => el.getBoundingClientRect());
		const over = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
		return [...decor.querySelectorAll("*")]
			.filter((el) => el.children.length === 0 && getComputedStyle(el).visibility !== "hidden")
			.filter((el) => {
				const r = el.getBoundingClientRect();
				return r.width > 0 && r.height > 0 && around.some((p) => over(r, p));
			})
			.map((el) => `${el.className || el.tagName}: ${(el.textContent ?? "").trim().slice(0, 30)}`);
	});
const counts = (page: Page) => page.evaluate((selectors) => selectors.map((s) => document.querySelectorAll(s).length), LANDMARKS);
const setTheme = async (theme: string | null) => {
	await alex.evaluate((value) => (value ? localStorage.setItem("yard:theme", value) : localStorage.removeItem("yard:theme")), theme);
	await alex.reload();
	await alex.waitForSelector(DOC_READY, T);
};

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.waitForTimeout(2000);
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/docs")}`);
	await alex.getByText("Main", { exact: true }).first().click(T);
	await alex.waitForSelector(DOC_READY, T);
	// A second doc, for the Recycle Bin journey to throw away; back on Main after.
	await alex.locator("[data-sidebar='left']").getByRole("button", { name: "New doc" }).first().click(T);
	await alex.waitForSelector(DOC_READY, T);
	await alex.waitForTimeout(1500);
	await alex.locator("[data-sidebar='left'] [data-nav-doc][data-nav-kind='doc']").filter({ hasText: "Main" }).first().locator("a").first().click(T);
	await alex.waitForTimeout(1500);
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
			expect(await contrastFailures(alex)).toEqual([]);
			const errors: string[] = [];
			alex.on("pageerror", (err) => errors.push(err.message));
			for (const theme of THEMES) {
				await setTheme(theme);
				expect(await alex.evaluate(() => document.documentElement.dataset.skin)).toBe(theme);
				expect(await counts(alex)).toEqual(light);
				// No theme has a Recycle Bin but Windows 98.
				expect(await alex.locator("[data-decor-drop='recycle-bin']").count()).toBe(theme === "win98" ? 1 : 0);
				// The decoration (icons, counters, banners, a Dock) sits beside the page, never on it.
				expect({ theme, over: await decorOverPage(alex) }).toEqual({ theme, over: [] });
				// Fun, but readable: no text under WCAG AA contrast on its background.
				expect({ theme, contrast: await contrastFailures(alex) }).toEqual({ theme, contrast: [] });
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
			await alex.evaluate(() => localStorage.removeItem("yard:theme"));
		}),
	);

	test(
		"Appearance lists System, Light, Dark and the 11 themes; the choice is kept per browser and is on the page before it paints",
		journey("themes-menu", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}/account/appearance`);
			const themeGroup = alex.locator("[data-appearance='theme']");
			const fun = alex.locator("[data-appearance='fun']");
			await fun.waitFor(T);
			expect(await themeGroup.getByRole("radio").count()).toBe(3);
			expect(await fun.getByRole("radio").count()).toBe(THEMES.length);
			await keepShot(alex, "themes-menu");

			await fun.getByRole("radio", { name: /Windows 98/ }).check({ force: true });
			await alex.waitForFunction(() => document.documentElement.dataset.skin === "win98", undefined, T);
			expect(await alex.evaluate(() => localStorage.getItem("yard:theme"))).toBe("win98");
			// After a reload the skin is already on the document when it is parsed: no flash of Light.
			await alex.reload({ waitUntil: "domcontentloaded" });
			expect(await alex.evaluate(() => document.documentElement.dataset.skin)).toBe("win98");
			// It is this browser's: a second, empty browser has none.
			const other = await e2e.context("alex");
			const page = await other.newPage();
			await page.goto(`${e2e.baseUrl}/account/appearance`, { waitUntil: "domcontentloaded" });
			expect(await page.evaluate(() => document.documentElement.dataset.skin)).toBeUndefined();
			await page.close();

			// Back to Light: no skin on the page.
			await alex.getByRole("radio", { name: /^Light/ }).first().check({ force: true });
			await alex.waitForFunction(() => document.documentElement.dataset.skin === undefined, undefined, T);
			expect(await alex.evaluate(() => localStorage.getItem("yard:theme"))).not.toBe("win98");
		}),
	);

	test(
		"Extreme minimal and 1990s web keep links and drag sources reachable: pointer events on, nothing covers them",
		journey("themes-raw-links", () => [alex], async () => {
			// The Recycle Bin journey left the board's overview: back on a doc.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/docs")}`);
			await alex.getByText("Main", { exact: true }).first().click(T);
			await alex.waitForSelector(DOC_READY, T);
			for (const theme of ["xmin", "web90s"]) {
				await setTheme(theme);
				const probes = await alex.evaluate(() =>
					["[data-nav-doc] a", "[data-doc-bar] button", "[data-doc-page] [draggable='true']"].map((sel) => {
						const el = document.querySelector(sel) as HTMLElement | null;
						if (!el) return { sel, found: false, reachable: false, pointerEvents: "", draggable: null };
						const r = el.getBoundingClientRect();
						const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
						return { sel, found: true, reachable: !!hit && el.contains(hit), pointerEvents: getComputedStyle(el).pointerEvents, draggable: el.getAttribute("draggable") };
					}),
				);
				for (const p of probes) {
					expect(p.found).toBe(true);
					expect(p.reachable).toBe(true);
					expect(p.pointerEvents).not.toBe("none");
				}
				expect(probes[2]!.draggable).toBe("true");
			}
			await alex.evaluate(() => localStorage.removeItem("yard:theme"));
		}),
	);

	test(
		"the themes are also in the account menu's Just for fun submenu, the workspace footer, and the landing page, signed out",
		journey("themes-pickers", () => [alex], async () => {
			await setTheme(null);
			// The account menu: a submenu under Theme.
			await alex.locator("[data-account-menu]").click();
			const panel = alex.locator("[data-account-panel]");
			await panel.locator("[data-account-item='fun-themes']").click();
			const sub = panel.locator("[data-account-fun-themes]");
			await sub.waitFor(T);
			expect(await sub.getByRole("radio").count()).toBe(THEMES.length + 1);
			await keepShot(alex, "themes-account-submenu");
			await sub.locator("[data-fun-theme='terminal']").click();
			await alex.waitForFunction(() => document.documentElement.dataset.skin === "terminal", undefined, T);
			await sub.locator("[data-fun-theme='none']").click();
			await alex.waitForFunction(() => document.documentElement.dataset.skin === undefined, undefined, T);
			await alex.keyboard.press("Escape");

			// The workspace footer: a menu of the themes.
			await alex.locator("[data-footer-fun-theme] button").click();
			const menu = alex.locator("[data-fun-theme-menu]");
			await menu.waitFor(T);
			expect(await menu.getByRole("menuitemradio").count()).toBe(THEMES.length + 1);
			await keepShot(alex, "themes-footer-menu");
			await menu.locator("[data-fun-theme='aqua']").click();
			await alex.waitForFunction(() => document.documentElement.dataset.skin === "aqua", undefined, T);
			expect(await alex.locator("[data-footer-fun-theme] button").textContent()).toContain("Mac OS X Aqua");
			await alex.evaluate(() => localStorage.removeItem("yard:theme"));

			// The landing page, for someone who is not signed in.
			const guest = await (await e2e.context(undefined, { width: 1440, height: 900 })).newPage();
			await guest.goto(`${e2e.baseUrl}/`);
			await guest.locator("[data-fun-theme-switch]").click(T);
			const landing = guest.locator("[data-fun-theme-menu]");
			await landing.waitFor(T);
			await keepShot(guest, "themes-landing-menu");
			await landing.locator("[data-fun-theme='win98']").click();
			await guest.waitForFunction(() => document.documentElement.dataset.skin === "win98", undefined, T);
			expect(await guest.evaluate(() => localStorage.getItem("yard:theme"))).toBe("win98");
			await guest.context().close();
		}),
	);
});
