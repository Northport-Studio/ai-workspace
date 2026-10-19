import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { dock, journey, keepShot, openDock, openDoc, openFilesPanel } from "./helpers.ts";

/**
 * A board as docs: opening it moves its tabs into docs once (a group becomes a heading and a Cards block of its
 * members; a tab with nothing on it makes none) and shows the board's overview, its docs and the workspace's projects,
 * never the canvas and no doc of its own accord; an old tab's link opens the doc that tab became. The workspace
 * sidebar lists the docs under the board (its Docs group), and the workspace's Files panel beside the sidebar holds the
 * board's folder with the doc's file. A new doc is Untitled and names itself from what is written in it. "/" offers
 * Blocks; a block dragged onto the doc is placed where it is dropped, and a file's "Add to this doc" (the file dialog)
 * places it; the doc is a Markdown file on the runner, and editing that file changes the doc. The page has no composer
 * of its own: "Start work" floats over it and opens the work composer. The open doc is never in that composer's context
 * by itself: a banner offers "Add this doc", and the next doc opened takes its place in the banner. Opening a file shows
 * it in the file dialog over the doc, the chats unchanged; ticking a doc (its row's ⋯ menu) picks it whole and puts it
 * in the composer's context, also from another doc. A doc row's ⋯ menu archives a doc or deletes it, the last one too.
 */
let e2e: E2E;
let alex: Page;
let pricingSheet = "";

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
const ws = () => e2e.seeded.workspace!.id;
const file = (path: string) => e2e.api<{ content: string }>("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`);
/** The board's docs under it in the workspace sidebar (the archived ones are behind "Archived"). */
const docRows = () => alex.locator("[data-sidebar='left'] [data-nav-doc][data-nav-kind='doc']:not([data-archived])");
const titleOf = (el: Element) => el.querySelector("span.truncate, span[class*='truncate']")?.textContent?.trim() ?? "";
const docTitles = () => docRows().evaluateAll((els) => els.map((el) => el.querySelector("span.truncate, span[class*='truncate']")?.textContent?.trim() ?? ""));
/** A doc's row in the sidebar, by its title. */
const navDoc = (title: string) => alex.locator("[data-sidebar='left'] [data-nav-doc][data-nav-kind='doc']").filter({ hasText: title }).first();
/** Opens a doc from its row in the sidebar. */
const openNavDoc = (title: string) => navDoc(title).locator("a").first().click();
/** Writes a file into the workspace home through the API. */
const put = (path: string, content: string) => e2e.api("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });
/** Opens a file of the workspace from the Files panel: it opens in the file dialog. */
async function openFromPanel(path: string) {
	const panel = await openFilesPanel(alex);
	const row = panel.locator(`[data-file-row="${path}"] [role='treeitem']`);
	await row.waitFor(T);
	await row.click();
	await alex.locator("[data-file-dialog]").waitFor(T);
}
async function closeFilesPanel() {
	const panel = alex.locator("[data-files-panel-body]");
	if (await panel.count()) {
		await panel.locator("[data-files-close] button").click();
		await panel.waitFor({ state: "detached", ...T });
	}
}
/** The floating Start work button over the page, and the work composer it opens. */
const startButton = () => alex.locator("[data-doc-page] [data-start-work], [data-board-overview-page] [data-start-work]").first();
const closeDock = async () => {
	if (await dock(alex).count()) await alex.locator("[data-work-dock] [data-work-dock-head] button[aria-label='Close']").click();
	await alex.locator("[data-work-dock]").waitFor({ state: "detached", ...T });
};

beforeAll(async () => {
	e2e = await startE2E();
	// A second tab on the first board, made before the board is ever opened as docs: with nothing on it, it makes no doc.
	const sheet = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws()}/sheets`, { json: { name: "Pricing" } });
	pricingSheet = sheet.id;
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	await alex.locator("[data-board-overview-page] [data-overview-doc]").first().waitFor(T);
}, 180_000);
afterAll(() => e2e?.stop());

describe("docs", () => {
	test(
		"opening the board shows its overview, not the canvas nor a doc; the tab with blocks is a doc, the empty one none; a group is a heading and Cards of its members; the files are listed by kind",
		journey("docs-open", () => [alex], async () => {
			expect(await alex.locator("[data-canvas]").count()).toBe(0);
			expect(await alex.locator("[data-doc-page]").count()).toBe(0);
			expect(await alex.locator("[data-overview-projects]").count()).toBe(1);
			await until("one doc in the sidebar", docTitles, (titles) => titles.length === 1);
			expect(await docTitles()).toEqual(["Main"]);
			await keepShot(alex, "docs-overview");
			await openDoc(alex, "Main");
			// The seeded group "UI rules" became a heading with its members as cards.
			await alex.locator(`${DOC_READY} h2:has-text('UI rules')`).waitFor(T);
			expect(await alex.locator(`${DOC_READY} > .doc-cards`).count()).toBeGreaterThanOrEqual(1);
			// The workspace's Files panel, beside the sidebar and left of the page: the board's folder (open, it is on screen) holds the doc's file, then uploads.
			const panel = await openFilesPanel(alex);
			await panel.locator("[data-file-tag='board']").first().waitFor(T);
			await panel.locator('[data-file-row="docs/main.md"]').waitFor(T);
			await panel.locator('[data-file-row="uploads"]').waitFor(T);
			const [side, files, page] = await Promise.all(["[data-sidebar='left']", "[data-files-panel-body]", "[data-doc-page]"].map((sel) => alex.locator(sel).first().boundingBox()));
			expect(files!.x).toBeGreaterThanOrEqual(side!.x + side!.width - 1);
			expect(files!.x + files!.width).toBeLessThanOrEqual(page!.x + 1);
			await closeFilesPanel();
			// The doc is a Markdown file on the runner, its placed blocks as block references.
			await until("docs/main.md is written", async () => (await file("docs/main.md").catch(() => ({ content: "" }))).content, (text) => text.includes("[[block:"));
			await keepShot(alex, "docs-open");
		}),
	);

	test(
		"the overview has Start work too: a doc card's box ticks it, the work composer reads it, Clear unticks it",
		journey("docs-overview-composer", () => [alex], async () => {
			// Back to the overview: the open doc's own tick goes with it, so nothing is picked.
			// The board's own row in the sidebar goes to its overview.
			await alex.locator("[data-sidebar='left'] [data-nav-board][data-expanded] [data-sidebar-nav='board']").first().click();
			await alex.locator("[data-board-overview-page]").waitFor(T);
			await alex.locator("[data-overview-composer-dock] [data-start-work]").waitFor(T);
			expect(await alex.locator("[data-board-overview-page] [data-composer]").count()).toBe(0);
			const card = alex.locator("[data-overview-doc]:not([data-archived])", { hasText: "Main" });
			await card.locator("[data-tick]").click();
			await until("the tick is on", () => card.locator("[data-tick]").getAttribute("data-tick"), (v) => v === "on");
			expect(await alex.locator("[data-board-overview-page] [data-picked-count]").innerText()).toBe("1 picked");
			// Ticking does not open the doc.
			expect(await alex.locator("[data-doc-page]").count()).toBe(0);
			// Start work: the work composer has the ticked doc in its context.
			await alex.locator("[data-overview-composer-dock] [data-start-work]").click();
			const composer = dock(alex);
			await composer.waitFor(T);
			const mainId = await card.getAttribute("data-overview-doc");
			await composer.locator(`[data-composer-chip='doc:${mainId}']`).waitFor(T);
			await keepShot(alex, "docs-overview-composer");
			await closeDock();
			await alex.locator("[data-board-overview-page] [data-picked-clear]").click();
			await until("untick", () => card.locator("[data-tick]").getAttribute("data-tick"), (v) => v === "off");
			// On a phone the page scrolls clear of Start work too.
			const phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 }, { docs: true, touch: true });
			await phone.locator("[data-overview-composer-dock] [data-start-work]").waitFor(T);
			await phone.locator("[data-doc-scroll]").evaluate((el) => (el.scrollTop = el.scrollHeight));
			await phone.waitForTimeout(300);
			const last = await phone.locator("[data-overview-projects]").boundingBox();
			const start = await phone.locator("[data-overview-composer-dock] [data-start-work]").boundingBox();
			expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual(start?.y ?? 0);
			if (process.env.YARD_E2E_SHOTS) await phone.screenshot({ path: `${process.env.YARD_E2E_SHOTS}/docs-overview-composer-phone.png` });
			await phone.close();
			// The journeys after this one start on the doc.
			await openDoc(alex, "Main");
		}),
	);

	test(
		"scrolled to the end, the doc's last line is above Start work, at 1440×900 and at 390×844",
		journey("docs-clear-of-composer", () => [alex], async () => {
			const clear = async (page: Page) => {
				await page.locator("[data-doc-scroll]").evaluate((el) => (el.scrollTop = el.scrollHeight));
				await page.waitForTimeout(300);
				const last = await page.locator(`${DOC_READY} > :last-child`).boundingBox();
				const composer = await page.locator("[data-doc-page] [data-start-work]").boundingBox();
				return { lastBottom: (last?.y ?? 0) + (last?.height ?? 0), composerTop: composer?.y ?? 0 };
			};
			const wide = await clear(alex);
			expect(wide.lastBottom).toBeLessThanOrEqual(wide.composerTop);
			const phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 }, { docs: true, touch: true });
			await openDoc(phone);
			const narrow = await clear(phone);
			expect(narrow.lastBottom).toBeLessThanOrEqual(narrow.composerTop);
			await phone.close();
		}),
	);

	test(
		"an old link to a tab that made no doc opens the overview, not the canvas",
		journey("docs-old-link", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}?sheet=${pricingSheet}`);
			await alex.locator("[data-board-overview-page]").waitFor(T);
			expect(await alex.locator("[data-canvas]").count()).toBe(0);
			expect(await alex.locator("[data-doc-page]").count()).toBe(0);
		}),
	);

	test(
		"a new doc is Untitled, suggests names once something is written in it, and takes one when picked",
		journey("docs-untitled", () => [alex], async () => {
			await alex.locator("[data-sidebar='left'] [data-nav-new-doc]").click();
			await until("an untitled doc opens", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Untitled");
			await alex.locator("[data-sidebar='left'] [data-nav-doc][data-current] [data-doc-naming]").waitFor(T);
			await alex.locator(DOC_READY).click();
			await alex.keyboard.type("We launch the board rework on the 3rd. This doc is where we gather what we know about it.");
			await alex.locator("[data-doc-suggestion='0']").waitFor(T);
			expect(await alex.locator("[data-doc-auto]").innerText()).toContain("auto in");
			const name = await alex.locator("[data-doc-suggestion='0']").innerText();
			await alex.locator("[data-doc-suggestion='0']").click();
			await until("the doc is named", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === name);
			expect(await alex.locator("[data-doc-naming]").count()).toBe(0);
		}),
	);

	test(
		"a click in the empty space under the text starts a line there that says what can go in it, and '/' opens the menu; a second click reuses that line",
		journey("docs-write-below", () => [alex], async () => {
			const lines = () => alex.locator(`${DOC_READY} > *`).count();
			const last = alex.locator(`${DOC_READY} > p:last-child`);
			const clickBelow = async () => {
				const below = alex.locator("[data-doc-below]");
				// Scrolled to the end, the space under the text sits above the composer that floats over the doc's bottom.
				await below.evaluate((el) => {
					let box = el.parentElement;
					while (box && box.scrollHeight <= box.clientHeight) box = box.parentElement;
					if (box) box.scrollTop = box.scrollHeight;
				});
				const box = (await below.boundingBox())!;
				await alex.mouse.click(box.x + 200, box.y + 20);
			};
			const caretInDoc = () => alex.evaluate(() => document.activeElement?.classList.contains("ProseMirror") ?? false);
			// The caret goes into the doc's last line: the empty one it ends with, or a new one.
			await clickBelow();
			await until("the caret is in the doc", caretInDoc, Boolean);
			expect(await last.getAttribute("data-placeholder")).toBe("Write, or type / for a block");
			await alex.keyboard.type("Written under the text.");
			expect(await last.innerText()).toBe("Written under the text.");
			// The last line has text now: a click under it adds an empty line, which says what can go in it.
			const before = await lines();
			await alex.locator("[data-doc-title]").click();
			await clickBelow();
			await until("a new empty line", lines, (n) => n === before + 1);
			await until("the caret is in the new line", caretInDoc, Boolean);
			expect((await last.innerText()).trim()).toBe("");
			expect(await last.getAttribute("data-placeholder")).toBe("Write, or type / for a block");
			await keepShot(alex, "docs-write-below");
			await alex.keyboard.type("/");
			await alex.locator("[data-slash-menu]").waitFor(T);
			await alex.keyboard.press("Escape");
			await alex.keyboard.press("Backspace");
			// Clicked again: the empty last line takes the caret, no second one is added.
			await alex.locator("[data-doc-title]").click();
			await clickBelow();
			await until("the caret is back in the doc", caretInDoc, Boolean);
			expect(await lines()).toBe(before + 1);
		}),
	);

	test(
		"'/car' filters the slash menu to Cards; Enter inserts a Cards block; Esc keeps the text; every Blocks item has its description",
		journey("docs-slash", () => [alex], async () => {
			await alex.locator(DOC_READY).click();
			await alex.keyboard.press("End");
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("/");
			const menu = alex.locator("[data-slash-menu]");
			await menu.waitFor(T);
			const blocks = await menu.locator("[data-slash-option^='blocks:']").evaluateAll((els) => els.map((el) => el.textContent?.replace(/\s+/g, " ").trim() ?? ""));
			expect(blocks).toHaveLength(9);
			expect(blocks[0]).toContain("Key, value, state and why, one row each");
			expect(blocks.join("|")).toContain("A group of files and notes that wraps, three to a row");
			await alex.keyboard.type("car");
			await until("only Cards", () => menu.locator("[role='option']").count(), (n) => n === 1);
			await alex.keyboard.press("Escape");
			expect(await menu.count()).toBe(0);
			expect(await alex.locator(`${DOC_READY} p:has-text('/car')`).count()).toBe(1);
			// Typed again: Enter takes it.
			await alex.locator(`${DOC_READY} p:has-text('/car')`).click();
			await alex.keyboard.press("End");
			await alex.keyboard.press("Backspace");
			await alex.keyboard.type("r");
			await menu.waitFor(T);
			await alex.keyboard.press("Enter");
			await until("a Cards block is in the doc", () => alex.locator(`${DOC_READY} > .doc-cards`).count(), (n) => n >= 1);
		}),
	);

	test(
		"'/repo' after text on a line mentions a repository there, keeping the text around it; '/' inside a word opens nothing",
		journey("docs-slash-inline", () => [alex], async () => {
			await alex.locator(DOC_READY).click();
			await alex.keyboard.press("Control+End");
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("See for the code");
			// Back to just after "See ", by the caret API: the doc's own keys are not under test here.
			await alex.locator(DOC_READY).evaluate(() => {
				const text = [...document.querySelectorAll("[contenteditable] p")].map((p) => p.firstChild).find((node) => node?.textContent === "See for the code");
				if (text) getSelection()?.setBaseAndExtent(text, 4, text, 4);
			});
			await alex.keyboard.type("/repo");
			const menu = alex.locator("[data-slash-menu]");
			await menu.waitFor(T);
			// After other text only the mention is offered: no Blocks, no headings.
			expect(await menu.locator("[role='option']").evaluateAll((els) => els.map((el) => el.getAttribute("data-slash-option")))).toEqual(["ref-repo"]);
			await alex.keyboard.press("Enter");
			await alex.locator("[data-reference-option='northport/atlas']").click();
			const line = alex.locator(`${DOC_READY} p:has-text('for the code')`).last();
			await until("the chip is between the words", async () => (await line.innerText()).replace(/\s+/g, " ").trim(), (text) => text === "See northport/atlas for the code");
			// A "/" inside a word is just text.
			await alex.keyboard.press("End");
			await alex.keyboard.type(" a/b");
			await alex.waitForTimeout(300);
			expect(await menu.count()).toBe(0);
			await keepShot(alex, "docs-slash-inline");
		}),
	);

	test(
		"a block dragged onto the doc is placed where it is dropped; a file dropped from the computer is uploaded and placed, never typed as a file:// link; a file of the Files panel is placed with the file dialog's Add to this doc",
		journey("docs-drag-in", () => [alex], async () => {
			await openNavDoc("Main");
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
			// A block of the board, carried as the sidebar, a chat or the canvas carry one, onto the doc's first line.
			const id = e2e.seeded.blocks!.brief;
			await alex.evaluate((blockId) => {
				const dt = new DataTransfer();
				dt.setData("application/x-yard-block", blockId);
				const target = document.querySelector("[data-doc-body] .paper-doc > :first-child")!;
				const rect = target.getBoundingClientRect();
				for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: rect.left + 10, clientY: rect.top + 4 }));
			}, id);
			await alex.locator(`${DOC_READY} [data-embed='${id}']`).waitFor(T);
			// Placed as the block, not typed as its id.
			expect(await alex.locator(DOC_READY).innerText()).not.toContain(id);
			// A file from the computer, carried with its file:// address as file managers do: uploaded and placed, the address not typed.
			const dropFromComputer = (withBytes: boolean) =>
				alex.evaluate((bytes) => {
					const dt = new DataTransfer();
					if (bytes) dt.items.add(new File(["# Dropped\n"], "dropped-from-computer.md", { type: "text/markdown" }));
					dt.setData("text/uri-list", "file:///home/alex/dropped-from-computer.md");
					dt.setData("text/plain", "file:///home/alex/dropped-from-computer.md");
					const target = document.querySelector("[data-doc-body] .paper-doc > :first-child")!;
					const rect = target.getBoundingClientRect();
					for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: rect.left + 10, clientY: rect.top + 4 }));
				}, withBytes);
			await dropFromComputer(true);
			await alex.locator(`${DOC_READY} [data-doc-embed]`, { hasText: "dropped-from-computer.md" }).first().waitFor(T);
			expect(await alex.locator(DOC_READY).innerText()).not.toContain("file://");
			// Only the address, without the file's bytes: nothing to upload, and the address is not typed either.
			await dropFromComputer(false);
			await alex.waitForTimeout(300);
			expect(await alex.locator(DOC_READY).innerText()).not.toContain("file://");
			// A file from the Files panel: its dialog offers "Add to this doc" while the doc is open, and places it.
			await put("uploads/added-from-files.md", "# Added from Files\n");
			await openFromPanel("uploads/added-from-files.md");
			const dialog = alex.locator("[data-file-dialog]");
			await dialog.locator("[data-file-dialog-fact='open-now']").waitFor(T);
			expect(await dialog.locator("[data-file-dialog-fact='open-now']").innerText()).toContain("Doc “Main”");
			await dialog.locator("[data-file-use='doc'] button").click();
			await alex.locator(`${DOC_READY} [data-doc-embed]`, { hasText: "added-from-files.md" }).first().waitFor(T);
			await dialog.locator("[data-file-dialog-close] button").click();
			await dialog.waitFor({ state: "detached", ...T });
			await closeFilesPanel();
		}),
	);

	test(
		"a card dragged to another place in its Cards block is moved there",
		journey("docs-reorder-cards", () => [alex], async () => {
			await openNavDoc("Main");
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
			const cards = alex.locator(`${DOC_READY} > .doc-cards`).filter({ has: alex.locator(".doc-card") }).first();
			const order = () => cards.locator(".doc-card").evaluateAll((els) => els.map((el) => el.getAttribute("data-embed")));
			const before = await order();
			expect(before.length).toBeGreaterThan(1);
			// With the pointer, as on a touch screen: a press on the last card, then over the first card's left half.
			const from = (await cards.locator(".doc-card").last().boundingBox())!;
			const to = (await cards.locator(".doc-card").first().boundingBox())!;
			await alex.mouse.move(from.x + 20, from.y + 20);
			await alex.mouse.down();
			await alex.mouse.move(from.x + 40, from.y + 30, { steps: 3 });
			await alex.mouse.move(to.x + 10, to.y + 30, { steps: 8 });
			await alex.mouse.up();
			await until("the last card is first", order, (ids) => ids[0] === before.at(-1) && ids.length === before.length);
		}),
	);

	test(
		"a block on its own dragged onto a Cards block becomes one of its cards; a file pasted while a card is selected goes in after that card",
		journey("docs-into-cards", () => [alex], async () => {
			await openNavDoc("Main");
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
			const cards = alex.locator(`${DOC_READY} > .doc-cards`).filter({ has: alex.locator(".doc-card") }).first();
			const order = () => cards.locator(".doc-card").evaluateAll((els) => els.map((el) => el.getAttribute("data-embed")));
			const before = await order();
			// A file these cards do not hold, placed on its own (at the end) from its file dialog.
			await put("uploads/into-cards.md", "# Into the cards\n");
			await openFromPanel("uploads/into-cards.md");
			await alex.locator("[data-file-dialog] [data-file-use='doc'] button").click();
			await alex.locator("[data-file-dialog] [data-file-dialog-close] button").click();
			await closeFilesPanel();
			const alone = alex.locator(`${DOC_READY} > .doc-embed`, { hasText: "into-cards.md" });
			await alone.waitFor(T);
			const id = (await alone.getAttribute("data-embed"))!;
			expect(before).not.toContain(id);
			await alone.scrollIntoViewIfNeeded();
			// Carried with the pointer onto the first card's left half, scrolling up to it with the wheel when it is above the window.
			const from = (await alone.boundingBox())!;
			await alex.mouse.move(from.x + 20, from.y + 10);
			await alex.mouse.down();
			await alex.mouse.move(from.x + 40, from.y + 20, { steps: 3 });
			const first = cards.locator(".doc-card").first();
			const above = (await first.boundingBox())!.y - 160;
			if (above < 0) {
				await alex.mouse.wheel(0, above);
				await until("the cards are in view", async () => (await first.boundingBox())!.y, (y) => y >= 120);
			}
			const to = (await first.boundingBox())!;
			await alex.mouse.move(to.x + 10, to.y + 30, { steps: 8 });
			await alex.mouse.up();
			await until("it is the first card", order, (ids) => ids[0] === id && ids.length === before.length + 1);
			expect(await alone.count()).toBe(0);
			// A click selects the card; a file pasted then goes in right after it.
			await cards.locator(".doc-card").first().click({ position: { x: 8, y: 8 } });
			await alex.locator(`${DOC_READY} > .doc-cards > .doc-cards-grid > .doc-card.ProseMirror-selectednode`).waitFor(T);
			await alex.evaluate(() => {
				const data = new DataTransfer();
				data.items.add(new File([new Uint8Array([137, 80, 78, 71])], "pasted-into-card.png", { type: "image/png" }));
				document.querySelector(".paper-doc")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
			});
			await until("the file is the second card", order, (ids) => ids.length === before.length + 2 && ids[0] === id && !before.includes(ids[1]!) && ids[1] !== id);
			await keepShot(alex, "docs-into-cards");
		}),
	);

	test(
		"the open doc is not ticked nor in the work composer's context, which offers it with a banner, and the next doc opened takes its place there; opening a file shows it in the file dialog over the doc, with the chats unchanged; ticking a doc picks it whole and puts it in the composer's context, also with another doc open; Clear unticks everything; Add this doc adds the open one",
		journey("docs-preview-tick", () => [alex], async () => {
			const docRow = navDoc;
			const tickOf = (title: string) => docRow(title).getAttribute("data-tick");
			const idOf = (title: string) => docRow(title).getAttribute("data-nav-doc");
			await openNavDoc("Main");
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
			// Start work opens the work composer; Main is not in its context, the banner offers it.
			await startButton().click();
			const composer = dock(alex);
			await composer.waitFor(T);
			const banner = alex.locator("[data-work-dock-outside]");
			const chips = () => composer.locator("[data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")));
			await until("the banner names Main", () => banner.innerText(), (t) => t.includes("“Main” is not in context"));
			expect(await chips()).toEqual([]);
			expect(await tickOf("Main")).toBe("off");
			expect(await alex.locator("[data-picked-count]").count()).toBe(0);
			expect(await alex.locator("[data-doc-whole]").count()).toBe(0);
			// The composer is not modal: another doc opens from the sidebar with it open, and the banner names that doc.
			const other = await alex.locator("[data-sidebar='left'] [data-nav-doc][data-nav-kind='doc']:not([data-current]):not([data-archived])").first().evaluate(titleOf);
			await openNavDoc(other);
			await until("the banner names the other doc", () => banner.innerText(), (t) => t.includes(`“${other}” is not in context`));
			expect(await chips()).toEqual([]);
			expect(await tickOf(other)).toBe("off");
			expect(await tickOf("Main")).toBe("off");
			await openNavDoc("Main");
			await until("the banner names Main again", () => banner.innerText(), (t) => t.includes("“Main” is not in context"));
			// A file opens in the file dialog over the doc: the chats stay as they were, and nothing is ticked.
			await put("uploads/preview-me.md", "# Preview me\n");
			const tabs = () => alex.locator("[data-side-body]").getAttribute("data-side-body");
			const before = await tabs();
			await openFromPanel("uploads/preview-me.md");
			const dialog = alex.locator("[data-file-dialog]");
			expect(await tabs()).toBe(before);
			expect(await alex.locator("[data-doc-page]").count()).toBe(1);
			// "Use it:" offers the open doc and the open composer.
			await dialog.locator("[data-file-use='doc']").waitFor(T);
			await dialog.locator("[data-file-use='composer']").waitFor(T);
			await dialog.locator("[data-file-dialog-close] button").click();
			await dialog.waitFor({ state: "detached", ...T });
			await closeFilesPanel();
			expect(await alex.locator("[data-picked-count]").count()).toBe(0);
			// The doc row's ⋯ menu ticks it by hand: the whole doc is picked, and it is in the composer's context.
			const mainId = await idOf("Main");
			await docRow("Main").hover();
			await docRow("Main").locator("[data-doc-menu]").click();
			await alex.locator("[data-doc-command='tick']").click();
			await alex.locator("[data-doc-whole]").waitFor(T);
			expect(await tickOf("Main")).toBe("on");
			expect(await alex.locator("[data-picked-count]").innerText()).toBe("1 picked");
			await until("Main is a chip", chips, (list) => list.includes(`doc:${mainId}`));
			// Something is ticked: opening another doc leaves it ticked and in the context, and the banner names the new doc.
			await openNavDoc(other);
			await until("the other doc is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === other);
			await until("the banner names the other doc", () => banner.innerText(), (t) => t.includes(`“${other}” is not in context`));
			expect(await tickOf("Main")).toBe("on");
			expect(await chips()).toEqual([`doc:${mainId}`]);
			// "Add this doc" adds the open one.
			await alex.locator("[data-work-dock-add-doc]").click();
			const otherId = await idOf(other);
			await until("the other doc is a chip", chips, (list) => list.includes(`doc:${otherId}`));
			await banner.waitFor({ state: "detached", ...T });
			// Clear unticks everything: Main leaves the context.
			await alex.locator("[data-picked-clear]").click();
			await until("nothing is picked", () => alex.locator("[data-picked-count]").count(), (n) => n === 0);
			await until("Main is no chip", chips, (list) => !list.includes(`doc:${mainId}`));
			await closeDock();
			await openNavDoc("Main");
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
		}),
	);

	test(
		"editing the doc's Markdown file on the runner changes the doc in the browser",
		journey("docs-file", () => [alex], async () => {
			await openNavDoc("Main");
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
			const { content } = await file("docs/main.md");
			await e2e.api("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent("docs/main.md")}`, { method: "PUT", json: { content: content.replace(/\n\n/, "\n\nWritten in the file.\n\n") } });
			await alex.locator(`${DOC_READY} p:has-text('Written in the file.')`).waitFor({ timeout: 30_000 });
		}),
	);

	test(
		"a doc row's ⋯ menu archives a doc and deletes it; the last doc can go too, and the overview stays",
		journey("docs-archive-delete", () => [alex], async () => {
			const menuOf = async (title: string) => {
				const row = navDoc(title);
				await row.hover();
				await row.locator("[data-doc-menu]").click();
			};
			const confirmDelete = async () => {
				await alex.getByRole("menuitem", { name: "Delete…" }).click();
				await alex.getByRole("button", { name: "Delete doc", exact: true }).click();
			};
			const named = (await docTitles()).find((title) => title !== "Main")!;
			// Archived: out of the docs, listed under Archived.
			await menuOf(named);
			await keepShot(alex, "docs-row-menu");
			await alex.getByRole("menuitem", { name: "Archive" }).click();
			await until("only Main is left with the docs", docTitles, (titles) => titles.length === 1 && titles[0] === "Main");
			await alex.locator("[data-sidebar='left'] [data-nav-archived]").click();
			await alex.locator("[data-sidebar='left'] [data-nav-doc][data-archived]", { hasText: named }).waitFor(T);
			// Deleted from there, then Main, the last doc.
			await menuOf(named);
			await confirmDelete();
			await until("no archived doc", () => alex.locator("[data-sidebar='left'] [data-nav-archived]").count(), (n) => n === 0);
			await openNavDoc("Main");
			await alex.waitForSelector(DOC_READY, T);
			await menuOf("Main");
			await confirmDelete();
			await alex.locator("[data-board-overview-page] [data-overview-empty]").waitFor(T);
			expect(await docRows().count()).toBe(0);
			expect(await alex.locator("[data-overview-projects]").count()).toBe(1);
			await keepShot(alex, "docs-none-left");
			// It stays gone: the board does not make a new one on the way back in.
			await alex.reload();
			await alex.locator("[data-board-overview-page] [data-overview-empty]").waitFor(T);
			expect(await docRows().count()).toBe(0);
		}),
	);
});
