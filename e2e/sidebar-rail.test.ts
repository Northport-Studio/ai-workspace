import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, moreItem, setRole, sidebarView } from "./helpers.ts";

/**
 * The one sidebar: the switcher, New, the places (Search among them), Recents and Projects, Mods, Computers and Agents,
 * More in workspace with every page that moved there (Monitors, Apps, Pinned…), the account row and its bell. ⌘B hides
 * it and the choice holds; its right edge resizes it; a viewer has no New; a project pinned from its row is on the
 * Pinned page, and More counts it.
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
		"it holds the switcher, New, the places with Search, Recents, Projects, Mods, Computers, Agents, Workspace settings, More and the account; no top bar",
		journey("sidebar-parts", () => [alex], async () => {
			for (const part of ["[data-context-switcher]", "[data-new-project]", "[data-sidebar-nav='search']", "[data-nav-kind-section='recent']", "[data-nav-kind-section='active']", "[data-sidebar-foot='mods']", "[data-sidebar-foot='computers']", "[data-sidebar-foot='agents']", "[data-sidebar-foot='settings']", "[data-sidebar-more]", "[data-sidebar-account]", "[data-notifications]"]) await sidebar(alex).locator(part).first().waitFor(T);
			// Pinned and Runs left the sidebar for More.
			for (const gone of ["pinned", "runs"]) expect(await sidebar(alex).locator(`[data-nav-kind-section='${gone}']`).count()).toBe(0);
			expect(await sidebar(alex).locator("[data-sidebar-more]").getAttribute("aria-label")).toBe("More in workspace");
			for (const gone of ["[data-sidebar-switch]", "[data-sidebar-view]", "[data-top-nav]", "[data-rail-place]", "[data-canvas-dock]", "[data-work-dock]", "[data-sidebar-pane]"]) expect(await alex.locator(gone).count()).toBe(0);
			expect(await width(alex)).toBe(264);
			// Search opens the palette.
			await sidebar(alex).locator("[data-sidebar-nav='search']").click();
			await alex.getByRole("dialog", { name: "Search and run" }).waitFor(T);
			await alex.keyboard.press("Escape");
		}),
	);

	test(
		"Monitors and Apps are rows of More; each opens its page, which More marks as the current one, and the page has a tab",
		journey("sidebar-runs", () => [alex], async () => {
			for (const [id, path] of [["monitors", "/monitors"], ["apps", "/apps"]] as const) {
				await (await moreItem(alex, id)).click();
				await until(`${id} opens`, () => new URL(alex.url()).pathname, (now) => now.endsWith(path));
				await alex.locator(`[data-tab-strip] [data-tab='page:${path.slice(1)}'][data-tab-active]`).waitFor(T);
				await moreItem(alex, id);
				await alex.locator(`[data-more-item='${id}'][data-current]`).waitFor(T);
				await alex.keyboard.press("Escape");
			}
		}),
	);

	test(
		"every page row of More in workspace opens its page, and the page has a tab",
		journey("sidebar-more", () => [alex], async () => {
			const pages: [string, string][] = [
				["repositories", "/repos"],
				["insights", "/insights"],
				["feedback", "/feedback"],
				["history", "/history"],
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
		"a project is one row, pinned or not; the latest activity comes first; a working project's icon turns",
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

			// Row menu: pin. The row stays where it is; More counts the pin, and the Pinned page lists it.
			const pinnedBefore = Number((await (await moreItem(alex, "pinned")).innerText()).replace(/\D+/g, "") || "0");
			await alex.keyboard.press("Escape");
			await list.locator(`[data-nav-doc='${two.id}']`).hover();
			await alex.locator(`[data-doc-menu='${two.id}']`).first().click();
			await alex.getByRole("menuitem", { name: /pin/i }).first().click();
			await until(
				"More counts one more pin",
				async () => {
					const text = await (await moreItem(alex, "pinned")).innerText();
					await alex.keyboard.press("Escape");
					return Number(text.replace(/\D+/g, "") || "0");
				},
				(n) => n === pinnedBefore + 1,
			);
			expect(await list.locator(`[data-nav-doc='${two.id}']`).count()).toBe(1);
			expect(await list.locator(`[data-nav-doc='${two.id}'] [data-nav-unfolds]`).count()).toBe(0);
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/pinned")}`);
			await alex.locator(`[data-overview-section='pinned'] [data-pinned-card*='${two.id}']`).waitFor(T);

			// One asks, one works; a working project's icon turns, and only that one's. The two made before have done their
			// work first (each finished run is activity too), so the two started now are the latest.
			const notes = () => Promise.all([one.id, two.id].map((id) => list.locator(`[data-nav-doc='${id}'] [data-nav-note]`).innerText().catch(() => "")));
			await until("the two made before are done", notes, (words) => words.every((word) => word === "review"), 60_000);
			const asking = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws()}/containers`, { json: { title: "Asking project", instructions: "Pick.\n@@ask Which table?|assets|files", blocks: [] } });
			const working = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws()}/containers`, { json: { title: "Working project", instructions: "Wait.\n@@sleep 30000", blocks: [] } });
			const rows = list;
			await until("the asking project waits for an answer", () => rows.locator(`[data-nav-doc='${asking.id}'] [data-nav-status='warn']`).count(), (n) => n === 1, 60_000);
			await rows.locator(`[data-nav-doc='${working.id}'] [data-nav-status] .animate-spin`).waitFor({ timeout: 60_000 });
			expect(await list.locator(`[data-nav-doc='${asking.id}'] .animate-spin`).count()).toBe(0);
			// Projects go by latest activity (plan 6), whatever they wait for: the two just started are above the two made
			// before them.
			const order = () => rows.locator("[data-nav-doc]").evaluateAll((els) => els.map((el) => el.getAttribute("data-nav-doc")!));
			const shown = await until("the newer projects come first", order, (ids) => [asking.id, working.id].every((id) => ids.includes(id) && ids.indexOf(id) < ids.indexOf(one.id) && ids.indexOf(id) < ids.indexOf(two.id)), 20_000);
			expect(shown.indexOf(one.id)).toBeGreaterThan(-1);
			expect(shown.indexOf(two.id)).toBeGreaterThan(-1);
			expect(await sidebar(alex).locator("[data-nav-kind-section]:is([data-nav-kind-section='needs_you'], [data-nav-kind-section='working'])").count()).toBe(0);

			// The Projects heading leads to the Projects page, which holds the closed ones too.
			await sidebar(alex).locator("[data-nav-section-link='active']").click();
			await alex.locator("[data-view='projects']").waitFor(T);
		}),
		120_000,
	);

	test(
		"New goes to Home's start box; a viewer has no New",
		journey("sidebar-new-project", () => [alex], async () => {
			await sidebar(alex).locator("[data-new-project]").click();
			await alex.locator("[data-view='home'] [data-composer='start'] [data-composer-text]").waitFor(T);
			await until("it has the focus", () => alex.evaluate(() => document.activeElement?.hasAttribute("data-composer-text")), (on) => on === true);
			await setRole(e2e, "hannah", "viewer");
			const viewer = await e2e.open("hannah", "/:org/w/:workspace", WIDE, { docs: true });
			await viewer.locator("[data-sidebar-nav='search']").first().waitFor(T);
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
