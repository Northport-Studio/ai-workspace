import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, sidebarView } from "./helpers.ts";

/**
 * The spec's table of where every existing feature went, walked as a person would: everything from the sidebar, its
 * menus and the tab strip, and each page reached must not be the not-found page.
 */
let e2e: E2E;
let page: Page | undefined;
const T = { timeout: 20_000 };

beforeAll(async () => {
	e2e = await startE2E();
}, 240_000);
afterAll(async () => {
	await e2e?.stop();
});

async function notLost(p: Page): Promise<void> {
	expect(await p.getByRole("heading", { name: /not found|404/i }).count()).toBe(0);
	expect(await p.locator("[data-error-page]").count()).toBe(0);
}

describe("every feature has a place in the new frame", () => {
	test(
		"the switcher, search, More, the account row, Projects' filter, Resources and each page under More",
		journey("walkthrough", () => [page], async () => {
			page = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 });
			const p = page;
			const sidebar = p.locator("[data-sidebar='left']").first();
			await sidebar.waitFor(T);

			// One sidebar and a tab strip: none of the old chrome.
			await p.locator("[data-tab-strip]").waitFor(T);
			for (const gone of ["[data-top-nav]", "[data-workspace-footer]", "[data-canvas-dock]", "[data-work-dock]", "[data-bottom-area]", "[data-rail]"]) expect({ gone, count: await p.locator(gone).count() }).toEqual({ gone, count: 0 });

			// Org and workspace switcher, new workspace, quick start, the runner, its connection.
			await sidebar.locator("[data-context-switcher]").click();
			const panel = p.locator("[data-nav-panel='context']");
			await panel.waitFor(T);
			await panel.locator("[data-nav-action='new']").waitFor(T);
			await panel.locator("[data-nav-action='quick-start']").waitFor(T);
			await p.locator("[data-switcher-runner]").waitFor(T);
			await p.locator("[data-switcher-health]").click();
			await p.getByRole("dialog", { name: "Workspace health" }).or(p.locator("[data-context-layer] [data-health-card]")).first().waitFor(T);
			await p.keyboard.press("Escape");
			await p.keyboard.press("Escape");

			// Search and the palette.
			await sidebar.locator("[data-sidebar-search] button, button[data-sidebar-search]").first().click();
			await p.locator("[data-palette-item]").first().waitFor(T);
			await p.keyboard.press("Escape");

			// Account row: bell, account panel with theme and sign out.
			await sidebar.locator("[data-sidebar-account] [data-notifications]").first().waitFor(T);
			await sidebar.locator("[data-sidebar-account] [data-account-menu]").click();
			const account = p.locator("[data-account-panel]");
			await account.waitFor(T);
			await account.locator("[data-account-theme]").first().waitFor(T);
			await account.getByRole("menuitem", { name: /sign out/i }).or(account.getByRole("button", { name: /sign out/i })).first().waitFor(T);
			await p.keyboard.press("Escape");

			// Projects' filter: All, Mine, All projects, Closed projects, Customize.
			await sidebarView(p, "projects");
			await sidebar.locator("[data-projects-filter] button").click();
			for (const item of ["[data-projects-filter-item='all']", "[data-projects-filter-item='mine']", "[data-sidebar-customize]"]) await p.locator(item).waitFor(T);
			await p.getByRole("menuitem", { name: "Closed projects" }).click();
			await p.waitForURL(/\/projects\?closed=1/, T);
			await notLost(p);

			// Resources: docs, uploads and workspace files, repositories, sheets; New doc and New sheet in its + menu.
			const resources = await sidebarView(p, "resources");
			for (const kind of ["docs", "uploads", "repos", "canvases"]) await resources.locator(`[data-nav-kind-section='${kind}']`).waitFor(T);
			await resources.locator("[data-place-list-add] button").first().click();
			await p.getByRole("menuitem", { name: "New doc" }).waitFor(T);
			await p.getByRole("menuitem", { name: "New sheet" }).waitFor(T);
			await p.keyboard.press("Escape");

			// Every page under More opens, on a tab of its own.
			for (const [id, url] of [
				["repositories", /\/repos$/],
				["monitors", /\/monitors/],
				["insights", /\/insights/],
				["apps", /\/apps/],
				["feedback", /\/feedback/],
				["history", /\/history/],
				["terminal", /\/terminal/],
			] as const) {
				await sidebar.locator("[data-sidebar-more]").click();
				await p.locator(`[data-more-item='${id}']`).click();
				await p.waitForURL(url, T);
				await notLost(p);
			}
			// People and Settings are dialogs.
			await sidebar.locator("[data-sidebar-more]").click();
			await p.locator("[data-more-item='people']").click();
			await p.getByRole("dialog").first().waitFor(T);
			await p.keyboard.press("Escape");
			await sidebar.locator("[data-sidebar-more]").click();
			await p.locator("[data-more-item='settings']").click();
			await p.locator("[data-dialog='workspace-settings']").waitFor(T);
			await p.keyboard.press("Escape");

			// The rest of the addresses a link can name.
			for (const path of ["", "/projects", "/canvases/main", "/conflicts", "/uploads", "/files", "/prototypes"]) {
				await p.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}${path}`, { waitUntil: "domcontentloaded" });
				await sidebar.waitFor(T);
				await notLost(p);
			}
		}),
		180_000,
	);
});
