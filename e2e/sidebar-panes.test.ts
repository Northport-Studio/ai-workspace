import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, userId } from "./helpers.ts";

/**
 * The sidebar of places: the Search bar, New, then Home, Inbox, Calendar, Plan and Files; Projects (the open projects
 * with their state in a word, Show N more / Show less past the first eight; its heading goes to the Projects page),
 * Pinned folded to its count (and kept folded or open across a reload), Resources (Docs; Prototypes, Sheets and Repos
 * are hidden until Customize sidebar shows them; folded until opened, rows draggable), Runs; Feedback, Workspace
 * settings and More in workspace at its foot, which reaches every place the old panes and More reached.
 * `/uploads` is the uploads/ folder of Files.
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
const place = (page: Page, id: string) => sidebar(page).locator(`[data-sidebar-places] [data-sidebar-nav='${id}']`);

describe("the sidebar", () => {
	test(
		"the places in order, Active with the open project and its state word, Runs; no panes",
		journey("sidebar-places", () => [alex], async () => {
			const ids = await sidebar(alex).locator("[data-sidebar-places] [data-sidebar-nav]").evaluateAll((all) => all.map((el) => el.getAttribute("data-sidebar-nav")));
			expect(ids).toEqual(["home", "inbox", "calendar", "plan", "files"]);
			expect(await place(alex, "home").getAttribute("aria-current")).toBe("page");
			expect(await sidebar(alex).locator("[data-sidebar-pane], [data-pane-fold]").count()).toBe(0);
			const sections = await sidebar(alex).locator("[data-nav-kind-section]").evaluateAll((all) => all.map((el) => el.getAttribute("data-nav-kind-section")));
			expect(sections).toEqual(["active", "messages", "pinned", "docs", "runs"]);
			const project = sidebar(alex).locator(`[data-nav-kind-section='active'] [data-nav-doc='${e2e.seeded.container!.id}']`);
			await project.waitFor(T);
			expect((await project.locator("[data-nav-note]").innerText()).trim()).toMatch(/^(asks|failed|working|ready|review|draft|stopped)$/);
			// Few open projects: no Show more; the Projects heading goes to the Projects page.
			expect(await sidebar(alex).locator("[data-nav-section-more='active']").count()).toBe(0);
			await sidebar(alex).locator("[data-nav-section-link='active']").click();
			await alex.locator("[data-view='projects']").waitFor(T);
			await sidebar(alex).locator("[data-nav-kind-section='runs'] [data-nav-doc='monitors']").waitFor(T);
			await place(alex, "inbox").click();
			await alex.locator("[data-view='inbox']").waitFor(T);
			await place(alex, "calendar").click();
			await alex.locator("[data-calendar]").waitFor(T);
			await place(alex, "plan").click();
			await alex.waitForURL(/\/plan/, T);
			await place(alex, "files").click();
			await alex.locator("[data-view='files']").waitFor(T);
			await sidebar(alex).locator("[data-sidebar-search]").click();
			await alex.getByRole("dialog", { name: "Search and run" }).waitFor(T);
			await alex.keyboard.press("Escape");
			await place(alex, "home").click();
			await alex.locator("[data-view='home']").waitFor(T);
		}),
	);

	test(
		"Active past eight open projects: Show N more lists them in place, stays unfolded after a reload, Show less folds them",
		journey("sidebar-active-more", () => [alex], async () => {
			const workspaceId = e2e.seeded.workspace!.id;
			const made: string[] = [];
			for (let at = 0; at < 9; at++) {
				const created = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: `Extra project ${at + 1}`, instructions: `Extra project ${at + 1}.`, blockIds: [], repos: [] } });
				made.push(created.id);
			}
			try {
				const active = sidebar(alex).locator("[data-nav-kind-section='active']");
				const rows = active.locator("[data-nav-doc]");
				const toggle = active.locator("[data-nav-section-more='active']");
				const { containers } = await e2e.api<{ containers: { id: string; status: string }[] }>("alex", `/v1/workspaces/${workspaceId}/containers`);
				const open = containers.filter((c) => c.status !== "closed").length;
				await until("Show N more under Active", () => toggle.innerText().catch(() => ""), (text) => text.trim() === `Show ${open - 8} more`, 60_000);
				expect(await toggle.evaluate((el) => el.tagName)).toBe("BUTTON");
				expect(await toggle.getAttribute("aria-expanded")).toBe("false");
				expect(await rows.count()).toBe(8);
				await alex.screenshot({ path: "test-results/screenshots/sidebar-active-more.png" });
				const at = alex.url();
				// By keyboard: it is a button, Enter unfolds it in place.
				await toggle.focus();
				await alex.keyboard.press("Enter");
				await until("every open project listed", () => rows.count(), (n) => n === open);
				expect(alex.url()).toBe(at);
				expect((await toggle.innerText()).trim()).toBe("Show less");
				expect(await toggle.getAttribute("aria-expanded")).toBe("true");
				await alex.screenshot({ path: "test-results/screenshots/sidebar-active-less.png" });
				await alex.reload({ waitUntil: "domcontentloaded" });
				await until("still unfolded after a reload", () => rows.count(), (n) => n === open, 60_000);
				expect((await toggle.innerText()).trim()).toBe("Show less");
				await toggle.click();
				await until("folded back to eight", () => rows.count(), (n) => n === 8);
				expect(await toggle.getAttribute("aria-expanded")).toBe("false");
			} finally {
				for (const id of made) await e2e.api("alex", `/v1/containers/${id}/close?force=true`, { method: "POST" }).catch(() => undefined);
			}
		}),
		180_000,
	);

	test(
		"Pinned starts folded to its count, unfolds, and stays as left after a reload",
		journey("sidebar-pinned-fold", () => [alex], async () => {
			const fold = sidebar(alex).locator("[data-nav-section-fold='pinned']");
			await fold.waitFor(T);
			expect(await fold.getAttribute("aria-expanded")).toBe("false");
			await fold.click();
			expect(await fold.getAttribute("aria-expanded")).toBe("true");
			await alex.reload({ waitUntil: "domcontentloaded" });
			await fold.waitFor(T);
			expect(await fold.getAttribute("aria-expanded")).toBe("true");
			await fold.click();
			expect(await fold.getAttribute("aria-expanded")).toBe("false");
		}),
	);

	test(
		"Resources: a folder per kind under one heading, folded to its count; unfolded it lists its rows, which drag and open, and stays open after a reload",
		journey("sidebar-resources", () => [alex], async () => {
			const list = sidebar(alex).locator("[data-sidebar-list]");
			expect((await list.locator("[data-nav-group='docs']").innerText()).trim()).toBe("Resources");
			const folders = () => list.locator("[data-nav-folder]").evaluateAll((all) => all.map((el) => el.getAttribute("data-nav-folder")));
			// Docs alone at first; Customize sidebar's Show all brings Prototypes, Sheets and Repos back.
			expect(await folders()).toEqual(["docs"]);
			await sidebar(alex).locator("[data-sidebar-more]").click();
			await alex.locator("[data-more-item='customize']").click();
			const customize = alex.getByRole("dialog", { name: "Customize sidebar" });
			await customize.getByRole("button", { name: "Show all" }).click();
			await until("every folder is shown", folders, (ids) => ids.join() === "docs,prototypes,canvases,repos");
			await alex.keyboard.press("Escape");
			await customize.waitFor({ state: "detached", ...T });
			const docs = list.locator("[data-nav-section-fold='docs']");
			expect(await docs.getAttribute("aria-expanded")).toBe("false");
			expect(Number((await docs.locator("[data-nav-count]").innerText()).trim())).toBeGreaterThan(0);
			expect(await list.locator("[data-nav-folder-add='docs'] button").getAttribute("aria-label")).toBe("New doc");
			await docs.click();
			const doc = list.locator("[data-nav-kind-section='docs'] [data-nav-doc]").first();
			await doc.waitFor(T);
			expect(await list.locator("[data-nav-kind-section='docs'] [draggable='true']").count()).toBeGreaterThan(0);
			// ⌘/Ctrl-click selects a doc row, and the sidebar's bulk bar counts it; Clear lets it go.
			await doc.locator("a").first().click({ modifiers: ["ControlOrMeta"] });
			const rowsBar = alex.locator("[data-selection-rows] [data-selection-bar='1']");
			await rowsBar.waitFor(T);
			await rowsBar.locator("[data-selection-clear]").click();
			await rowsBar.waitFor({ state: "detached", ...T });
			// Repos' ⋯: connect one, or manage them in Settings.
			await list.locator("[data-nav-folder-menu='repos'] button").click();
			const reposMenu = alex.locator("[data-nav-folder-menu-open='repos']");
			for (const item of ["connect", "manage"]) await reposMenu.locator(`[data-nav-folder-menu-item='${item}']`).waitFor(T);
			await alex.keyboard.press("Escape");
			await reposMenu.waitFor({ state: "detached", ...T });
			await alex.reload({ waitUntil: "domcontentloaded" });
			await docs.waitFor(T);
			expect(await docs.getAttribute("aria-expanded")).toBe("true");
			const home = alex.url();
			await doc.click();
			await until("the doc opened", () => Promise.resolve(alex.url()), (url) => url !== home);
			await until("its row is the current one", () => doc.getAttribute("data-current"), (current) => current === "");
			await docs.click();
			expect(await docs.getAttribute("aria-expanded")).toBe("false");

			// Customize sidebar (from More in workspace) hides a folder and moves another; Show all brings them back.
			await sidebar(alex).locator("[data-sidebar-more]").click();
			await alex.locator("[data-more-item='customize']").click();
			const dialog = alex.getByRole("dialog", { name: "Customize sidebar" });
			await dialog.waitFor(T);
			await dialog.getByRole("switch", { name: "Show Sheets" }).click();
			await dialog.getByRole("button", { name: "Move Repos up" }).click();
			await until("Sheets is hidden and Repos comes before it", () => list.locator("[data-nav-folder]").evaluateAll((all) => all.map((el) => el.getAttribute("data-nav-folder"))), (ids) => ids.join() === "docs,prototypes,repos");
			await dialog.getByRole("button", { name: "Show all" }).click();
			await until("every folder is back in the first order", () => list.locator("[data-nav-folder]").evaluateAll((all) => all.map((el) => el.getAttribute("data-nav-folder"))), (ids) => ids.join() === "docs,prototypes,canvases,repos");
			await alex.keyboard.press("Escape");
			await dialog.waitFor({ state: "detached", ...T });
			await alex.goto(`${e2e.baseUrl}${new URL(alex.url()).pathname.replace(/\/w\/([^/]+).*/, "/w/$1")}`);
			await alex.locator("[data-view='home']").waitFor(T);
		}),
	);

	test(
		"Workspace settings opens the settings; Feedback is in the foot; More in workspace reaches repositories, insights, history, people and settings, and makes a doc",
		journey("sidebar-foot", () => [alex], async () => {
			await sidebar(alex).locator("[data-sidebar-foot='settings']").click();
			await alex.locator("[data-dialog='workspace-settings']").waitFor(T);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });
			const more = sidebar(alex).locator("[data-sidebar-more]");
			expect(await more.getAttribute("aria-label")).toBe("More in workspace");
			await more.click();
			expect(await more.getAttribute("aria-expanded")).toBe("true");
			const items = await alex.locator("[data-more-item]").evaluateAll((all) => all.map((el) => el.getAttribute("data-more-item")));
			for (const id of ["repositories", "insights", "history", "new-doc", "customize", "people", "settings"]) expect(items).toContain(id);
			// Feedback is a row of the foot now.
			await sidebar(alex).locator("[data-sidebar-foot='feedback']").waitFor(T);
			await alex.locator("[data-more-item='insights']").click();
			await until("it went to Insights", () => Promise.resolve(alex.url()), (url) => /\/insights$/.test(url));
			await alex.goto(`${e2e.baseUrl}${new URL(alex.url()).pathname.replace(/\/insights$/, "")}/uploads`);
			await until("it went to Files", () => Promise.resolve(alex.url()), (url) => /\/files\?dir=uploads$/.test(url));
		}),
	);

	test(
		"with messages, an entry today and a cycle: Inbox counts unread, Calendar says N today, Plan names the cycle, Messages lists unread conversations bold first",
		journey("sidebar-suite", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const hannah = await userId(e2e, "hannah");
			const conversation = (json: Record<string, unknown>) => e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/conversations`, { json });
			const frontend = await conversation({ kind: "channel", name: "frontend", members: [hannah] });
			const backend = await conversation({ kind: "channel", name: "backend", members: [hannah] });
			const dm = await conversation({ kind: "dm", members: [hannah] });
			for (const c of [frontend, backend, dm]) await e2e.api("hannah", `/v1/conversations/${c.id}/messages`, { json: { body: "The export queue is up for review" } });
			const now = new Date();
			const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
			const plus = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
			await e2e.api("alex", `/v1/workspaces/${ws}/cycles`, { json: { name: "Cycle 14", startsOn: day(plus(-7)), endsOn: day(plus(13)) } });
			const at = (h: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h).toISOString();
			await e2e.api("alex", `/v1/workspaces/${ws}/calendar/entries`, { json: { title: "Design review", startsAt: at(10), endsAt: at(11) } });

			await alex.reload({ waitUntil: "domcontentloaded" });
			const count = (id: string) => place(alex, id).locator("[data-nav-count]");
			await until("Inbox counts the unread", async () => (await count("inbox").count()) && (await count("inbox").innerText()), (text) => text === "3");
			await until("Calendar says 1 today", async () => (await count("calendar").count()) && (await count("calendar").innerText()), (text) => text === "1 today");
			await until("Plan names the cycle", async () => (await count("plan").count()) && (await count("plan").innerText()), (text) => text === "Cycle 14");
			const rows = sidebar(alex).locator("[data-nav-kind-section='messages'] [data-nav-doc]");
			await until("three conversations", () => rows.count(), (n) => n === 3);
			const titles = (await rows.allInnerTexts()).map((t) => t.trim().split("\n")[0]);
			expect(titles.some((t) => t?.includes("frontend"))).toBe(true);
			expect(titles.some((t) => t?.includes("backend"))).toBe(true);
			for (const { id } of [frontend, backend, dm]) {
				const row = sidebar(alex).locator(`[data-nav-kind-section='messages'] [data-nav-doc='conversation:${id}']`);
				expect(await row.getAttribute("data-unread")).toBe("true");
				expect(await row.locator("[data-nav-unread]").count()).toBe(1);
			}
			await alex.screenshot({ path: "../.yard/screenshots/sidebar-suite.png" });
		}),
		120_000,
	);
});

test("the sidebar logged no errors", () => {
	expect(e2e.errors.filter((e) => !/status of 409/.test(e))).toEqual([]);
});
