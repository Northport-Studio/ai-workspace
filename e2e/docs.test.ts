import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot } from "./helpers.ts";

/**
 * A board as docs: opening it moves its tabs into docs once (a group becomes a heading and a Cards block of its
 * members) and shows a doc, never the canvas; an old tab's link opens the doc that tab became. The side nav lists the
 * docs and the board's files by kind. A new doc is Untitled and names itself from what is written in it. "/" offers
 * Blocks; a row dragged from the side is placed where it is dropped; the doc is a Markdown file on the runner, and
 * editing that file changes the doc. Opening a file shows it beside the chats without ticking it; ticking a doc picks
 * it whole.
 */
let e2e: E2E;
let alex: Page;
let pricingSheet = "";

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
const ws = () => e2e.seeded.workspace!.id;
const file = (path: string) => e2e.api<{ content: string }>("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`);
const docRows = () => alex.locator("[data-sidebar='left'] [data-board-doc]");
const docTitles = () => docRows().evaluateAll((els) => els.map((el) => el.querySelector("span.truncate, span[class*='truncate']")?.textContent?.trim() ?? ""));

beforeAll(async () => {
	e2e = await startE2E();
	// A second tab on the first board, made before the board is ever opened as docs: it becomes a doc of its own.
	const sheet = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws()}/sheets`, { json: { name: "Pricing" } });
	pricingSheet = sheet.id;
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	await alex.waitForSelector(DOC_READY, T);
}, 180_000);
afterAll(() => e2e?.stop());

describe("docs", () => {
	test(
		"opening the board shows a doc, not the canvas; its two tabs are two docs; a group is a heading and Cards of its members; the files are listed by kind",
		journey("docs-open", () => [alex], async () => {
			expect(await alex.locator("[data-canvas]").count()).toBe(0);
			await until("two docs in the side nav", docTitles, (titles) => titles.length === 2);
			expect(await docTitles()).toEqual(["Main", "Pricing"]);
			// The seeded group "UI rules" became a heading with its members as cards.
			await alex.locator(`${DOC_READY} h2:has-text('UI rules')`).waitFor(T);
			expect(await alex.locator(`${DOC_READY} > .doc-cards`).count()).toBeGreaterThanOrEqual(1);
			// Files by kind, each with a count; Uploads first.
			const groups = await alex.locator("[data-sidebar='left'] [data-file-group]").evaluateAll((els) => els.map((el) => el.getAttribute("data-file-group")));
			expect(groups.slice(0, 9)).toEqual(["images", "files", "notes", "links", "code", "research", "prototypes", "repos", "projects"]);
			expect(await alex.locator("[data-sidebar='left'] [data-board-uploads]").count()).toBe(1);
			expect(Number(await alex.locator("[data-file-group='notes'] [data-file-group-count]").innerText())).toBeGreaterThan(0);
			// The doc is a Markdown file on the runner, its placed blocks as block references.
			await until("docs/main.md is written", async () => (await file("docs/main.md").catch(() => ({ content: "" }))).content, (text) => text.includes("[[block:"));
			await keepShot(alex, "docs-open");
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
			await phone.waitForSelector(DOC_READY, T);
			const narrow = await clear(phone);
			expect(narrow.lastBottom).toBeLessThanOrEqual(narrow.composerTop);
			await phone.close();
		}),
	);

	test(
		"an old link to a tab opens the doc that tab became",
		journey("docs-old-link", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}?sheet=${pricingSheet}`);
			await alex.waitForSelector(DOC_READY, T);
			await until("Pricing is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Pricing");
			expect(await alex.locator("[data-canvas]").count()).toBe(0);
		}),
	);

	test(
		"a new doc is Untitled, suggests names once something is written in it, and takes one when picked",
		journey("docs-untitled", () => [alex], async () => {
			await alex.locator("[aria-label='New doc']").click();
			await until("an untitled doc opens", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Untitled");
			await alex.locator("[data-sidebar='left'] [data-board-doc][data-open] [data-doc-naming]").waitFor(T);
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
			await alex.keyboard.type("/repo ");
			await alex.keyboard.press("Backspace");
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
		"a row dragged from the side nav is placed in the doc where it is dropped",
		journey("docs-drag-in", () => [alex], async () => {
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
			await alex.locator("[data-sidebar='left'] [data-board-doc] button").nth(1).click();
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
		"opening a file shows it in the main pane without ticking it, with the chats unchanged; Tick for the composer ticks it; ticking a doc picks it whole, and Clear unticks everything",
		journey("docs-preview-tick", () => [alex], async () => {
			await alex.locator("[data-file-group='notes'] > button").click().catch(() => {});
			const row = alex.locator("[data-file-group='notes'] [data-board-file]").first();
			const tabs = () => alex.locator("[data-side-body]").getAttribute("data-side-body");
			const before = await tabs();
			await row.locator("button").nth(1).click();
			await alex.locator("[data-file-main] [data-file-preview]").waitFor(T);
			expect(await tabs()).toBe(before);
			// Back to the doc, and open again.
			await alex.locator("[data-file-main] [data-file-back]").click();
			await until("the file is closed", () => alex.locator("[data-file-main]").count(), (n) => n === 0);
			await row.locator("button").nth(1).click();
			await alex.locator("[data-file-main] [data-file-preview]").waitFor(T);
			expect(await row.locator("[data-tick]").getAttribute("data-tick")).toBe("off");
			expect(await alex.locator("[data-file-not-ticked]").count()).toBe(1);
			await alex.locator("[data-file-tick] [role='checkbox']").click();
			await until("the row is ticked", () => row.locator("[data-tick]").getAttribute("data-tick"), (v) => v === "on");
			// The doc row's box picks the whole doc.
			await alex.locator("[data-sidebar='left'] [data-board-doc][data-open] [data-tick]").click();
			await alex.locator("[data-doc-whole]").waitFor(T);
			expect(await alex.locator("[data-picked-count]").innerText()).toBe("2 picked");
			// The doc's picked bar is under the file: back to the doc to clear it.
			await alex.locator("[data-file-main] [data-file-back]").click();
			await alex.locator("[data-picked-clear]").click();
			await until("nothing is picked", () => alex.locator("[data-picked-count]").count(), (n) => n === 0);
			expect(await alex.locator("[data-doc-whole]").count()).toBe(0);
		}),
	);

	test(
		"editing the doc's Markdown file on the runner changes the doc in the browser",
		journey("docs-file", () => [alex], async () => {
			await alex.locator("[data-sidebar='left'] [data-board-doc] button").nth(1).click();
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
			const { content } = await file("docs/main.md");
			await e2e.api("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent("docs/main.md")}`, { method: "PUT", json: { content: content.replace(/\n\n/, "\n\nWritten in the file.\n\n") } });
			await alex.locator(`${DOC_READY} p:has-text('Written in the file.')`).waitFor({ timeout: 30_000 });
		}),
	);
});
