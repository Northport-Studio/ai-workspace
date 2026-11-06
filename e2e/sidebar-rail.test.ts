import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, resourcesFolder, setRole, sidebarView } from "./helpers.ts";

/**
 * The one sidebar: the switcher and search, New project, the Workspace, Projects and Resources panes (Resources' chip
 * holds), More with every page that moved there, the account row and its bell. ⌘B hides it and the choice holds; its
 * right edge resizes it; a viewer has no New project; a project pinned from its row carries the pin and is on the
 * overview's Pinned.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const WIDE = { width: 1440, height: 900 };

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
	await alex.locator("[data-view='home']").waitFor(T);
}, 120_000);
afterAll(() => e2e?.stop());

const ws = () => e2e.seeded.workspace!.id;
const sidebar = (page: Page) => page.locator("[data-sidebar='left']").first();
const more = (id: string) => alex.locator(`[data-more-item='${id}']`);
const width = async (page: Page) => Math.round((await sidebar(page).locator("aside").boundingBox())!.width);

describe("the sidebar", () => {
	test(
		"it holds the switcher, search, New project, the three panes, More and the account; no top bar or footer",
		journey("sidebar-parts", () => [alex], async () => {
			for (const part of ["[data-context-switcher]", "[data-sidebar-search]", "[data-new-project]", "[data-sidebar-pane='workspace']", "[data-sidebar-pane='projects']", "[data-sidebar-pane='resources']", "[data-sidebar-more]", "[data-sidebar-account]", "[data-notifications]"]) await sidebar(alex).locator(part).first().waitFor(T);
			expect((await sidebar(alex).locator("[data-sidebar-more]").innerText()).trim()).toBe("More in workspace");
			for (const gone of ["[data-sidebar-switch]", "[data-sidebar-view]", "[data-top-nav]", "[data-rail-place]", "[data-canvas-dock]", "[data-work-dock]"]) expect(await alex.locator(gone).count()).toBe(0);
			expect(await width(alex)).toBe(272);
			// Search opens the palette.
			await sidebar(alex).locator("[data-sidebar-search] button").click();
			await alex.getByRole("dialog", { name: "Command palette" }).waitFor(T);
			await alex.keyboard.press("Escape");
		}),
	);

	test(
		"Projects, Recent and Resources are all shown; Resources' folders unfold side by side, and their folds hold across a reload",
		journey("sidebar-switch", () => [alex], async () => {
			await sidebarView(alex, "projects");
			const resources = await sidebarView(alex, "resources");
			await sidebar(alex).locator("[data-place-list='work']").waitFor(T);
			await sidebar(alex).locator("[data-sidebar-pane='recent'] [data-nav-kind-section='recent']").waitFor(T);
			expect(await resources.locator("[data-nav-folder='recent']").count()).toBe(0);
			for (const kind of ["docs", "repos", "canvases"] as const) await resourcesFolder(alex, kind);
			for (const kind of ["docs", "repos", "canvases"]) await resources.locator(`[data-nav-folder-rows='${kind}']`).waitFor(T);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await sidebar(alex).locator("[data-place-list='library'] [data-nav-folder-rows='canvases']").waitFor(T);
			await sidebar(alex).locator("[data-place-list='work']").waitFor(T);
			// Folded again for the journeys after this one.
			for (const kind of ["docs", "repos", "canvases"]) await resources.locator(`[data-nav-section-fold='${kind}']`).click();
			await until("the folders are folded", () => resources.locator("[data-nav-folder-rows]").count(), (n) => n === 0);
		}),
	);

	test(
		"every row of More opens its page, and the page has a tab",
		journey("sidebar-more", () => [alex], async () => {
			const pages: [string, string][] = [
				["repositories", "/repos"],
				["monitors", "/monitors"],
				["insights", "/insights"],
				["apps", "/apps"],
				["feedback", "/feedback"],
			];
			for (const [id, path] of pages) {
				await sidebar(alex).locator("[data-sidebar-more]").click();
				await more(id).click();
				await until(`${id} opens`, () => new URL(alex.url()).pathname, (now) => now.endsWith(path));
				expect(await alex.locator("[data-workspace-state='missing']").count()).toBe(0);
				await alex.locator(`[data-tab-strip] [data-tab='page:${path === "/repos" ? "repos" : path.slice(1)}'][data-tab-active]`).waitFor(T);
			}
			await sidebar(alex).locator("[data-sidebar-more]").click();
			await more("people").click();
			await alex.getByRole("dialog").filter({ hasText: /invite/i }).first().waitFor(T);
			await alex.keyboard.press("Escape");
			await sidebar(alex).locator("[data-sidebar-more]").click();
			await more("settings").click();
			await until("settings opens", () => new URL(alex.url()).searchParams.get("settings"), (now) => !!now);
			await alex.keyboard.press("Escape");
			await alex.locator("[aria-modal='true']").first().waitFor({ state: "detached", ...T });
		}),
	);

	test(
		"⌘B hides it and the choice holds; ☰ brings it back; its right edge resizes it",
		journey("sidebar-hide", () => [alex], async () => {
			await alex.keyboard.press("ControlOrMeta+b");
			await sidebar(alex).waitFor({ state: "detached", ...T });
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.locator("[data-sidebar-open]").waitFor(T);
			expect(await alex.locator("[data-sidebar='left']").count()).toBe(0);
			await alex.locator("[data-sidebar-open]").click();
			await sidebar(alex).waitFor(T);
			const start = await width(alex);
			const handle = (await alex.locator("[data-sidebar-resize]").boundingBox())!;
			await alex.mouse.move(handle.x + 2, handle.y + 200);
			await alex.mouse.down();
			await alex.mouse.move(handle.x + 82, handle.y + 200, { steps: 6 });
			await alex.mouse.up();
			expect(await width(alex)).toBe(start + 80);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await sidebar(alex).waitFor(T);
			expect(await width(alex)).toBe(start + 80);
			await alex.locator("[data-sidebar-resize]").dblclick();
			expect(await width(alex)).toBe(start);
		}),
	);

	test(
		"a project is one row, pinned or not; what needs you comes first, then what works; a working project's icon turns",
		journey("sidebar-projects", () => [alex], async () => {
			const one = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${ws()}/containers`, { json: { title: "Alpha project", instructions: "Say hello", blocks: [] } });
			const two = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${ws()}/containers`, { json: { title: "Beta project", instructions: "Say hello", blocks: [] } });
			const list = await sidebarView(alex, "projects");
			await list.locator(`[data-nav-doc='${one.id}']`).waitFor(T);
			await list.locator(`[data-nav-doc='${two.id}'] a`).click();
			await alex.waitForURL(new RegExp(two.slug));
			// The nav goes to a project; what it holds is on its page.
			await list.locator(`[data-nav-doc='${two.id}'][data-current]`).waitFor(T);
			expect(await alex.locator(`[data-nav-children='${two.id}']`).count()).toBe(0);
			expect(await list.locator(`[data-nav-doc='${two.id}'] [data-nav-unfolds]`).count()).toBe(0);
			await list.locator(`[data-nav-doc='${one.id}'] a`).click();
			await alex.waitForURL(new RegExp(one.slug));
			expect(await alex.locator(`[data-nav-children='${one.id}']`).count()).toBe(0);

			// Row menu: pin. The row stays where it is and carries the pin; the overview lists it under Pinned.
			await list.locator(`[data-nav-doc='${two.id}']`).hover();
			await alex.locator(`[data-doc-menu='${two.id}']`).first().click();
			await alex.getByRole("menuitem", { name: /pin/i }).first().click();
			await list.locator(`[data-nav-kind-section='projects'] [data-nav-doc='${two.id}'][data-pinned]`).waitFor(T);
			expect(await list.locator(`[data-nav-doc='${two.id}']`).count()).toBe(1);
			expect(await list.locator(`[data-nav-doc='${two.id}'] [data-nav-unfolds]`).count()).toBe(0);
			await sidebar(alex).locator("[data-sidebar-pane='workspace'] [data-nav-doc='overview'] a").click();
			await alex.locator(`[data-overview-section='pinned'] [data-pinned-card*='${two.id}']`).waitFor(T);

			// What waits for the person comes above what they pinned; a working project's icon turns, and only that one's.
			const asking = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws()}/containers`, { json: { title: "Asking project", instructions: "Pick.\n@@ask Which table?|assets|files", blocks: [] } });
			const working = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws()}/containers`, { json: { title: "Working project", instructions: "Wait.\n@@sleep 30000", blocks: [] } });
			const rows = list.locator("[data-nav-kind-section='projects']");
			await until("the asking project waits for an answer", () => rows.locator(`[data-nav-doc='${asking.id}'] [data-nav-status='warn']`).count(), (n) => n === 1, 60_000);
			await rows.locator(`[data-nav-doc='${working.id}'] [data-nav-status] .animate-spin`).waitFor({ timeout: 60_000 });
			expect(await list.locator(`[data-nav-doc='${asking.id}'] .animate-spin`).count()).toBe(0);
			const order = await rows.locator("[data-nav-doc]").evaluateAll((els) => els.map((el) => el.getAttribute("data-nav-doc")));
			expect(order.indexOf(asking.id)).toBeGreaterThanOrEqual(0);
			expect(order.indexOf(asking.id)).toBeLessThan(order.indexOf(working.id));
			expect(await list.locator("[data-nav-kind-section]:is([data-nav-kind-section='needs_you'], [data-nav-kind-section='working'], [data-nav-kind-section='pinned'])").count()).toBe(0);
			// Drafts come right under what needs you, above what is working and ready.
			const { containers } = await e2e.api<{ containers: { id: string; status: string }[] }>("alex", `/v1/workspaces/${ws()}/containers`);
			for (const draft of containers.filter((c) => c.status === "draft" && order.includes(c.id))) expect(order.indexOf(draft.id)).toBeLessThan(order.indexOf(working.id));

			// The filter menu: Mine, Closed projects, Customize.
			await list.locator("[data-projects-filter] button").click();
			await alex.locator("[data-projects-filter-item='mine']").waitFor(T);
			await alex.keyboard.press("Escape");
			await list.locator("[data-place-list-link='closed']").waitFor(T);
		}),
		120_000,
	);

	test(
		"New project goes to Home's start box; a viewer has no New project",
		journey("sidebar-new-project", () => [alex], async () => {
			await sidebar(alex).locator("[data-new-project]").click();
			await alex.locator("[data-view='home'] [data-composer='start'] [data-composer-text]").waitFor(T);
			await until("it has the focus", () => alex.evaluate(() => document.activeElement?.hasAttribute("data-composer-text")), (on) => on === true);
			await setRole(e2e, "hannah", "viewer");
			const viewer = await e2e.open("hannah", "/:org/w/:workspace", WIDE, { docs: true });
			await viewer.locator("[data-sidebar-search]").first().waitFor(T);
			expect(await viewer.locator("[data-new-project]").count()).toBe(0);
			await viewer.close();
			await setRole(e2e, "hannah", "editor");
		}),
	);
});

test("the sidebar logged no errors", () => {
	// A terminal first asks for a direct address of the runner; this one has none, and the 409 sends it through the relay.
	expect(e2e.errors.filter((e) => !/status of 409/.test(e))).toEqual([]);
});
