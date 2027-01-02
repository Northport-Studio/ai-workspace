import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, seededProject, toast } from "./helpers.ts";

/**
 * The Files app (`/<org>/<KEY>/files/<path>`): the project's folder as a table with the runner's bookkeeping and
 * dotfiles left out until the System folders switch is on, items' folders under Items, a file opened over the page and
 * Back to where it was, a file picked shown in the inspector with its preview, a folder at its own address, a text file
 * edited and saved to the runner, and Move to Trash with Undo and Restore. The old `/w/<workspace>/files` address lands
 * here. One person, one journey.
 *
 * Gone with the old Files view, so not here: the Everything tree and its Find a file, Add to canvas from a row's
 * menu, file blocks made from files, the project Files tab with its worktrees, and copying or moving files between a
 * project and the workspace (a project is the workspace now).
 */
let e2e: E2E;
let page: Page;
let key: string;
/** The project's directory on the runner's disk. */
let home: string;

/** A 1×1 PNG. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const T = { timeout: 15_000 };
const pages = () => [page];

const table = () => page.locator("[data-files-table]");
/** A row of the folder on screen, by the entry's path from the project's root. */
const row = (path: string) => table().locator(`tr[data-id="${path}"]`);
const rowIds = () => table().locator("tbody tr[data-id]").evaluateAll((els) => els.map((el) => el.getAttribute("data-id") ?? ""));
const inspector = () => page.locator("[data-files-inspector]");
/** One of the entries of a row's right-click menu. */
async function fromMenu(path: string, name: string): Promise<void> {
	await row(path).click({ button: "right" });
	await page.getByRole("menuitem", { name }).click();
}

async function openFiles(path = ""): Promise<void> {
	await page.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/${key}/files${path ? `/${path}` : ""}`, { waitUntil: "domcontentloaded" });
	await table().locator("tbody tr").first().waitFor({ timeout: 20_000 });
}

/** Picks a row as a click on its Kind cell does (the name is a link for folders). */
const pick = (path: string) => row(path).locator("td").nth(2).click();

beforeAll(async () => {
	e2e = await startE2E();
	key = (await seededProject(e2e)).key;
	const slug = e2e.seeded.container!.slug;
	const spec = [...new Glob(`**/${slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0];
	if (!spec) throw new Error("the seeded project has no directory on the runner");
	home = dirname(dirname(spec));
	// What an agent would leave behind: files nobody uploaded, written straight to the disk.
	writeFileSync(join(home, "notes-from-agent.md"), "# Notes from the agent\n\nWritten on the runner.\n");
	writeFileSync(join(home, "plain.txt"), "first line\n");
	mkdirSync(join(home, "uploads"), { recursive: true });
	writeFileSync(join(home, "uploads", "diagram.png"), PNG);
	// Tools leave dotfiles: hidden until asked for.
	mkdirSync(join(home, ".claude"), { recursive: true });
	writeFileSync(join(home, ".claude", "settings.json"), '{ "hidden": "settings of a tool" }\n');
	page = await (await e2e.context("alex")).newPage();
}, 120_000);
afterAll(() => e2e?.stop());

describe("the Files app", () => {
	test(
		"the old Files address lands on the app; it lists the person's files, not Yard's folders, and one switch shows the rest",
		journey("files-list", pages, async () => {
			await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/files?editor`, { waitUntil: "domcontentloaded" });
			await until("the old address redirects", () => new URL(page.url()).pathname, (path) => path.startsWith(`/${e2e.seeded.org.slug}/${key}/files`), 20_000);
			await table().locator("tbody tr").first().waitFor({ timeout: 20_000 });
			await row("notes-from-agent.md").waitFor(T);
			await row("uploads").waitFor(T);
			const ids = await rowIds();
			expect(ids.some((id) => id.startsWith("."))).toBe(false);

			const hidden = page.locator("[data-files-hidden]");
			expect(await hidden.getAttribute("aria-pressed")).toBe("false");
			await hidden.click();
			await row(".claude").waitFor(T);
			await hidden.click();
			await until("dotfiles hidden again", () => row(".claude").count(), (n) => n === 0);
		}),
		60_000,
	);

	test(
		"an item's folder is under Items by its key and title, not among the files",
		journey("files-items", pages, async () => {
			await openFiles();
			const slug = e2e.seeded.container!.slug;
			expect(await rowIds()).not.toContain(slug);
			await page.locator("[data-files-place='items']").click();
			await page.waitForURL(/\/files\/~items$/, T);
			await page.locator(`a[href$="/files/${slug}"]`).first().click();
			await row(`${slug}/spec.md`).waitFor(T);
		}),
		60_000,
	);

	test(
		"a file's name opens it over the page at its own address; the next file, then Back to the folder",
		journey("files-viewer", pages, async () => {
			await openFiles();
			await row("notes-from-agent.md").locator("a").first().click();
			await page.waitForURL(/notes-from-agent\.md\?view$/, T);
			const viewer = page.locator("[data-files-viewer]");
			await until("the rendered Markdown", () => viewer.innerText().catch(() => ""), (text) => text.includes("Written on the runner."));
			await page.keyboard.press("ArrowRight");
			await page.waitForURL(/plain\.txt\?view$/, T);
			await page.keyboard.press("Escape");
			await row("plain.txt").waitFor(T);
			expect(await row("plain.txt").getAttribute("aria-selected")).toBe("true");
		}),
		60_000,
	);

	test(
		"a file's details show in the inspector with its preview; a folder opens at its address, and a picture previews there",
		journey("files-inspector", pages, async () => {
			await openFiles();
			await fromMenu("notes-from-agent.md", "Details");
			await inspector().locator("[data-preview='markdown']").waitFor(T);
			await until("the rendered Markdown", () => inspector().locator("[data-preview='markdown']").innerText(), (text) => text.includes("Notes from the agent"));
			await inspector().getByRole("button", { name: "Close the inspector" }).click();
			await until("the inspector closed", () => inspector().count(), (n) => n === 0);
			await page.locator("[data-files-inspector-toggle]").click();

			await row("uploads").locator("a").first().click();
			await page.waitForURL(new RegExp(`/${key}/files/uploads$`), T);
			await row("uploads/diagram.png").waitFor(T);
			await pick("uploads/diagram.png");
			await until("the picture loaded", () => inspector().locator("[data-preview='image'] img").evaluate((el) => (el as HTMLImageElement).naturalWidth).catch(() => 0), (w) => w > 0);
		}),
		60_000,
	);

	test(
		"a text file opens in the editor at ?edit, and Save writes it to the runner",
		journey("files-edit", pages, async () => {
			await page.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/${key}/files/plain.txt?edit`, { waitUntil: "domcontentloaded" });
			const editor = page.locator("[data-files-editor='plain.txt']");
			await editor.waitFor({ timeout: 20_000 });
			expect(await editor.getAttribute("data-read-only")).toBe("no");
			const lines = editor.locator(".monaco-editor .view-lines");
			await until("the file's text", () => lines.innerText().then((t) => t.replace(/\u00a0/g, " ")).catch(() => ""), (text) => text.includes("first line"));
			await lines.click();
			await page.keyboard.press("Control+End");
			await page.keyboard.type("EDITED-IN-FILES");
			const save = editor.getByRole("button", { name: "Save" });
			await until("Save is offered", () => save.isEnabled(), Boolean);
			await save.click();
			await until("saved on the runner", () => readFileSync(join(home, "plain.txt"), "utf8"), (text) => text.includes("first line") && text.includes("EDITED-IN-FILES"));
			await editor.getByText("Saved", { exact: true }).waitFor(T);
		}),
		60_000,
	);

	test(
		"Move to Trash takes a file off the disk with Undo in the toast; from Trash, Restore puts it back",
		journey("files-trash", pages, async () => {
			writeFileSync(join(home, "doomed.md"), "# Doomed\n");
			await openFiles();
			await row("doomed.md").waitFor(T);
			await fromMenu("doomed.md", "Move to Trash");
			const moved = toast(page, "Moved doomed.md to Trash");
			await moved.waitFor(T);
			await until("off the disk", () => existsSync(join(home, "doomed.md")), (there) => !there);
			await until("off the list", () => row("doomed.md").count(), (n) => n === 0);
			// The toast's Undo brings it back at once.
			await moved.locator("[data-toast-action]").click();
			await until("back on the disk", () => existsSync(join(home, "doomed.md")), Boolean);
			await row("doomed.md").waitFor(T);

			// Again, and back from the Trash page this time.
			await fromMenu("doomed.md", "Move to Trash");
			await until("off the disk again", () => existsSync(join(home, "doomed.md")), (there) => !there);
			await openTrash();
			const restore = page.locator("[data-trash-table] tr", { hasText: "doomed.md" }).locator("[data-trash-restore]");
			await restore.click();
			await until("restored on the disk", () => existsSync(join(home, "doomed.md")), Boolean);
			expect(readFileSync(join(home, "doomed.md"), "utf8")).toBe("# Doomed\n");
		}),
		60_000,
	);
});

async function openTrash(): Promise<void> {
	await page.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/${key}/files/~trash`, { waitUntil: "domcontentloaded" });
	await page.locator("[data-trash-table] tr", { hasText: "doomed.md" }).waitFor({ timeout: 20_000 });
}

test("the file views logged no errors", () => {
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
