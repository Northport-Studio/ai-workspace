import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot } from "./helpers.ts";

/**
 * "/" → Code from a repository in a doc offers more than the code blocks the board already has: every repository of
 * the workspace, then the files of one (searched by name), then the whole file or a range of lines typed into the
 * search. What is picked becomes a read-only code block, placed in the doc where "/" was typed, showing its lines.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";

beforeAll(async () => {
	e2e = await startE2E();
	// A doc in the address keeps the board open (without one the workspace goes Home); the sidebar opens its doc.
	alex = await e2e.open("alex", "/:org/w/:workspace?doc=none", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	await alex.locator("[data-sidebar='left'] [data-nav-doc][data-nav-kind='doc']").filter({ hasText: "Main" }).locator("a").first().click(T);
	await alex.locator(DOC_READY).waitFor(T);
}, 180_000);
afterAll(() => e2e?.stop());

describe("doc code picker", () => {
	test(
		"a repository, then a file, then its lines: the excerpt is placed with its lines; the row above the search goes back",
		journey("doc-code-picker", () => [alex], async () => {
			await alex.locator(DOC_READY).click();
			await alex.keyboard.press("Control+End");
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("/");
			await alex.locator("[data-slash-menu] [data-slash-option='blocks:code']").click();
			const picker = alex.locator("[data-reference-menu^='kind:code'], [data-reference-menu^='code:']");
			await picker.waitFor(T);
			// The board's code first, then the workspace's repositories.
			await picker.locator("[data-reference-option='northport/atlas']").click();
			const back = picker.locator("[data-reference-back]");
			await until("the repository's files", () => back.innerText(), (text) => text.includes("Code from a repository"));
			await picker.locator("[data-reference-option='README.md']").waitFor(T);
			// Back to the repositories, and in again.
			await back.click();
			await picker.locator("[data-reference-option='northport/atlas']").click();
			// The caret stays in the search after a press on a row: the name is typed there.
			await alex.keyboard.type("readme");
			await picker.locator("[data-reference-option='README.md']").click();
			await until("the file's lines", () => back.innerText(), (text) => text.includes("northport/atlas"));
			expect(await picker.locator("[role='option']").evaluateAll((els) => els.map((el) => el.getAttribute("data-reference-option")))).toEqual(["Whole file"]);
			await alex.keyboard.type("1-2");
			await picker.locator("[data-reference-option='Lines 1–2']").waitFor(T);
			await keepShot(alex, "doc-code-picker-lines");
			await alex.keyboard.press("Enter");
			await picker.waitFor({ state: "detached", ...T });
			const embed = alex.locator(`${DOC_READY} [data-doc-embed='code']`, { hasText: "L1–2" }).last();
			await embed.waitFor(T);
			await until("the excerpt shows its lines", () => embed.innerText(), (text) => text.includes("# atlas"));
		}),
	);
});
