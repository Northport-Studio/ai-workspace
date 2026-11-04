import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, resourcesFolder } from "./helpers.ts";

/**
 * The sidebar's three panes, Workspace, Projects and Resources: each folds to its header (and stays folded across a
 * reload), the edge between Projects and Resources resizes them, Resources filters one list by its chips, a repository
 * row does not unfold and shows its branch, and Overview is the workspace's home. `/uploads` is the uploads/ folder now.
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

const sidebar = (page: Page) => page.locator("[data-sidebar='left']").first();
const pane = (page: Page, id: string) => sidebar(page).locator(`[data-sidebar-pane='${id}']`);
const fold = (page: Page, id: string) => sidebar(page).locator(`[data-pane-fold='${id}']`);
const height = async (page: Page, id: string) => Math.round((await pane(page, id).boundingBox())!.height);

describe("the sidebar's panes", () => {
	test(
		"three panes in order, no switch; each folds to its header and stays folded after a reload",
		journey("sidebar-panes-fold", () => [alex], async () => {
			const ids = await sidebar(alex).locator("[data-sidebar-pane]").evaluateAll((all) => all.map((el) => el.getAttribute("data-sidebar-pane")));
			expect(ids).toEqual(["workspace", "projects", "resources"]);
			expect(await sidebar(alex).locator("[data-sidebar-switch], [data-sidebar-view]").count()).toBe(0);
			expect(await fold(alex, "resources").getAttribute("aria-expanded")).toBe("true");
			const before = await height(alex, "projects");
			await fold(alex, "resources").click();
			expect(await fold(alex, "resources").getAttribute("aria-expanded")).toBe("false");
			expect(await pane(alex, "resources").locator("[data-pane-body]").count()).toBe(0);
			// The open pane takes the height the folded one gave up; the folded header sits at the bottom.
			await until("Projects grew", () => height(alex, "projects"), (h) => h > before + 40);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await fold(alex, "resources").waitFor(T);
			expect(await fold(alex, "resources").getAttribute("aria-expanded")).toBe("false");
			await fold(alex, "resources").click();
			await pane(alex, "resources").locator("[data-pane-body]").waitFor(T);
		}),
	);

	test(
		"the edge between Projects and Resources resizes them, by the arrows too, and the sizes hold",
		journey("sidebar-panes-resize", () => [alex], async () => {
			const edge = sidebar(alex).locator("[data-pane-resize='projects:resources']");
			await edge.waitFor(T);
			const before = await height(alex, "projects");
			await edge.focus();
			for (let i = 0; i < 4; i++) await alex.keyboard.press("ArrowDown");
			await until("Projects is taller", () => height(alex, "projects"), (h) => h >= before + 40);
			const box = (await edge.boundingBox())!;
			await alex.mouse.move(box.x + box.width / 2, box.y + 2);
			await alex.mouse.down();
			await alex.mouse.move(box.x + box.width / 2, box.y - 60, { steps: 4 });
			await alex.mouse.up();
			const dragged = await height(alex, "projects");
			expect(dragged).toBeLessThan(before + 40);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await edge.waitFor(T);
			await until("the size held", () => height(alex, "projects"), (h) => Math.abs(h - dragged) <= 4);
			await edge.dblclick();
		}),
	);

	test(
		"Resources is folders, Recent first and open, the kinds folded; a folder unfolds its rows in place with its count and \"+\", the filter looks in every folder, and folds hold after a reload",
		journey("sidebar-panes-folders", () => [alex], async () => {
			const resources = pane(alex, "resources");
			const folders = () => resources.locator("[data-nav-folder]").evaluateAll((all) => all.map((el) => el.getAttribute("data-nav-folder")));
			expect((await folders()).slice(0, 5)).toEqual(["recent", "docs", "prototypes", "canvases", "repos"]);
			expect(await resources.locator("[data-nav-section-fold='recent']").getAttribute("aria-expanded")).toBe("true");
			await resources.locator("[data-nav-folder-rows='recent'] [data-nav-doc]").first().waitFor(T);
			expect(await resources.locator("[data-nav-section-fold='docs']").getAttribute("aria-expanded")).toBe("false");
			expect(Number(await resources.locator("[data-nav-folder='docs'] [data-nav-count]").innerText())).toBeGreaterThan(0);
			await resources.locator("[data-nav-section-fold='docs']").click();
			await resources.locator("[data-nav-folder-rows='docs'] [data-nav-doc]").first().waitFor(T);
			await resources.locator("[data-nav-folder='docs'] [data-nav-kind-add='docs']").waitFor(T);
			// The filter looks in every kind folder, unfolded, and says when nothing matches.
			await resources.locator("[data-resources-search] button").click();
			const title = (await resources.locator("[data-nav-folder-rows='docs'] [data-nav-doc] a").first().innerText()).trim();
			await resources.locator("[data-place-list-filter]").fill(title.slice(0, 6));
			await resources.locator("[data-nav-folder-rows='docs'] [data-nav-doc]").first().waitFor(T);
			expect(await resources.locator("[data-nav-folder='recent']").count()).toBe(0);
			await resources.locator("[data-place-list-filter]").fill("zzz-nothing");
			await resources.locator("[data-place-list-empty]").waitFor(T);
			await resources.locator("[data-place-list-filter]").fill("");
			await alex.reload({ waitUntil: "domcontentloaded" });
			await resources.locator("[data-nav-folder-rows='docs']").waitFor(T);
			await resources.locator("[data-nav-section-fold='docs']").click();
			await resources.locator("[data-nav-folder-rows='docs']").waitFor({ state: "detached", ...T });
		}),
	);

	test(
		"Customize sidebar hides a folder and puts the folders in another order, and Show all brings them back",
		journey("sidebar-panes-customize", () => [alex], async () => {
			const folders = () => pane(alex, "resources").locator("[data-nav-folder]").evaluateAll((all) => all.map((el) => el.getAttribute("data-nav-folder")));
			await pane(alex, "projects").locator("[data-projects-filter] button").click();
			await alex.locator("[data-sidebar-customize]").click();
			const dialog = alex.getByRole("dialog", { name: "Customize sidebar" });
			await dialog.waitFor(T);
			await dialog.locator("[data-customize-row='canvases']").getByRole("switch").click();
			await until("Sheets has no folder", folders, (ids) => !ids.includes("canvases"));
			// Up past Sheets (hidden), then past Prototypes.
			await dialog.getByRole("button", { name: "Move Repos up" }).click();
			await dialog.getByRole("button", { name: "Move Repos up" }).click();
			await until("Repos comes before Prototypes", folders, (ids) => ids.indexOf("repos") >= 0 && ids.indexOf("repos") < ids.indexOf("prototypes"));
			expect((await folders())[0]).toBe("recent");
			await dialog.getByRole("button", { name: "Show all", exact: true }).click();
			await until("Sheets is back", folders, (ids) => ids.includes("canvases"));
			await dialog.getByRole("button", { name: "Done", exact: true }).click();
		}),
	);

	test(
		"a repository row does not unfold, shows its branch, has its card, and opens its overview",
		journey("sidebar-panes-repo", () => [alex], async () => {
			await resourcesFolder(alex, "repos");
			const row = pane(alex, "resources").locator("[data-nav-kind-section='repos'] [data-nav-kind='repo']").first();
			await row.waitFor(T);
			expect(await row.locator("[data-nav-unfolds]").count()).toBe(0);
			expect(await row.locator("[data-nav-branch]").getAttribute("data-nav-branch")).toBeTruthy();
			await row.locator("a").first().hover();
			const card = alex.locator("[data-nav-card]");
			await card.waitFor(T);
			expect(await card.locator("[data-nav-card-kind]").innerText()).toBe("Repository");
			expect(await card.innerText()).toContain("Branch");
			await row.locator("a").first().click();
			await alex.locator("[data-view='repo'] [data-repo-tab='overview'][aria-selected='true']").waitFor(T);
			await pane(alex, "resources").locator("[data-nav-kind-section='repos'] [data-nav-kind='repo'][data-current]").waitFor(T);
			await pane(alex, "resources").locator("[data-nav-section-fold='repos']").click();
		}),
	);

	test(
		"Overview is the workspace's one row and its home; Projects is one list; More says More in workspace; /uploads is the uploads folder",
		journey("sidebar-panes-workspace", () => [alex], async () => {
			const overview = pane(alex, "workspace").locator("[data-nav-doc='overview']");
			await overview.locator("a").click();
			await alex.locator("[data-view='home'][data-overview]").waitFor(T);
			expect(await overview.getAttribute("data-current")).toBe("");
			expect(await pane(alex, "workspace").locator("[data-nav-doc]").count()).toBe(1);
			for (const gone of ["pinned", "uploads", "needs_you", "working", "ready"]) expect(await sidebar(alex).locator(`[data-nav-kind-section='${gone}']`).count()).toBe(0);
			await pane(alex, "projects").locator("[data-nav-kind-section='projects']").waitFor(T);
			await pane(alex, "projects").locator("[data-place-list-link='closed']").waitFor(T);
			expect((await sidebar(alex).locator("[data-sidebar-more]").innerText()).trim()).toBe("More in workspace");
			await alex.goto(`${e2e.baseUrl}${new URL(alex.url()).pathname.replace(/\/$/, "")}/uploads`);
			await until("it went to Files", () => Promise.resolve(alex.url()), (url) => /\/files\?dir=uploads$/.test(url));
		}),
	);
});

test("the panes logged no errors", () => {
	expect(e2e.errors.filter((e) => !/status of 409/.test(e))).toEqual([]);
});
