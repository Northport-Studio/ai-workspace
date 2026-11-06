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
/** Projects' height over Recent's: the open panes share the free height by these proportions. */
const ratio = async (page: Page) => (await height(page, "projects")) / (await height(page, "recent"));
const order = (page: Page) => sidebar(page).locator("[data-sidebar-pane]").evaluateAll((all) => all.map((el) => el.getAttribute("data-sidebar-pane")));
/** How far the bottom of a pane is from the top of the sidebar's foot (Goals, More, the account): 0 when it sits on it. */
const gapUnder = async (page: Page, id: string) => {
	const box = (await pane(page, id).boundingBox())!;
	const foot = (await sidebar(page).locator("[data-sidebar-foot]").boundingBox())!;
	return Math.round(foot.y - (box.y + box.height));
};
/** Drags a pane's header (by its name) to a point, in steps, and lets go unless told not to. */
async function dragHead(page: Page, id: string, to: { x: number; y: number }, drop = true) {
	const head = (await sidebar(page).locator(`[data-pane-head='${id}'] h2`).boundingBox())!;
	await page.mouse.move(head.x + 10, head.y + head.height / 2);
	await page.mouse.down();
	await page.mouse.move(to.x, to.y, { steps: 8 });
	if (drop) await page.mouse.up();
}
const DEFAULT_ORDER = ["workspace", "projects", "recent", "resources"];

describe("the sidebar's panes", () => {
	test(
		"four panes in order, no switch; each folds to its header (a folded last one on the foot) and stays folded after a reload",
		journey("sidebar-panes-fold", () => [alex], async () => {
			expect(await order(alex)).toEqual(DEFAULT_ORDER);
			expect(await sidebar(alex).locator("[data-sidebar-switch], [data-sidebar-view]").count()).toBe(0);
			expect(await fold(alex, "resources").getAttribute("aria-expanded")).toBe("true");
			const before = await height(alex, "projects");
			await fold(alex, "resources").click();
			expect(await fold(alex, "resources").getAttribute("aria-expanded")).toBe("false");
			expect(await pane(alex, "resources").locator("[data-pane-body]").count()).toBe(0);
			// The open pane takes the height the folded one gave up; the folded header sits at the bottom.
			await until("Projects grew", () => height(alex, "projects"), (h) => h > before + 40);
			expect(Math.abs(await gapUnder(alex, "resources"))).toBeLessThanOrEqual(2);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await fold(alex, "resources").waitFor(T);
			expect(await fold(alex, "resources").getAttribute("aria-expanded")).toBe("false");
			await fold(alex, "resources").click();
			await pane(alex, "resources").locator("[data-pane-body]").waitFor(T);
		}),
	);

	test(
		"the edge between Projects and Recent resizes them, by the arrows too, and the sizes hold",
		journey("sidebar-panes-resize", () => [alex], async () => {
			const edge = sidebar(alex).locator("[data-pane-resize='projects:recent']");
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
		"after an edge was dragged, folding Resources still leaves no empty space: it sits on the foot, the open panes fill the height and keep an edge, and unfolding gives the proportions back",
		journey("sidebar-panes-fold-after-resize", () => [alex], async () => {
			const edge = sidebar(alex).locator("[data-pane-resize='recent:resources']");
			await edge.waitFor(T);
			const box = (await edge.boundingBox())!;
			await alex.mouse.move(box.x + box.width / 2, box.y + 2);
			await alex.mouse.down();
			await alex.mouse.move(box.x + box.width / 2, box.y - 80, { steps: 6 });
			await alex.mouse.up();
			const open = await ratio(alex);
			await fold(alex, "resources").click();
			await pane(alex, "resources").locator("[data-pane-body]").waitFor({ state: "detached", ...T });
			await until("Resources sits on the foot", () => gapUnder(alex, "resources"), (gap) => Math.abs(gap) <= 2);
			// The open panes and the headers take the whole height between the top of the panes and the foot.
			const panes = (await sidebar(alex).locator("[data-sidebar-panes]").boundingBox())!;
			const sum = (await Promise.all(DEFAULT_ORDER.map((id) => height(alex, id)))).reduce((a, b) => a + b, 0);
			expect(Math.abs(panes.height - sum)).toBeLessThanOrEqual(6);
			expect(Math.abs((await ratio(alex)) / open - 1)).toBeLessThan(0.05);
			// Projects and Recent keep their edge, by the arrows too.
			const between = sidebar(alex).locator("[data-pane-resize='projects:recent']");
			await between.waitFor(T);
			const projects = await height(alex, "projects");
			await between.focus();
			for (let i = 0; i < 3; i++) await alex.keyboard.press("ArrowDown");
			await until("Projects grew", () => height(alex, "projects"), (h) => h >= projects + 30);
			const folded = await ratio(alex);
			await fold(alex, "resources").click();
			await pane(alex, "resources").locator("[data-pane-body]").waitFor(T);
			expect(Math.abs((await ratio(alex)) / folded - 1)).toBeLessThan(0.05);
			await between.dblclick();
		}),
	);

	test(
		"Recent is a pane of its own between Projects and Resources: its rows, their card, its fold that holds after a reload",
		journey("sidebar-panes-recent", () => [alex], async () => {
			const recent = pane(alex, "recent");
			expect(await pane(alex, "resources").locator("[data-nav-folder='recent']").count()).toBe(0);
			const row = recent.locator("[data-nav-kind-section='recent'] [data-nav-doc]").first();
			await row.waitFor(T);
			await row.locator("a").first().hover();
			await alex.locator("[data-nav-card]").waitFor(T);
			// Its rows join a selection of several, with its bar.
			const rows = recent.locator("[data-nav-kind-section='recent'] [data-nav-doc]");
			await until("Recent has two rows", () => rows.count(), (n) => n >= 2);
			await rows.nth(0).locator("a").first().click({ modifiers: ["ControlOrMeta"] });
			await rows.nth(1).locator("a").first().click({ modifiers: ["ControlOrMeta"] });
			const bar = alex.locator("[data-selection-rows] [data-selection-bar]");
			await bar.waitFor(T);
			expect(await bar.getAttribute("data-selection-bar")).toBe("2");
			await bar.locator("[data-selection-clear]").click();
			await bar.waitFor({ state: "detached", ...T });
			await fold(alex, "recent").click();
			expect(await fold(alex, "recent").getAttribute("aria-expanded")).toBe("false");
			await alex.reload({ waitUntil: "domcontentloaded" });
			await fold(alex, "recent").waitFor(T);
			expect(await fold(alex, "recent").getAttribute("aria-expanded")).toBe("false");
			await fold(alex, "recent").click();
			await recent.locator("[data-pane-body='recent']").waitFor(T);
		}),
	);

	test(
		"a pane moves by dragging its header, the order holds after a reload; a click still folds, Escape cancels, Alt+arrows move it, and Reset order gives the default back",
		journey("sidebar-panes-move", () => [alex], async () => {
			// Recent above Projects: a line where it lands while dragging, the pane dimmed, and no fold.
			const projectsHead = (await sidebar(alex).locator("[data-pane-head='projects']").boundingBox())!;
			await dragHead(alex, "recent", { x: projectsHead.x + 60, y: projectsHead.y + 4 }, false);
			await sidebar(alex).locator("[data-move-line]").waitFor(T);
			await pane(alex, "recent").and(alex.locator("[data-moving]")).waitFor(T);
			await alex.mouse.up();
			await until("Recent is above Projects", () => order(alex), (ids) => ids.join() === "workspace,recent,projects,resources");
			expect(await fold(alex, "recent").getAttribute("aria-expanded")).toBe("true");
			await alex.reload({ waitUntil: "domcontentloaded" });
			await fold(alex, "recent").waitFor(T);
			expect(await order(alex)).toEqual(["workspace", "recent", "projects", "resources"]);
			// The edges follow the new order.
			await sidebar(alex).locator("[data-pane-resize='recent:projects']").waitFor(T);

			// Escape drops the drag where it started: nothing moves, nothing folds.
			const resourcesHead = (await sidebar(alex).locator("[data-pane-head='resources']").boundingBox())!;
			await dragHead(alex, "projects", { x: resourcesHead.x + 60, y: resourcesHead.y + resourcesHead.height + 200 }, false);
			await sidebar(alex).locator("[data-move-line]").waitFor(T);
			await alex.keyboard.press("Escape");
			await sidebar(alex).locator("[data-move-line]").waitFor({ state: "detached", ...T });
			await alex.mouse.up();
			expect(await order(alex)).toEqual(["workspace", "recent", "projects", "resources"]);
			expect(await fold(alex, "projects").getAttribute("aria-expanded")).toBe("true");

			// A plain click folds and unfolds.
			await fold(alex, "projects").click();
			expect(await fold(alex, "projects").getAttribute("aria-expanded")).toBe("false");
			await fold(alex, "projects").click();
			expect(await fold(alex, "projects").getAttribute("aria-expanded")).toBe("true");

			// Alt+↓ moves it one place down, keeps the focus, and says so.
			await fold(alex, "recent").focus();
			await alex.keyboard.press("Alt+ArrowDown");
			await until("Recent is below Projects", () => order(alex), (ids) => ids.join() === DEFAULT_ORDER.join());
			expect(await alex.evaluate(() => document.activeElement?.getAttribute("data-pane-fold"))).toBe("recent");
			expect(await alex.locator("[data-move-notice]").innerText()).toBe("Recent moved below Projects");

			// A row dragged onto a pane's header moves no pane.
			const row = pane(alex, "projects").locator("[data-nav-doc]").first();
			await row.dragTo(sidebar(alex).locator("[data-pane-head='resources'] h2"));
			expect(await order(alex)).toEqual(DEFAULT_ORDER);

			// Reset order in Customize sidebar.
			await fold(alex, "resources").focus();
			await alex.keyboard.press("Alt+ArrowUp");
			await until("Resources moved up", () => order(alex), (ids) => ids.join() === "workspace,projects,resources,recent");
			await pane(alex, "projects").locator("[data-projects-filter] button").click();
			await alex.locator("[data-sidebar-customize]").click();
			const dialog = alex.getByRole("dialog", { name: "Customize sidebar" });
			await dialog.getByRole("button", { name: "Reset order", exact: true }).click();
			await until("the default order is back", () => order(alex), (ids) => ids.join() === DEFAULT_ORDER.join());
			await dialog.getByRole("button", { name: "Done", exact: true }).click();
		}),
	);

	test(
		"a folder of Resources moves by dragging its header, and the order shows in Customize sidebar",
		journey("sidebar-panes-folder-move", () => [alex], async () => {
			const resources = pane(alex, "resources");
			const folders = () => resources.locator("[data-nav-folder]").evaluateAll((all) => all.map((el) => el.getAttribute("data-nav-folder")));
			const docs = (await resources.locator("[data-nav-folder='docs']").boundingBox())!;
			const repos = (await resources.locator("[data-nav-folder='repos'] h3").boundingBox())!;
			await alex.mouse.move(repos.x + 10, repos.y + repos.height / 2);
			await alex.mouse.down();
			await alex.mouse.move(docs.x + 40, docs.y + 3, { steps: 8 });
			await alex.mouse.up();
			await until("Repos is first", folders, (ids) => ids[0] === "repos");
			expect(await resources.locator("[data-nav-section-fold='repos']").getAttribute("aria-expanded")).toBe("false");
			await pane(alex, "projects").locator("[data-projects-filter] button").click();
			await alex.locator("[data-sidebar-customize]").click();
			const dialog = alex.getByRole("dialog", { name: "Customize sidebar" });
			expect(await dialog.locator("[data-customize-row]").first().getAttribute("data-customize-row")).toBe("repos");
			await dialog.getByRole("button", { name: "Reset order", exact: true }).click();
			await until("Docs is first again", folders, (ids) => ids[0] === "docs");
			await dialog.getByRole("button", { name: "Done", exact: true }).click();
		}),
	);

	test(
		"Resources is folders, the kinds folded; a folder unfolds its rows in place with its count and \"+\", the filter looks in every folder, and folds hold after a reload",
		journey("sidebar-panes-folders", () => [alex], async () => {
			const resources = pane(alex, "resources");
			const folders = () => resources.locator("[data-nav-folder]").evaluateAll((all) => all.map((el) => el.getAttribute("data-nav-folder")));
			expect((await folders()).slice(0, 4)).toEqual(["docs", "prototypes", "canvases", "repos"]);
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
