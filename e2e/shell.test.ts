import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, keepShot, makeItem, panelTab, seededProject, viaPalette, WIDE } from "./helpers.ts";

/**
 * The shell's journey (plan F53): signed in, the org opens on every project's Home; the org menu offers the other
 * orgs; the scope picker moves to the seeded project and keeps the app; the sidebar's nav carries Items' count; a
 * saved view shows under Saved views and opens; the palette (⌘K) goes somewhere; Ask opens in the right panel; the
 * status bar names where runs go; on a phone the tab bar and More sheet hold the apps; and dark is drawn from tokens.
 */
let e2e: E2E;
let desk: Page | undefined;
let phone: Page | undefined;
let project: { id: string; key: string; name: string };

const T = { timeout: 20_000 };

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	await makeItem(e2e, project.id, "Shell journey item");
	await e2e.api("alex", `/v1/orgs/${e2e.seeded.org.id}/views`, { json: { name: "Shell journey view", app: "items", starred: true, pinnedToSidebar: true } });
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("shell", () => {
	test(
		"login, org, scope, nav, saved view, palette, Ask and run location",
		journey("shell-desk", () => [desk], async () => {
			// Login: the seeded session lands on the org's Home at every project's scope.
			desk = await e2e.open("alex", `/${e2e.seeded.org.slug}/all`, WIDE);
			await desk.locator("[data-shell='desktop'], [data-shell]").first().waitFor(T);
			await desk.locator("[data-mount='main']").first().waitFor(T);

			// Org switch: the org menu offers the other orgs.
			await desk.locator(".p-side-head .p-ws").click();
			const orgMenu = desk.getByRole("menu", { name: "Organization" });
			await orgMenu.waitFor(T);
			await orgMenu.getByRole("menuitem", { name: "Switch organization" }).waitFor(T);
			await desk.keyboard.press("Escape");

			// Scope switch: Items at All projects (from the rail, in the page: a full load here tore down the first
			// document while its requests were in flight, and Playwright's client could then get an event for a request
			// it had already let go, "Object with guid request@… was not bound"), then the project; the app stays Items.
			const rail = desk.getByRole("navigation", { name: "Apps" });
			await rail.waitFor(T);
			await rail.locator("a[data-tip='Items']").first().click();
			await desk.waitForURL(new RegExp(`/${e2e.seeded.org.slug}/all/items`), T);
			await desk.locator("[data-mount='main']").first().waitFor(T);
			await desk.getByRole("button", { name: /^Scope: / }).click();
			await desk.getByRole("dialog", { name: "Scope" }).getByRole("option", { name: new RegExp(project.name) }).first().click();
			await desk.waitForURL(new RegExp(`/${e2e.seeded.org.slug}/${project.key}/items`), T);

			// Nav count: the rail's Items carries the open items.
			await expect(rail.locator("[data-tip='Items'] .p-count, [aria-label^='Items'] .p-count").first().textContent(T)).resolves.toMatch(/\d+/);

			// Saved view: listed under Saved views, and opens.
			const saved = desk.locator(".p-sidebar a", { hasText: "Shell journey view" }).first();
			await saved.waitFor(T);
			await saved.click();
			await desk.waitForURL(/view=|\/items/, T);

			// Palette: ⌘K runs a place.
			await viaPalette(desk, "Go to Docs");
			await desk.waitForURL(/\/docs/, T);

			// Ask: the right panel opens on its Ask tab.
			const panel = await panelTab(desk, "Ask");
			await panel.waitFor(T);

			// Tabs: all that went through one tab. Double-clicked it is kept, and the next page gets a tab of its own.
			const strip = desk.locator(".p-doctab");
			expect(await strip.count()).toBe(1);
			await strip.first().dblclick();
			await desk.locator(".p-doctab[data-pinned]").waitFor(T);
			await rail.locator("a[data-tip='Items']").first().click();
			await strip.nth(1).waitFor(T);
			await rail.locator("a[data-tip='Files']").first().click();
			await desk.waitForURL(/\/files/, T);
			expect(await strip.count()).toBe(2);

			// Send feedback, in the status bar.
			await desk.locator("[data-status='feedback']").first().click();
			await desk.getByRole("dialog", { name: "Send feedback" }).waitFor(T);
			await desk.keyboard.press("Escape");

			// Run location: the status bar names where new runs go, and its menu offers Manage machines.
			const loc = desk.locator("[data-shell='run-location']").first();
			await loc.waitFor(T);
			await expect(loc.getAttribute("aria-label")).resolves.toMatch(/^Runs on /);
			await loc.click();
			await desk.getByRole("menu", { name: "Run location" }).getByRole("menuitem", { name: /^Manage machines/ }).waitFor(T);
			await desk.keyboard.press("Escape");
			await keepShot(desk, "shell-desk");
		}),
		120_000,
	);

	test(
		"phone tabs, More and dark",
		journey("shell-phone", () => [phone], async () => {
			phone = await e2e.open("alex", `/${e2e.seeded.org.slug}/${project.key}`, { width: 390, height: 844 }, { touch: true });
			await phone.locator("[data-shell='phone']").waitFor(T);
			const tabs = phone.locator("[data-shell='phone'] .p-tabbar");
			await tabs.waitFor(T);
			for (const name of ["Home", "Inbox", "Items", "Chat"]) await tabs.getByRole("link", { name: new RegExp(`^${name}`) }).waitFor(T);
			await tabs.getByRole("link", { name: /^Items/ }).click();
			await phone.waitForURL(new RegExp(`/${project.key}/items`), T);

			await tabs.getByRole("button", { name: "More" }).click();
			await phone.locator("[data-phone-more]").waitFor(T);
			await phone.locator("[data-phone-more] a", { hasText: "Docs" }).first().waitFor(T);
			const wide = await phone.evaluate(() => document.documentElement.scrollWidth);
			expect(wide).toBeLessThanOrEqual(390);

			// Dark: the chosen theme is kept per browser and applied before paint; the page is drawn from tokens.
			await phone.evaluate(() => localStorage.setItem("yard:theme", "dark"));
			await phone.reload({ waitUntil: "domcontentloaded" });
			await phone.locator("[data-shell='phone']").waitFor(T);
			const theme = await phone.evaluate(() => document.documentElement.dataset.theme ?? (document.documentElement.classList.contains("p-dark") ? "dark" : ""));
			expect(theme).toBe("dark");
			const bg = await phone.evaluate(() => getComputedStyle(document.body).backgroundColor);
			expect(bg).not.toBe("rgb(255, 255, 255)");
			await keepShot(phone, "shell-phone-dark");
		}),
		120_000,
	);
});
