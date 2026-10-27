import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until, addOnCanvas } from "./harness.ts";
import { blockWith, boxOf, byId, CANVAS_READY, drag, idOf, journey, keepShot, openCanvas, posOf, rememberCanvas, selectionOf, setRole, showProjects, toast, topCount } from "./helpers.ts";

/**
 * The frame around the canvas: the workspace list, sidebars, history,
 * terminal, sharing, settings, presence and what happens when the runner
 * goes away. One journey; later tests build on earlier ones.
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
const SETTINGS_TABS = ["General", "Repositories", "Runner", "Resources", "Processes", "Projects", "Access", "Field access"];
const pages = () => [alex, hannah];
const tools = (page: Page) => page.getByRole("toolbar", { name: "Canvas tools" });
const canvasStatus = (page: Page) => page.locator("[data-canvas-status]").innerText().catch(() => "");
const footer = (page: Page, label: string | RegExp) => page.locator("footer").getByRole("button", { name: label });
const unsaved = (page: Page) => page.locator("[data-footer-unsaved]");
/** Controls of the view that the projects rail or the minimised chat lies over (there should be none). */
const covered = (page: Page) =>
	page.locator("[data-content]").evaluate((content) => {
		const hit: string[] = [];
		const floats = [...document.querySelectorAll("[data-projects-panel='rail'], [data-chat-window]")];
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
			// Its runner online and nothing running: Idle.
			await until("the row's status", () => card.innerText(), (text) => text.includes("Idle"));
			const text = await card.innerText();
			for (const part of ["Asset library", "northport-gpu-01", "1 repository", "1 project"]) expect(text).toContain(part);

			await alex.locator("[data-page='workspaces']").getByRole("button", { name: "Create workspace" }).click();
			const dialog = alex.locator("[data-dialog='new-workspace']");
			await dialog.waitFor(T);
			// The online runner is the choice; the offline one cannot be picked.
			const runners = dialog.getByRole("radiogroup", { name: "Runner" });
			await runners.getByText("northport-gpu-01").waitFor(T);
			expect(await runners.innerText()).toContain("yard-server-01");
			expect(await runners.innerText()).toContain("offline");
			await dialog.locator("input[name='workspace-name']").fill("Billing portal");
			await dialog.getByRole("button", { name: "Create workspace" }).click();
			// Set up on the runner, then it opens. (A browser that has not been here gets Home; the journeys' browsers ask for the board: `home.test.ts` has the first place.)
			await alex.waitForURL(new RegExp(`/${org}/w/billing-portal(/home)?$`), { timeout: 30_000 });
			// Home is the guide for a new workspace: ten rows, and nothing is on its board or in a repository yet.
			await alex.goto(`${e2e.baseUrl}/${org}/w/billing-portal/home`);
			await until("the guide's ten rows", () => alex.locator("[data-view='home'] [data-getting-started] [data-quick-start-row]").count(), (n) => n === 10, 30_000);
			for (const step of ["repo", "context", "work", "spec", "prototype", "investigate", "monitor", "numbers", "app"]) expect({ step, done: await alex.locator(`[data-quick-start-row='${step}']`).getAttribute("data-done") }).toEqual({ step, done: null });
			// Its (empty) board is one press away.
			await alex.locator("[data-quick-start-row='context']").getByRole("button").click();
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 30_000 });
			expect(await alex.locator("[data-top-nav] [data-context-switcher]").innerText()).toContain("Billing portal");
			expect(await alex.locator("footer [data-footer-runner]").innerText()).toContain("northport-gpu-01");
			// The runner in the footer is a button: the organisation's runners, this workspace's marked, and where they are managed.
			await alex.locator("footer [data-footer-runner] button").click();
			const runnerMenu = alex.getByRole("menu", { name: "Runners" });
			await runnerMenu.locator("[data-runner-row='yard-server-01'][data-online='false']").waitFor(T);
			expect(await runnerMenu.getByRole("menuitemradio", { checked: true }).innerText()).toContain("northport-gpu-01");
			for (const link of ["Workspace runner settings", "Manage runners", "Connect a runner"]) expect({ link, count: await runnerMenu.getByRole("menuitem", { name: link, exact: true }).count() }).toEqual({ link, count: 1 });
			// "Connect a runner" lands on the Runners page with the register dialog open, and the address clean.
			await runnerMenu.getByRole("menuitem", { name: "Connect a runner", exact: true }).click();
			await alex.waitForURL(new RegExp(`/${org}/runners$`), T);
			await alex.getByRole("dialog").locator("input").first().waitFor(T);
			await alex.goBack();
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 30_000 });
			expect(await topCount(alex)).toBe(0);
			expect(await tools(alex).locator("[data-tool='add']").isEnabled()).toBe(true);

			// Back on the list it is there, next to the seeded one.
			await alex.locator("[data-top-nav]").getByRole("link", { name: "Yard home" }).click();
			await alex.waitForURL(new RegExp(`/${org}$`), T);
			const created = alex.locator("[data-workspace='billing-portal'][data-status='ready']");
			await created.waitFor(T);
			await until("the new row's status", () => created.innerText(), (t) => t.includes("Idle"));
			expect(await alex.locator("[data-workspace]").count()).toBe(2);

			await card.getByRole("link").click();
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}$`), T);
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			thread = await idOf(alex, "support.northport.dev");
		}),
		90_000,
	);

	test(
		"the sidebar opens beside the board and collapses; on a wide window the chat is a column beside the page; under 1150px it stands on the bottom bar, opens, expands, resizes and minimises but never moves; both stay that way across a reload",
		journey("workspace-sidebars", pages, async () => {
			const board = () => boxOf(alex.locator("[data-canvas]").first());
			const chatBox = () => boxOf(alex.locator("[data-chat-window='open'], [data-chat-window='expanded']").first());
			// On the board the panel starts as a rail, beside the board; open, it is a column beside it and the board gets narrower.
			const rail = alex.locator("[data-projects-panel='rail']");
			await rail.waitFor(T);
			const before = await board();
			expect((await boxOf(rail)).x + (await boxOf(rail)).width).toBeLessThanOrEqual(before.x + 1);
			await rail.getByRole("button", { name: "Show the sidebar" }).click();
			const panel = alex.locator("[data-projects-panel='open']");
			await panel.waitFor(T);
			const opened = await board();
			const column = await boxOf(panel);
			expect(column.x + column.width).toBeLessThanOrEqual(opened.x + 1);
			expect(opened.width).toBeLessThan(before.width);
			expect(await alex.locator("[data-floating]").count()).toBe(0);
			// Collapse in its head row, and the keyboard (Ctrl+B), switch it.
			await panel.getByRole("button", { name: "Collapse" }).click();
			await rail.waitFor(T);
			await alex.locator("[data-canvas]").first().click({ position: { x: 600, y: 300 } });
			await alex.keyboard.press("Control+b");
			await panel.waitFor(T);

			// A wide window: the chat is a column at the right of the page, 360px wide, and the board ends where it starts.
			const column2 = alex.locator("[data-chat-window='open'][data-chat-docked]");
			await column2.waitFor(T);
			const docked = await boxOf(column2);
			expect(Math.round(docked.width)).toBe(360);
			expect(Math.round(docked.x + docked.width)).toBe(1440);
			const beside = await board();
			expect(beside.x + beside.width).toBeLessThanOrEqual(docked.x + 1);
			expect(await alex.locator("[data-content]").evaluate((el) => Math.round(parseFloat(getComputedStyle(el).getPropertyValue("--chat-cover"))))).toBe(0);
			// Its left edge resizes it (never under 320px); a double-click gives the default back. The width is kept for this browser.
			expect(await column2.locator("[data-chat-resize]").evaluateAll((els) => els.map((el) => el.getAttribute("data-chat-resize")))).toEqual(["left"]);
			const grip = await boxOf(column2.locator("[data-chat-resize='left']"));
			await drag(alex, { x: grip.x + 2, y: grip.y + 300 }, { x: grip.x + 2 - 80, y: grip.y + 300 });
			expect(Math.round((await boxOf(column2)).width)).toBe(440);
			expect(await alex.evaluate(() => JSON.parse(localStorage.getItem("yard:workspace-frame") ?? "{}").chatSize)).toEqual({ dockWidth: 440 });
			await drag(alex, { x: grip.x - 78, y: grip.y + 300 }, { x: grip.x + 600, y: grip.y + 300 });
			expect(Math.round((await boxOf(column2)).width)).toBe(320);
			await column2.locator("[data-chat-resize='left']").dblclick();
			expect(Math.round((await boxOf(column2)).width)).toBe(360);
			// Minimised, the column goes and the board takes its room; the chat button in the bottom bar brings it back.
			await column2.locator("[data-chat-header]").getByRole("button", { name: "Minimise chat" }).click();
			await alex.locator("[data-canvas-dock] [data-chat-window='minimised'] [data-chat-bar]").waitFor(T);
			expect((await board()).width).toBeGreaterThan(beside.width + 300);
			await alex.locator("[data-canvas-dock] [data-chat-bar]").getByRole("button", { name: /^Open chat/ }).click();
			await column2.waitFor(T);

			// Under 1150px there is no room for a column: the chat stands on the bottom edge of the page at the right, open: 440px wide. The bar with the chat button is not there meanwhile.
			await alex.setViewportSize({ width: 1100, height: 900 });
			const chat = alex.locator("[data-chat-window='open']:not([data-chat-docked])");
			await chat.waitFor(T);
			const dock = await boxOf(alex.locator("[data-content-frame]"));
			const start = await chatBox();
			expect(Math.round(start.width)).toBe(440);
			expect(Math.round(start.height)).toBe(480);
			expect(await alex.locator("[data-canvas-dock], [data-chat-bar]").count()).toBe(0);
			const cover = () => alex.locator("[data-content]").evaluate((el) => Math.round(parseFloat(getComputedStyle(el).getPropertyValue("--chat-cover"))));
			expect(await cover()).toBe(456);
			// The board's tabs are on the strip along the bottom, and stop short of the panel.
			const boardTabs = await boxOf(alex.locator("[data-board-dock] [data-dock-boards]"));
			expect(boardTabs.x + boardTabs.width).toBeLessThanOrEqual(start.x + 1);
			expect(Math.abs(start.y + start.height - (dock.y + dock.height))).toBeLessThanOrEqual(1);
			expect(dock.x + dock.width - (start.x + start.width)).toBeLessThanOrEqual(16);
			// Its head does not move it.
			const head = await boxOf(chat.locator("[data-chat-header]"));
			await drag(alex, { x: head.x + 60, y: head.y + head.height / 2 }, { x: head.x - 100, y: head.y - 120 });
			expect(await chatBox()).toEqual(start);
			// Expanded: 640px wide, from just under the toolbar row down to the bottom edge.
			await chat.locator("[data-chat-header]").getByRole("button", { name: "Expand chat" }).click();
			const expanded = alex.locator("[data-chat-window='expanded']");
			await expanded.waitFor(T);
			const wide = await chatBox();
			const row = await boxOf(alex.locator("[data-canvas-topbar]"));
			expect(Math.round(wide.width)).toBe(640);
			expect(wide.y).toBeGreaterThanOrEqual(row.y + row.height);
			expect(wide.y - (row.y + row.height)).toBeLessThanOrEqual(12);
			expect(Math.abs(wide.y + wide.height - (dock.y + dock.height))).toBeLessThanOrEqual(1);
			await reload(alex);
			await expanded.waitFor(T);
			await expanded.locator("[data-chat-header]").getByRole("button", { name: "Shrink chat" }).click();
			await chat.waitFor(T);
			expect(await chatBox()).toEqual(start);

			// It resizes by its left edge, its top edge and its top-left corner; its bottom-right corner stays where it is.
			const right = start.x + start.width;
			const bottom = start.y + start.height;
			const size = async () => {
				const box = await chatBox();
				expect(Math.abs(box.x + box.width - right)).toBeLessThanOrEqual(1);
				expect(Math.abs(box.y + box.height - bottom)).toBeLessThanOrEqual(1);
				return [Math.round(box.width), Math.round(box.height)];
			};
			const handle = (part: "left" | "top" | "corner") => chat.locator(`[data-chat-resize='${part}']`);
			const pull = async (part: "left" | "top" | "corner", dx: number, dy: number) => {
				const box = await boxOf(handle(part));
				// The corner is grabbed inside the window's rounded corner (12px), where a pointer can reach it.
				const inset = part === "corner" ? 6 : 2;
				const from = { x: box.x + Math.min(inset, box.width / 2), y: part === "left" ? box.y + box.height / 2 : box.y + Math.min(inset, box.height / 2) };
				if (part === "top") from.x = box.x + box.width / 2;
				await alex.mouse.move(from.x, from.y);
				await alex.mouse.down();
				await alex.mouse.move(from.x + dx, from.y + dy, { steps: 8 });
				await alex.mouse.up();
			};
			expect(await Promise.all((["left", "top", "corner"] as const).map((part) => handle(part).getAttribute("aria-label")))).toEqual(["Resize chat width", "Resize chat height", "Resize chat"]);
			await pull("left", -60, 0);
			expect(await size()).toEqual([500, 480]);
			// The room the canvas keeps free follows the width.
			expect(await cover()).toBe(516);
			expect(await covered(alex)).toEqual([]);
			await pull("top", 0, -40);
			expect(await size()).toEqual([500, 520]);
			await pull("corner", 80, 100);
			expect(await size()).toEqual([420, 420]);
			// Never smaller than 320 by 320, never larger than the frame.
			await pull("corner", 600, 600);
			expect(await size()).toEqual([320, 320]);
			await pull("corner", -3000, -3000);
			const frame = await boxOf(alex.locator("[data-content]"));
			const largest = await size();
			expect(largest).toEqual([Math.round(frame.width) - 16, Number(await handle("top").getAttribute("aria-valuemax"))]);
			expect(largest[1]!).toBeGreaterThan(700);
			expect((await chatBox()).y).toBeGreaterThanOrEqual(0);
			await pull("corner", 3000, 3000);
			await pull("corner", -100, -60);
			expect(await size()).toEqual([420, 380]);
			// The size is kept for this browser.
			expect(await alex.evaluate(() => JSON.parse(localStorage.getItem("yard:workspace-frame") ?? "{}").chatSize)).toEqual({ width: 420, height: 380 });
			await reload(alex);
			await chat.waitFor(T);
			expect(await size()).toEqual([420, 380]);
			// The keyboard: each handle takes focus, and the arrows move its edge by 16px.
			await handle("left").focus();
			await alex.keyboard.press("ArrowLeft");
			expect(await size()).toEqual([436, 380]);
			expect(await handle("left").getAttribute("aria-valuenow")).toBe("436");
			await handle("top").focus();
			await alex.keyboard.press("ArrowUp");
			await alex.keyboard.press("ArrowUp");
			await alex.keyboard.press("ArrowDown");
			expect(await size()).toEqual([436, 396]);
			await handle("corner").focus();
			await alex.keyboard.press("ArrowRight");
			await alex.keyboard.press("ArrowDown");
			expect(await size()).toEqual([420, 380]);
			expect(await handle("corner").getAttribute("aria-valuetext")).toBe("420 by 380 pixels");
			// Expanded keeps its full height; only its left edge is there, and it changes the expanded width alone.
			await chat.locator("[data-chat-header]").getByRole("button", { name: "Expand chat" }).click();
			await expanded.waitFor(T);
			expect(await expanded.locator("[data-chat-resize]").evaluateAll((els) => els.map((el) => el.getAttribute("data-chat-resize")))).toEqual(["left"]);
			const wideBefore = await chatBox();
			expect(Math.round(wideBefore.width)).toBe(640);
			const edge = await boxOf(expanded.locator("[data-chat-resize='left']"));
			await drag(alex, { x: edge.x + 2, y: edge.y + edge.height / 2 }, { x: edge.x + 2 - 80, y: edge.y + edge.height / 2 });
			const wideAfter = await chatBox();
			expect(Math.round(wideAfter.width)).toBe(720);
			expect(await cover()).toBe(736);
			expect(await covered(alex)).toEqual([]);
			expect([wideAfter.y, wideAfter.height]).toEqual([wideBefore.y, wideBefore.height]);
			await expanded.locator("[data-chat-header]").getByRole("button", { name: "Shrink chat" }).click();
			await chat.waitFor(T);
			expect(await size()).toEqual([420, 380]);
			// A double-click on a handle gives the default size back, expanded too.
			await handle("left").dblclick();
			expect(await size()).toEqual([440, 480]);
			expect(await alex.evaluate(() => JSON.parse(localStorage.getItem("yard:workspace-frame") ?? "{}").chatSize)).toBeUndefined();

			// Minimised it is one chat button at the right end of the bottom bar, which says what the agent is doing; that is kept too, and Ctrl+Shift+J opens it again.
			await chat.locator("[data-chat-header]").getByRole("button", { name: "Minimise chat" }).click();
			const bar = alex.locator("[data-canvas-dock] [data-chat-window='minimised'] [data-chat-bar]");
			await bar.waitFor(T);
			await reload(alex);
			await bar.waitFor(T);
			expect(await alex.locator("[data-sidebar='right']").count()).toBe(0);
			expect(await alex.locator("[data-canvas-dock] [data-chat-bar]").count()).toBe(1);
			expect(await bar.getByRole("button").getAttribute("aria-label")).toBe("Open chat: Workspace agent is ready");
			expect(await bar.innerText()).toContain("Ready");
			const button = await boxOf(bar);
			expect(dock.x + dock.width - (button.x + button.width)).toBeLessThanOrEqual(16);
			expect(await cover()).toBe(0);
			await alex.keyboard.press("Control+Shift+J");
			await chat.waitFor(T);
			// The header has one way to put it away: its ×, which says the shortcut. Ctrl+Shift+J minimises too.
			expect(await chat.locator("[data-chat-header]").getByRole("button", { name: /Minimise chat|Close chat/ }).count()).toBe(1);
			expect(await chat.locator("[data-chat-header]").getByRole("button", { name: "Minimise chat" }).getAttribute("data-tip")).toMatch(/^Minimise chat \(.+J\)$/);
			await alex.keyboard.press("Control+Shift+J");
			await bar.waitFor(T);
			await alex.keyboard.press("Control+Shift+J");
			await chat.waitFor(T);
			// The bar's button opens it too.
			await chat.locator("[data-chat-header]").getByRole("button", { name: "Minimise chat" }).click();
			await bar.getByRole("button", { name: /^Open chat/ }).click();
			await chat.waitFor(T);

			// Back to how a new browser has them, for the tests that follow.
			await alex.setViewportSize({ width: 1440, height: 900 });
			await alex.evaluate(() => localStorage.removeItem("yard:workspace-frame"));
			await reload(alex);
			await rail.waitFor(T);
			await column2.waitFor(T);
			expect(Math.round((await boxOf(column2)).width)).toBe(360);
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
		"the sidebar sits beside the board, the files and a project alike; collapsing it holds on every page and across a reload; its rail has Home, Files, the boards and the lower places, no projects",
		journey("workspace-sidebar-pins", pages, async () => {
			const wide = { width: 1440, height: 900 };
			const page = await openCanvas(e2e, "alex", wide);
			try {
				await page.waitForSelector(CANVAS_READY, T);
				// A new browser: a rail beside the board.
				const rail = page.locator("[data-projects-panel='rail']");
				await rail.waitFor(T);
				const [railBox, railCanvas] = [await boxOf(rail), await boxOf(page.locator("[data-canvas]").first())];
				expect(railBox.x + railBox.width).toBeLessThanOrEqual(railCanvas.x + 1);
				await showProjects(page, "sidebar");
				const open = await boxOf(page.locator("[data-projects-panel='open']"));
				const canvas = await boxOf(page.locator("[data-canvas]").first());
				expect(open.x + open.width).toBeLessThanOrEqual(canvas.x + 1);

				// Opened on the board, it is open beside a project's page too, at the same place and width.
				const project = e2e.seeded.container!;
				await page.goto(`${e2e.baseUrl}/${org}/w/${slug}/c/${project.slug}`, { waitUntil: "domcontentloaded" });
				const beside = page.locator("[data-projects-panel='open']");
				await beside.waitFor(T);
				const [list, content] = [await boxOf(beside), await boxOf(page.locator("[data-content]"))];
				expect({ x: list.x, width: list.width }).toEqual({ x: open.x, width: open.width });
				expect(list.x + list.width).toBeLessThanOrEqual(content.x + 1);
				// Collapsed there, it is collapsed on the board and the files too, also after a reload.
				await beside.getByRole("button", { name: "Collapse" }).click();
				await rail.waitFor(T);
				await page.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
				await page.waitForSelector(CANVAS_READY, T);
				await rail.waitFor(T);
				// The bare /files is the Files panel beside the sidebar, on Home.
				await page.goto(`${e2e.baseUrl}/${org}/w/${slug}/files`, { waitUntil: "domcontentloaded" });
				await page.locator("[data-files-panel-body]").waitFor(T);
				await rail.waitFor(T);
				await page.reload({ waitUntil: "domcontentloaded" });
				await rail.waitFor(T);
				// The rail has Home and Files, a board, and Monitors, Insights, Apps and Feedback, each an icon, and the foot's rows; no project is in it.
				expect(await rail.locator("[data-sidebar-nav]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-nav")))).toEqual(["home", "files", "board", "monitors", "insights", "apps", "feedback"]);
				expect(await rail.locator("[data-sidebar-foot]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-foot")))).toEqual(["repositories", "people", "settings"]);
				expect(await rail.locator("[data-rail-project], [data-container-row]").count()).toBe(0);
				// Files is a toggle for its panel: pressed while the panel is open; Monitors is marked once it is open.
				await page.locator("[data-files-panel-body]").waitFor(T);
				expect(await rail.locator("[data-sidebar-nav='files']").getAttribute("aria-pressed")).toBe("true");
				await rail.locator("[data-sidebar-nav='monitors']").click();
				await page.locator("[data-view='monitors']").waitFor(T);
				expect(await rail.locator("[aria-current='page']").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-nav")))).toEqual(["monitors"]);
				await rail.locator("[data-sidebar-nav='files']").click();
				await page.locator("[data-files-panel-body]").waitFor({ state: "detached", ...T });
				expect(await rail.locator("[data-sidebar-nav='files']").getAttribute("aria-pressed")).toBe("false");
				// A project marks the board it belongs to (filled; the page is the project's, not the board's).
				await page.goto(`${e2e.baseUrl}/${org}/w/${slug}/c/${project.slug}`, { waitUntil: "domcontentloaded" });
				await page.locator("[data-view='container']").waitFor(T);
				await until("its board is marked", () => rail.locator("[data-sidebar-nav='board']").first().evaluate((el) => el.classList.contains("bg-accent")), Boolean);
				expect(await rail.locator("[aria-current='page']").count()).toBe(0);
				await rail.locator("[data-sidebar-nav='board']").click();
				await page.waitForSelector(CANVAS_READY, T);
			} finally {
				await page.context().close();
			}
		}),
		90_000,
	);

	test(
		"with the sidebar collapsed and the chat minimised, the rail and the chat's button lie over no control of any view, on a wide window and on a phone",
		journey("workspace-sidebar-buttons", pages, async () => {
			// (A project's own views are another journey's subject: only that the frame holds around one.)
			const views: [path: string, ready: string][] = [
				["", CANVAS_READY],
				["/files?editor", "[data-file-workbench] :is([data-code-editor][data-ready='true'] .view-line, [data-workbench-md-preview])"],
				["/home", "[data-view='home'] [data-composer='work']"],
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
					// A wide window starts with the chat open; a phone with it minimised.
					if (viewport.width > 900) await page.locator("[data-chat-header]").getByRole("button", { name: "Minimise chat" }).click();
					for (const [path, ready] of views) {
						if (path) await page.goto(`${e2e.baseUrl}/${org}/w/${slug}${path}`, { waitUntil: "domcontentloaded" });
						await page.waitForSelector(ready, { timeout: 20_000 });
						// Collapsed where it was open (beside a project's page on a wide window).
						if (await page.locator("[data-projects-panel='open']").count()) await page.locator("[data-projects-panel='open']").getByRole("button", { name: "Collapse" }).click();
						// A phone has no rail: the tree is behind ☰ in the top bar.
						if (viewport.width >= 900) await page.locator("[data-projects-panel='rail']").waitFor(T);
						else expect(await page.locator("[data-projects-panel]").count()).toBe(0);
						// A project has its chat as a fixed column on a wide window: there it is part of the page, not over it.
						await page.locator("[data-chat-window='minimised'], [data-chat-window][data-chat-pinned]").first().waitFor(T);
						expect({ view: path || "/", width: viewport.width, covered: await covered(page) }).toEqual({ view: path || "/", width: viewport.width, covered: [] });
					}
					// On a phone each opens over the view, and closes again: the tree behind ☰, then the chat.
					if (viewport.width < 900) {
						await page.locator("[data-sidebar-open]").click();
						await page.locator("[data-projects-panel='drawer'] [data-sidebar-toggle] button").click();
						await page.locator("[data-projects-panel='drawer']").waitFor({ state: "detached", ...T });
						await page.locator("[data-chat-bar-phone] [data-chat-bar] button").click();
						await page.locator("[data-chat-sheet] [data-chat-header]").getByRole("button", { name: "Close chat" }).click();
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
		"moving a block shows 1 unsaved; Save with a message puts it on top of the history; Revert moves the block back",
		journey("workspace-history", pages, async () => {
			// A clean start: everything the seed left unsaved is committed, so the next change is the only one.
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/history/save`, { json: { message: "Baseline" } });
			const base = await until("a clean history", history, (h) => h.dirty.length === 0 && !!h.head);
			const baseline = base.commits.find((commit) => commit.sha === base.head)!;
			await unsaved(alex).waitFor({ state: "detached", ...T });
			await footer(alex, new RegExp(`^${baseline.short} on main`)).waitFor(T);

			const start = await posOf(alex, thread);
			const box = await boxOf(byId(alex, thread));
			// Alt: exactly where the pointer puts it, not snapped to a neighbour.
			await alex.keyboard.down("Alt");
			await drag(alex, { x: box.x + 100, y: box.y + 12 }, { x: box.x + 140, y: box.y + 72 });
			await alex.keyboard.up("Alt");
			const moved = { x: start.x + 40, y: start.y + 60 };
			expect(await posOf(alex, thread)).toEqual(moved);
			await until("the unsaved chip", () => unsaved(alex).innerText().catch(() => ""), (t) => t.includes("1 unsaved"));

			await unsaved(alex).getByRole("button").click();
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
			await footer(alex, new RegExp(`^${after.commits[0]!.short} on main`)).click();
			const list = alex.getByRole("dialog", { name: "Workspace history" });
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
			await until("the block is back where it was", () => posOf(alex, thread), (p) => p.x === start.x && p.y === start.y);
			// Reverting is a new entry: nothing in the history is lost.
			const reverted = await until("the revert in the history", history, (h) => h.head !== after.head);
			expect(reverted.commits.some((commit) => commit.message === "Moved the support thread")).toBe(true);
			expect(reverted.commits.length).toBe(after.commits.length + 1);
		}),
		60_000,
	);

	test(
		"the terminal runs pwd in the workspace home and still shows it after a reload",
		journey("workspace-terminal", pages, async () => {
			await footer(alex, "Terminal").click();
			await alex.waitForSelector("[data-panel='terminal'] [data-terminal='workspace'] .xterm-rows", T);
			expect(await alex.locator("[data-panel='terminal'] [role='tab'][aria-selected='true']").innerText()).toBe("workspace");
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
			await reload(alex);
			await alex.waitForSelector("[data-panel='terminal'] [data-terminal='workspace'] .xterm-rows", T);
			await until("the earlier output after a reload", () => terminalText(alex), (t) => t.includes("ran-42") && t.includes(home!.trim()));
			await alex.locator("[data-panel='terminal']").getByRole("button", { name: "Close panel" }).click();
			await alex.waitForSelector("[data-panel]", { state: "detached", ...T });
		}),
		60_000,
	);

	test(
		"each top bar shows both people",
		journey("workspace-presence", pages, async () => {
			hannah = await openCanvas(e2e, "hannah");
			for (const page of pages()) {
				await until("both avatars", () => page.locator("[data-presence] [title]").evaluateAll((els) => els.map((el) => el.getAttribute("title")).sort()), (names) => JSON.stringify(names) === JSON.stringify(["Alex Kim", "Hannah Lee"]));
			}
			// When one leaves, the other's header says so.
			await hannah.goto("about:blank");
			await until("alex alone", () => alex.locator("[data-presence] [title]").evaluateAll((els) => els.map((el) => el.getAttribute("title"))), (names) => JSON.stringify(names) === JSON.stringify(["Alex Kim"]));
			await hannah.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
			await hannah.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await until("hannah is back", () => alex.locator("[data-presence] [title]").count(), (n) => n === 2);
		}),
		60_000,
	);

	test(
		"Invite opens the share dialog: 'Can view' for the organization makes a member read-only; Editor for her gives it back",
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
			await footer(hannah, "Terminal").waitFor(T);

			// "Invite" in the top bar opens the share dialog.
			await alex.locator("[data-top-nav] [data-invite] button").click();
			const dialog = alex.locator("[data-dialog='share']");
			await dialog.locator("[data-member='hannah@northport.dev']").waitFor(T);
			expect(await dialog.locator("[data-share-org-access]").getByRole("combobox").innerText()).toContain("Can edit");
			await choose(alex, "[data-share-org-access]", "Can view");
			await until("the organization's access", () => dialog.locator("[data-share-org-access]").getByRole("combobox").innerText(), (t) => t.includes("Can view"));

			await until("hannah's canvas is read-only", () => canvasStatus(hannah), (t) => t.includes("Read-only"));
			for (const tool of ["add"]) expect(await tools(hannah).locator(`[data-tool='${tool}']`).isDisabled()).toBe(true);
			await until("hannah has no Terminal", () => footer(hannah, "Terminal").count(), (n) => n === 0);
			const fixed = await posOf(hannah, thread);
			await move(hannah);
			expect(await posOf(hannah, thread)).toEqual(fixed);

			// Her own grant counts for more than the organization's.
			await choose(alex, "[data-member='hannah@northport.dev']", "Editor");
			await until("hannah can edit again", () => tools(hannah).locator("[data-tool='add']").isDisabled(), (disabled) => !disabled);
			expect(await hannah.locator("[data-canvas-status]").count()).toBe(0);
			await footer(hannah, "Terminal").waitFor(T);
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
		"Settings at the foot of the sidebar opens the workspace settings on General; the top bar has no gear",
		journey("workspace-settings-row", pages, async () => {
			expect(await alex.locator("[data-top-nav]").getByRole("button", { name: "Workspace settings" }).count()).toBe(0);
			const button = alex.locator("[data-sidebar='left'] [data-sidebar-foot='settings']");
			expect(await button.count()).toBe(1);
			await button.click();
			await alex.locator("[data-dialog='workspace-settings']").waitFor(T);
			expect(new URL(alex.url()).search).toBe("?settings=general");
			// Its tabs, in order.
			expect((await alex.locator("[data-dialog='workspace-settings']").getByRole("tab").allInnerTexts()).map((t) => t.trim())).toEqual(SETTINGS_TABS);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });
			expect(new URL(alex.url()).search).toBe("");
			// Repositories beside it opens the same dialog on its own tab.
			await alex.locator("[data-sidebar='left'] [data-sidebar-foot='repositories']").click();
			await alex.locator("[data-dialog='workspace-settings'] [data-settings-panel='repositories']").waitFor(T);
			expect(new URL(alex.url()).search).toBe("?settings=repositories");
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });
		}),
		60_000,
	);

	test(
		"the account panel at the top right: who is signed in, the organisation, your settings and the theme, and Sign out; the Settings menu beside it opens every scope's settings over the page; each goes where it says",
		journey("workspace-account-menu", pages, async () => {
			const menuOf = (page: Page) => page.getByRole("dialog", { name: "Account" });
			const open = async (page: Page) => {
				await page.locator("[data-top-nav] [data-account-menu]").click();
				await menuOf(page).waitFor(T);
				return menuOf(page);
			};
			const items = (menu: ReturnType<typeof menuOf>) => menu.locator("[data-account-item]").evaluateAll((els) => els.map((el) => el.getAttribute("data-account-item")));

			// The avatar is the last thing in the top bar.
			const last = await alex.locator("[data-top-nav] > div").last().locator("button").last().getAttribute("aria-label");
			expect(last).toBe("Account");
			let menu = await open(alex);
			const text = await menu.innerText();
			expect(text).toContain("Alex Kim");
			expect(text).toContain("alex@northport.dev");
			expect(text).toContain("Northport");
			// The organisation's links are in the Settings menu now, not here.
			expect(await items(menu)).toEqual(["profile", "email", "agents", "docs", "shortcuts", "feedback", "signout"]);

			// One top bar panel at a time.
			await alex.locator("[data-top-nav] [data-context-switcher]").click();
			await alex.locator("[data-nav-panel='context']").waitFor(T);
			await menuOf(alex).waitFor({ state: "detached", ...T });
			await alex.locator("[data-top-nav] [data-account-menu]").click();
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
				await alex.waitForURL((url) => url.pathname === `/${org}/w/${slug}` && url.searchParams.get("account") === tab, T);
				await alex.locator(`[data-dialog='account-settings'][data-account-tab='${tab}']`).waitFor(T);
				await alex.getByRole("button", { name: "Close account settings" }).click();
				await alex.locator("[data-dialog='account-settings']").waitFor({ state: "detached", ...T });
			}
			// Settings opens on this workspace's scope; its Organisation scope opens the organization's settings, a dialog over the workspace too, on General.
			const settingsMenu = (page: Page) => page.locator("[data-nav-panel='settings']");
			await alex.locator("[data-top-nav] [data-settings-menu]").click();
			await settingsMenu(alex).locator("[data-settings-entries='workspace']").waitFor(T);
			// Instance admin comes last, for its admins only.
			expect((await settingsMenu(alex).locator("[data-settings-scope]").evaluateAll((els) => els.map((el) => el.getAttribute("data-settings-scope")))).slice(0, 4)).toEqual(["workspace", "runner", "org", "account"]);
			expect(await settingsMenu(alex).locator("[data-settings-entry='workspace:general']").getAttribute("href")).toBe(`/${org}/w/${slug}?settings=general`);
			// "Find a setting" searches every scope.
			await alex.keyboard.type("theme");
			await settingsMenu(alex).locator("[data-settings-entry='account:appearance']").waitFor(T);
			await alex.keyboard.press("Escape");
			await settingsMenu(alex).waitFor({ state: "detached", ...T });
			await alex.locator("[data-top-nav] [data-settings-menu]").click();
			await settingsMenu(alex).locator("[data-settings-scope='org']").click();
			await settingsMenu(alex).locator("[data-settings-entry='org:general']").click();
			await alex.waitForURL((url) => url.pathname === `/${org}/w/${slug}` && url.searchParams.get("org-settings") === "general", T);
			await alex.locator("[data-dialog='org-settings'][data-org-settings-section='general'] [data-page='settings-general']").waitFor(T);
			await alex.getByRole("button", { name: "Close organization settings" }).click();
			await alex.locator("[data-dialog='org-settings']").waitFor({ state: "detached", ...T });
			await alex.waitForURL((url) => url.pathname === `/${org}/w/${slug}` && !url.searchParams.has("org-settings"), T);

			// The theme changes in place.
			menu = await open(alex);
			await menu.locator("[data-account-theme]").getByRole("radio", { name: "Dark" }).click();
			await until("the page is dark", () => alex.evaluate(() => document.documentElement.dataset.theme ?? ""), (theme) => theme === "dark");
			await menu.locator("[data-account-theme]").getByRole("radio", { name: "System" }).click();
			await alex.keyboard.press("Escape");
			await menuOf(alex).waitFor({ state: "detached", ...T });

			// A member who is not an admin of the organization has none of its admin sections, and no instance admin.
			await hannah.locator("[data-top-nav] [data-settings-menu]").click();
			await settingsMenu(hannah).locator("[data-settings-scope='org']").click();
			await settingsMenu(hannah).locator("[data-settings-entry='org:general']").waitFor(T);
			expect(await settingsMenu(hannah).locator("[data-settings-entry='org:usage']").count()).toBe(0);
			expect(await settingsMenu(hannah).locator("[data-settings-scope='admin']").count()).toBe(0);
			await hannah.keyboard.press("Escape");
			await settingsMenu(hannah).waitFor({ state: "detached", ...T });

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
			const palette = alex.getByRole("dialog", { name: "Command palette" });
			const search = palette.getByRole("combobox", { name: "Search commands" });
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
			expect(sections).toEqual(["Work", "Actions"]);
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
			await search.fill("workspace settings");
			const titles = await palette.locator("[role='option']").allInnerTexts();
			for (const tab of SETTINGS_TABS) expect({ tab, listed: titles.some((title) => title.includes(`Workspace settings: ${tab}`)) }).toEqual({ tab, listed: true });
			await search.fill("workspace settings runner");
			expect(await selectedRow()).toContain("Workspace settings: Runner");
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
			await openPalette();
			await search.fill("open questions");
			expect(await selectedRow()).toContain("Open questions");
			await alex.keyboard.press("Enter");
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}$`), T);
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			const note = await idOf(alex, "Open questions");
			await until("the note is selected", () => selectionOf(alex), (ids) => ids.length === 1 && ids[0] === note);

			// Quick actions: a new note in the middle of the canvas, and Write spec with the selection (here, the note).
			const before = await topCount(alex);
			await openPalette();
			await search.fill("new note");
			await alex.keyboard.press("Enter");
			await until("a note is added", () => topCount(alex), (n) => n === before + 1);
			await alex.keyboard.press("Escape");
			await openPalette();
			await search.fill("write spec");
			await alex.keyboard.press("Enter");
			// "Write spec" brings up the work composer (the board's bar, with a selection) on Work with "Create a spec first"
			// on, and what was selected on the board as a chip: no dialog.
			const spec = alex.locator("[data-work-dock='open'] [data-composer='work'], [data-board-request] [data-composer='work']").first();
			await spec.waitFor(T);
			await until("Work is the mode", () => spec.locator("[data-composer-mode-now]").getAttribute("data-composer-mode-now"), (mode) => mode === "work");
			expect(await spec.locator("[data-composer-spec-first]").getAttribute("data-composer-spec-first")).toBe("on");
			expect(await spec.locator("[data-composer-submit]").innerText()).toMatch(/^Start with a spec/);
			expect(await spec.locator(`[data-composer-chip='block:${note}']`).count()).toBe(1);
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
			await alex.waitForSelector("[data-panel='terminal'] [data-terminal='workspace'] .xterm-rows", T);
			await alex.locator("[data-panel='terminal']").getByRole("button", { name: "Close panel" }).click();
			await alex.waitForSelector("[data-panel]", { state: "detached", ...T });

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

			// In the chat composer too.
			await alex.locator("[data-sidebar='right']").getByRole("textbox", { name: "Message" }).click();
			await openPalette();
			await alex.keyboard.press("Escape");
			await palette.waitFor({ state: "detached", ...T });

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
			await alex.waitForSelector("[data-git-view]", { timeout: 20_000 });
			await openPalette();
			// Keyboard shortcuts: the hotkeys page of the docs.
			await search.fill("keyboard shortcuts");
			await alex.keyboard.press("Enter");
			await alex.waitForURL((url) => url.pathname === "/docs/reference/hotkeys", T);
			expect(await alex.locator("article").innerText()).toMatch(/command palette/i);
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}?sheet=`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });

			// A member who is not an admin of the organization finds no organization settings.
			await hannah.keyboard.press("Control+K");
			const hers = hannah.getByRole("dialog", { name: "Command palette" });
			await hers.waitFor(T);
			await hers.getByRole("combobox", { name: "Search commands" }).fill("organization settings");
			expect((await hers.locator("[role='option']").allInnerTexts()).some((title) => title.includes("Organization settings"))).toBe(false);
			await hannah.keyboard.press("Escape");
			await hers.waitFor({ state: "detached", ...T });

			// Not in a terminal: Ctrl+K is the shell's there.
			await footer(alex, "Terminal").click();
			await alex.waitForSelector("[data-panel='terminal'] [data-terminal='workspace'] .xterm-rows", T);
			await alex.locator("[data-terminal='workspace']").click();
			await until("the shell has the focus", () => alex.evaluate(() => document.activeElement?.classList.contains("xterm-helper-textarea") ?? false), Boolean);
			await alex.keyboard.press("Control+K");
			await alex.waitForTimeout(300);
			expect(await palette.count()).toBe(0);
			await alex.locator("[data-panel='terminal']").getByRole("button", { name: "Close panel" }).click();
			await alex.waitForSelector("[data-panel]", { state: "detached", ...T });
		}),
		120_000,
	);

	test(
		"the palette lists closed projects as closed, leaves New note and Open terminal out for a viewer, and signs out",
		journey("workspace-palette-roles", pages, async () => {
			const paletteOf = (page: Page) => page.getByRole("dialog", { name: "Command palette" });
			const searchFor = async (page: Page, query: string) => {
				await page.keyboard.press("Control+K");
				await paletteOf(page).waitFor(T);
				await paletteOf(page).getByRole("combobox", { name: "Search commands" }).fill(query);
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
			expect(await palette.locator("[role='option'][aria-selected='true']").innerText()).toContain("closed");
			await alex.keyboard.press("Enter");
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}/c/${created.slug}`), T);
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}?sheet=`, { waitUntil: "domcontentloaded" });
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
		"Settings renames the workspace: the top bar and the address follow",
		journey("workspace-rename", pages, async () => {
			await alex.locator("[data-sidebar='left'] [data-sidebar-foot='settings']").click();
			const dialog = alex.locator("[data-dialog='workspace-settings']");
			await dialog.waitFor(T);
			await dialog.locator("input[name='workspace-name']").fill("Asset library v2");
			await dialog.getByRole("button", { name: "Save" }).click();
			await dialog.waitFor({ state: "detached", ...T });
			await alex.waitForURL(new RegExp(`/${org}/w/asset-library-v2$`), T);
			slug = "asset-library-v2";
			await until("the top bar shows the new name", () => alex.locator("[data-top-nav]").innerText(), (t) => t.includes("Asset library v2"));
			expect(await alex.title()).toContain("Asset library v2");
			// The canvas was not torn down for a rename.
			expect(await topCount(alex)).toBeGreaterThan(3);
			// It opens under its new address, and the list has the new name.
			await reload(alex);
			expect(await alex.locator("[data-top-nav]").innerText()).toContain("Asset library v2");
			const listed = await e2e.api<{ workspaces: { name: string; slug: string }[] }>("alex", `/v1/orgs/${e2e.seeded.org.id}/workspaces`);
			expect(listed.workspaces.map((w) => w.slug).sort()).toEqual(["asset-library-v2", "billing-portal"]);
			// A member cannot rename.
			await hannah.locator("[data-sidebar='left'] [data-sidebar-foot='settings']").click();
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
			expect(await alex.locator("[data-footer-status]").innerText()).toContain("Connected");
			await e2e.stack.runner.stop();
			const banner = alex.getByRole("status").filter({ hasText: "offline, so this workspace is read-only" });
			await banner.waitFor(T);
			expect(await banner.innerText()).toContain("northport-gpu-01");
			// The canvas says so itself, top centre (the banner above stays as it is).
			await until("the canvas is read-only", () => canvasStatus(alex), (t) => t.includes("Runner offline, read-only"));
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
			for (const command of ["add-note", "add-link", "add-repo", "add-group", "add-tree", "upload", "organize", "undo", "redo"]) expect(await entry(command).isDisabled()).toBe(true);
			for (const command of ["select-all", "fit"]) expect(await entry(command).isDisabled()).toBe(false);
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", timeout: 5000 });
			expect(await alex.locator("[data-footer-status]").innerText()).toContain("Runner offline");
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
			expect(await alex.locator("[data-footer-status]").innerText()).not.toContain("offline");
			await addOnCanvas(tools(alex), "Note");
			await until("a block can be added again", () => topCount(alex), (n) => n === count + 1);
			await until("and reaches the other person", () => topCount(hannah), (n) => n === count + 1, 30_000);
		}),
		120_000,
	);

	test(
		"a workspace at its own CPU limit, then a busy machine, shows Under load in the footer and Busy on the list; it stays editable",
		journey("workspace-load", pages, async () => {
			const shots = join(import.meta.dir, "..", "test-results", "screenshots", "workspace-load");
			const status = alex.locator("[data-footer-status]");
			const GB = 1024 ** 3;
			const idle = { cpuPercent: 12, load1: 0.4, memUsedBytes: 4 * GB, memTotalBytes: 16 * GB, diskUsedBytes: 50 * GB, diskTotalBytes: 500 * GB };
			const atLimit = { [workspaceId]: [{ container: null, cpuPercent: 195, cpuLimit: 2, memBytes: 1.1 * GB, memLimitBytes: 2 * GB }] };
			try {
				// The machine is idle; this workspace's box uses 1.95 of the 2 cores it may. Two snapshots in a row count.
				e2e.stack.runner.fakeLoad({ host: idle, boxes: atLimit });
				await alex.locator("[data-footer-status][data-load-source='limits']").waitFor({ timeout: 60_000 });
				expect(await status.innerText()).toContain("Under load");
				await alex.screenshot({ path: join(shots, "footer-limits.png") });
				await status.getByRole("button").click();
				const card = alex.locator("[data-health-card]");
				await card.getByRole("tab", { name: "Runner" }).click();
				await card.locator("[data-health-load]").waitFor(T);
				expect(await card.locator("[data-health-load]").innerText()).toContain("At its CPU limit");
				expect(await card.locator("[data-health-limits]").innerText()).toContain("1.95 / 2 cores");
				expect(await card.getByRole("button", { name: "Resources settings" }).count()).toBe(1);
				expect(await card.innerText()).toMatch(/Canvas and files\s+Editable/);
				await card.screenshot({ path: join(shots, "health-card-limits.png") });
				await alex.keyboard.press("Escape");
				// Load is a warning: the canvas is not read-only.
				expect(await tools(alex).locator("[data-tool='add']").isEnabled()).toBe(true);

				// On the list only this workspace is busy; the other one on the same runner is online.
				const list = await e2e.open("alex", "/:org");
				const mine = list.locator(`[data-workspace='${slug}']`);
				await mine.waitFor(T);
				await until("the row says Busy", () => mine.innerText(), (t) => t.includes("Busy"));
				expect(await list.locator("[data-workspace='billing-portal']").innerText()).toContain("Idle");
				await mine.getByRole("link").screenshot({ path: join(shots, "workspace-card-busy.png") });

				// The machine at 98% CPU: three readings in a row, and every workspace on it.
				e2e.stack.runner.fakeLoad({ host: { ...idle, cpuPercent: 98 }, boxes: {} });
				await alex.locator("[data-footer-status][data-load-source='machine']").waitFor({ timeout: 60_000 });
				expect(await status.innerText()).toContain("Under load");
				await until("the other row turns Busy without a reload", () => list.locator("[data-workspace='billing-portal']").innerText(), (t) => t.includes("Busy"), 30_000);
				await alex.screenshot({ path: join(shots, "footer-machine.png") });
				await status.getByRole("button").click();
				await card.getByRole("tab", { name: "Runner" }).click();
				expect(await card.locator("[data-health-load]").innerText()).toContain("High CPU");
				expect(await card.innerText()).toContain("The runner's machine is busy");
				await card.screenshot({ path: join(shots, "health-card-machine.png") });
				await alex.keyboard.press("Escape");

				// Below the threshold minus the margin, both go back.
				e2e.stack.runner.fakeLoad({ host: idle, boxes: {} });
				await until("the footer is healthy again", () => status.innerText(), (t) => t.includes("Connected"), 60_000);
				await until("the row is Idle again", () => mine.innerText(), (t) => t.includes("Idle"), 30_000);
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
			await alex.locator("[data-sidebar='left'] [data-sidebar-foot='settings']").click();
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
