import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, openBoardFiles, openDoc } from "./helpers.ts";

/**
 * A board as docs: opening it moves its tabs into docs once (a group becomes a heading and a Cards block of its
 * members; a tab with nothing on it makes none) and shows the board's overview, its docs and the workspace's projects,
 * never the canvas and no doc of its own accord; an old tab's link opens the doc that tab became. The workspace
 * sidebar lists the docs under the board, and the board's Files panel its files by kind. A new doc is Untitled and names
 * itself from what is written in it. "/" offers Blocks; a row dragged from the Files panel is placed where it is dropped;
 * the doc is a Markdown file on the runner, and editing that file changes the doc. Opening a file shows it beside the
 * chats without ticking it; ticking a doc (its row's ⋯ menu) picks it whole. The open doc is never ticked by itself: the
 * composer reads it anyway, and the next doc opened takes its place. A doc row's ⋯ menu archives a doc or deletes it,
 * the last one too.
 */
let e2e: E2E;
let alex: Page;
let pricingSheet = "";

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
const ws = () => e2e.seeded.workspace!.id;
const file = (path: string) => e2e.api<{ content: string }>("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`);
/** The board's docs under it in the workspace sidebar (the archived ones are behind "Archived"). */
const docRows = () => alex.locator("[data-sidebar='left'] [data-nav-doc]:not([data-archived])");
const titleOf = (el: Element) => el.querySelector("span.truncate, span[class*='truncate']")?.textContent?.trim() ?? "";
const docTitles = () => docRows().evaluateAll((els) => els.map((el) => el.querySelector("span.truncate, span[class*='truncate']")?.textContent?.trim() ?? ""));
/** A doc's row in the sidebar, by its title. */
const navDoc = (title: string) => alex.locator("[data-sidebar='left'] [data-nav-doc]").filter({ hasText: title }).first();
/** Opens a doc from its row in the sidebar. */
const openNavDoc = (title: string) => navDoc(title).locator("a").first().click();
const files = () => alex.locator("[data-board-files-panel]");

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
			// Files by kind in the board's Files panel, each with a count; Uploads first.
			await openBoardFiles(alex);
			const groups = await files().locator("[data-file-group]").evaluateAll((els) => els.map((el) => el.getAttribute("data-file-group")));
			expect(groups.slice(0, 9)).toEqual(["images", "files", "notes", "links", "code", "research", "prototypes", "repos", "projects"]);
			expect(await files().locator("[data-board-uploads]").count()).toBe(1);
			expect(Number(await files().locator("[data-file-group='notes'] [data-file-group-count]").innerText())).toBeGreaterThan(0);
			// The doc is a Markdown file on the runner, its placed blocks as block references.
			await until("docs/main.md is written", async () => (await file("docs/main.md").catch(() => ({ content: "" }))).content, (text) => text.includes("[[block:"));
			await keepShot(alex, "docs-open");
		}),
	);

	test(
		"the overview has the composer too: a doc card's box ticks it, the composer reads it, Clear unticks it",
		journey("docs-overview-composer", () => [alex], async () => {
			// Back to the overview: the open doc's own tick goes with it, so nothing is picked.
			// The board's own row in the sidebar goes to its overview.
			await alex.locator("[data-sidebar='left'] [data-nav-board][data-expanded] [data-sidebar-nav='board']").first().click();
			await alex.locator("[data-board-overview-page]").waitFor(T);
			await alex.locator("[data-overview-composer-dock] [data-doc-composer]").waitFor(T);
			expect(await alex.locator("[data-overview-composer-dock] [data-composer-context]").innerText()).toContain("Nothing picked");
			const card = alex.locator("[data-overview-doc]:not([data-archived])", { hasText: "Main" });
			await card.locator("[data-tick]").click();
			await until("the tick is on", () => card.locator("[data-tick]").getAttribute("data-tick"), (v) => v === "on");
			await until("the composer reads the ticked doc", () => alex.locator("[data-overview-composer-dock] [data-composer-context]").innerText(), (t) => t.includes("Main"));
			expect(await alex.locator("[data-board-overview-page] [data-picked-count]").innerText()).toBe("1 picked");
			// Ticking does not open the doc.
			expect(await alex.locator("[data-doc-page]").count()).toBe(0);
			await keepShot(alex, "docs-overview-composer");
			await alex.locator("[data-board-overview-page] [data-picked-clear]").click();
			await until("untick", () => card.locator("[data-tick]").getAttribute("data-tick"), (v) => v === "off");
			// On a phone the page scrolls clear of the composer too.
			const phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 }, { docs: true, touch: true });
			await phone.locator("[data-overview-composer-dock] [data-doc-composer]").waitFor(T);
			await phone.locator("[data-doc-scroll]").evaluate((el) => (el.scrollTop = el.scrollHeight));
			await phone.waitForTimeout(300);
			const last = await phone.locator("[data-overview-projects]").boundingBox();
			const composer = await phone.locator("[data-overview-composer-dock] [data-doc-composer]").boundingBox();
			expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual(composer?.y ?? 0);
			if (process.env.YARD_E2E_SHOTS) await phone.screenshot({ path: `${process.env.YARD_E2E_SHOTS}/docs-overview-composer-phone.png` });
			await phone.close();
			// The journeys after this one start on the doc.
			await openDoc(alex, "Main");
		}),
	);

	test(
		"scrolled to the end, the doc's last line is above the composer, at 1440×900 and at 390×844",
		journey("docs-clear-of-composer", () => [alex], async () => {
			const clear = async (page: Page) => {
				await page.locator("[data-doc-scroll]").evaluate((el) => (el.scrollTop = el.scrollHeight));
				await page.waitForTimeout(300);
				const last = await page.locator(`${DOC_READY} > :last-child`).boundingBox();
				const composer = await page.locator("[data-doc-composer]").boundingBox();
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
			expect(blocks).toHaveLength(7);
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
		"a row dragged from the Files panel is placed in the doc where it is dropped",
		journey("docs-drag-in", () => [alex], async () => {
			await openBoardFiles(alex);
			await alex.locator("[data-file-group='links'] > button").click();
			const row = alex.locator("[data-file-group='links'] [data-board-file]").first();
			const id = await row.getAttribute("data-board-file");
			await row.dragTo(alex.locator(`${DOC_READY} > :first-child`));
			await alex.locator(`${DOC_READY} [data-embed='${id}']`).waitFor(T);
			// Placed as the block, not typed as its id.
			expect(await alex.locator(DOC_READY).innerText()).not.toContain(id!);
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
			// A note these cards do not hold, placed from the Files panel on its own, at a heading.
			await openBoardFiles(alex);
			await alex.locator("[data-file-group='notes'] > button").click().catch(() => {});
			const rows = await alex.locator("[data-file-group='notes'] [data-board-file]").evaluateAll((els) => els.map((el) => el.getAttribute("data-board-file")!));
			const id = rows.find((row) => !before.includes(row))!;
			await alex.locator(`[data-file-group='notes'] [data-board-file='${id}']`).dragTo(alex.locator(`${DOC_READY} > h2`).first());
			// Folded again, as the journeys after this one find it.
			await alex.locator("[data-file-group='notes'] > button").click();
			const alone = alex.locator(`${DOC_READY} > .doc-embed[data-embed='${id}']`);
			await alone.waitFor(T);
			// Carried with the pointer onto the first card's left half.
			const from = (await alone.boundingBox())!;
			const to = (await cards.locator(".doc-card").first().boundingBox())!;
			await alex.mouse.move(from.x + 20, from.y + 10);
			await alex.mouse.down();
			await alex.mouse.move(from.x + 40, from.y + 20, { steps: 3 });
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
		"the open doc is not ticked but the composer reads it, and the next doc opened takes its place; opening a file shows it in the main pane without ticking it, with the chats unchanged; Tick for the composer ticks it; then switching docs leaves what is ticked; ticking a doc picks it whole, and Clear unticks everything",
		journey("docs-preview-tick", () => [alex], async () => {
			const docRow = navDoc;
			const tickOf = (title: string) => docRow(title).getAttribute("data-tick");
			await alex.locator("[data-composer-text]").first().click();
			const chip = () => alex.locator("[data-composer-context]").first().innerText();
			// Main is open and not ticked, nothing is picked, yet the composer reads it; opening another doc swaps it.
			await until("the composer reads Main", chip, (t) => t.startsWith("Main"));
			expect(await tickOf("Main")).toBe("off");
			expect(await alex.locator("[data-picked-count]").count()).toBe(0);
			expect(await alex.locator("[data-doc-whole]").count()).toBe(0);
			const other = await alex.locator("[data-sidebar='left'] [data-nav-doc]:not([data-current]):not([data-archived])").first().evaluate(titleOf);
			await openNavDoc(other);
			await until("the composer reads the other doc", chip, (t) => t.startsWith(other));
			expect(await tickOf(other)).toBe("off");
			expect(await tickOf("Main")).toBe("off");
			expect(await alex.locator("[data-picked-count]").count()).toBe(0);
			await openNavDoc("Main");
			await until("the composer reads Main again", chip, (t) => t.startsWith("Main"));
			await openBoardFiles(alex);
			await alex.locator("[data-file-group='notes'] > button").click().catch(() => {});
			const row = files().locator("[data-file-group='notes'] [data-board-file]").first();
			const tabs = () => alex.locator("[data-side-body]").getAttribute("data-side-body");
			const before = await tabs();
			await row.locator("[data-file-open]").click();
			await alex.locator("[data-file-main] [data-file-preview]").waitFor(T);
			expect(await tabs()).toBe(before);
			// Back to the doc, and open again.
			await alex.locator("[data-file-main] [data-file-back]").click();
			await until("the file is closed", () => alex.locator("[data-file-main]").count(), (n) => n === 0);
			await row.locator("[data-file-open]").click();
			await alex.locator("[data-file-main] [data-file-preview]").waitFor(T);
			expect(await row.locator("[data-tick]").getAttribute("data-tick")).toBe("off");
			expect(await alex.locator("[data-file-not-ticked]").count()).toBe(1);
			await alex.locator("[data-file-tick] [role='checkbox']").click();
			await until("the row is ticked", () => row.locator("[data-tick]").getAttribute("data-tick"), (v) => v === "on");
			expect(await alex.locator("[data-picked-count]").innerText()).toBe("1 picked");
			// Something is ticked: opening another doc leaves it ticked, and the composer reads the new doc with it.
			await openNavDoc(other);
			await until("the other doc is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === other);
			await until("the composer reads the other doc and the file", chip, (t) => t.startsWith(`${other}, `));
			expect(await tickOf(other)).toBe("off");
			expect(await tickOf("Main")).toBe("off");
			expect(await row.locator("[data-tick]").getAttribute("data-tick")).toBe("on");
			await openNavDoc("Main");
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
			// The doc row's ⋯ menu ticks it by hand: the whole doc is picked.
			await docRow("Main").hover();
			await docRow("Main").locator("[data-doc-menu]").click();
			await alex.locator("[data-doc-command='tick']").click();
			await alex.locator("[data-doc-whole]").waitFor(T);
			expect(await tickOf("Main")).toBe("on");
			expect(await alex.locator("[data-picked-count]").innerText()).toBe("2 picked");
			// Opening another doc closed the file: the doc's picked bar is on screen.
			await alex.locator("[data-picked-clear]").click();
			await until("nothing is picked", () => alex.locator("[data-picked-count]").count(), (n) => n === 0);
			expect(await alex.locator("[data-doc-whole]").count()).toBe(0);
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
