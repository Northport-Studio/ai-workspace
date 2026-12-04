import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, resourcesFolder } from "./helpers.ts";

/**
 * A repository's page: it opens on its Overview (pull requests, pushes to the default branch, issues, branches), its tabs
 * hold the lists and the files; a branch or a push is a context item: added to the context box by its button or
 * dragged in, and pinned onto the overview. A file of it still opens on its own address.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const WIDE = { width: 1440, height: 900 };

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
	await alex.locator("[data-view='home']").waitFor(T);
}, 120_000);
afterAll(() => e2e?.stop());

const sidebar = (page: Page) => page.locator("[data-sidebar='left']").first();
const box = (page: Page) => sidebar(page).locator("[data-context-box]");
const base = () => new URL(alex.url()).pathname.replace(/\/$/, "").split("/").slice(0, 4).join("/");

async function drag(page: Page, from: Locator, to: () => Locator): Promise<void> {
	const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
	await from.dispatchEvent("dragstart", { dataTransfer });
	const target = to();
	await target.waitFor(T);
	await target.dispatchEvent("dragenter", { dataTransfer });
	await target.dispatchEvent("dragover", { dataTransfer });
	await target.dispatchEvent("drop", { dataTransfer });
	await page.evaluate(() => window.dispatchEvent(new DragEvent("dragend")));
}

describe("a repository's page", () => {
	test(
		"it opens on its Overview from the Files list, with its git lists, and its tabs hold each list and the files",
		journey("repo-overview-tabs", () => [alex], async () => {
			await (await resourcesFolder(alex, "repos")).locator("[data-file-list-row^='repo:'] a").first().click();
			await alex.locator("[data-view='repo'] [data-repo-tab='overview'][aria-selected='true']").waitFor(T);
			for (const card of ["pulls", "pushes", "issues", "branches"]) await alex.locator(`[data-repo-overview] [data-repo-card='${card}']`).waitFor(T);
			await alex.locator("[data-repo-card='branches'] [data-repo-branch]").first().waitFor(T);
			await alex.locator("[data-repo-card='pushes'] [data-repo-commit]").first().waitFor(T);
			await alex.locator("[data-repo-card-all='branches']").click();
			await alex.locator("[data-repo-tab='branches'][aria-selected='true']").waitFor(T);
			await alex.locator("[data-repo-list='branches'] [data-repo-branch]").first().waitFor(T);
			await alex.locator("[data-repo-tab='files']").click();
			await alex.locator("[data-repo-files]").waitFor(T);
			// The tree and the open file each scroll on their own: a wheel over a long file scrolls the file, not nothing.
			await alex.locator("[data-repo-files] [data-file-row='atlas/README.md'] [role='treeitem']").click();
			const body = alex.locator("[data-repo-file='atlas/README.md'] [data-file-preview-body]");
			await body.waitFor(T);
			await body.evaluate((element) => element.append(Object.assign(document.createElement("pre"), { textContent: "a long file\n".repeat(400) })));
			const box = (await body.boundingBox())!;
			expect(box.y + box.height).toBeLessThanOrEqual(WIDE.height);
			await body.hover();
			await alex.mouse.wheel(0, 600);
			await until("the file scrolls under the wheel", () => body.evaluate((element) => element.scrollTop), (top) => top > 0);
			await alex.locator("[data-repo-tab='issues']").click();
			await alex.locator("[data-repo-list='issues']").waitFor(T);
			// The old Commits tab is Pushes to main.
			await alex.goto(`${alex.url().split("?")[0]}?tab=commits`);
			await alex.locator("[data-repo-tab='pushes'][aria-selected='true']").waitFor(T);
		}),
	);

	test(
		"⌘/Ctrl+Shift+F from any tab searches the text of every file, and a hit opens its file",
		journey("repo-overview-search", () => [alex], async () => {
			await alex.locator("[data-repo-tab='overview']").click();
			await alex.locator("[data-repo-tab='overview'][aria-selected='true']").waitFor(T);
			await alex.keyboard.press("Control+Shift+F");
			await alex.locator("[data-repo-tab='files'][aria-selected='true']").waitFor(T);
			await alex.locator("[data-repo-side='search'][aria-selected='true']").waitFor(T);
			const input = alex.locator("[data-workbench-search] input");
			await until("the search box has the caret", () => input.evaluate((element) => element === document.activeElement), (focused) => focused);
			await input.fill("atlas");
			await alex.locator("[data-search-hit='README.md:1']").click(T);
			await alex.locator("[data-repo-file='atlas/README.md'] [data-file-preview-body]").waitFor(T);
			// Back to the tree.
			await alex.locator("[data-repo-side='files']").click();
			await alex.locator("[data-repo-files]").waitFor(T);
		}),
	);

	test(
		"a branch goes into the context by its button and by a drag, and a pinned push is on the overview",
		journey("repo-overview-context", () => [alex], async () => {
			await alex.locator("[data-repo-tab='overview']").click();
			const branch = alex.locator("[data-repo-card='branches'] [data-repo-branch]").first();
			await branch.waitFor(T);
			const name = (await branch.getAttribute("data-repo-branch"))!;
			await branch.locator("[data-repo-to-context] button").click();
			await box(alex).locator("[data-context-chip$=':" + name + "']").waitFor(T);
			// The menu clears it; a drag puts it back.
			await box(alex).locator("[data-context-head]").click();
			await alex.locator("[data-context-action='clear']").click();
			await until("cleared", () => box(alex).count(), (n) => n === 0);
			await drag(alex, branch, () => sidebar(alex).locator("[data-drop-target='context']"));
			await box(alex).locator("[data-context-chip$=':" + name + "']").waitFor(T);
			// A push pinned: it is a card of the overview's Pinned.
			const push = alex.locator("[data-repo-card='pushes'] [data-repo-commit]").first();
			await push.locator("button[aria-label^='Pin']").click();
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/pinned")}`);
			await alex.locator("[data-overview-section='pinned'] [data-pinned-card*='@commit:']").waitFor(T);
			expect(await alex.locator("[data-overview-section='pinned'] [data-pinned-card*='@commit:']").count()).toBe(1);
			await box(alex).locator("[data-context-head]").click();
			await alex.locator("[data-context-action='clear']").click();
		}),
	);

	test(
		"a file of the repository still opens on its own address",
		journey("repo-overview-file", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}${base()}/repos/atlas/file?path=README.md`);
			await alex.locator("[data-view='repo-file'][data-repo-file='README.md']").waitFor(T);
		}),
	);
});

test("the repository page logged no errors", () => {
	expect(e2e.errors.filter((e) => !/status of 409/.test(e))).toEqual([]);
});
