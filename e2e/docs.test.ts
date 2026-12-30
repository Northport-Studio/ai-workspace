import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, seededProject } from "./helpers.ts";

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
	// A doc's page is its own live document: the project's docs move to live documents first, as an owner does once.
	await e2e.api("alex", `/v1/workspaces/${project.id}/migrate-docs`, { method: "POST" });
	await e2e.api("alex", `/v1/workspaces/${project.id}/docs/move-to-live`, { json: {} });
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
});

test("the docs logged no errors", () => {
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
