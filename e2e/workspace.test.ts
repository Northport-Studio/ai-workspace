import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until, addOnCanvas } from "./harness.ts";
import { blockWith, boxOf, byId, CANVAS_READY, drag, idOf, journey, openCanvas, openProjectsPage, posOf, selectionOf, toast, topCount, viaPalette } from "./helpers.ts";

/**
 * The frame around the canvas: the workspace list, the sidebar and the chat column, history, terminal, sharing,
 * settings, presence and what happens when the runner goes away. One journey; later tests build on earlier ones.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let org: string;
/** The seeded workspace's address; a rename changes it. */
let slug: string;
let workspaceId: string;
let thread: string;

beforeAll(async () => {
	e2e = await startE2E();
	org = e2e.seeded.org.slug;
	slug = e2e.seeded.workspace!.slug;
	workspaceId = e2e.seeded.workspace!.id;
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 15_000 };
/** The tabs of the workspace settings, as the dialog lists them. */
const SETTINGS_TABS = ["General", "Agents", "Computers", "Resources", "Processes", "Repositories", "Access", "Field access", "Projects", "Actions"];
const pages = () => [alex, hannah];
const tools = (page: Page) => page.getByRole("toolbar", { name: "Canvas tools" });
const canvasStatus = (page: Page) => page.locator("[data-canvas-status]").innerText().catch(() => "");
const unsaved = (page: Page) => page.locator("[data-footer-unsaved]");
/** A row of the sidebar's More menu. */
const more = async (page: Page, item: string) => {
	await page.locator("[data-sidebar='left'] [data-sidebar-more]").click();
	await page.locator(`[data-more-item='${item}']`).click();
};
/** Whether the bottom bar offers the terminal: not to a viewer. */
const hasTerminal = async (page: Page) => {
	await page.locator("[data-footer-git]").waitFor(T);
	return (await page.locator("[data-footer-terminal]").count()) > 0;
};
const TERMINAL = "[data-panel='terminal'] [data-terminal='workspace'] .xterm-rows";
/** Opens the terminal panel from the bottom bar, unless it is open. */
const openTerminal = async (page: Page) => {
	if (!(await page.locator("[data-panel='terminal']").count())) await page.locator("[data-footer-terminal]").click();
};
const closePanel = (page: Page) => page.locator("[data-panel-close] button").click();
/** Back to the workspace's own canvas by its tab, in the app. */
const toBoard = async (page: Page) => {
	await page.locator("[data-tab-strip] [data-tab='canvas:main'] a").click();
	await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
	// Coming back puts the page where it was left, over a moment: what is pointed at next is where it stays.
	let was = "";
	await until("the canvas is at rest", () => page.locator("[data-canvas-layer]").first().evaluate((el) => `${(el as HTMLElement).style.transform}@${el.getBoundingClientRect().x}`).then(async (now) => { const same = now === was; was = now; await page.waitForTimeout(150); return same; }), Boolean);
};
const terminalText = (page: Page) => page.locator("[data-terminal='workspace'] .xterm-rows").innerText().catch(() => "");
const reload = async (page: Page) => {
	await page.reload({ waitUntil: "domcontentloaded" });
	await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
};
/** Picks an option of one of the dialog's selects. */
async function choose(page: Page, group: string, option: string) {
	await page.locator(group).getByRole("combobox").click();
	await page.getByRole("option", { name: option, exact: true }).click();
}

interface History {
	head: string | null;
	dirty: string[];
	commits: { sha: string; short: string; message: string; isHead: boolean }[];
}
const history = () => e2e.api<History>("alex", `/v1/workspaces/${workspaceId}/history`);

describe("the workspace frame", () => {
	test(
		"the list shows the seeded workspace online; a workspace made from the dialog is set up and opens",
		journey("workspace-create", pages, async () => {
			alex = await e2e.open("alex", "/:org");
			const card = alex.locator(`[data-workspace='${slug}']`);
			await card.waitFor(T);
			expect(await card.getAttribute("data-status")).toBe("ready");
			// Its runner online and nothing running (the one project is a draft): "Nothing running", as the organisation page draws it.
			await until("the row's status", () => card.innerText(), (text) => text.includes("Nothing running"));
			const text = await card.innerText();
			for (const part of ["Asset library", "northport-gpu-01"]) expect(text).toContain(part);

			await alex.locator("[data-page='workspaces']").getByRole("button", { name: "New workspace" }).click();
			const dialog = alex.locator("[data-dialog='new-workspace']");
			await dialog.waitFor(T);
			// The online runner is the choice; the offline one cannot be picked.
			const runners = dialog.getByRole("radiogroup", { name: "Where it runs" });
			await runners.locator("[data-runner-choice='northport-gpu-01'] input:checked").waitFor(T);
			expect(await runners.locator("[data-runner-choice='yard-server-01']").innerText()).toContain("Offline");
			expect(await runners.locator("[data-runner-choice='yard-server-01'] input").isDisabled()).toBe(true);
			await dialog.locator("input[name='workspace-name']").fill("Billing portal");
			await dialog.getByRole("button", { name: "Create workspace" }).click();
			// Set up on the runner, then it opens. (A browser that has not been here gets Home; the journeys' browsers ask for the board: `home.test.ts` has the first place.)
			await alex.waitForURL(new RegExp(`/${org}/w/billing-portal(/home)?$`), { timeout: 30_000 });
			// Home is the first run for a new workspace; its (empty) canvas is one address away.
			await alex.goto(`${e2e.baseUrl}/${org}/w/billing-portal?home`);
			await alex.locator("[data-view='home'] [data-first-run-row='machine']").waitFor(T);
			await alex.goto(`${e2e.baseUrl}/${org}/w/billing-portal/canvases/main`);
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 30_000 });
			expect(await alex.locator("[data-top-nav]").count()).toBe(0);
			const switcher = alex.locator("[data-sidebar='left'] [data-context-switcher]");
			expect(await switcher.innerText()).toContain("Billing portal");
			// The runners are the pill at the end of the tab strip: this workspace's runner, the organisation's others, each opening its settings.
			expect(await alex.locator("[data-footer-runner]").count()).toBe(0);
			await alex.locator("[data-tabs-runners] [data-runners-pill]").click();
			const panel = alex.getByRole("dialog", { name: "Computers" });
			await panel.locator("[data-runners-workspace] [data-runner='northport-gpu-01']").waitFor(T);
			await panel.locator("[data-runner-list] [data-runner='yard-server-01'][data-online='false']").waitFor(T);
			expect(await panel.locator("[data-runner-list] [data-runner='northport-gpu-01'] a").getAttribute("href")).toMatch(/[?&]runner=/);
			// "Connect a machine" opens its dialog over the workspace, for this workspace.
			await panel.getByRole("link", { name: "Connect a machine" }).click();
			await alex.waitForURL((url) => url.pathname === `/${org}/w/billing-portal/canvases/main` && url.searchParams.has("connect"), T);
			await alex.locator("[data-connect-dialog] [data-connect-steps]").waitFor(T);
			await alex.goto(`${e2e.baseUrl}/${org}/w/billing-portal/canvases/main`);
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 30_000 });
			expect(await topCount(alex)).toBe(0);
			expect(await tools(alex).locator("[data-tool='add']").isEnabled()).toBe(true);

			// The switcher switches by keyboard: the search field has the focus, typing narrows it, Enter goes there; Escape gives the focus back.
			await switcher.click();
			const menu = alex.locator("[data-nav-panel='context']");
			const items = menu.locator("[data-nav-item]");
			await until("both workspaces are listed", () => items.allInnerTexts(), (names) => names.some((n) => n.includes("Asset library")) && names.some((n) => n.includes("Billing portal")));
			expect(await menu.locator("[data-nav-item][aria-current='page']").innerText()).toMatch(/Billing portal[\s\S]*Open/);
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", ...T });
			expect(await switcher.evaluate((el) => el === document.activeElement)).toBe(true);
			await alex.keyboard.press("Enter");
			await until("the search field has the focus", () => alex.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type ?? ""), (type) => type === "search");
			await alex.keyboard.type("asset");
			await until("only Asset library is left", () => items.allInnerTexts(), (names) => names.length === 1 && names[0]!.includes("Asset library"));
			await alex.keyboard.press("ArrowDown");
			await alex.keyboard.press("Enter");
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}(/.*)?$`), T);
			await until("the switcher says so", () => switcher.innerText(), (text) => text.includes("Asset library"));

			// Back on the list the new one is there, next to the seeded one.
			await switcher.click();
			await alex.locator("[data-nav-panel='context'] [data-nav-action='all']").click();
			await alex.waitForURL(new RegExp(`/${org}$`), T);
			const created = alex.locator("[data-workspace='billing-portal'][data-status='ready']");
			await created.waitFor(T);
			await until("the new row's status", () => created.innerText(), (t) => t.includes("Nothing running"));
			expect(await alex.locator("[data-workspace]").count()).toBe(2);

			await card.getByRole("link").click();
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}(/.*)?$`), T);
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			thread = await idOf(alex, "support.northport.dev");
		}),
		90_000,
	);

	test(
		"a browser that has not been here opens the workspace on Home: the guide's first run until Not now, then the work composer; a place visited stays open as a tab",
		journey("workspace-home", () => [alex], async () => {
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/quick-start`, { method: "PUT", json: { hidden: false } });
			const page = await e2e.open("alex", "/:org/w/:workspace", { width: 1920, height: 1080 }, { places: true });
			const home = e2e.path("/:org/w/:workspace");
			await page.waitForURL((url) => url.pathname === home, T);
			const shown = page.locator("[data-view='home'] [data-first-run]");
			if ((await shown.count()) > 0) {
				for (const row of ["machine", "agent", "repos"]) await shown.locator(`[data-first-run-row='${row}']`).waitFor(T);
				await page.locator("[data-first-run-later] button").click();
				await shown.waitFor({ state: "detached", ...T });
			}
			const field = page.locator("[data-view='home'] [data-composer='start']").first();
			await field.waitFor(T);
			expect(await page.locator("[data-view='home'] h1").count()).toBe(1);
			expect(await field.locator("[data-composer-submit]").isDisabled()).toBe(true);
			// The bare address is Home each time; the place visited is its tab, still open, and it reopens there.
			await openProjectsPage(page);
			await page.locator("[data-view='projects'] [data-projects-list]").waitFor(T);
			await page.goto(`${e2e.baseUrl}${home}`);
			await field.waitFor(T);
			await page.locator("[data-tab-strip] [data-tab]", { hasText: "Projects" }).first().click();
			await page.waitForURL(/\/projects$/, T);
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/quick-start`, { method: "PUT", json: { hidden: true } });
			await page.close();
		}),
		90_000,
	);

	test(
		"the sidebar sits beside the board and hides, and stays that way across a reload; the workspace's canvas has no chat box; a project's chat goes over or under its work by width",
		journey("workspace-sidebars", pages, async () => {
			const board = () => boxOf(alex.locator("[data-canvas]").first());
			const sidebar = alex.locator("[data-sidebar='left']");
			const opener = alex.locator("[data-tab-strip] [data-sidebar-open]");
			await sidebar.waitFor(T);
			const opened = await board();
			const column = await boxOf(sidebar);
			expect(column.x + column.width).toBeLessThanOrEqual(opened.x + 1);
			expect(await alex.locator("[data-floating]").count()).toBe(0);
			// The keyboard (Ctrl+\, and Ctrl+B) hides it and the board gets wider; ☰ at the start of the tabs brings it back.
			await alex.locator("[data-canvas]").first().click({ position: { x: 600, y: 300 } });
			await alex.keyboard.press("Control+Backslash");
			await sidebar.waitFor({ state: "detached", ...T });
			expect((await board()).width).toBeGreaterThan(opened.width);
			await reload(alex);
			await opener.waitFor(T);
			expect(await sidebar.count()).toBe(0);
			await opener.click();
			await sidebar.waitFor(T);
			await alex.locator("[data-canvas]").first().click({ position: { x: 600, y: 300 } });
			await alex.keyboard.press("Control+b");
			await sidebar.waitFor({ state: "detached", ...T });
			await alex.keyboard.press("Control+b");
			await sidebar.waitFor(T);

			// The workspace's own canvas has no chat box (the floating box was the chat of a canvas tab, and those are gone).
			expect(await alex.locator("[data-chat-window]").count()).toBe(0);

			await alex.setViewportSize({ width: 1100, height: 900 });
			// A project at this width, beside the sidebar, has a pane under 900px: the work fills it and the header's Chat
			// opens the chat over the work. With the sidebar hidden the pane is wide again and the chat is docked at the bottom.
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}/c/${e2e.seeded.container!.slug}`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-project-work]").waitFor(T);
			expect(await alex.locator("[data-chat-docked]").count()).toBe(0);
			await alex.locator("[data-project-chat-toggle='closed'] button").click();
			await alex.locator("[data-chat-side='left'][data-chat-over]").waitFor(T);
			await alex.locator("[data-project-chat-head]").getByRole("button", { name: "Close the chat" }).click();
			await alex.locator("[data-chat-over]").waitFor({ state: "detached", ...T });
			await alex.keyboard.press("Control+Backslash");
			await sidebar.waitFor({ state: "detached", ...T });
			await alex.locator("[data-chat-side='right'][data-chat-docked]").waitFor(T);
			await alex.locator("[data-project-work]").waitFor(T);

			// Back to how a new browser has them, for the tests that follow.
			await alex.setViewportSize({ width: 1440, height: 900 });
			await alex.evaluate(() => localStorage.removeItem("yard:frame"));
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
		}),
		60_000,
	);

	test(
		"the board has one toolbar row: the Canvas/List switch, the tools and the zoom at the right; it has no canvas tabs and no view tabs",
		journey("workspace-view-tabs", pages, async () => {
			const page = await openCanvas(e2e, "alex", { width: 1440, height: 900 });
			try {
				await page.waitForSelector(CANVAS_READY, T);
				// One row above the board: the mode switch, the tools, the zoom on the right. The tabs are not in it.
				const row = await boxOf(page.locator("[data-view='canvas'] [data-canvas-topbar]"));
				for (const part of ["[data-canvas-mode-switch]", "[data-canvas-toolbar]", "[data-canvas-zoom]"]) {
					const box = await boxOf(page.locator(`[data-view='canvas'] ${part}`).first());
					expect({ part, level: Math.abs(box.y + box.height / 2 - (row.y + row.height / 2)) < 3 }).toEqual({ part, level: true });
				}
				// There are no canvas tabs: a workspace has one canvas.
				expect(await page.locator("[data-view='canvas'] [data-sheet-tabs]").count()).toBe(0);
				const zoom = await boxOf(page.locator("[data-view='canvas'] [data-canvas-zoom]"));
				expect(row.x + row.width - (zoom.x + zoom.width)).toBeLessThan(24);
				// The row has no view tabs: the workspace's places are in the sidebar. It has the Canvas/List switch.
				expect(await page.locator("[data-view='canvas'] [data-canvas-topbar] [data-view-tab]").count()).toBe(0);
				expect(await page.locator("[data-view='canvas'] [data-canvas-topbar] [data-board-view-switch]").count()).toBe(1);
			} finally {
				await page.context().close();
			}
		}),
		90_000,
	);

	test(
		"the sidebar sits beside the board, the files and a project alike; hiding it holds on every page and across a reload; ☰ brings it back; it lists no rail of places",
		journey("workspace-sidebar-pins", pages, async () => {
			const wide = { width: 1440, height: 900 };
			const page = await openCanvas(e2e, "alex", wide);
			try {
				await page.waitForSelector(CANVAS_READY, T);
				const sidebar = page.locator("[data-sidebar='left']");
				const open = await boxOf(sidebar);
				const canvas = await boxOf(page.locator("[data-canvas]").first());
				expect(open.x + open.width).toBeLessThanOrEqual(canvas.x + 1);
				expect(await sidebar.locator("[data-rail-place], [data-place-rail], [data-rail-project], [data-container-row]").count()).toBe(0);
				// A project's page: at the same place and width, Projects' list with the project in it.
				const project = e2e.seeded.container!;
				await page.goto(`${e2e.baseUrl}/${org}/w/${slug}/c/${project.slug}`, { waitUntil: "domcontentloaded" });
				await page.locator("[data-view='container']").waitFor(T);
				await sidebar.waitFor(T);
				const list = await boxOf(sidebar);
				expect({ x: list.x, width: list.width }).toEqual({ x: open.x, width: open.width });
				await sidebar.locator("[data-nav-kind-section='active']").waitFor(T);
				// The files too.
				await page.goto(`${e2e.baseUrl}/${org}/w/${slug}/files`, { waitUntil: "domcontentloaded" });
				await page.locator("[data-view='everything']").waitFor(T);
				const files = await boxOf(sidebar);
				expect({ x: files.x, width: files.width }).toEqual({ x: open.x, width: open.width });
				// Hidden there, it is hidden on the board too, also after a reload; ☰ shows it again.
				await page.keyboard.press("Control+b");
				await sidebar.waitFor({ state: "detached", ...T });
				await page.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
				await page.waitForSelector(CANVAS_READY, T);
				expect(await sidebar.count()).toBe(0);
				await page.reload({ waitUntil: "domcontentloaded" });
				await page.locator("[data-sidebar-open]").waitFor(T);
				expect(await sidebar.count()).toBe(0);
				await page.locator("[data-sidebar-open]").click();
				await sidebar.waitFor(T);
			} finally {
				await page.context().close();
			}
		}),
		90_000,
	);

	test(
		"moving a block shows 1 unsaved in the bottom bar; Save with a message puts it on top of the history; Revert moves the block back",
		journey("workspace-history", pages, async () => {
			// A clean start: everything the seed left unsaved is committed, so the next change is the only one.
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/history/save`, { json: { message: "Baseline" } });
			const base = await until("a clean history", history, (h) => h.dirty.length === 0 && !!h.head);
			const baseline = base.commits.find((commit) => commit.sha === base.head)!;
			await unsaved(alex).waitFor({ state: "detached", ...T });
			// The history chip says where the workspace stands.
			const chip = alex.locator("[data-footer-history]");
			const list = alex.locator("[data-footer-history-list]");
			// "<hash> on main": the hash in code, then the branch.
			const says = (short: string) => until(`the chip says ${short} on main`, () => chip.innerText().then((t) => t.replace(/\s+/g, " ").trim()), (t) => t === `${short} on main`, 20_000);
			await says(baseline.short);
			// Long enough for the page to let the canvas go: this journey's own return, after the revert, is the quick one.
			await alex.waitForTimeout(2500);
			await toBoard(alex);

			const start = await posOf(alex, thread);
			const box = await boxOf(byId(alex, thread));
			// Alt: exactly where the pointer puts it, not snapped to a neighbour.
			await alex.keyboard.down("Alt");
			await drag(alex, { x: box.x + 100, y: box.y + 12 }, { x: box.x + 140, y: box.y + 72 });
			await alex.keyboard.up("Alt");
			const moved = { x: start.x + 40, y: start.y + 60 };
			expect(await posOf(alex, thread)).toEqual(moved);
			await until("the unsaved chip", () => unsaved(alex).innerText().catch(() => ""), (t) => t.includes("1 unsaved"));

			await unsaved(alex).click();
			const panel = alex.getByRole("dialog", { name: "Save to history" });
			await panel.waitFor(T);
			expect(await panel.innerText()).toContain("Save to history, 1 change");
			await panel.getByLabel("Change description").fill("Moved the support thread");
			await panel.getByRole("button", { name: "Save" }).click();
			await toast(alex, "Saved to history").waitFor(T);
			await unsaved(alex).waitFor({ state: "detached", ...T });
			await panel.waitFor({ state: "detached", ...T });

			const after = await until("the new head", history, (h) => h.head !== base.head && h.dirty.length === 0);
			expect(after.commits[0]!.message).toBe("Moved the support thread");
			await says(after.commits[0]!.short);
			await chip.click();
			await list.locator("li").first().waitFor(T);
			const top = list.locator("li").first();
			expect(await top.innerText()).toContain("Moved the support thread");
			expect(await top.getAttribute("aria-current")).toBe("true");
			// Further down, the head from before the move ("Baseline", or an autosave that took the changes first); autosaves may lie between.
			expect((await list.locator("li").allInnerTexts()).slice(1).some((entry) => entry.includes(baseline.short) && entry.includes(baseline.message))).toBe(true);

			await list.getByRole("button", { name: `Revert to ${baseline.short}` }).click();
			const confirm = alex.getByRole("dialog", { name: `Revert to ${baseline.short}?` });
			await confirm.getByRole("button", { name: "Revert canvas" }).click();
			await toast(alex, `Reverted to ${baseline.short}`).waitFor(T);
			await toBoard(alex);
			await until("the block is back where it was", () => posOf(alex, thread), (p) => p.x === start.x && p.y === start.y);
			// Reverting is a new entry: nothing in the history is lost.
			const reverted = await until("the revert in the history", history, (h) => h.head !== after.head);
			expect(reverted.commits.some((commit) => commit.message === "Moved the support thread")).toBe(true);
			expect(reverted.commits.length).toBe(after.commits.length + 1);
		}),
		60_000,
	);

	test(
		"the terminal, from the bottom bar, runs pwd in the workspace home and still shows it after a reload",
		journey("workspace-terminal", pages, async () => {
			await openTerminal(alex);
			await alex.waitForSelector(TERMINAL, T);
			expect(await alex.getByRole("tablist", { name: "Terminals" }).getByRole("tab", { selected: true }).innerText()).toBe("workspace");
			// The bar has no Files button, and the panel's header only names the open panel: the bar's buttons switch between them.
			expect(await alex.locator("[data-footer-files]").count()).toBe(0);
			const panelHead = alex.locator("[data-bottom-panel] > div").first();
			expect((await panelHead.locator("[data-panel-title]").innerText()).trim()).toBe("Terminal");
			expect(await alex.getByRole("tablist", { name: "Terminal or Git" }).count()).toBe(0);
			await alex.locator("[data-footer-git]").click();
			await alex.locator("[data-panel='git'] [data-git-panel]").waitFor(T);
			expect((await panelHead.locator("[data-panel-title]").innerText()).trim()).toBe("Git");
			expect(await panelHead.getByRole("tab").count()).toBe(0);
			await alex.locator("[data-footer-terminal]").click();
			await alex.waitForSelector(TERMINAL, T);
			await alex.locator("[data-terminal='workspace']").click();
			await until("the shell is listening", () => alex.evaluate(() => document.activeElement?.classList.contains("xterm-helper-textarea") ?? false), Boolean);
			// The arithmetic proves the line ran: the answer is not in what was typed.
			await alex.keyboard.type("pwd && echo ran-$((6*7))\n");
			const output = await until("the command's output", () => terminalText(alex), (t) => t.includes("ran-42"));
			// pwd printed a directory under the runner's homes, and it is this workspace's: the canvas files are in it.
			const home = output.split("\n").find((line) => line.trim().startsWith(join(e2e.stack.dataDir, "home") + "/"));
			expect(home).toBeDefined();
			expect(existsSync(join(home!.trim(), "canvas"))).toBe(true);
			expect(existsSync(join(home!.trim(), ".yard"))).toBe(true);

			// The shell lives on the runner: a reload attaches to it again and its screen comes back.
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.waitForSelector(TERMINAL, T);
			await until("the earlier output after a reload", () => terminalText(alex), (t) => t.includes("ran-42") && t.includes(home!.trim()));
			await closePanel(alex);
			await toBoard(alex);
		}),
		60_000,
	);

	test(
		"People under More opens the share dialog: 'Can view' for the organization makes a member read-only; Editor for her gives it back",
		journey("workspace-share", pages, async () => {
			hannah = await openCanvas(e2e, "hannah");
			const move = async (page: Page) => {
				const box = await boxOf(byId(page, thread));
				// Alt: exactly where the pointer puts it, not snapped to a neighbour.
				await page.keyboard.down("Alt");
				await drag(page, { x: box.x + 100, y: box.y + 12 }, { x: box.x + 130, y: box.y + 42 });
				await page.keyboard.up("Alt");
			};
			// To begin with Hannah edits like anyone in the organization.
			const start = await posOf(hannah, thread);
			await move(hannah);
			await until("alex sees hannah's move", () => posOf(alex, thread), (p) => p.x === start.x + 30 && p.y === start.y + 30);
			expect(await hasTerminal(hannah)).toBe(true);

			await more(alex, "people");
			const dialog = alex.locator("[data-dialog='share']");
			await dialog.locator("[data-member='hannah@northport.dev']").waitFor(T);
			expect(await dialog.locator("[data-share-org-access]").getByRole("combobox").innerText()).toContain("Can edit");
			await choose(alex, "[data-share-org-access]", "Can view");
			await until("the organization's access", () => dialog.locator("[data-share-org-access]").getByRole("combobox").innerText(), (t) => t.includes("Can view"));

			await until("hannah's canvas is read-only", () => canvasStatus(hannah), (t) => t.includes("Read-only"));
			for (const tool of ["add"]) expect(await tools(hannah).locator(`[data-tool='${tool}']`).isDisabled()).toBe(true);
			await until("hannah has no Terminal", () => hasTerminal(hannah), (has) => !has);
			const fixed = await posOf(hannah, thread);
			await move(hannah);
			expect(await posOf(hannah, thread)).toEqual(fixed);

			// Her own grant counts for more than the organization's.
			await choose(alex, "[data-member='hannah@northport.dev']", "Editor");
			await until("hannah can edit again", () => tools(hannah).locator("[data-tool='add']").isDisabled(), (disabled) => !disabled);
			expect(await hannah.locator("[data-canvas-status]").count()).toBe(0);
			await until("hannah has the Terminal again", () => hasTerminal(hannah), Boolean);
			await move(hannah);
			await until("alex sees hannah's move again", () => posOf(alex, thread), (p) => p.x === fixed.x + 30 && p.y === fixed.y + 30);
			// Alex never saw the move she could not make.
			expect(await posOf(hannah, thread)).toEqual({ x: fixed.x + 30, y: fixed.y + 30 });

			await choose(alex, "[data-share-org-access]", "Can edit");
			await until("the organization can edit again", () => dialog.locator("[data-share-org-access]").getByRole("combobox").innerText(), (t) => t.includes("Can edit"));
			await dialog.getByRole("button", { name: "Done" }).click();
			await dialog.waitFor({ state: "detached", ...T });
		}),
		90_000,
	);

	test(
		"Settings under More opens the workspace settings on General; its Repositories tab has its own address; there is no gear",
		journey("workspace-settings-row", pages, async () => {
			expect(await alex.locator("[data-top-nav]").count()).toBe(0);
			await more(alex, "settings");
			await alex.locator("[data-dialog='workspace-settings']").waitFor(T);
			expect(new URL(alex.url()).search).toBe("?settings=general");
			// Its tabs, in order.
			expect((await alex.locator("[data-dialog='workspace-settings']").getByRole("tab").allInnerTexts()).map((t) => t.trim())).toEqual(SETTINGS_TABS);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });
			expect(new URL(alex.url()).search).toBe("");
			// The switcher opens the same dialog; Repositories opens on its own tab from the palette.
			await alex.locator("[data-sidebar='left'] [data-context-switcher]").click();
			await alex.locator("[data-nav-panel='context'] [data-nav-action='workspace-settings']").click();
			await alex.locator("[data-dialog='workspace-settings']").waitFor(T);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });
			await viaPalette(alex, "Workspace settings: Repositories");
			await alex.locator("[data-dialog='workspace-settings'] [data-settings-panel='repositories']").waitFor(T);
			expect(new URL(alex.url()).search).toBe("?settings=repositories");
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });
		}),
		60_000,
	);

	test(
		"the account panel at the foot of the sidebar: who is signed in, the organisation with its settings for an admin, your settings and the theme, and Sign out; each goes where it says",
		journey("workspace-account-menu", pages, async () => {
			const here = () => new RegExp(`^/${org}/w/${slug}(/.*)?$`);
			const menuOf = (page: Page) => page.getByRole("dialog", { name: "Account" });
			const open = async (page: Page) => {
				await page.locator("[data-sidebar-account] [data-account-menu]").click();
				await menuOf(page).waitFor(T);
				return menuOf(page);
			};
			const items = (menu: ReturnType<typeof menuOf>) => menu.locator("[data-account-item]").evaluateAll((els) => els.map((el) => el.getAttribute("data-account-item")));

			let menu = await open(alex);
			const text = await menu.innerText();
			expect(text).toContain("Alex Kim");
			expect(text).toContain("alex@northport.dev");
			expect(text).toContain("Northport");
			// The organisation's links are on its card; then what is the person's own.
			expect(await items(menu)).toEqual(["members", "runners", "org-settings", "profile", "email", "agents", "docs", "shortcuts", "feedback", "signout"]);

			// One panel at a time.
			await alex.locator("[data-sidebar='left'] [data-context-switcher]").click();
			await alex.locator("[data-nav-panel='context']").waitFor(T);
			await menuOf(alex).waitFor({ state: "detached", ...T });
			await alex.locator("[data-sidebar-account] [data-account-menu]").click();
			await menuOf(alex).waitFor(T);
			await alex.locator("[data-nav-panel='context']").waitFor({ state: "detached", ...T });
			await alex.keyboard.press("Escape");
			await menuOf(alex).waitFor({ state: "detached", ...T });

			// Profile and Notification settings open the account dialog over the workspace, on their tab.
			for (const [item, tab] of [
				["profile", "profile"],
				["email", "email"],
			] as const) {
				menu = await open(alex);
				await menu.locator(`[data-account-item='${item}']`).click();
				await alex.waitForURL((url) => here().test(url.pathname) && url.searchParams.get("account") === tab, T);
				await alex.locator(`[data-dialog='account-settings'][data-account-tab='${tab}']`).waitFor(T);
				await alex.getByRole("button", { name: "Close account settings" }).click();
				await alex.locator("[data-dialog='account-settings']").waitFor({ state: "detached", ...T });
			}
			// The organisation's Settings open its settings, a dialog over the workspace too, on General.
			menu = await open(alex);
			await menu.locator("[data-account-item='org-settings']").click();
			await alex.waitForURL((url) => here().test(url.pathname) && url.searchParams.get("org-settings") === "general", T);
			await alex.locator("[data-dialog='org-settings'][data-org-settings-section='general'] [data-page='settings-general']").waitFor(T);
			await alex.getByRole("button", { name: "Close organization settings" }).click();
			await alex.locator("[data-dialog='org-settings']").waitFor({ state: "detached", ...T });
			await alex.waitForURL((url) => here().test(url.pathname) && !url.searchParams.has("org-settings"), T);

			// The theme changes in place.
			menu = await open(alex);
			await menu.locator("[data-account-theme]").getByRole("radio", { name: "Dark" }).click();
			await until("the page is dark", () => alex.evaluate(() => document.documentElement.dataset.theme ?? ""), (theme) => theme === "dark");
			await menu.locator("[data-account-theme]").getByRole("radio", { name: "System" }).click();
			await alex.keyboard.press("Escape");
			await menuOf(alex).waitFor({ state: "detached", ...T });

			// A member who is not an admin of the organization has none of its admin links, and no instance admin.
			const hers = await open(hannah);
			expect(await items(hers)).not.toContain("org-settings");
			expect(await items(hers)).not.toContain("instance-admin");
			await hannah.keyboard.press("Escape");
			await menuOf(hannah).waitFor({ state: "detached", ...T });

			// Sign out, as someone the later tests do not need.
			const sam = await openCanvas(e2e, "sam");
			try {
				await sam.waitForSelector(CANVAS_READY, { timeout: 20_000 });
				await (await open(sam)).locator("[data-account-item='signout']").click();
				await sam.waitForURL((url) => url.pathname === "/signin", T);
				await sam.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
				await sam.waitForURL((url) => url.pathname === "/signin", T);
			} finally {
				await sam.context().close();
			}
		}),
		120_000,
	);


	test(
		"Ctrl+K opens the command palette anywhere but a terminal: projects, blocks, settings and actions, with the keyboard",
		journey("workspace-palette", pages, async () => {
			const palette = alex.getByRole("dialog", { name: "Search and run" });
			const search = palette.getByRole("combobox", { name: /^Search / });
			const openPalette = async () => {
				await alex.keyboard.press("Control+K");
				await palette.waitFor(T);
				await until("the search field has the focus", () => search.evaluate((el) => el === document.activeElement), Boolean);
			};
			const selectedRow = () => palette.locator("[role='option'][aria-selected='true']").innerText();

			// On the canvas. Nothing typed: the projects, then the quick actions.
			await alex.locator("[data-canvas]").first().click({ position: { x: 5, y: 5 } });
			await openPalette();
			const sections = await palette.locator("[data-palette-section]").evaluateAll((els) => els.map((el) => el.getAttribute("data-palette-section")));
			expect(sections).toEqual(["Projects", "Actions"]);
			// The palette's own shortcut, from KEYS, as this machine writes it.
			expect(await palette.innerText()).toContain("Ctrl K");
			// ↓ and ↑ move the selection.
			const first = await selectedRow();
			await alex.keyboard.press("ArrowDown");
			expect(await selectedRow()).not.toBe(first);
			await alex.keyboard.press("ArrowUp");
			expect(await selectedRow()).toBe(first);
			// Escape closes; so does Ctrl+K again, and a click outside.
			await alex.keyboard.press("Escape");
			await palette.waitFor({ state: "detached", ...T });
			await openPalette();
			await alex.keyboard.press("Control+K");
			await palette.waitFor({ state: "detached", ...T });
			await openPalette();
			await alex.mouse.click(10, 300);
			await palette.waitFor({ state: "detached", ...T });

			// Settings tabs, the account pages and the runners (with their hosting) are all there.
			await openPalette();
			// The list shows eight of a section at a time: each tab is found by its name.
			for (const tab of SETTINGS_TABS) {
				await search.fill(`workspace settings ${tab}`);
				await until(`${tab} is listed`, () => palette.locator("[role='option']").allInnerTexts(), (titles) => titles.some((title) => title.includes(`Workspace settings: ${tab}`)));
			}
			await search.fill("workspace settings computers");
			expect(await selectedRow()).toContain("Workspace settings: Computers");
			await alex.keyboard.press("Enter");
			await alex.locator("[data-dialog='workspace-settings']").waitFor(T);
			expect(new URL(alex.url()).search).toBe("?settings=runner");
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });
			for (const query of ["account security", "runners", "hosting", "organization members"]) {
				await openPalette();
				await search.fill(query);
				expect((await palette.locator("[role='option']").count()) > 0).toBe(true);
				await alex.keyboard.press("Escape");
				await palette.waitFor({ state: "detached", ...T });
			}

			// Part of a project's title, Enter: that project opens.
			const project = e2e.seeded.container!;
			await openPalette();
			await search.fill("bulk select");
			expect(await selectedRow()).toContain("Bulk select for assets");
			await alex.keyboard.press("Enter");
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}/c/${project.slug}`), T);
			await palette.waitFor({ state: "detached", ...T });

			// From the project's page, a note of the workspace canvas by its title: the canvas, with that note selected.
			await alex.waitForSelector("[data-project-header]", { timeout: 20_000 });
			// Long enough for the page to let the canvas go: coming back at once is `workspace-history`'s subject.
			await alex.waitForTimeout(2500);
			// In the chat composer too.
			await alex.locator("[data-chat-window='open'][data-chat-docked]").getByRole("textbox", { name: "Message" }).click();
			await openPalette();
			await alex.keyboard.press("Escape");
			await palette.waitFor({ state: "detached", ...T });
			await openPalette();
			await search.fill("open questions");
			expect(await selectedRow()).toContain("Open questions");
			await alex.keyboard.press("Enter");
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}/canvases/`), T);
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			const note = await idOf(alex, "Open questions");
			await until("the note is selected", () => selectionOf(alex), (ids) => ids.length === 1 && ids[0] === note);

			// Quick actions: a new note in the middle of the canvas, and Write spec with the selection (here, the note).
			const before = await topCount(alex);
			await openPalette();
			await search.fill("new note");
			expect(await selectedRow()).toContain("New note");
			await alex.keyboard.press("Enter");
			await until("a note is added", () => topCount(alex), (n) => n === before + 1);
			await alex.keyboard.press("Escape");
			const chosen = await until("a block is selected", () => selectionOf(alex), (ids) => ids.length === 1);
			await openPalette();
			await search.fill("write spec");
			await alex.keyboard.press("Enter");
			// "Write spec" brings up the work composer (the board's bar, with a selection) on Work with "Create a spec first"
			// on, and what was selected on the board as a chip: no dialog.
			const spec = alex.locator("[data-work-dock='open'] [data-composer='start'], [data-board-request] [data-composer='start']").first();
			await spec.waitFor(T);
			await until("Work is the mode", () => spec.locator("[data-composer-mode-now]").getAttribute("data-composer-mode-now"), (mode) => mode === "work");
			expect(await spec.locator("[data-composer-spec-first]").getAttribute("data-composer-spec-first")).toBe("on");
			expect(await spec.locator("[data-composer-submit]").innerText()).toMatch(/^Start with a spec/);
			expect(await spec.locator(`[data-composer-chip='block:${chosen[0]}']`).count()).toBe(1);
			expect(await alex.locator("[data-dialog='create-spec']").count()).toBe(0);
			await alex.keyboard.press("Escape");
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });

			// The other quick actions, each by its dialog or page.
			for (const [query, opened] of [
				["connect repository", "[role='dialog'][aria-label='Connect a repository']"],
				["create workspace", "[data-dialog='new-workspace']"],
				["share workspace", "[data-dialog='share']"],
			] as const) {
				await openPalette();
				await search.fill(query);
				await alex.keyboard.press("Enter");
				await alex.locator(opened).waitFor(T);
				await alex.keyboard.press("Escape");
				await alex.locator(opened).waitFor({ state: "detached", ...T });
			}
			await openPalette();
			await search.fill("open terminal");
			await alex.keyboard.press("Enter");
			await alex.waitForSelector(TERMINAL, T);
			// Long enough for the page to let the canvas go, as above.
			await alex.waitForTimeout(2500);
			await toBoard(alex);

			// In a note being written.
			await blockWith(alex, "Bulk select in the asset library").locator("h2").dblclick();
			// The window is put at the end of the page, over the board.
			const notePane = alex.locator("[data-expand-pane][role='dialog'], [data-expand-pane] [role='dialog']").first();
			await notePane.waitFor(T);
			await until("the note is editable", () => notePane.locator(".ProseMirror").getAttribute("contenteditable"), (v) => v === "true");
			await notePane.locator(".ProseMirror h2").click();
			await openPalette();
			await alex.keyboard.press("Escape");
			await palette.waitFor({ state: "detached", ...T });
			await alex.keyboard.press("Escape");

			// On the Files view and a project's Git tab; not in the code editor, whose Ctrl+K is its own.
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}/files?editor`, { waitUntil: "domcontentloaded" });
			// A Markdown file opens rendered: its Source is the editor.
			await alex.locator("[data-file-workbench] :is([data-code-editor][data-ready='true'] .view-line, [data-workbench-md-preview])").first().waitFor({ timeout: 20_000 });
			const source = alex.locator("[data-workbench-md-view='preview'] [data-view='raw']");
			if (await source.count()) await source.click();
			const editor = alex.locator("[data-file-workbench] [data-code-editor][data-ready='true'] .view-line").first();
			await editor.waitFor({ timeout: 20_000 });
			await alex.locator("[data-file-workbench]").click({ position: { x: 5, y: 5 } });
			await openPalette();
			await alex.keyboard.press("Escape");
			await palette.waitFor({ state: "detached", ...T });
			await editor.click();
			await until("the editor has the focus", () => alex.evaluate(() => !!document.activeElement?.closest(".monaco-editor")), Boolean);
			await alex.keyboard.press("Control+K");
			await alex.waitForTimeout(300);
			expect(await palette.count()).toBe(0);
			await alex.keyboard.press("Escape");
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}/c/${project.slug}?tab=git`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector("[data-project-panel='changes']", { timeout: 20_000 });
			await openPalette();
			// Keyboard shortcuts: the hotkeys page of the docs.
			await search.fill("keyboard shortcuts");
			await alex.keyboard.press("Enter");
			await alex.waitForURL((url) => url.pathname === "/docs/reference/hotkeys", T);
			expect(await alex.locator("article").innerText()).toMatch(/command palette/i);
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });

			// A member who is not an admin of the organization finds no organization settings.
			await hannah.keyboard.press("Control+K");
			const hers = hannah.getByRole("dialog", { name: "Search and run" });
			await hers.waitFor(T);
			await hers.getByRole("combobox", { name: /^Search / }).fill("organization settings");
			expect((await hers.locator("[role='option']").allInnerTexts()).some((title) => title.includes("Organization settings"))).toBe(false);
			await hannah.keyboard.press("Escape");
			await hers.waitFor({ state: "detached", ...T });

			// Not in a terminal: Ctrl+K is the shell's there.
			await openTerminal(alex);
			await alex.waitForSelector(TERMINAL, T);
			await alex.locator("[data-terminal='workspace']").click();
			await until("the shell has the focus", () => alex.evaluate(() => document.activeElement?.classList.contains("xterm-helper-textarea") ?? false), Boolean);
			await alex.keyboard.press("Control+K");
			await alex.waitForTimeout(300);
			expect(await palette.count()).toBe(0);
			await closePanel(alex);
			await toBoard(alex);
		}),
		120_000,
	);

	// Before the rename and the archive below: it needs the workspace as it was seeded.
	test(
		"any screen goes in a pane: a place of the sidebar dropped on the work's right edge opens in a new column beside it",
		journey("workspace-panes", () => [alex], async () => {
			const page = await e2e.open("alex", "/:org/w/:workspace/projects", { width: 1600, height: 1000 }, { places: true });
			await page.locator("[data-view='projects']").waitFor(T);
			const place = page.locator("[data-sidebar-nav='inbox']").first();
			await place.waitFor(T);
			const frame = page.locator("[data-content-frame]").first();
			const box = (await frame.boundingBox())!;
			const from = (await place.boundingBox())!;
			await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
			await page.mouse.down();
			await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
			// The rim of the pane: a new column on the right, whatever the page under it takes.
			await page.mouse.move(box.x + box.width - 12, box.y + box.height / 2, { steps: 8 });
			await until("the drop says what it does", () => page.locator("[data-pane-drop]").allInnerTexts().then((texts) => texts.join(" ")), (text) => text.includes("Inbox"), 10_000);
			await page.mouse.up();
			await until("a second pane opened", () => page.locator("[data-pane-body]").count(), (count) => count >= 2, 20_000);
			await until("it shows the Inbox as its tab", () => page.locator("[data-tab-strip] [data-tab='page:inbox']").count(), (count) => count >= 1, 20_000);
			await page.close();
		}),
		60_000,
	);

	test(
		"Settings renames the workspace: the switcher and the address follow",
		journey("workspace-rename", pages, async () => {
			await more(alex, "settings");
			const dialog = alex.locator("[data-dialog='workspace-settings']");
			await dialog.waitFor(T);
			await dialog.locator("input[name='workspace-name']").fill("Asset library v2");
			await dialog.getByRole("button", { name: "Save" }).click();
			await dialog.waitFor({ state: "detached", ...T });
			await alex.waitForURL(new RegExp(`/${org}/w/asset-library-v2(/canvases/main)?$`), T);
			slug = "asset-library-v2";
			await until("the switcher shows the new name", () => alex.locator("[data-sidebar='left'] [data-context-switcher]").innerText(), (t) => t.includes("Asset library v2"));
			expect(await alex.title()).toContain("Asset library v2");
			// The canvas was not torn down for a rename.
			expect(await topCount(alex)).toBeGreaterThan(3);
			// It opens under its new address, and the list has the new name.
			await reload(alex);
			expect(await alex.locator("[data-sidebar='left'] [data-context-switcher]").innerText()).toContain("Asset library v2");
			const listed = await e2e.api<{ workspaces: { name: string; slug: string }[] }>("alex", `/v1/orgs/${e2e.seeded.org.id}/workspaces`);
			expect(listed.workspaces.map((w) => w.slug).sort()).toEqual(["asset-library-v2", "billing-portal"]);
			// A member cannot rename.
			await more(hannah, "settings");
			const hers = hannah.locator("[data-dialog='workspace-settings']");
			await hers.waitFor(T);
			expect(await hers.locator("input[name='workspace-name']").isDisabled()).toBe(true);
			expect(await hers.getByText("Archive workspace").count()).toBe(0);
			await hers.getByRole("button", { name: "Done" }).click();
		}),
		60_000,
	);

	test(
		"when the runner goes offline the banner shows and the canvas is read-only; it comes back by itself",
		journey("workspace-offline", pages, async () => {
			const count = await topCount(alex);
			const dot = alex.locator("[data-footer-status]");
			expect(await dot.getAttribute("data-footer-status")).toBe("ok");
			await e2e.stack.runner.stop();
			const banner = alex.getByRole("status").filter({ hasText: "offline, so this workspace is read-only" });
			await banner.waitFor(T);
			await alex.locator("[data-offline-banner]").waitFor(T);
			expect(await banner.innerText()).toContain("northport-gpu-01");
			// The canvas says so itself, top centre (the banner above stays as it is).
			await until("the canvas is read-only", () => canvasStatus(alex), (t) => t.includes("Computer offline, read-only"));
			expect(await tools(alex).locator("[data-tool='add']").isDisabled()).toBe(true);
			// The canvas menu's Add entries are off too; Select all and Fit to screen still work.
			// A spot of the board itself, clear of blocks and of what floats over it (the projects rail, the chat).
			const free = await alex.evaluate(() => {
				const surface = document.querySelector("[data-view='canvas'] [data-canvas-surface]")!;
				const frame = surface.getBoundingClientRect();
				for (let y = frame.bottom - 40; y > frame.top + 40; y -= 30) {
					for (let x = frame.left + 120; x < frame.right - 40; x += 30) {
						if ([[0, 0], [-16, -16], [16, 16]].every(([dx, dy]) => document.elementFromPoint(x + dx!, y + dy!) === surface)) return { x, y };
					}
				}
				return null;
			});
			expect(free).not.toBeNull();
			await alex.mouse.click(free!.x, free!.y, { button: "right" });
			const menu = alex.getByRole("menu", { name: "Canvas" });
			await menu.waitFor(T);
			const entry = (command: string) => menu.getByRole("menuitem").filter({ has: alex.locator(`[data-canvas-command='${command}']`) });
			for (const command of ["add-note", "add-link", "add-repo", "upload", "undo", "redo"]) expect(await entry(command).isDisabled()).toBe(true);
			for (const command of ["select-all", "fit"]) expect(await entry(command).isDisabled()).toBe(false);
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", timeout: 5000 });
			await until("the dot says the runner is away", () => dot.getAttribute("data-footer-status"), (t) => t === "danger");
			// What was on the canvas stays on screen, and cannot be moved.
			expect(await topCount(alex)).toBe(count);
			const fixed = await posOf(alex, thread);
			const box = await boxOf(byId(alex, thread));
			await drag(alex, { x: box.x + 100, y: box.y + 12 }, { x: box.x + 150, y: box.y + 52 });
			expect(await posOf(alex, thread)).toEqual(fixed);

			await e2e.stack.runner.start();
			await banner.waitFor({ state: "detached", timeout: 30_000 });
			await until("the canvas is editable again", () => tools(alex).locator("[data-tool='add']").isDisabled(), (disabled) => !disabled, 30_000);
			await until("no read-only pill", () => alex.locator("[data-canvas-status]").count(), (n) => n === 0, 30_000);
			await until("the status is healthy again", () => dot.getAttribute("data-footer-status"), (t) => t === "ok", 30_000);
			await addOnCanvas(tools(alex), "Note");
			await until("a block can be added again", () => topCount(alex), (n) => n === count + 1);
			await until("and reaches the other person", () => topCount(hannah), (n) => n === count + 1, 30_000);
		}),
		120_000,
	);

	test(
		"Archive from Settings returns to the list; the workspace is under Archived and its address says so",
		journey("workspace-archive", pages, async () => {
			await alex.goto(`${e2e.baseUrl}/${org}/w/billing-portal`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 20_000 });
			await more(alex, "settings");
			const dialog = alex.locator("[data-dialog='workspace-settings']");
			await dialog.waitFor(T);
			await dialog.getByRole("button", { name: "Archive", exact: true }).click();
			const confirm = alex.getByRole("dialog", { name: 'Archive "Billing portal"?' });
			await confirm.getByRole("button", { name: "Archive workspace" }).click();
			await alex.waitForURL(new RegExp(`/${org}$`), T);
			await toast(alex, "Archived").waitFor(T);

			await alex.locator(`[data-workspace='${slug}']`).waitFor(T);
			expect(await alex.locator("[data-workspace='billing-portal']").count()).toBe(0);
			await alex.locator("[data-archived] > summary").click();
			const archived = alex.locator("[data-archived-list] li");
			await archived.first().waitFor(T);
			expect(await archived.count()).toBe(1);
			expect(await archived.first().innerText()).toContain("Billing portal");

			await alex.goto(`${e2e.baseUrl}/${org}/w/billing-portal`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-workspace-state='archived']").waitFor(T);
			expect(await alex.locator("[data-canvas]").count()).toBe(0);
		}),
		60_000,
	);
});

test("the frame logged no errors", () => {
	// Requests the pages handle on purpose (a runner that is offline) are logged by the browser as failed resources.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
