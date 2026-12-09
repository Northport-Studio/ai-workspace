import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, libraryOf, navSection, openDoc, openFilesPage, newDocFromSidebar, recentRows } from "./helpers.ts";

/**
 * The workspace's docs: opened once, the workspace's own canvas becomes a doc (a group becomes a heading and a Cards
 * block of its members) and its Docs page lists every doc as a card, never the canvas and no doc of its own accord; an
 * old board's address (`/b/<board>`) opens that page. The sidebar lists the docs under Docs, and the workspace's Files
 * panel beside the sidebar holds the docs folder with the doc's file. A new doc is Untitled and names itself from what is written in it. "/" offers
 * Blocks; a block dragged onto the doc is placed where it is dropped, and a file's "Add to this doc" (the file dialog)
 * places it; the doc is a Markdown file on the runner, and editing that file changes the doc. The page has no composer
 * of its own: "Start work" floats over it and opens the work composer. The open doc is never in that composer's context
 * by itself: a banner offers "Add this doc", and the next doc opened takes its place in the banner. Opening a file shows
 * it in the file dialog over the doc, the chats unchanged; ticking a doc (its row's ⋯ menu) picks it whole and puts it
 * in the composer's context, also from another doc. A doc row's ⋯ menu archives a doc or deletes it, the last one too.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
const ws = () => e2e.seeded.workspace!.id;
const file = (path: string) => e2e.api<{ content: string }>("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`);
/** The file the doc "Main" is kept in (`docs/<id prefix>-main.md`), from the workspace's index of docs. */
const mainFile = async () => (JSON.parse((await file(".yard/docs.json")).content) as { title: string; file: string }[]).find((d) => d.title === "Main")!.file;
/** The workspace's docs on the Files page's list (archived ones only when searched for). */
const FILES_LIST = "[data-view='everything'] [data-files-list]";
const docRows = () => alex.locator(`${FILES_LIST} [data-file-list-row^='doc:']`);
const docTitles = () => docRows().evaluateAll((els) => els.map((el) => el.querySelector("[data-list-title]")?.textContent?.trim() ?? ""));
/** A doc's row on the Files list, by its title. */
const navDoc = (title: string) => docRows().filter({ hasText: title }).first();
/** Opens a doc from its row on the Files list. */
const openNavDoc = (title: string) => openDoc(alex, title);
/** Writes a file into the workspace home through the API. */
const put = (path: string, content: string) => e2e.api("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });
/** A file placed in the open doc, by its name. */
const placed = (name: string) => alex.locator(`${DOC_READY} [data-doc-embed]`, { hasText: name });
/** Opens a file placed in the open doc: it opens in the file dialog, over the doc. */
async function openPlaced(name: string) {
	await placed(name).first().click();
	await alex.locator("[data-file-dialog]").waitFor(T);
}
/** A file from the computer dropped on the open doc, before its second heading: uploaded, and placed there on its own. */
async function dropFile(name: string, text: string) {
	await alex.evaluate(
		([name, text]: [string, string]) => {
			const dt = new DataTransfer();
			dt.items.add(new File([text], name, { type: "text/markdown" }));
			const target = document.querySelectorAll("[data-doc-body] .paper-doc > h2")[0]!;
			const rect = target.getBoundingClientRect();
			for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: rect.left + 10, clientY: rect.top + 4 }));
		},
		[name, text] as [string, string],
	);
	await placed(name).first().waitFor(T);
}
/** The workspace's docs: the Files page's list, filtered to docs. */
const DOCS_PAGE = FILES_LIST;
const toDocsPage = async (page: Page = alex) => {
	await navSection(page, "docs");
};

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	await navSection(alex, "docs");
}, 180_000);
afterAll(() => e2e?.stop());

describe("docs", () => {
	test(
		"the Docs page lists the workspace's docs, not the canvas nor a doc; the canvas with blocks is a doc; a group is a heading and Cards of its members; the docs folder holds its file",
		journey("docs-open", () => [alex], async () => {
			expect(await alex.locator("[data-canvas]").count()).toBe(0);
			expect(await alex.locator("[data-doc-page]").count()).toBe(0);
			await until("one doc in the sidebar", docTitles, (titles) => titles.length === 1);
			expect(await docTitles()).toEqual(["Main"]);
			await keepShot(alex, "docs-overview");
			await openDoc(alex, "Main");
			// The seeded group "UI rules" became a heading with its members as cards.
			await alex.locator(`${DOC_READY} h2:has-text('UI rules')`).waitFor(T);
			expect(await alex.locator(`${DOC_READY} > .doc-cards`).count()).toBeGreaterThanOrEqual(1);
			// The workspace's Files page: the docs folder holds the doc's file.
			const tree = await openFilesPage(alex);
			const docsRow = tree.locator('[data-file-row="docs"]');
			await docsRow.waitFor(T);
			const main = await mainFile();
			if (!(await tree.locator(`[data-file-row="${main}"]`).count())) await docsRow.locator("[role='treeitem']").click();
			await tree.locator(`[data-file-row="${main}"]`).waitFor(T);
			// Back to the doc (the Files page was two steps: its list, then its folders).
			await openDoc(alex, "Main");
			await alex.waitForSelector(DOC_READY, T);
			// The doc is a Markdown file on the runner, its placed blocks as block references.
			await until("Main's file is written", async () => (await file(main).catch(() => ({ content: "" }))).content, (text) => text.includes("[[block:"));
			await keepShot(alex, "docs-open");
		}),
	);

	test(
		"a doc's card on the Docs page opens it, a right-click on it opens its ⋯ menu; the sidebar's Docs heading goes back to the page",
		journey("docs-page-cards", () => [alex], async () => {
			// On a doc the Library is the current place, whose square only hides or shows its list: the Docs heading goes to the page.
			await navSection(alex, "docs");
			const card = alex.locator(`${DOCS_PAGE} [data-nav-doc]`, { hasText: "Main" }).first();
			await card.click({ button: "right" });
			const menu = alex.locator("[data-nav-item-menu='doc']");
			await menu.waitFor(T);
			for (const command of ["copy-link", "archive", "delete", "open-new-tab"]) expect(await menu.locator(`[data-doc-command='${command}']`).count()).toBe(1);
			await keepShot(alex, "docs-card-context-menu");
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", ...T });
			await card.locator("a").first().click();
			await alex.waitForSelector(DOC_READY, T);
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
		}),
	);

	test(
		"scrolled to the end, the doc's last line is on screen, at 1440×900 and at 390×844",
		journey("docs-clear-of-composer", () => [alex], async () => {
			const clear = async (page: Page) => {
				await page.locator("[data-doc-scroll]").evaluate((el) => (el.scrollTop = el.scrollHeight));
				await page.waitForTimeout(300);
				const last = await page.locator(`${DOC_READY} > :last-child`).boundingBox();
				const scroll = await page.locator("[data-doc-scroll]").boundingBox();
				return { lastBottom: (last?.y ?? 0) + (last?.height ?? 0), composerTop: (scroll?.y ?? 0) + (scroll?.height ?? 0) };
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
		"an old board's address opens the workspace's Docs page, not the canvas nor a doc",
		journey("docs-old-link", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/b/brd_gone`);
			await alex.locator("[data-view='home']").waitFor(T);
			expect(new URL(alex.url()).pathname).toBe(e2e.path("/:org/w/:workspace"));
			expect(await alex.locator("[data-canvas]").count()).toBe(0);
			expect(await alex.locator("[data-doc-page]").count()).toBe(0);
		}),
	);

	test(
		"a new doc is Untitled, suggests names once something is written in it, and takes one when picked",
		journey("docs-untitled", () => [alex], async () => {
			await newDocFromSidebar(alex);
			await until("an untitled doc opens", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Untitled");
			await alex.locator("[data-doc-page] [data-doc-naming]").waitFor(T);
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
			expect(blocks).toHaveLength(10);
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
				dt.setData("application/x-yard-item", JSON.stringify([{ type: "block", id: blockId, label: "Block", source: {} }]));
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
			// Opened from the doc, the file's dialog offers "Add to this doc" while the doc is open, and places it again.
			const dropped = await placed("dropped-from-computer.md").count();
			await openPlaced("dropped-from-computer.md");
			const dialog = alex.locator("[data-file-dialog]");
			await dialog.locator("[data-file-dialog-fact='open-now']").waitFor(T);
			expect(await dialog.locator("[data-file-dialog-fact='open-now']").innerText()).toContain("Doc “Main”");
			await dialog.locator("[data-file-use='doc'] button").click();
			await until("placed once more", () => placed("dropped-from-computer.md").count(), (n) => n === dropped + 1);
			await dialog.locator("[data-window-close] button").click();
			await dialog.waitFor({ state: "detached", ...T });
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
			// A file these cards do not hold, placed on its own: dropped from the computer before a heading.
			await dropFile("into-cards.md", "# Into the cards\n");
			const alone = alex.locator(`${DOC_READY} > .doc-embed`, { hasText: "into-cards.md" });
			await alone.waitFor(T);
			const id = (await alone.getAttribute("data-embed"))!;
			expect(before).not.toContain(id);
			// What is dropped on a doc lands in the workspace's uploads folder first.
			expect([...new Glob("**/uploads/*into-cards*.md").scanSync({ cwd: e2e.stack.dataDir, dot: true })].length).toBe(1);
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
		"the open doc is not ticked, and the next doc opened leaves it so; opening a file shows it in the file dialog over the doc, with the chats unchanged; ticking a doc picks it whole and puts it in the composer's context, also with another doc open; Clear unticks everything; Add this doc adds the open one",
		journey("docs-preview-tick", () => [alex], async () => {
			// The docs opened lately: their rows in the sidebar's Recents stay beside the open doc, with their tick.
			const library = (await libraryOf(e2e)).docs;
			const second = library.find((doc) => doc.title !== "Main")!;
			const pinned = await recentRows(e2e, alex, library.filter((doc) => doc.title === "Main" || doc.id === second.id).map((doc) => ({ kind: "doc" as const, id: doc.id, label: doc.title })));
			const docRow = (title: string) => pinned.locator("[data-nav-doc]").filter({ hasText: title }).first();
			const tickOf = (title: string) => docRow(title).getAttribute("data-tick");
			// Opened from those rows, so the doc page (and what it has picked) stays.
			const openNavDoc = async (title: string) => {
				await docRow(title).locator("a").first().click();
				await until(`${title} is open`, () => alex.locator("[data-doc-crumb]").innerText().catch(() => ""), (crumb) => crumb === title, 20_000);
				await alex.waitForSelector(DOC_READY, T);
			};
			await openNavDoc("Main");
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
			// Opening a doc ticks nothing.
			await until("Main is not ticked", () => tickOf("Main"), (tick) => tick === "off");
			expect(await alex.locator("[data-picked-count]").count()).toBe(0);
			expect(await alex.locator("[data-doc-whole]").count()).toBe(0);
			const other = second.title;
			await openNavDoc(other);
			expect(await tickOf(other)).toBe("off");
			await until("Main is not ticked", () => tickOf("Main"), (tick) => tick === "off");
			await openNavDoc("Main");
			// A file opens in the file dialog over the doc: the chats stay as they were, and nothing is ticked.
			const tabs = () => alex.locator("[data-side-body]").getAttribute("data-side-body");
			const before = await tabs();
			await openPlaced("dropped-from-computer.md");
			const dialog = alex.locator("[data-file-dialog]");
			expect(await tabs()).toBe(before);
			expect(await alex.locator("[data-doc-page]").count()).toBe(1);
			// "Use it:" offers the open doc.
			await dialog.locator("[data-file-use='doc']").waitFor(T);
			await dialog.locator("[data-window-close] button").click();
			await dialog.waitFor({ state: "detached", ...T });
			expect(await alex.locator("[data-picked-count]").count()).toBe(0);
			// The doc row's ⋯ menu ticks it by hand: the whole doc is picked, and it is in the composer's context.
			await docRow("Main").hover();
			await docRow("Main").locator("[data-doc-menu]").click();
			await alex.locator("[data-doc-command='tick']").click();
			await alex.locator("[data-doc-whole]").waitFor(T);
			await until("Main is ticked", () => tickOf("Main"), (tick) => tick === "on");
			expect(await alex.locator("[data-picked-count]").innerText()).toBe("1 picked");
			// Something is ticked: opening another doc leaves it ticked.
			await openNavDoc(other);
			await until("the other doc is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === other);
			await until("Main is ticked", () => tickOf("Main"), (tick) => tick === "on");
			// Clear unticks everything.
			await alex.locator("[data-picked-clear]").click();
			await until("nothing is picked", () => alex.locator("[data-picked-count]").count(), (n) => n === 0);
			await until("Main is not ticked", () => tickOf("Main"), (tick) => tick === "off");
			await openNavDoc("Main");
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
		}),
	);

	test(
		"editing the doc's Markdown file on the runner changes the doc in the browser",
		journey("docs-file", () => [alex], async () => {
			await openNavDoc("Main");
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
			const main = await mainFile();
			const { content } = await file(main);
			await e2e.api("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(main)}`, { method: "PUT", json: { content: content.replace(/\n\n/, "\n\nWritten in the file.\n\n") } });
			await alex.locator(`${DOC_READY} p:has-text('Written in the file.')`).waitFor({ timeout: 30_000 });
		}),
	);

	test(
		"a chat started from the doc is stored with the doc and listed under it; a question the agent wrote into the doc is answered there and posted to that chat",
		journey("docs-chat-question", () => [alex], async () => {
			type Chat = { id: string; docId: string | null; messages: number; blockId: string | null };
			const chats = () => e2e.api<{ chats: Chat[] }>("alex", `/v1/workspaces/${ws()}/chats`).then((r) => r.chats.filter((c) => !c.blockId && c.messages > 0));
			await openNavDoc("Main");
			await alex.waitForSelector(DOC_READY, T);
			await alex.locator("[data-doc-chats] [data-composer-text]").click();
			await alex.locator("[data-doc-chats] [data-composer-text]").fill("@@say Let me ask in the doc.");
			await alex.locator("[data-doc-chats] [data-composer-send]").click();
			const chat = (await until("a chat on the doc", chats, (list) => list.some((c) => !!c.docId), 30_000)).find((c) => !!c.docId)!;
			const docId = await alex.locator("[data-doc-page]").getAttribute("data-doc-page");
			expect(chat.docId).toBe(docId);
			await alex.locator("[aria-label='All chats by doc']").click();
			await alex.locator(`[data-chat-history] [data-history-doc='${docId}']`).waitFor(T);
			expect(await alex.locator(`[data-chat-history] [data-history-chat='${chat.id}']`).count()).toBe(1);
			await alex.keyboard.press("Escape");

			// A question fence in the doc's file is a card; a pick waits for Send answers, which posts it to the chat.
			const main = await mainFile();
			const { content } = await file(main);
			const question = ["```question", "id: q-who", `chat: ${chat.id}`, "of: 1 of 1", "Who may see it?", "- Everyone in the workspace", "- Only its members", "```"].join("\n");
			await put(main, `${content.trimEnd()}\n\n${question}\n`);
			const card = alex.locator(`${DOC_READY} [data-doc-question]`);
			await card.first().waitFor({ timeout: 30_000 });
			expect(await card.first().innerText()).toContain("Who may see it?");
			await card.first().getByRole("radio", { name: /Only its members/ }).click();
			await alex.locator(`${DOC_READY} [data-doc-answered]`).waitFor(T);
			const unsent = alex.locator("[data-doc-unsent-answers]");
			await unsent.getByRole("button", { name: /^Send answers?$/ }).click();
			const posted = alex.locator("[data-doc-chats]", { hasText: "You answered in the doc" });
			await posted.waitFor({ timeout: 30_000 });
			expect(await posted.innerText()).toContain("“Only its members”");
		}),
	);

	test(
		"reloading restores the open tabs with their unsent text; tabs close and reorder",
		journey("docs-tabs", () => [alex], async () => {
			const page = alex;
			const strip = page.locator("[data-tab-strip]");
			const tabKeys = () => strip.locator("[data-tab]:not([data-tab='home'])").evaluateAll((els) => els.map((el) => el.getAttribute("data-tab")!));
			await openNavDoc("Main");
			const docKey = (await strip.locator("[data-tab^='doc:'][data-tab-active]").getAttribute("data-tab", T))!;
			// Pressed while on screen it stays when the project opens; the project stays because it is written in.
			await strip.locator(`[data-tab='${docKey}'][data-tab-active] [role='tab']`).click();
			await strip.locator(`[data-tab='${docKey}']:not([data-tab-preview])`).waitFor(T);
			const project = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${ws()}/containers`, { json: { title: "Tab project", instructions: "Say hello", blocks: [] } });
			const list = await navSection(page, "projects");
			await list.locator(`[data-nav-doc='${project.id}'] a`).click();
			await strip.locator(`[data-tab='project:${project.slug}'][data-tab-active]`).waitFor(T);
			const field = page.locator("[data-chat-window] [data-composer-text]").first();
			await field.waitFor(T);
			await field.fill("Not sent yet");
			await strip.locator(`[data-tab='${docKey}'] [role='tab']`).click();
			await until("it is kept", () => page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("yard:tabs:")).map(([, value]) => value).join()), (now) => now.includes("Not sent yet"));

			await page.reload({ waitUntil: "domcontentloaded" });
			await strip.locator(`[data-tab='${docKey}'][data-tab-active]`).waitFor(T);
			await strip.locator(`[data-tab='project:${project.slug}'] [role='tab']`).click();
			await until("the unsent text is back", () => field.inputValue(), (now) => now === "Not sent yet", 15_000);

			// Reorder by dragging, then close: the neighbour comes forward, and it stays closed after a reload.
			const before = await tabKeys();
			await strip.locator(`[data-tab='${before[1]}']`).dragTo(strip.locator(`[data-tab='${before[0]}']`));
			await until("the order changes", tabKeys, (now) => now[0] === before[1]);
			await strip.locator(`[data-tab='project:${project.slug}']`).hover();
			await strip.locator(`[data-tab='project:${project.slug}'] button[aria-label^='Close']`).click();
			await strip.locator(`[data-tab='project:${project.slug}']`).waitFor({ state: "detached", ...T });
			await page.reload({ waitUntil: "domcontentloaded" });
			await strip.locator(`[data-tab='${docKey}'][data-tab-active]`).waitFor(T);
			expect(await strip.locator(`[data-tab='project:${project.slug}']`).count()).toBe(0);
		}),
		120_000,
	);

	test(
		"a doc row's ⋯ menu on the Files list archives a doc and deletes it; the last doc can go too, and the list has none",
		journey("docs-archive-delete", () => [alex], async () => {
			const find = () => alex.locator(`${FILES_LIST} [data-files-find] input, ${FILES_LIST} input[data-files-find]`).first();
			const menuOf = async (title: string) => {
				if (!(await alex.locator(FILES_LIST).count())) await toDocsPage();
				const row = navDoc(title);
				await row.hover();
				await row.locator("[data-list-menu]").click();
			};
			const confirmDelete = async () => {
				await alex.getByRole("menuitem", { name: "Delete…" }).click();
				await alex.getByRole("button", { name: "Delete doc", exact: true }).click();
			};
			await toDocsPage();
			// Archive opens the doc's board to archive it there: the list is read on the Files page again.
			const listed = async () => {
				if (!(await alex.locator(FILES_LIST).count())) await toDocsPage();
				return docTitles();
			};
			const named = (await docTitles()).find((title) => title !== "Main")!;
			// Archived: out of the list, found again when searched for.
			await menuOf(named);
			await keepShot(alex, "docs-row-menu");
			await alex.getByRole("menuitem", { name: "Archive" }).click();
			await until("only Main is left with the docs", listed, (titles) => titles.length === 1 && titles[0] === "Main");
			await find().fill(named);
			await navDoc(named).waitFor(T);
			// Deleted from there, then Main, the last doc.
			await menuOf(named);
			await confirmDelete();
			// Deleting it (where its doc page is) may leave the Files page: searched for there again, it is not found.
			await alex.getByRole("button", { name: "Delete doc", exact: true }).waitFor({ state: "detached", ...T });
			const searched = async () => {
				if (!(await alex.locator(FILES_LIST).count())) await toDocsPage();
				if ((await find().inputValue()) !== named) await find().fill(named);
				return navDoc(named).count();
			};
			await until("no archived doc", searched, (n) => n === 0);
			await until("it is gone from the library", () => libraryOf(e2e).then((library) => library.docs.some((doc) => doc.title === named)), (there) => !there);
			await find().fill("");
			await openNavDoc("Main");
			await alex.waitForSelector(DOC_READY, T);
			await menuOf("Main");
			await confirmDelete();
			await toDocsPage();
			await until("no doc left", () => docRows().count(), (n) => n === 0);
			await keepShot(alex, "docs-none-left");
			// It stays gone: the workspace does not make a new one on the way back in.
			await alex.reload();
			await toDocsPage();
			await until("still no doc", () => docRows().count(), (n) => n === 0);
		}),
	);
});
