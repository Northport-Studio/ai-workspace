import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, blockAction, startE2E, until } from "./harness.ts";
import { byId, CANVAS_READY, grip, journey, openCanvas, posOf, selectionOf, showProjects, TOP, viaPalette, WIDE } from "./helpers.ts";

/**
 * Boards and their tabs (sheets): more canvases in one workspace. A board is a row of the sidebar; its tabs are along the
 * top of the board. Alex adds a tab, Hannah sees it arrive; a note of the first tab is shown on the new one (a mirror at a place of
 * its own, with the same text), and the tabs switch between them. A board only some people may open, set in its menu in the
 * sidebar. Then another board with a tab of its own, the same
 * tab as a list, the Pinned page with what is pinned on either board, and an icon for the board. One journey: each test builds on the one before.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let brief = "";
let dev = "";
/** Set to a directory to keep screenshots of the journey (`SHEETS_SHOTS=… bun test e2e/sheets.test.ts`). */
const SHOTS = process.env.SHEETS_SHOTS;

beforeAll(async () => {
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex", WIDE);
	hannah = await openCanvas(e2e, "hannah", WIDE);
	brief = e2e.seeded.blocks!.brief;
}, 120_000);
afterAll(() => e2e?.stop());

const both = () => [alex, hannah];
const tabs = (page: Page) => page.getByRole("tablist", { name: "Tabs of this board" });
/** A tab of the open board by its name (its own text, not the count of blocks the open one shows after it: "Tab 2" is a name, the first tab open is "Main" and "2"). */
const tab = (page: Page, name: string) => tabs(page).locator(`xpath=.//*[@role='tab'][normalize-space(text()[normalize-space()][1])='${name}']`);
const tabNames = (page: Page) => tabs(page).getByRole("tab").evaluateAll((els) => els.map((el) => [...el.childNodes].filter((node) => !(node instanceof Element && node.matches("[data-sheet-count]"))).map((node) => node.textContent).join("").trim()));
const shot = async (page: Page, name: string) => {
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
/** Shows a sheet by its tab and waits for its document. */
async function open(page: Page, name: string) {
	await tab(page, name).click();
	await until(`${name} is open`, () => tab(page, name).getAttribute("aria-selected"), (v) => v === "true");
	await page.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 15_000 });
}

/** Opens a board from its row in the sidebar. */
async function openBoard(page: Page, name: string) {
	const row = page.locator("[data-workspace-nav='open'] [data-nav-board]").filter({ hasText: name });
	await row.locator("[data-sidebar-nav='board']").click();
	await until(`board ${name} is open`, () => row.getAttribute("data-current"), (v) => v !== null);
	await page.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 15_000 });
}

describe("sheets", () => {
	test(
		"the workspace canvas is the first sheet; “+” adds one, which everyone sees at once, and its name sticks",
		journey("sheets-create", both, async () => {
			for (const page of both()) expect(await tabNames(page)).toEqual(["Main"]);
			await alex.locator("[data-sheet-tabs]").getByRole("button", { name: "New tab" }).click();
			// A new sheet opens, empty, named like a spreadsheet's; a double-click on its tab renames it.
			await until("it opens", () => tab(alex, "Tab 2").getAttribute("aria-selected"), (v) => v === "true");
			await tab(alex, "Tab 2").dblclick();
			const name = alex.locator("[data-sheet-rename]");
			await name.waitFor({ timeout: 10_000 });
			await name.fill("Dev");
			await name.press("Enter");
			await until("Hannah sees the new tab", () => tabNames(hannah), (names) => names.join() === "Main,Dev");
			await until("Alex is on it", () => tab(alex, "Dev").getAttribute("aria-selected"), (v) => v === "true");
			dev = (await tabs(alex).locator("[data-sheet-tab][data-active]").getAttribute("data-sheet-tab")) ?? "";
			await until("its address", () => new URL(alex.url()).searchParams.get("sheet"), (id) => id === dev);
			expect(dev).toMatch(/^sht_/);
			expect(await alex.locator(TOP).count()).toBe(0);
			await shot(alex, "sheets-new");

			// It lasts: a reload opens the same sheet from the address.
			await alex.reload();
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 20_000 });
			expect(await tab(alex, "Dev").getAttribute("aria-selected")).toBe("true");
			expect(await alex.locator(`[data-view='canvas'][data-sheet='${dev}']`).count()).toBe(1);
		}),
		120_000,
	);

	test(
		"“Show on sheet…” puts the same note on Dev at a place of its own; its text is one, its position is each sheet's",
		journey("sheets-mirror", both, async () => {
			await open(alex, "Main");
			await alex.waitForSelector(CANVAS_READY, { timeout: 15_000 });
			const before = await posOf(alex, brief);
			const at = await grip(byId(alex, brief));
			await alex.mouse.click(at.x, at.y);
			await blockAction(byId(alex, brief).getByRole("toolbar", { name: "Block actions" }), "Show on sheet…");
			await alex.getByRole("menu", { name: "Show on sheet" }).getByRole("menuitem", { name: "Dev", exact: true }).click();

			await open(alex, "Dev");
			const mirror = alex.locator(`${TOP}[data-kind='mirror']`).first();
			await mirror.waitFor({ timeout: 10_000 });
			await until("the note's text is shown", () => mirror.innerText(), (t) => t.includes("Bulk select"));
			expect(await mirror.locator("[data-block-badge]").innerText()).toBe("From Main");
			const mirrorId = (await mirror.getAttribute("data-bid"))!;

			// Moved on Dev, it stays where it was on the first sheet.
			const placed = await posOf(alex, mirrorId);
			const from = await grip(mirror);
			await alex.mouse.move(from.x, from.y);
			await alex.mouse.down();
			await alex.mouse.move(from.x + 160, from.y + 90, { steps: 8 });
			await alex.mouse.up();
			await until("moved on Dev", () => posOf(alex, mirrorId), (p) => Math.abs(p.x - placed.x - 160) < 30 && Math.abs(p.y - placed.y - 90) < 30);
			await shot(alex, "sheets-mirror");

			// Hannah, on the first sheet, edits the note: the text on Dev follows.
			await byId(hannah, brief).locator(".ProseMirror h2").dblclick();
			const pane = hannah.locator("[data-expand-pane] [role='dialog'] .ProseMirror");
			await pane.waitFor({ timeout: 10_000 });
			await pane.locator("h2").click();
			await hannah.keyboard.press("End");
			await hannah.keyboard.type(" across sheets");
			await until("Dev shows the edit", () => mirror.innerText(), (t) => t.includes("across sheets"), 15_000);
			await hannah.keyboard.press("Escape");
			expect(await posOf(hannah, brief)).toEqual(before);
		}),
		120_000,
	);

	test(
		"a mirror can be turned off on Dev alone; deleting it leaves the original",
		journey("sheets-hide", both, async () => {
			const mirror = alex.locator(`${TOP}[data-kind='mirror']`).first();
			const mirrorId = (await mirror.getAttribute("data-bid"))!;
			const at = await grip(mirror);
			await alex.mouse.click(at.x, at.y);
			await blockAction(mirror.getByRole("toolbar", { name: "Block actions" }), "Turn off on this sheet");
			await until("it is off", () => byId(alex, mirrorId).count(), (n) => n === 0);
			// "Show hidden" draws it again, faded, to turn it back on.
			await alex.getByRole("toolbar", { name: "Canvas tools" }).getByRole("button", { name: "Show hidden" }).click();
			await byId(alex, mirrorId).locator("[data-mirror-hidden]").waitFor({ timeout: 5000 });
			await shot(alex, "sheets-hidden");
			const again = await grip(byId(alex, mirrorId));
			await alex.mouse.click(again.x, again.y);
			await blockAction(byId(alex, mirrorId).getByRole("toolbar", { name: "Block actions" }), "Remove from this sheet…");
			await alex.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
			await until("gone from Dev", () => byId(alex, mirrorId).count(), (n) => n === 0);
			// The first sheet still has its note.
			expect(await byId(hannah, brief).count()).toBe(1);
			await open(alex, "Main");
			await alex.waitForSelector(`${TOP}[data-bid='${brief}']`, { timeout: 10_000 });
			await shot(alex, "sheets-tabs");
		}),
		120_000,
	);

	test(
		"a restricted board: hidden, with every tab of it, from people not on its list, and a block of it shown elsewhere is “No access” to them",
		journey("sheets-restricted", both, async () => {
			// A tab's menu has no "Access": who may open is set on the board, for all its tabs.
			await open(alex, "Dev");
			await tabs(alex).locator(`[data-sheet-tab='${dev}'] [data-sheet-menu-button]`).click();
			await alex.getByRole("menuitem", { name: "Rename" }).waitFor({ timeout: 5000 });
			expect(await alex.getByRole("menuitem", { name: "Access" }).count()).toBe(0);
			await alex.keyboard.press("Escape");

			await showProjects(alex, "boards");
			await showProjects(hannah, "boards");
			const nav = alex.locator("[data-workspace-nav='open']");
			const hers = () => hannah.locator("[data-workspace-nav='open'] [data-nav-board]").allInnerTexts();
			// The first board holds the workspace canvas, which everyone in the workspace can open: its menu has no "Access" either.
			await nav.locator("[data-nav-board]").first().hover();
			await nav.locator("[data-nav-board]").first().locator("[data-nav-board-menu]").click();
			await alex.getByRole("menuitem", { name: "Rename" }).waitFor({ timeout: 5000 });
			expect(await alex.getByRole("menuitem", { name: "Access" }).count()).toBe(0);
			await alex.keyboard.press("Escape");

			await nav.getByRole("button", { name: "New board" }).click();
			await nav.locator("[data-nav-board-rename]").fill("Leadership");
			await nav.locator("[data-nav-board-rename]").press("Enter");
			await until("the new board is the open one", () => nav.locator("[data-nav-board][data-current]").innerText().catch(() => ""), (t) => t.includes("Leadership"));
			await until("its one tab", () => tabNames(alex), (names) => names.join() === "Tab 1");
			const leadership = new URL(alex.url()).searchParams.get("sheet")!;
			await until("Hannah sees it while it is open to everyone", hers, (names) => names.some((n) => n.includes("Leadership")));

			// Access in the board's menu: only the people on its list. Hannah is not on it.
			const row = nav.locator("[data-nav-board]").filter({ hasText: "Leadership" });
			await row.hover();
			await row.locator("[data-nav-board-menu]").click();
			await alex.getByRole("menuitem", { name: "Access" }).click();
			const access = alex.getByRole("dialog", { name: 'Who can open "Leadership"' });
			await access.locator("[data-board-access-choice='restricted'] button").click();
			await access.locator("[data-board-members]").waitFor({ timeout: 10_000 });
			await shot(alex, "sheets-access");
			await access.getByRole("button", { name: "Done" }).click();
			await until("the board is gone for Hannah", hers, (names) => !names.some((n) => n.includes("Leadership")));
			await row.locator("[data-nav-board-locked]").waitFor({ timeout: 5000 });
			// A tab added to it afterwards is as closed as the board: nothing is set on the tab.
			await alex.locator("[data-sheet-tabs]").getByRole("button", { name: "New tab" }).click();
			await until("it opens", () => tab(alex, "Tab 2").getAttribute("aria-selected"), (v) => v === "true");
			const later = (await tabs(alex).locator("[data-sheet-tab][data-active]").getAttribute("data-sheet-tab"))!;
			await open(alex, "Tab 1");

			// A note of Leadership, shown on Dev.
			const doc = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `sheet:${e2e.seeded.workspace!.id}:${leadership}` });
			const secret = doc.add({ type: "note", x: 80, y: 80, title: "" }, "# Acquisition plan\n\nBuy Atlas.\n");
			await alex.locator(`${TOP}[data-bid='${secret}']`).waitFor({ timeout: 10_000 });
			const at = await grip(byId(alex, secret));
			await alex.mouse.click(at.x, at.y);
			await blockAction(byId(alex, secret).getByRole("toolbar", { name: "Block actions" }), "Show on sheet…");
			await alex.getByRole("menu", { name: "Show on sheet" }).getByRole("menuitem", { name: "Dev", exact: true }).click();
			doc.close();

			// Hannah on Dev: the mirror is there, and says nothing of what it shows.
			await open(hannah, "Dev");
			const mirror = hannah.locator(`${TOP}[data-kind='mirror']`).first();
			await mirror.locator("[data-mirror-placeholder='no-access']").waitFor({ timeout: 10_000 });
			expect(await mirror.innerText()).not.toContain("Acquisition");
			await shot(hannah, "sheets-no-access");
			// A link to either tab of the board opens the first sheet for her.
			for (const closed of [leadership, later]) {
				await hannah.goto(`${e2e.baseUrl}${new URL(hannah.url()).pathname}?sheet=${closed}`);
				await until("the first sheet instead", () => tab(hannah, "Main").getAttribute("aria-selected"), (v) => v === "true", 20_000);
			}
			// Alex, an owner, sees the source on Dev.
			await openBoard(alex, "Board");
			await open(alex, "Dev");
			await until("Alex sees it", () => alex.locator(`${TOP}[data-kind='mirror']`).first().innerText(), (t) => t.includes("Acquisition plan"));

			// The note is deleted on Leadership: Dev keeps a "Removed" placeholder in its place.
			const shown = (await alex.locator(`${TOP}[data-kind='mirror']`).first().getAttribute("data-bid"))!;
			await openBoard(alex, "Leadership");
			await open(alex, "Tab 1");
			const src = await grip(byId(alex, secret));
			await alex.mouse.click(src.x, src.y);
			await blockAction(byId(alex, secret).getByRole("toolbar", { name: "Block actions" }), "Delete…");
			await alex.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
			await until("gone from Leadership", () => byId(alex, secret).count(), (n) => n === 0);
			await openBoard(alex, "Board");
			await open(alex, "Dev");
			await byId(alex, shown).locator("[data-mirror-placeholder='removed']").waitFor({ timeout: 10_000 });
			expect(await byId(alex, shown).innerText()).not.toContain("Acquisition");
		}),
		120_000,
	);

	test(
		"a board in the sidebar has tabs of its own; its list selects what its canvas selects; Pinned lists the pins of every board and unpins them",
		journey("sheets-boards", both, async () => {
			// "+" beside Boards: a new board with one tab, its name ready to be typed. Everyone gets it in their sidebar.
			await showProjects(alex, "boards");
			await showProjects(hannah, "boards");
			const nav = alex.locator("[data-workspace-nav='open']");
			// Alex has the first board and Leadership, which Hannah cannot open.
			expect(await nav.locator("[data-nav-board]").count()).toBe(2);
			expect(await hannah.locator("[data-workspace-nav='open'] [data-nav-board]").count()).toBe(1);
			await nav.getByRole("button", { name: "New board" }).click();
			const name = nav.locator("[data-nav-board-rename]");
			await name.waitFor({ timeout: 10_000 });
			await name.fill("Support");
			await name.press("Enter");
			await until("the new board is the open one", () => nav.locator("[data-nav-board][data-current]").innerText().catch(() => ""), (t) => t.includes("Support"));
			await until("Hannah has it in her sidebar", () => hannah.locator("[data-workspace-nav='open'] [data-nav-board]").allInnerTexts(), (names) => names.some((n) => n.includes("Support")));
			// The board's top row holds this board's tabs only.
			await until("its one tab", () => tabNames(alex), (names) => names.join() === "Tab 1");
			const support = new URL(alex.url()).searchParams.get("sheet")!;
			expect(support).toMatch(/^sht_/);
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 15_000 });

			// A double-click on a board's name renames it in place: the field stays open to be typed in, on the open board and on another.
			const renameByDoubleClick = async (from: string, to: string) => {
				await nav.locator("[data-nav-board]").filter({ hasText: from }).locator("[data-sidebar-nav='board']").dblclick();
				await name.waitFor({ timeout: 10_000 });
				// Opening the board (the first click) has landed: the field is still there, with the keyboard and the name selected.
				await until("the double-clicked board is the open one", () => nav.locator("[data-nav-board][data-current] [data-nav-board-rename]").count(), (n) => n === 1);
				await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 15_000 });
				await until("the name is selected to be typed over", () => name.evaluate((el) => el === document.activeElement && (el as HTMLInputElement).selectionStart === 0 && (el as HTMLInputElement).selectionEnd === (el as HTMLInputElement).value.length), Boolean);
				await shot(alex, `board-rename-${from.toLowerCase()}`);
				await alex.keyboard.type(to);
				await alex.keyboard.press("Enter");
				await until(`the board is named ${to}`, () => nav.locator("[data-nav-board]").allInnerTexts(), (names) => names.some((n) => n.includes(to)));
			};
			await renameByDoubleClick("Support", "Helpdesk");
			await openBoard(alex, "Leadership");
			await renameByDoubleClick("Helpdesk", "Support");
			await until("the double-click opened the board too", () => nav.locator("[data-nav-board][data-current]").innerText().catch(() => ""), (t) => t.includes("Support"));
			await until("Hannah sees the name", () => hannah.locator("[data-workspace-nav='open'] [data-nav-board]").allInnerTexts(), (names) => names.some((n) => n.includes("Support")) && !names.some((n) => n.includes("Helpdesk")));
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 15_000 });

			// Two notes on it.
			const doc = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `sheet:${e2e.seeded.workspace!.id}:${support}` });
			const first = doc.add({ type: "note", x: 80, y: 80, title: "" }, "# Thread 4471\n\nSharing folders.\n");
			const second = doc.add({ type: "note", x: 480, y: 80, title: "" }, "# Thread 4502\n\nRead-only folders.\n");
			await byId(alex, second).waitFor({ timeout: 10_000 });

			// "On this tab" in the sidebar lists them; a click selects the block on the canvas.
			const outline = nav.locator("[data-tab-outline]");
			await until("the outline has both", () => outline.locator("[data-list-row]").allInnerTexts(), (rows) => rows.join("|").includes("Thread 4471") && rows.join("|").includes("Thread 4502"));
			await outline.locator(`[data-list-row='${second}']`).click();
			await until("selected on the canvas", () => selectionOf(alex), (ids) => ids.join() === second);

			// List: the same blocks in sections, and the same selection. Ctrl-click adds a row; the chat names both.
			await alex.locator("[data-view-row] [data-board-view='list']").click();
			const list = alex.locator("[data-board-list-view]");
			await list.locator("[data-list-section='notes']").waitFor({ timeout: 10_000 });
			expect(await list.locator(`[data-list-row='${second}']`).getAttribute("aria-selected")).toBe("true");
			await list.locator(`[data-list-row='${first}']`).click();
			await until("the list's pick is the canvas's selection", () => selectionOf(alex), (ids) => ids.join() === first);
			await list.locator(`[data-list-row='${second}']`).click({ modifiers: ["ControlOrMeta"] });
			await until("both are selected", () => selectionOf(alex), (ids) => ids.length === 2);
			await until("the request field counts both", () => alex.locator("[data-board-request] [data-selection-count]").innerText().catch(() => ""), (t) => t.trim() === "2 selected", 10_000);
			expect(await alex.locator("[data-board-request] [data-request-field='bar'] [data-request-chip]").count()).toBe(2);
			const chat = alex.locator("[data-sidebar='right']");
			expect(await chat.locator("[data-context-place]").innerText()).toBe("Context: pinned, and what you select");
			await until("the chat's context has both", () => chat.locator("[data-chat-composer-area]").innerText(), (t) => t.includes("Thread 4471") && t.includes("Thread 4502"));
			await shot(alex, "sheets-list");
			// The choice is kept for this tab: a reload opens the list again.
			await alex.reload();
			await alex.locator("[data-board-list-view] [data-list-row]").first().waitFor({ timeout: 20_000 });
			await alex.locator("[data-view-row] [data-board-view='canvas']").click();
			await byId(alex, first).waitFor({ timeout: 10_000 });

			// Pinned on Support, and the brief pinned on the first board: the Pinned page has both, each with its board.
			doc.update(first, { pinned: true });
			const main = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `ws:${e2e.seeded.workspace!.id}` });
			main.update(brief, { pinned: true });
			// Pinned is not a row of the sidebar: the command palette goes there.
			await viaPalette(alex, "Go to Pinned");
			const pinned = alex.locator("[data-view='pinned']");
			await until("both pins are listed with their board", () => pinned.locator("[data-list-row]").allInnerTexts(), (rows) => rows.some((r) => r.includes("Thread 4471") && r.includes("On Support")) && rows.some((r) => r.includes("Bulk select") && r.includes("On Board")), 15_000);
			expect(new URL(alex.url()).pathname.endsWith("/pinned")).toBe(true);
			expect(await alex.locator("[data-sheet-tabs]").count()).toBe(0);
			await shot(alex, "sheets-pinned");
			// The chat says what it works from here; the pin of the other board is in it wherever Alex is.
			expect(await alex.locator("[data-sidebar='right'] [data-context-place]").innerText()).toContain("everything pinned");

			// Unpin takes the row away and the pin off the block on its own tab.
			await pinned.locator(`[data-unpin='${first}'] button`).click();
			await until("the row is gone", () => pinned.locator(`[data-list-row='${first}']`).count(), (n) => n === 0);
			await until("the block is not pinned any more", async () => (doc.blocks() as { id: string; pinned?: boolean }[]).find((b) => b.id === first)?.pinned, (v) => !v);
			await until("one pin is left", () => pinned.locator("[data-list-row]").count(), (n) => n === 1);
			main.update(brief, { pinned: undefined });
			await pinned.locator("[data-pinned-state='empty']").waitFor({ timeout: 10_000 });
			await pinned.getByRole("link", { name: "Open a board" }).click();
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 15_000 });
			doc.close();
			main.close();
		}),
		180_000,
	);

	test(
		"“Change icon” in a board's menu sets its icon in the row and on the rail, for everyone and across a reload; the picker works from the keyboard; who may not rename a board is not offered it",
		journey("sheets-board-icon", both, async () => {
			await showProjects(alex, "boards");
			await showProjects(hannah, "boards");
			const nav = alex.locator("[data-workspace-nav='open']");
			const row = nav.locator("[data-nav-board]").filter({ hasText: "Support" });
			const picker = alex.getByRole("dialog", { name: "Icon of board Support" });
			const icon = () => row.getAttribute("data-nav-board-icon");
			const pick = async () => {
				await row.hover();
				await row.locator("[data-nav-board-menu]").click();
				await alex.getByRole("menuitem", { name: "Change icon" }).click();
				await picker.waitFor({ timeout: 10_000 });
			};
			// A board starts with the board icon, marked in the picker. Escape closes it and nothing changes.
			expect(await icon()).toBe("board");
			await pick();
			expect(await picker.getByRole("radio").count()).toBe(24);
			expect(await picker.getByRole("radio", { checked: true }).getAttribute("data-board-icon")).toBe("board");
			await alex.keyboard.press("ArrowRight");
			await alex.keyboard.press("Escape");
			await picker.waitFor({ state: "hidden", timeout: 10_000 });
			expect(await icon()).toBe("board");

			// A click picks: the row has it at once, and so has Hannah's sidebar, without a reload.
			await pick();
			await shot(alex, "sheets-board-icon-picker");
			await picker.getByRole("radio", { name: "Chat" }).click();
			await picker.waitFor({ state: "hidden", timeout: 10_000 });
			await until("the row has the icon", icon, (v) => v === "chat");
			const hers = hannah.locator("[data-workspace-nav='open'] [data-nav-board]").filter({ hasText: "Support" });
			await until("Hannah sees it", () => hers.getAttribute("data-nav-board-icon"), (v) => v === "chat");
			// Hannah did not make the board and does not own the workspace: no menu on it, so no "Change icon".
			expect(await hers.locator("[data-nav-board-menu]").count()).toBe(0);
			// The first board keeps the default one.
			expect(await nav.locator("[data-nav-board]").first().getAttribute("data-nav-board-icon")).toBe("board");
			await shot(alex, "sheets-board-icon");

			// By keyboard alone: the menu from its button, the grid with the arrows (six to a row), Enter picks, and focus
			// is back on the button.
			await row.locator("[data-nav-board-menu]").focus();
			await alex.keyboard.press("Enter");
			await alex.getByRole("menuitem", { name: "Change icon" }).focus();
			await alex.keyboard.press("Enter");
			await picker.waitFor({ timeout: 10_000 });
			await until("focus is on the current icon", () => alex.evaluate(() => document.activeElement?.getAttribute("data-board-icon")), (v) => v === "chat");
			await alex.keyboard.press("ArrowRight");
			await alex.keyboard.press("ArrowDown");
			await until("the arrows moved through the grid", () => alex.evaluate(() => document.activeElement?.getAttribute("data-board-icon")), (v) => v === "key");
			await alex.keyboard.press("Enter");
			await until("the row has the icon", icon, (v) => v === "key");
			await until("focus is back on the board's button", () => alex.evaluate(() => document.activeElement?.hasAttribute("data-nav-board-menu")), (v) => v === true);

			// It lasts: a reload has it, and the collapsed rail shows it.
			await alex.reload();
			await showProjects(alex, "boards");
			await until("still there after a reload", icon, (v) => v === "key");
			const support = (await row.getAttribute("data-nav-board"))!;
			await alex.getByRole("button", { name: "Collapse the sidebar" }).click();
			await until("the rail has it", () => alex.locator(`[data-projects-panel='rail'] [data-nav-board='${support}']`).getAttribute("data-nav-board-icon"), (v) => v === "key");
			await shot(alex, "sheets-board-icon-rail");
			await showProjects(alex, "boards");

			// On a phone the picker fits the screen and every icon is a 44px target.
			const phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 });
			await showProjects(phone, "boards");
			const small = phone.locator("[data-nav-board]").filter({ hasText: "Support" });
			await small.locator("[data-nav-board-menu]").click();
			await phone.getByRole("menuitem", { name: "Change icon" }).click();
			const sheet = phone.getByRole("dialog", { name: "Icon of board Support" });
			await sheet.waitFor({ timeout: 10_000 });
			const panel = (await sheet.boundingBox())!;
			expect(panel.x >= 0 && panel.x + panel.width <= 390 && panel.y >= 0 && panel.y + panel.height <= 844).toBe(true);
			const targets = await sheet.getByRole("radio").evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => Math.min(r.width, r.height)));
			expect(targets.length).toBe(24);
			expect(Math.min(...targets)).toBeGreaterThanOrEqual(44);
			await shot(phone, "sheets-board-icon-phone");
			await sheet.getByRole("radio", { name: "Mail" }).click();
			await until("picked on the phone", () => small.getAttribute("data-nav-board-icon"), (v) => v === "mail");
			await until("and on the other window", icon, (v) => v === "mail");
			await phone.close();

			// The default icon again brings the board back to it.
			await pick();
			await picker.getByRole("radio", { name: "Board" }).click();
			await until("back to the board icon", icon, (v) => v === "board");
			await until("for Hannah too", () => hers.getAttribute("data-nav-board-icon"), (v) => v === "board");
		}),
		120_000,
	);
});
