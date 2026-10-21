import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot } from "./helpers.ts";

/**
 * "/" → Code from a repository in a doc offers more than the code blocks the board already has: every repository of
 * the workspace, then the files of one (searched by name), then the whole file or a range of lines typed into the
 * search. What is picked becomes a read-only code block, placed in the doc where "/" was typed, showing its lines.
 * "From" above a repository's files reads them from another branch, or from a project's worktree, instead.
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

	test(
		"From another branch, then from a project's worktree: each excerpt says where it is from and shows that version's lines",
		journey("doc-code-picker-sources", () => [alex], async () => {
			// A branch on the stand-in GitHub whose README differs from main's, and a file only the project's worktree has.
			const work = mkdtempSync(join(tmpdir(), "yard-e2e-picker-"));
			await $`git clone -q ${e2e.seeded.remotes!.atlas!} ${work}`.quiet();
			await $`git -C ${work} checkout -q -b release/2.0`.quiet();
			writeFileSync(join(work, "README.md"), "# atlas 2.0\n\nBulk select ships here.\n");
			await $`git -C ${work} -c user.name=Alex -c user.email=alex@northport.dev commit -q -am ${"Release notes"}`.quiet();
			await $`git -C ${work} push -q origin release/2.0`.quiet();
			const project = e2e.seeded.container!;
			const ws = e2e.seeded.workspace!.id;
			await e2e.api("alex", `/v1/workspaces/${ws}/fs/file?scope=worktree&container=${project.slug}&repo=atlas&path=WORKTREE.md`, { method: "PUT", json: { content: "# From the worktree\n" } });
			const title = (await e2e.api<{ title: string }>("alex", `/v1/containers/${project.id}`)).title;

			const picker = alex.locator("[data-reference-menu^='kind:code'], [data-reference-menu^='code:']");
			const back = picker.locator("[data-reference-back]");
			const openFrom = async () => {
				await alex.locator(DOC_READY).click();
				await alex.keyboard.press("Control+End");
				await alex.keyboard.press("Enter");
				await alex.keyboard.type("/");
				await alex.locator("[data-slash-menu] [data-slash-option='blocks:code']").click();
				await picker.locator("[data-reference-option='northport/atlas']").click();
				// Above the files: where they are read from, the reference clone until something else is chosen.
				await picker.locator("[data-reference-option='From the reference clone']").click();
				await until("the choices", () => back.innerText(), (text) => text.includes("northport/atlas"));
				await picker.locator("[data-reference-option='Reference clone']").waitFor(T);
			};

			// Another branch: its files, and its lines.
			await openFrom();
			await picker.locator("[data-reference-option='release/2.0']").waitFor({ timeout: 30_000 });
			await keepShot(alex, "doc-code-picker-from");
			await picker.locator("[data-reference-option='release/2.0']").click();
			await picker.locator("[data-reference-option='From release/2.0']").waitFor(T);
			await alex.keyboard.type("readme");
			await picker.locator("[data-reference-option='README.md']").click();
			await until("the file's lines, at the branch", () => back.innerText(), (text) => text.includes("northport/atlas at release/2.0"));
			await alex.keyboard.type("1");
			await picker.locator("[data-reference-option='Line 1']").waitFor(T);
			await alex.keyboard.press("Enter");
			await picker.waitFor({ state: "detached", ...T });
			const branched = alex.locator(`${DOC_READY} [data-doc-embed='code']`, { hasText: "at release/2.0" }).last();
			await until("the excerpt shows the branch's line", () => branched.innerText(), (text) => text.includes("# atlas 2.0"));

			// A project's worktree: what is only there.
			await openFrom();
			await picker.locator(`[data-reference-option='${title}']`).click();
			await picker.locator(`[data-reference-option='From ${title}']`).waitFor(T);
			await alex.keyboard.type("worktree");
			await picker.locator("[data-reference-option='WORKTREE.md']").click();
			await until("the file's lines, in the worktree", () => back.innerText(), (text) => text.includes(`in ${title}`));
			await alex.keyboard.press("Enter");
			await picker.waitFor({ state: "detached", ...T });
			const tree = alex.locator(`${DOC_READY} [data-doc-embed='code']`, { hasText: `in ${title}` }).last();
			await until("the excerpt shows the worktree's file", () => tree.innerText(), (text) => text.includes("# From the worktree"));
			await keepShot(alex, "doc-code-picker-sources");
			// The first excerpt still reads main's README where it came from the clone.
			const fromClone = alex.locator(`${DOC_READY} [data-doc-embed='code']`, { hasText: "L1–2" }).last();
			expect(await fromClone.innerText()).not.toContain("atlas 2.0");
		}),
	);
});
