import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until, addOnCanvas } from "./harness.ts";
import { blockWith, boxOf, byId, CANVAS_READY, drag, idOf, journey, keepShot, openCanvas, posOf, rememberCanvas, selectionOf, setRole, sidebarView, toast, topCount, viaPalette } from "./helpers.ts";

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
/** Controls of the view that the minimised chat lies over (there should be none). */
const covered = (page: Page) =>
	page.locator("[data-content]").evaluate((content) => {
		const hit: string[] = [];
		const floats = [...document.querySelectorAll("[data-chat-window]")];
		for (const float of floats) {
			const a = float.getBoundingClientRect();
			for (const el of content.querySelectorAll("button, a, input, select, textarea, [role='tab'], [role='combobox'], [role='group'], [role='toolbar'], [role='status']")) {
				// Blocks move under everything that floats on the canvas; the canvas's own controls are what counts.
				if (floats.some((other) => other.contains(el)) || el.closest("[data-canvas-layer]")) continue;
				// What is shown of it: a control scrolled out of its pane is not under anything.
				const b = { ...el.getBoundingClientRect().toJSON() } as { left: number; right: number; top: number; bottom: number };
				for (let box = el.parentElement; box && box !== content.parentElement; box = box.parentElement) {
					const style = getComputedStyle(box);
					if (style.overflowX === "visible" && style.overflowY === "visible") continue;
					const clip = box.getBoundingClientRect();
					b.left = Math.max(b.left, clip.left);
					b.right = Math.min(b.right, clip.right);
					b.top = Math.max(b.top, clip.top);
					b.bottom = Math.min(b.bottom, clip.bottom);
				}
				if (b.right - b.left <= 0 || b.bottom - b.top <= 0) continue;
				if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) hit.push(`${float.getAttribute("aria-label")} over ${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}"`);
			}
		}
		return hit;
	});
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

			// Back on the list it is there, next to the seeded one.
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
		"the sidebar sits beside the board and hides; a canvas tab's chat is a box floating at the bottom right that resizes, opens and closes, at any width but a phone's; both stay that way across a reload",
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

			// A wide window: a canvas tab's chat is a box floating at the bottom right, over the canvas, which keeps the whole row. The workspace's own canvas has none.
			expect(await alex.locator("[data-chat-window]").count()).toBe(0);
			const sheetMade = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${workspaceId}/sheets`, { json: { name: "Chat box", kind: "canvas" } });
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}/canvases/${sheetMade.id}`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-canvas]").first().waitFor(T);
			await addOnCanvas(alex.getByRole("toolbar", { name: "Canvas tools" }), "Note");
			await alex.locator("[data-canvas] [data-bid]").first().waitFor(T);
			await alex.keyboard.press("Escape");
			const box = alex.locator("[data-chat-window='open'][data-chat-floating]");
			await box.waitFor(T);
			expect(await alex.locator("[data-chat-docked]").count()).toBe(0);
			expect(await box.evaluate((el) => [el.tagName, el.getAttribute("aria-label")])).toEqual(["ASIDE", "Chat"]);
			const frame = await boxOf(alex.locator("[data-content-frame]"));
			const open = await boxOf(box);
			expect(Math.round(open.width)).toBe(460);
			expect(Math.round(frame.x + frame.width - (open.x + open.width))).toBe(12);
			// 12px over the bottom of the page, or over the board's strip of tabs where it has one; never up to the canvas's toolbar row.
			const strip = alex.locator("[data-board-dock]");
			const floor = (await strip.count()) ? (await boxOf(strip)).y : frame.y + frame.height;
			expect(Math.round(floor - (open.y + open.height))).toBe(12);
			expect(open.y).toBeGreaterThanOrEqual((await boxOf(alex.locator("[data-canvas-topbar]"))).y + 48);
			const withBox = await board();
			await keepShot(alex, "canvas-chat-box-open");
			// Its left edge resizes it (never under 320px); a double-click gives the default back. The width is kept for this browser.
			expect(await box.locator("[data-chat-resize]").evaluateAll((els) => els.map((el) => el.getAttribute("data-chat-resize")))).toEqual(["left"]);
			const grip = await boxOf(box.locator("[data-chat-resize='left']"));
			await drag(alex, { x: grip.x + 2, y: grip.y + 300 }, { x: grip.x + 2 - 80, y: grip.y + 300 });
			expect(Math.round((await boxOf(box)).width)).toBe(540);
			expect(await alex.evaluate(() => JSON.parse(localStorage.getItem("yard:frame") ?? "{}").chatSize)).toEqual({ dockWidth: 540 });
			await reload(alex);
			await box.waitFor(T);
			expect(Math.round((await boxOf(box)).width)).toBe(540);
			await drag(alex, { x: grip.x - 78, y: grip.y + 300 }, { x: grip.x + 800, y: grip.y + 300 });
			expect(Math.round((await boxOf(box)).width)).toBe(320);
			await box.locator("[data-chat-resize='left']").dblclick();
			expect(Math.round((await boxOf(box)).width)).toBe(460);
			expect(await alex.evaluate(() => JSON.parse(localStorage.getItem("yard:frame") ?? "{}").chatSize)).toBeUndefined();
			// A box has no rail: nothing in its head collapses it.
			expect(await box.locator("[data-chat-collapse]").count()).toBe(0);

			// Minimised, the box goes and the button at the corner of the page says what the agent is doing, and brings it back. The canvas is as wide either way.
			await box.locator("[data-chat-header]").getByRole("button", { name: "Minimise chat" }).click();
			const bar = alex.locator("[data-canvas-dock][data-chat-window='minimised'] [data-chat-bar]");
			await bar.waitFor(T);
			expect(Math.round((await board()).width)).toBe(Math.round(withBox.width));
			expect(await alex.locator("[data-sidebar='right']").count()).toBe(0);
			expect(await bar.getByRole("button").getAttribute("aria-label")).toMatch(/^Open chat: Sheet agent (is ready|is working|is waiting for your answer)/);
			expect(await covered(alex)).toEqual([]);
			await keepShot(alex, "canvas-chat-box-closed");
			// Closed from inside it, the focus is on the button that opens it again; opened, it is in the composer.
			expect(await bar.getByRole("button").evaluate((el) => el === document.activeElement)).toBe(true);
			await bar.getByRole("button", { name: /^Open chat/ }).click();
			await box.waitFor(T);
			await until("the composer has the focus", () => box.evaluate((el) => el.querySelector("[data-chat-composer-area]")?.contains(document.activeElement) ?? false), Boolean);
			// The head has one way to put it away, which says the shortcut. Escape in the box closes it; Ctrl+Shift+J closes and opens it too.
			expect(await box.locator("[data-chat-header]").getByRole("button", { name: /Minimise chat|Close chat/ }).count()).toBe(1);
			await alex.keyboard.press("Escape");
			await bar.waitFor(T);
			expect(await bar.getByRole("button").evaluate((el) => el === document.activeElement)).toBe(true);
			await alex.keyboard.press("Control+Shift+J");
			await box.waitFor(T);
			await alex.keyboard.press("Control+Shift+J");
			await bar.waitFor(T);
			await alex.keyboard.press("Control+Shift+J");
			await box.waitFor(T);
			// Closed, it keeps following its agent: a reply that comes while it is put away is counted on the button.
			await box.locator("textarea").fill("@@sleep 1500\n@@say Answered while the box was closed.");
			await box.locator("[aria-label='Message composer'] button[aria-label='Send']").click();
			await box.locator("[data-chat-message='user']").first().waitFor(T);
			await box.locator("[data-chat-header]").getByRole("button", { name: "Minimise chat" }).click();
			await bar.locator("[data-chat-unread]").waitFor({ timeout: 30_000 });
			expect(await bar.getByRole("button").getAttribute("aria-label")).toMatch(/, \d+ unread$/);
			await bar.getByRole("button").click();
			await box.locator("[data-chat-message='agent']", { hasText: "Answered while the box was closed." }).first().waitFor(T);

			// Under 1150px it is the same box, never wider than the window allows.
			await alex.setViewportSize({ width: 1100, height: 900 });
			const bar2 = bar.getByRole("button");
			if (!(await box.count())) await bar2.click();
			await box.waitFor(T);
			expect(await alex.locator("[data-chat-docked], [data-chat-sheet]").count()).toBe(0);
			expect((await boxOf(box)).width).toBeLessThanOrEqual(1100 - 24);
			await alex.setViewportSize({ width: 700, height: 900 });
			if (!(await box.count())) await bar2.click();
			await box.waitFor(T);
			const small = await boxOf(box);
			const smallFrame = await boxOf(alex.locator("[data-content-frame]"));
			await keepShot(alex, "canvas-chat-box-narrow");
			expect(small.x).toBeGreaterThanOrEqual(smallFrame.x + 11);
			expect(small.x + small.width).toBeLessThanOrEqual(smallFrame.x + smallFrame.width - 11);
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
			await alex.locator("[data-chat-side='bottom'][data-chat-docked]").waitFor(T);
			await alex.locator("[data-project-work]").waitFor(T);

			// Back to how a new browser has them, for the tests that follow.
			await alex.setViewportSize({ width: 1440, height: 900 });
			await alex.evaluate(() => localStorage.removeItem("yard:frame"));
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}/canvases/${sheetMade.id}`, { waitUntil: "domcontentloaded" });
			await sidebar.waitFor(T);
			await box.waitFor(T);
			expect(Math.round((await boxOf(box)).width)).toBe(460);
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
		}),
		60_000,
	);

	test(
		"the board has one toolbar row: the Canvas/List switch, the tools and the zoom at the right; its tabs are on a strip of their own along the bottom; it has no view tabs",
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
				expect(await page.locator("[data-view='canvas'] [data-canvas-topbar] [data-sheet-tabs]").count()).toBe(0);
				// The tabs: a 40px strip along the bottom, under the canvas.
				const [tabs, area] = [await boxOf(page.locator("[data-view='canvas'] [data-board-dock] [data-sheet-tabs]")), await boxOf(page.locator("[data-view='canvas'] [data-canvas-area]"))];
				expect(tabs.y).toBeGreaterThanOrEqual(area.y + area.height - 1);
				expect(Math.round((await boxOf(page.locator("[data-view='canvas'] [data-board-dock]"))).height)).toBe(40);
				await keepShot(page, "board-tabs-strip");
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

	// The project page is changing under another step of this work: this journey waits for it (it is not run until then).
	test.todo(
		"a project is a header with links to Files, Git and Apps over one page of sections, the opened spec lies over or beside that page, and Files and Git have a row with the way back",
		journey("workspace-project-page", pages, async () => {
			const page = await openCanvas(e2e, "alex", { width: 1440, height: 900 });
			try {
				await page.waitForSelector(CANVAS_READY, T);

				// A project: its header (title, status, the links to its views), then one page of sections. No tab bar, no board.
				const project = e2e.seeded.container!;
				const address = `${e2e.baseUrl}/${org}/w/${slug}/c/${project.slug}`;
				await page.goto(address, { waitUntil: "domcontentloaded" });
				const header = page.locator("[data-project-header]");
				await header.waitFor(T);
				const links = page.getByRole("navigation", { name: "Project views" });
				expect(await links.locator("[data-view-tab]").evaluateAll((els) => els.map((el) => el.getAttribute("data-view-tab")))).toEqual(["page", "files", "git", "apps", "ports"]);
				expect(await header.locator("[data-project-title]").innerText()).toBe("Bulk select for assets");
				expect(await header.locator("[data-status-pill]").count()).toBe(1);
				// The title and the links share the header's one line; none of the links is the open view on the page.
				const [title, linksBox, headerBox] = [await boxOf(header.locator("[data-project-title]")), await boxOf(links), await boxOf(header)];
				expect(Math.abs(title.y + title.height / 2 - (linksBox.y + linksBox.height / 2))).toBeLessThan(6);
				expect(title.x + title.width).toBeLessThanOrEqual(linksBox.x);
				expect(await links.locator("[aria-current='page']").count()).toBe(0);
				expect(await page.locator("[data-view='container']").getAttribute("data-project-view")).toBe("page");
				const sheet = page.locator("[data-view='container'] [data-project-page]");
				await sheet.waitFor(T);
				// The sections, in order, right under the header ("Made by this project" only shows once it made something).
				expect((await page.locator("[data-project-page] [data-project-section]").evaluateAll((els) => els.map((el) => el.getAttribute("data-project-section")))).slice(0, 3)).toEqual(["spec", "worktrees", "context"]);
				for (const section of ["spec", "worktrees", "context"]) await page.locator(`[data-project-section='${section}'] [data-list-section-toggle]`).waitFor(T);
				const sheetBox = await boxOf(sheet);
				expect(Math.abs(sheetBox.y - (headerBox.y + headerBox.height))).toBeLessThan(2);
				expect(await page.locator("[data-view-tabs], [data-view-tab='spec'], [data-view-tab='context'], [data-view-tab='progress']").count()).toBe(0);
				expect(await page.locator("[data-view='container'] [data-canvas], [data-container-canvas], [data-spec-overlay]").count()).toBe(0);
				expect(await page.locator("[data-view='container'] [data-view-row]").count()).toBe(0);
				// One bar with the next step: the Spec section's footer.
				expect(await page.locator("[data-spec-actions]").count()).toBe(1);
				expect(await page.locator("[data-project-section='spec'] [data-spec-actions]").count()).toBe(1);

				// The spec, opened: the page keeps its place and size, and the spec lies inside it, along its right edge
				// (760px beside the sections where the page is wide enough, the whole page otherwise).
				await page.locator("[data-project-section='spec'] [data-spec-open]").click();
				await page.waitForURL(/\?open=spec/, T);
				const opened = page.locator("[data-spec-opened='spec']");
				await opened.locator("[data-spec-pane] [data-spec-editor] .paper-doc h1").waitFor(T);
				expect(await boxOf(sheet)).toEqual(sheetBox);
				const [panel, variant] = [await boxOf(opened), await opened.locator("[data-spec-panel]").getAttribute("data-spec-panel")];
				expect(["side", "full"]).toContain(variant!);
				expect(Math.abs(panel.x + panel.width - (sheetBox.x + sheetBox.width))).toBeLessThan(2);
				expect(Math.abs(panel.y - sheetBox.y)).toBeLessThan(2);
				expect(Math.abs(panel.height - sheetBox.height)).toBeLessThan(2);
				if (variant === "side") {
					expect(Math.round(panel.width)).toBe(760);
					expect(sheetBox.width).toBeGreaterThanOrEqual(1240);
				} else {
					expect(Math.abs(panel.x - sheetBox.x)).toBeLessThan(2);
					expect(sheetBox.width).toBeLessThan(1240);
				}
				// An address from before the page had sections opens the same thing.
				await page.goto(`${address}?tab=spec`, { waitUntil: "domcontentloaded" });
				await page.waitForURL(/\?open=spec#spec$/, T);
				await opened.locator("[data-spec-pane] [data-spec-editor] .paper-doc h1").waitFor(T);
				await opened.locator("[data-spec-close]").click();
				await opened.waitFor({ state: "detached", ...T });
				await until("the address is the page's again", () => new URL(page.url()).search, (search) => search === "");
				expect(await boxOf(sheet)).toEqual(sheetBox);

				// Files and Git: the same header, its link marked beside Home (the way back) in one row, and no second row under it.
				const linked: [tab: string, name: string, ready: string][] = [
					["files", "Files", "[data-file-workbench]"],
					["git", "Git", "[data-git-view]"],
				];
				for (const [tab, name, ready] of linked) {
					await links.locator(`[data-view-tab='${tab}']`).click();
					await page.waitForURL(new RegExp(`\\?tab=${tab}`), T);
					await until(`the ${tab} link is the open view`, () => links.locator(`[data-view-tab='${tab}']`).getAttribute("aria-current"), (v) => v === "page");
					expect((await links.locator("[aria-current='page']").innerText()).trim()).toBe(name);
					await page.locator(`[data-view='container'] ${ready}`).waitFor(T);
					expect(await links.locator("[data-view-tab]").evaluateAll((els) => els.map((el) => el.getAttribute("data-view-tab")))).toEqual(["page", "files", "git", "apps", "ports"]);
					expect((await links.locator("[data-view-tab='page']").innerText()).trim()).toBe("Home");
					expect(await page.locator("[data-view='container'] [data-view-row]").count()).toBe(0);
					expect(await page.locator("[data-project-page], [data-view-tabs]").count()).toBe(0);
					await links.locator("[data-view-tab='page']").click();
					await sheet.waitFor(T);
					await until("the address is the page's again", () => new URL(page.url()).search, (search) => search === "");
				}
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
		"with the sidebar hidden and the chat minimised, the chat's button lies over no control of any view, on a wide window and on a phone",
		journey("workspace-sidebar-buttons", pages, async () => {
			// (A project's own views are another journey's subject: only that the frame holds around one.)
			const views: [path: string, ready: string][] = [
				["", CANVAS_READY],
				["/files?editor", "[data-file-workbench] :is([data-code-editor][data-ready='true'] .view-line, [data-workbench-md-preview])"],
				["?home", "[data-view='home'] [data-composer='start']"],
				["/projects", "[data-view='projects'] [data-projects-list]"],
				["/monitors", "[data-view='monitors'] [data-monitors-list]"],
				[`/c/${e2e.seeded.container!.slug}`, "[data-view='container']"],
			];
			for (const viewport of [
				{ width: 1440, height: 900 },
				{ width: 390, height: 844 },
			]) {
				const context = await e2e.context("alex", viewport);
				await rememberCanvas(e2e, context, "alex");
				const page = await context.newPage();
				await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`, { waitUntil: "domcontentloaded" });
				try {
					await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
					// A wide window starts with the sidebar beside the page; a phone has it behind ☰.
					if (viewport.width > 900) {
						await page.keyboard.press("Control+b");
						await page.locator("[data-sidebar='left']").waitFor({ state: "detached", ...T });
					}
					for (const [path, ready] of views) {
						if (path) await page.goto(`${e2e.baseUrl}/${org}/w/${slug}${path}`, { waitUntil: "domcontentloaded" });
						await page.waitForSelector(ready, { timeout: 20_000 });
						expect(await page.locator("[data-sidebar='left']").count()).toBe(0);
						await page.locator("[data-sidebar-open]").waitFor(T);
						// A chat opens with the page: a canvas's is put away; a project has its chat as a fixed column on a wide window, part of the page, not over it.
						const minimise = page.locator("[data-chat-window='open']:not([data-chat-pinned]) [data-chat-header]").getByRole("button", { name: "Minimise chat" });
						if (await minimise.count()) await minimise.click();
						expect({ view: path || "/", width: viewport.width, covered: await covered(page) }).toEqual({ view: path || "/", width: viewport.width, covered: [] });
					}
					// On a phone each opens over the view, and closes again: the drawer behind ☰, then the chat.
					if (viewport.width < 900) {
						await page.locator("[data-sidebar-open]").click();
						await page.locator("[data-projects-drawer] [data-sidebar-toggle] button").first().click();
						await page.locator("[data-projects-drawer]").waitFor({ state: "detached", ...T });
						// A canvas's chat is a sheet from its bar; a project switches between chat and work, and other pages have none.
						if (await page.locator("[data-chat-bar-phone] [data-chat-bar] button").count()) {
							await page.locator("[data-chat-bar-phone] [data-chat-bar] button").click();
							await page.locator("[data-chat-sheet] [data-chat-header]").getByRole("button", { name: "Close chat" }).click();
						}
						expect(await page.locator("[data-sidebar='right']").count()).toBe(0);
						expect(await page.locator("[data-place-bar]").count()).toBe(0);
					}
				} finally {
					await page.context().close();
				}
			}
		}),
		120_000,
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
		"the tabs' row shows both people on each side",
		journey("workspace-presence", pages, async () => {
			hannah = await openCanvas(e2e, "hannah");
			const here = (page: Page) => page.locator("[data-tab-strip] [data-presence-person]").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")!.replace(" (you)", "")).sort());
			for (const page of pages()) {
				await until("both avatars", () => here(page), (names) => JSON.stringify(names) === JSON.stringify(["Alex Kim", "Hannah Lee"]));
			}
			// When one leaves, the other's row says so: alone, no faces.
			await hannah.goto("about:blank");
			await until("alex alone", () => here(alex), (names) => names.length === 0);
			await hannah.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
			await hannah.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await until("hannah is back", () => here(alex), (names) => names.length === 2);
		}),
		60_000,
	);


	test(
		"People under More opens the share dialog: 'Can view' for the organization makes a member read-only; Editor for her gives it back",
		journey("workspace-share", pages, async () => {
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

	test(
		"the palette lists closed projects as closed, leaves New note and Open terminal out for a viewer, and signs out",
		journey("workspace-palette-roles", pages, async () => {
			const paletteOf = (page: Page) => page.getByRole("dialog", { name: "Search and run" });
			const searchFor = async (page: Page, query: string) => {
				await page.keyboard.press("Control+K");
				await paletteOf(page).waitFor(T);
				await paletteOf(page).getByRole("combobox", { name: /^Search / }).fill(query);
				return paletteOf(page);
			};
			const optionTitles = (page: Page) => paletteOf(page).locator("[role='option']").allInnerTexts();

			// A closed project is listed, marked as closed, and opens with Enter.
			const created = await e2e.api<{ id: string; slug: string; status: string; agentState: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Retired importer", instructions: "Retired importer. Write down what was found.", blockIds: [], repos: [] } });
			await until("the draft of Retired importer", () => e2e.api<{ status: string; agentState: string }>("alex", `/v1/containers/${created.id}`), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			await e2e.api("alex", `/v1/containers/${created.id}/close?force=true`, { method: "POST" });
			await alex.locator("[data-canvas]").first().click({ position: { x: 5, y: 5 } });
			let palette = await searchFor(alex, "retired");
			await until("the closed project is listed", () => palette.locator("[role='option'][aria-selected='true']").innerText().catch(() => ""), (row) => row.includes("Retired importer"));
			expect(await palette.locator("[role='option'][aria-selected='true']").innerText()).toContain("Closed");
			await alex.keyboard.press("Enter");
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}/c/${created.slug}`), T);
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });

			// An editor has New note and Open terminal; a viewer has neither.
			palette = await searchFor(hannah, "");
			let titles = await optionTitles(hannah);
			expect(titles.some((title) => title.includes("New note"))).toBe(true);
			expect(titles.some((title) => title.includes("Open terminal"))).toBe(true);
			await hannah.keyboard.press("Escape");
			await palette.waitFor({ state: "detached", ...T });
			await setRole(e2e, "hannah", "viewer");
			try {
				await reload(hannah);
				palette = await searchFor(hannah, "");
				titles = await optionTitles(hannah);
				expect(titles.some((title) => title.includes("New note"))).toBe(false);
				expect(titles.some((title) => title.includes("Open terminal"))).toBe(false);
				await hannah.keyboard.press("Escape");
				await palette.waitFor({ state: "detached", ...T });
			} finally {
				await setRole(e2e, "hannah", "editor");
				await reload(hannah);
			}

			// Sign out from the palette, as someone the later tests do not need. The account menu journey signed Sam's seeded session out: a new one.
			const sam = await e2e.open(null, "/signin");
			try {
				await sam.fill("form[data-page='signin'] input[name='email']", "sam@northport.dev");
				await sam.fill("form[data-page='signin'] input[name='password']", e2e.seeded.password);
				await sam.click("form[data-page='signin'] button[type='submit']");
				await sam.waitForURL((url) => url.pathname !== "/signin", T);
				await sam.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
				await sam.waitForSelector(CANVAS_READY, { timeout: 20_000 });
				await searchFor(sam, "sign out");
				await sam.keyboard.press("Enter");
				await sam.waitForURL((url) => url.pathname === "/signin", T);
			} finally {
				await sam.context().close();
			}
		}),
		180_000,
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
		"a workspace at its own CPU limit, then a busy machine, shows Under load on the bottom bar's status (its Computer tab says why) and Busy on the list; it stays editable",
		journey("workspace-load", pages, async () => {
			const shots = join(import.meta.dir, "..", "test-results", "screenshots", "workspace-load");
			const status = alex.locator("[data-footer-status]");
			const GB = 1024 ** 3;
			const idle = { cpuPercent: 12, load1: 0.4, memUsedBytes: 4 * GB, memTotalBytes: 16 * GB, diskUsedBytes: 50 * GB, diskTotalBytes: 500 * GB };
			const atLimit = { [workspaceId]: [{ container: null, cpuPercent: 195, cpuLimit: 2, memBytes: 1.1 * GB, memLimitBytes: 2 * GB }] };
			const card = alex.locator("[data-health-card]");
			const closeCard = async () => {
				await alex.keyboard.press("Escape");
				await card.waitFor({ state: "detached", ...T });
			};
			const openRunner = async () => {
				await until("the status says Under load", () => status.innerText(), (t) => t === "Under load", 60_000);
				await status.click();
				await card.getByRole("tab", { name: "Computer" }).click();
			};
			try {
				// The machine is idle; this workspace's box uses 1.95 of the 2 cores it may. Two snapshots in a row count.
				e2e.stack.runner.fakeLoad({ host: idle, boxes: atLimit });
				await until("the status warns", () => status.getAttribute("data-footer-status"), (t) => t === "warn", 60_000);
				expect(await status.innerText()).toBe("Under load");
				await alex.screenshot({ path: join(shots, "switcher-limits.png") });
				await openRunner();
				await card.locator("[data-health-load][data-load-source='limits']").waitFor(T);
				expect(await card.locator("[data-health-load]").innerText()).toContain("At its CPU limit");
				expect(await card.locator("[data-health-limits]").innerText()).toContain("1.95 / 2 cores");
				expect(await card.getByRole("button", { name: "Resources settings" }).count()).toBe(1);
				expect(await card.innerText()).toMatch(/Canvas and files\s+Editable/);
				await card.screenshot({ path: join(shots, "health-card-limits.png") });
				await closeCard();
				// Load is a warning: the canvas is not read-only.
				expect(await tools(alex).locator("[data-tool='add']").isEnabled()).toBe(true);

				// On the list only this workspace is busy; the other one on the same runner is online.
				const list = await e2e.open("alex", "/:org");
				const mine = list.locator(`[data-workspace='${slug}']`);
				await mine.waitFor(T);
				await until("the row says Busy", () => mine.innerText(), (t) => t.includes("Busy"));
				expect(await list.locator("[data-workspace='billing-portal']").innerText()).toContain("Nothing running");
				await mine.getByRole("link").screenshot({ path: join(shots, "workspace-card-busy.png") });

				// The machine at 98% CPU: three readings in a row, and every workspace on it.
				e2e.stack.runner.fakeLoad({ host: { ...idle, cpuPercent: 98 }, boxes: {} });
				await until("the other row turns Busy without a reload", () => list.locator("[data-workspace='billing-portal']").innerText(), (t) => t.includes("Busy"), 60_000);
				await alex.screenshot({ path: join(shots, "switcher-machine.png") });
				await openRunner();
				await card.locator("[data-health-load][data-load-source='machine']").waitFor({ timeout: 60_000 });
				expect(await card.locator("[data-health-load]").innerText()).toContain("High CPU");
				expect(await card.innerText()).toContain("The computer is busy");
				await card.screenshot({ path: join(shots, "health-card-machine.png") });
				await closeCard();

				// Below the threshold minus the margin, both go back.
				e2e.stack.runner.fakeLoad({ host: idle, boxes: {} });
				await until("the status is healthy again", () => status.getAttribute("data-footer-status"), (t) => t === "ok", 60_000);
				await until("the row is back to Nothing running", () => mine.innerText(), (t) => t.includes("Nothing running"), 30_000);
				await list.context().close();
			} finally {
				e2e.stack.runner.fakeLoad(null);
			}
		}),
		240_000,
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
