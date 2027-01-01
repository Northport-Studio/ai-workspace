import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { caretToEnd, journey, keepShot, seededProject } from "./helpers.ts";

/**
 * The Docs app (`/<org>/<KEY>/docs`): the project's docs listed in the app and its column, New doc making an Untitled
 * doc at its own address, a title and text written there by one person showing live for another, the doc kept on the
 * runner as `.yard/docs/<slug>.ydoc/index.md` (written by the browser, and a change to that file showing in the
 * browser), the old `/w/<workspace>/docs` addresses landing in the app, and the doc readable at phone width.
 *
 * Gone with the old workspace Docs view, so not here: the workspace canvas turned into a doc (groups as headings and
 * Cards), doc cards and their right-click menu, the Files list's doc rows with Archive and Delete, the slash menu's
 * Cards and repository items and the drag-and-drop placement of blocks, cards and files, the composer's context banner
 * (Add this doc, ticking docs), chats stored with a doc, title suggestions, and restored doc tabs.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let key: string;
/** The project's directory on the runner's disk. */
let home: string;
let docUrl = "";

const T = { timeout: 20_000 };
const both = () => [alex, hannah];
const docsUrl = () => `${e2e.baseUrl}/${e2e.seeded.org.slug}/${key}/docs`;
const editorOf = (page: Page) => page.locator("[data-doc-page] [contenteditable='true']").first();
const titleOf = (page: Page) => page.locator("[data-doc-page] input[aria-label='Title']");
/** The text of the doc bundles' pages on the runner's disk. */
const bundles = () =>
	[...new Glob(".yard/docs/*.ydoc/index.md").scanSync({ cwd: home, absolute: true, dot: true })].map((path) => ({ path, text: readFileSync(path, "utf8") }));

beforeAll(async () => {
	e2e = await startE2E();
	const project = await seededProject(e2e);
	key = project.key;
	const slug = e2e.seeded.container!.slug;
	const spec = [...new Glob(`**/${slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0];
	if (!spec) throw new Error("the seeded project has no directory on the runner");
	home = dirname(dirname(spec));
	// Nothing is moved first: a doc made in the app opens at once (the runner moves the project's docs to live documents
	// the first time one is opened).
	alex = await (await e2e.context("alex", undefined, { docs: true })).newPage();
	hannah = await (await e2e.context("hannah", undefined, { docs: true })).newPage();
}, 120_000);
afterAll(() => e2e?.stop());

describe("the Docs app", () => {
	test(
		"the old Docs address lands on the app; New doc makes an Untitled doc at its own address",
		journey("docs-new", both, async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/docs`, { waitUntil: "domcontentloaded" });
			await until("the old address redirects", () => new URL(alex.url()).pathname, (path) => path === `/${e2e.seeded.org.slug}/${key}/docs`, 20_000);
			await alex.locator("[data-docs-app] [data-docs-sidebar]").waitFor(T);
			await alex.locator("[data-docs-app] .p-main").getByRole("button", { name: "New doc" }).first().click();
			await alex.waitForURL(new RegExp(`/${key}/docs/[^/?]+$`), T);
			docUrl = alex.url();
			await editorOf(alex).waitFor(T);
			expect(await titleOf(alex).inputValue()).toBe("Untitled");
		}),
		60_000,
	);

	test(
		"a title and text written by Alex show for Hannah as they are written, and in the list",
		journey("docs-live", both, async () => {
			await hannah.goto(docUrl, { waitUntil: "domcontentloaded" });
			await editorOf(hannah).waitFor(T);
			const title = titleOf(alex);
			await title.fill("Bulk actions plan");
			await title.press("Enter");
			await editorOf(alex).click();
			await alex.keyboard.type("Select many assets, then act on them at once.");
			await until("Hannah sees the text", () => editorOf(hannah).innerText().catch(() => ""), (text) => text.includes("act on them at once"), 20_000);
			await until("Hannah sees the title", () => titleOf(hannah).inputValue().catch(() => ""), (value) => value === "Bulk actions plan", 20_000);
			await alex.locator("[data-docs-sidebar]").getByRole("link", { name: "Bulk actions plan" }).waitFor(T);
			await alex.goto(docsUrl(), { waitUntil: "domcontentloaded" });
			await alex.locator("[data-docs-list] a.p-row", { hasText: "Bulk actions plan" }).click();
			await until("the doc opens from the list", () => alex.url(), (url) => url === docUrl, 20_000);
			await until("its text is there", () => editorOf(alex).innerText().catch(() => ""), (text) => text.includes("act on them at once"));
		}),
		60_000,
	);

	test(
		"the doc is a Markdown file on the runner: the browser's text lands in it, and a change to it shows in the browser",
		journey("docs-file", both, async () => {
			const found = await until("the doc's file has the text", () => bundles().find((b) => b.text.includes("act on them at once")) ?? null, Boolean, 30_000);
			writeFileSync(found!.path, found!.text.replace("act on them at once.", "act on them at once.\n\nWritten in the file."));
			for (const page of both()) await until("the change shows", () => editorOf(page).innerText().catch(() => ""), (text) => text.includes("Written in the file."), 30_000);
		}),
		60_000,
	);

	test(
		"an old doc address opens the doc; at phone width the doc's last line is on screen once scrolled to the end",
		journey("docs-phone", both, async () => {
			const docId = new URL(docUrl).pathname.split("/").pop()!;
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/docs/${docId}`, { waitUntil: "domcontentloaded" });
			await until("the old doc address redirects", () => new URL(alex.url()).pathname, (path) => path.startsWith(`/${e2e.seeded.org.slug}/${key}/docs/`), 20_000);
			await until("the doc is open", () => editorOf(alex).innerText().catch(() => ""), (text) => text.includes("Written in the file."), 20_000);

			const phone = await (await e2e.context("alex", undefined, { docs: true })).newPage();
			try {
				await phone.setViewportSize({ width: 390, height: 844 });
				await phone.goto(docUrl, { waitUntil: "domcontentloaded" });
				const last = phone.locator("[data-doc-page] p", { hasText: "Written in the file." });
				await last.waitFor(T);
				await keepShot(phone, "docs-phone");
				await last.scrollIntoViewIfNeeded();
				const box = (await last.boundingBox())!;
				expect(box.y + box.height).toBeLessThanOrEqual(844);
				expect(box.y).toBeGreaterThanOrEqual(0);
			} finally {
				await phone.close();
			}
		}),
		60_000,
	);

	test(
		"a new doc offers templates; the editor's toolbar, / menu, outline, word count and ? sheet work, and a callout lands in the file",
		journey("docs-editor", both, async () => {
			await alex.goto(docsUrl(), { waitUntil: "domcontentloaded" });
			await alex.locator("[data-docs-app] .p-main").getByRole("button", { name: "New doc" }).first().click();
			await alex.waitForURL(new RegExp(`/${key}/docs/[^/?]+$`), T);
			await editorOf(alex).waitFor(T);
			await alex.locator("[data-doc-toolbar], .p-edtoolbar").first().waitFor(T);
			// An empty doc offers templates; the brief fills in its headings, to-dos and a note callout.
			await keepShot(alex, "docs-templates");
			await alex.locator("[data-doc-templates] [data-doc-template='brief']").click();
			await until("the template is in", () => editorOf(alex).innerText().catch(() => ""), (text) => text.includes("Acceptance criteria"), 20_000);
			await alex.locator("[data-doc-templates]").waitFor({ state: "detached", ...T });
			expect(await editorOf(alex).locator("[data-callout]").count()).toBeGreaterThan(0);
			expect(await editorOf(alex).locator("ul[data-type='taskList']").count()).toBeGreaterThan(0);
			// The outline lists the headings; words and reading time are under the title.
			const outline = alex.locator("[data-doc-outline]");
			for (const heading of ["Goal", "Context", "Acceptance criteria", "Open questions"]) await outline.getByText(heading, { exact: true }).waitFor(T);
			await until("the word count shows", () => alex.locator("[data-doc-stats]").innerText().catch(() => ""), (text) => /\d+ words · \d+ min read/.test(text), 10_000);
			// The page scrolls to its end: Linked from is wholly in view at the bottom.
			await alex.locator("[data-doc-page] [data-doc-backlinks]").waitFor(T);
			const shown = await alex.locator("[data-doc-page]").evaluate((scroller) => {
				scroller.scrollTop = scroller.scrollHeight;
				const links = scroller.querySelector("[data-doc-backlinks]")!.getBoundingClientRect();
				const view = scroller.getBoundingClientRect();
				const result = view.bottom <= innerHeight && links.bottom <= view.bottom + 1 && links.top >= view.top;
				scroller.scrollTop = 0;
				return result;
			});
			expect(shown).toBe(true);

			// The / menu offers every block kind, embeds and mentions; a callout goes in from it.
			await caretToEnd(alex, editorOf(alex).locator("p", { hasText: "Why now, and what we know." }));
			// The editor reads the click's caret from the page's selectionchange, a moment after the click.
			await alex.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("/");
			const menu = alex.locator("[data-slash-menu]");
			await menu.waitFor(T);
			for (const option of ["heading1", "bulletList", "taskList", "blockquote", "callout", "codeBlock", "table", "divider", "ref-object", "mention"])
				await menu.locator(`[data-slash-option='${option}']`).waitFor(T);
			await alex.keyboard.type("callout");
			await menu.locator("[data-slash-option='callout']").click();
			await alex.keyboard.type("Ship it behind a flag.");
			await until("the callout is there", () => editorOf(alex).locator("[data-callout]", { hasText: "Ship it behind a flag." }).count(), (n) => n === 1, 10_000);
			// The toolbar is one row; its block control reads the callout, and its menu's tone rows turn it into a warning.
			const toolbar = alex.locator("[data-doc-toolbar] [role='toolbar']");
			const rows = await toolbar.evaluate((bar) => new Set([...bar.querySelectorAll("button")].filter((b) => b.offsetParent).map((b) => Math.round(b.getBoundingClientRect().top))).size);
			expect(rows).toBe(1);
			const block = alex.locator("[data-doc-toolbar] [data-doc-block]");
			await until("the control reads the callout", () => block.getAttribute("data-doc-block"), (kind) => kind === "callout", 10_000);
			await block.click();
			const blockMenu = alex.locator("[data-doc-block-menu]");
			await blockMenu.getByText("Callout tone").waitFor(T);
			await blockMenu.getByRole("menuitemradio", { name: "Warning" }).click();
			await editorOf(alex).locator("[data-callout].warning", { hasText: "Ship it behind a flag." }).waitFor(T);
			await blockMenu.waitFor({ state: "detached", ...T });
			await until("the control reads the tone", () => block.innerText(), (text) => text.includes("Warning"), 10_000);
			await keepShot(alex, "docs-editor");
			// Raw round-trips: the callout is Markdown in the doc's file, and Hannah sees it.
			await until("the callout is in the file", () => bundles().find((b) => b.text.includes("> [!WARNING]\n> Ship it behind a flag.")) ?? null, Boolean, 30_000);
			await hannah.goto(alex.url(), { waitUntil: "domcontentloaded" });
			await editorOf(hannah).locator("[data-callout]", { hasText: "Ship it behind a flag." }).waitFor(T);

			// A row of the outline takes the caret to its heading.
			await outline.getByText("Open questions", { exact: true }).click();
			await until("the caret is in the heading", () => alex.evaluate(() => {
						const node = getSelection()?.focusNode;
						return (node instanceof Element ? node : node?.parentElement)?.closest("h2")?.textContent ?? "";
					}), (text) => text === "Open questions", 10_000);

			// ? opens the shortcuts sheet when the caret is not in a field.
			await alex.locator("[data-doc-stats]").click();
			await alex.keyboard.press("?");
			const sheet = alex.locator("[data-doc-shortcuts-sheet]");
			await sheet.waitFor(T);
			await sheet.getByText("Bold").first().waitFor(T);
			await keepShot(alex, "docs-shortcuts");
			// Its last button opens the app's own sheet, the keys that work on every page.
			await sheet.locator("[data-doc-shortcuts-all]").click();
			await sheet.waitFor({ state: "detached", ...T });
			await alex.getByRole("dialog", { name: "Keyboard shortcuts" }).getByText("Command palette").waitFor(T);
			await alex.keyboard.press("Escape");
			await alex.getByRole("dialog", { name: "Keyboard shortcuts" }).waitFor({ state: "detached", ...T });
		}),
		90_000,
	);

	test(
		"math: / makes a block whose TeX is drawn as it is typed, $…$ typed in a line is math while prices stay text, and both are TeX in the file",
		journey("docs-math", both, async () => {
			await alex.goto(docUrl, { waitUntil: "domcontentloaded" });
			await caretToEnd(alex, editorOf(alex).locator("p", { hasText: "Written in the file." }));
			await alex.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("/math");
			const menu = alex.locator("[data-slash-menu]");
			await menu.locator("[data-slash-option='math-inline']").waitFor(T);
			await menu.locator("[data-slash-option='math']").click();
			// The block opens as its TeX, with the drawing under it, live.
			const source = editorOf(alex).locator(".doc-math-block textarea.doc-math-source");
			await source.waitFor(T);
			await until("the field has the caret", () => source.evaluate((field) => field === document.activeElement), Boolean, 10_000);
			await alex.keyboard.type("\\int_0^1 x^2\\,dx");
			await editorOf(alex).locator(".doc-math-block .doc-math-preview .katex").waitFor(T);
			await keepShot(alex, "docs-math-editing");
			await alex.keyboard.press("Control+Enter");
			await source.waitFor({ state: "detached", ...T });
			await editorOf(alex).locator(".doc-math-block .doc-math-out .katex-display").waitFor(T);
			// The caret is on a line after the block: `$x^2$` and a space is math there, `$5 and $10` stays text.
			await alex.keyboard.type("Costs $5 and $10, or $x^2$ each.");
			await editorOf(alex).locator(".doc-math-inline .katex").waitFor(T);
			expect(await editorOf(alex).locator(".doc-math-inline").count()).toBe(1);
			await until("the text keeps the prices", () => editorOf(alex).innerText(), (text) => text.includes("Costs $5 and $10, or"), 10_000);
			await keepShot(alex, "docs-math");
			await until(
				"the math is TeX in the file",
				() => bundles().find((b) => b.text.includes("Written in the file."))?.text ?? "",
				// The math later in the line could close a price's `$`, so those are written `\$`.
				(text) => text.includes("$$\n\\int_0^1 x^2\\,dx\n$$") && text.includes("Costs \\$5 and \\$10, or $x^2$ each."),
				30_000,
			);
			await hannah.goto(docUrl, { waitUntil: "domcontentloaded" });
			await editorOf(hannah).locator(".doc-math-block .katex-display").waitFor(T);
			await editorOf(hannah).locator(".doc-math-inline .katex").waitFor(T);

			// The reading view (a phone) draws the math; a tap on it does not open its TeX.
			const phone = await (await e2e.context("alex", undefined, { docs: true })).newPage();
			try {
				await phone.setViewportSize({ width: 390, height: 844 });
				await phone.goto(docUrl, { waitUntil: "domcontentloaded" });
				const drawn = phone.locator("[data-doc-page] .doc-math-block .katex-display");
				await drawn.waitFor(T);
				await drawn.scrollIntoViewIfNeeded();
				await drawn.click();
				await phone.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
				expect(await phone.locator("[data-doc-page] .doc-math-source").count()).toBe(0);
				await keepShot(phone, "docs-math-read");
			} finally {
				await phone.close();
			}
		}),
		60_000,
	);
});

test("the docs logged no errors", () => {
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
