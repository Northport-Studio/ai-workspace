import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, blockAction, startE2E, until } from "./harness.ts";
import { byId, CANVAS_READY, grip, journey, openCanvas, posOf, TOP, WIDE } from "./helpers.ts";

/**
 * Boards (sheets): more canvases in one workspace, as tabs along the bottom. Alex adds one, Hannah sees it arrive; a note of
 * the first sheet is shown on the new one (a mirror at a place of its own, with the same text), and the tabs switch
 * between them. One journey: each test builds on what the one before left.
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
const tabs = (page: Page) => page.getByRole("tablist", { name: "Boards" });
/** A board's tab by its name (its own text, not the count of blocks the open one shows after it: "Board 2" is a name, the first board open is "Board" and "2"). */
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

describe("sheets", () => {
	test(
		"the workspace canvas is the first sheet; “+” adds one, which everyone sees at once, and its name sticks",
		journey("sheets-create", both, async () => {
			for (const page of both()) expect(await tabNames(page)).toEqual(["Board"]);
			await alex.locator("[data-sheet-tabs]").getByRole("button", { name: "New board" }).click();
			// A new sheet opens, empty, named like a spreadsheet's; a double-click on its tab renames it.
			await until("it opens", () => tab(alex, "Board 2").getAttribute("aria-selected"), (v) => v === "true");
			await tab(alex, "Board 2").dblclick();
			const name = alex.locator("[data-sheet-rename]");
			await name.waitFor({ timeout: 10_000 });
			await name.fill("Dev");
			await name.press("Enter");
			await until("Hannah sees the new tab", () => tabNames(hannah), (names) => names.join() === "Board,Dev");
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
			await open(alex, "Board");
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
			expect(await mirror.locator("[data-block-badge]").innerText()).toBe("From Canvas");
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
			await open(alex, "Board");
			await alex.waitForSelector(`${TOP}[data-bid='${brief}']`, { timeout: 10_000 });
			await shot(alex, "sheets-tabs");
		}),
		120_000,
	);

	test(
		"a restricted sheet: hidden from people not on its list, and a block of it shown elsewhere is “No access” to them",
		journey("sheets-restricted", both, async () => {
			await alex.locator("[data-sheet-tabs]").getByRole("button", { name: "New board" }).click();
			await until("it opens", () => tab(alex, "Board 3").getAttribute("aria-selected"), (v) => v === "true");
			const leadership = (await tabs(alex).locator("[data-sheet-tab][data-active]").getAttribute("data-sheet-tab"))!;
			await until("its address", () => new URL(alex.url()).searchParams.get("sheet"), (id) => id === leadership);
			await tab(alex, "Board 3").dblclick();
			await alex.locator("[data-sheet-rename]").fill("Leadership");
			await alex.locator("[data-sheet-rename]").press("Enter");
			await until("Hannah sees it while it is open to everyone", () => tabNames(hannah), (names) => names.join() === "Board,Dev,Leadership");

			// Access…: only the people on its list. Hannah is not on it.
			await tabs(alex).locator(`[data-sheet-tab='${leadership}'] [data-sheet-menu-button]`).click();
			await alex.getByRole("menuitem", { name: "Access" }).click();
			const access = alex.getByRole("dialog", { name: 'Who can open "Leadership"' });
			await access.locator("[data-sheet-access-choice='restricted'] button").click();
			await access.locator("[data-sheet-members]").waitFor({ timeout: 10_000 });
			await shot(alex, "sheets-access");
			await access.getByRole("button", { name: "Done" }).click();
			await until("the tab is gone for Hannah", () => tabNames(hannah), (names) => names.join() === "Board,Dev");
			await tabs(alex).locator(`[data-sheet-tab='${leadership}'] [data-sheet-locked]`).waitFor({ timeout: 5000 });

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
			// A link to it opens the first sheet for her.
			await hannah.goto(`${e2e.baseUrl}${new URL(hannah.url()).pathname}?sheet=${leadership}`);
			await until("the first sheet instead", () => tab(hannah, "Board").getAttribute("aria-selected"), (v) => v === "true", 20_000);
			// Alex, an owner, sees the source on Dev.
			await open(alex, "Dev");
			await until("Alex sees it", () => alex.locator(`${TOP}[data-kind='mirror']`).first().innerText(), (t) => t.includes("Acquisition plan"));

			// The note is deleted on Leadership: Dev keeps a "Removed" placeholder in its place.
			const shown = (await alex.locator(`${TOP}[data-kind='mirror']`).first().getAttribute("data-bid"))!;
			await open(alex, "Leadership");
			const src = await grip(byId(alex, secret));
			await alex.mouse.click(src.x, src.y);
			await blockAction(byId(alex, secret).getByRole("toolbar", { name: "Block actions" }), "Delete…");
			await alex.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
			await until("gone from Leadership", () => byId(alex, secret).count(), (n) => n === 0);
			await open(alex, "Dev");
			await byId(alex, shown).locator("[data-mirror-placeholder='removed']").waitFor({ timeout: 10_000 });
			expect(await byId(alex, shown).innerText()).not.toContain("Acquisition");
		}),
		120_000,
	);
});
