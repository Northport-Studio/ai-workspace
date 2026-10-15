import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { CANVAS_READY, journey, keepShot, openCanvas, toast, TOP } from "./helpers.ts";

/**
 * The code views: the repository explorer on the board, the file workbench
 * and a project's Git tab. One person, one journey.
 */
let e2e: E2E;
let page: Page;
let wsUrl: string;

beforeAll(async () => {
	e2e = await startE2E();
	wsUrl = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
	page = await openCanvas(e2e, "alex");
	// These journeys are about the code views: the floating chat is minimised (the choice holds in this browser).
	await page.locator("[data-chat-window='open']").getByRole("button", { name: "Minimise chat" }).click();
	await page.locator("[data-chat-window='minimised']").waitFor({ timeout: 15_000 });
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 15_000 };
const pages = () => [page];
/** Monaco draws spaces as no-break spaces. */
const plain = (text: string) => text.replace(/ /g, " ");
const editorText = () => page.evaluate(() => [...document.querySelectorAll(".monaco-editor .view-line")].map((l) => l.textContent ?? "").join("\n")).then(plain);
const editorShows = (text: string) => until(`the editor shows "${text}"`, editorText, (t) => t.includes(text), 15_000);
const editorReady = (scope: string) => page.waitForSelector(`[data-file-workbench='${scope}'] [data-code-editor][data-ready='true'] .view-line`, T);
/** The workbench shows its open file: in the editor, or a Markdown file rendered. */
const workbenchReady = (scope: string) => page.waitForSelector(`[data-file-workbench='${scope}'] :is([data-code-editor][data-ready='true'] .view-line, [data-workbench-md-preview])`, T);
/** A Markdown file shown rendered goes to its Source, the editor. */
async function toSource(scope: string) {
	const source = page.locator(`[data-file-workbench='${scope}'] [data-workbench-md-view='preview'] [data-view='raw']`);
	if (await source.count()) await source.click();
	await editorReady(scope);
}
const highlightNotes = () => page.locator("[data-explorer-highlights] input").evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
/** The name of the file open in the workbench (the tree row also carries its git status letter). */
const openFile = async () => (await page.locator("[role=treeitem][aria-selected='true']").innerText()).split("\n")[0]!.trim();
const codeBlocks = () => page.locator(`${TOP}[data-kind="code"]`);
/** What the runner has on disk, by glob under its data directory. */
const runnerFiles = (pattern: string) => Promise.all([...new Glob(pattern).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })].map((f) => Bun.file(f).text().catch(() => "")));
async function openExplorer() {
	await page.locator(TOP, { hasText: "Explore files" }).locator("[data-repo-action='explore']").click();
	await explorerReady();
}
/** The explorer's editor has drawn the open file. */
const explorerReady = () => page.waitForSelector("[data-explorer-code] [data-code-editor][data-ready='true'] .view-line", T);
const explorerText = () => page.locator("[data-explorer-code] .view-lines").innerText().then(plain);
/** A line number in the explorer's gutter: a click picks the line, with Shift it extends the pick. */
const gutterLine = (n: number) => page.locator(`[data-explorer-code] .line-numbers:text-is('${n}')`);
/** The lines picked in the explorer, as "from-to". */
const picked = (range: string) => page.waitForSelector(`[data-explorer-code][data-selection='${range}']`, T);

describe("the repository explorer", () => {
	test(
		"lines 3–9 of a file are highlighted with a note; the list, the stars and the repo block follow",
		journey("code-explorer-highlight", pages, async () => {
			await openExplorer();
			// It opens on the first highlighted file; another file can be opened and left again.
			await page.click("[data-explorer-tree] >> text=UserTable.tsx");
			await until("the other file's text", explorerText, (t) => t.includes("UserTable()"));
			await page.click("[data-explorer-tree] button:text-is('BulkActionBar.tsx')");
			await until("the file's text", explorerText, (t) => t.includes("export function BulkActionBar"));
			// Monaco colours the code: its tokens come in several classes.
			await until("highlighted code", () => page.locator("[data-explorer-code] .view-line span[class*='mtk']").evaluateAll((els) => new Set(els.map((el) => el.className)).size), (n) => n >= 3);

			await gutterLine(3).click();
			await gutterLine(9).click({ modifiers: ["Shift"] });
			await picked("3-9");
			expect(await page.locator("[data-explorer-code]").getByRole("button", { name: "Extract these lines" }).count()).toBe(1);
			await page.locator("[data-explorer-code] input[aria-label='Note']").fill("Keep these props");
			await page.click("[data-explorer-code] >> text=Highlight lines");
			await until("three highlights in the list", () => page.locator("[data-explorer-highlights] input").count(), (n) => n === 3);
			const list = await page.locator("[data-explorer-highlights]").innerText();
			expect(list).toContain("Highlights (3)");
			expect(list).toContain("users/BulkActionBar.tsx:3–9");
			expect(await highlightNotes()).toContain("Keep these props");
			await page.waitForSelector("[data-bid] >> text=3 highlights", T);

			// A note can be edited in the list.
			await page.locator("[data-explorer-highlights] input").nth(1).fill("Grid lives here");
			// A star in the tree highlights a whole file, and takes it away again.
			await page.click("[data-explorer-tree] [aria-label='Highlight UserTable.tsx']");
			await page.waitForSelector("[data-bid] >> text=4 highlights", T);
			await page.click("[data-explorer-tree] [aria-label='Remove highlight from UserTable.tsx']");
			await page.waitForSelector("[data-bid] >> text=3 highlights", T);
			// A highlight in the list jumps to its file and lines.
			await page.click("[data-explorer-tree] >> text=UserTable.tsx");
			await page.click("[data-explorer-highlights] button:has-text('BulkActionBar.tsx:3–9')");
			await picked("3-9");
			await until("the file's text", explorerText, (t) => t.includes("export function BulkActionBar"));
		}),
		60_000,
	);

	test(
		"extracting the picked lines adds a code block with them to the canvas; highlights survive a reload and the block opens its range",
		journey("code-explorer-extract", pages, async () => {
			const before = await codeBlocks().count();
			await page.locator("[data-explorer-code]").getByRole("button", { name: /^Extract/ }).click();
			await page.waitForSelector("[data-repo-explorer]", { state: "detached", ...T });
			await until("one more code block", () => codeBlocks().count(), (n) => n === before + 1);
			const block = page.locator(TOP, { hasText: ":3–9" });
			await block.waitFor(T);
			await block.locator(".hljs-keyword").first().waitFor(T);
			const text = await block.innerText();
			expect(text).toContain("interface Props");
			expect(text).toContain("onClear(): void;");
			expect(text).not.toContain("import { Button }");
			expect(text).toContain("From northport/atlas");
			// It was put where it can be seen.
			await until(
				"the extracted block is inside the canvas",
				async () => {
					const box = await block.boundingBox();
					const area = await page.locator("[data-canvas]").boundingBox();
					return !!box && !!area && box.x >= area.x && box.x + box.width <= area.x + area.width + 1 && box.y >= area.y && box.y + box.height <= area.y + area.height + 1;
				},
				Boolean,
			);

			// The runner has the highlights (the edited note included) before everyone leaves.
			await until("the runner has the highlights", () => runnerFiles("**/.yard/canvas/*.json"), (files) => files.some((f) => f.includes("Grid lives here") && f.includes("Keep these props")), 15_000);
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForSelector(`${CANVAS_READY} >> text=3 highlights`, { timeout: 20_000 });
			await page.locator(TOP, { hasText: ":3–9" }).dblclick({ position: { x: 150, y: 14 } });
			await picked("3-9");
			const notes = await highlightNotes();
			expect(notes).toContain("Grid lives here");
			expect(notes).toContain("Keep these props");
			await page.keyboard.press("Escape");
			await page.waitForSelector("[data-repo-explorer]", { state: "detached", ...T });
		}),
		60_000,
	);

	test(
		"an extracted Markdown file opens rendered and a JSON file as a tree; the tabs in the corner switch to the text, and the tree folds and filters",
		journey("code-extract-views", pages, async () => {
			const extract = async (file: string) => {
				await openExplorer();
				await page.click(`[data-explorer-tree] button:text-is('${file}')`);
				await page.locator("[data-explorer-code]").getByRole("button", { name: "Extract this file" }).click();
				await page.waitForSelector("[data-repo-explorer]", { state: "detached", ...T });
				const block = page.locator(`${TOP}[data-kind="code"]`).filter({ hasText: file });
				await block.locator("[data-file-view='preview']").waitFor(T);
				return block;
			};

			const readme = await extract("README.md");
			await readme.locator("[data-file-preview='markdown'] h1", { hasText: "atlas" }).waitFor(T);
			expect(await readme.innerText()).not.toContain("# atlas");
			await readme.getByRole("radio", { name: "Raw" }).click();
			await readme.locator("[data-file-view='raw']").waitFor(T);
			await until("the Markdown as text", () => readme.innerText(), (t) => t.includes("# atlas"));

			const json = await extract("package.json");
			const nodes = (state: string) => json.locator(`[data-json-node='${state}']`).count();
			await until("the tree, top level open", () => json.locator("[data-json-body]").innerText(), (t) => t.includes('"atlas"') && t.includes("scripts") && !t.includes("vite dev"));
			await json.getByRole("button", { name: "Collapse all" }).click();
			await until("everything folded", () => json.locator("[data-json-body]").innerText(), (t) => t.includes("1 key") && !t.includes("vite dev"));
			await json.getByRole("button", { name: "Expand all" }).click();
			await until("everything open", () => json.locator("[data-json-body]").innerText(), (t) => t.includes("vite dev"));
			expect(await nodes("closed")).toBe(0);
			await json.getByLabel("Filter keys and values").fill("priv");
			await until("only what matches", () => json.locator("[data-json-body]").innerText(), (t) => t.includes("private") && !t.includes("name"));
			await json.getByRole("radio", { name: "Raw" }).click();
			await until("the JSON as text", () => json.innerText(), (t) => t.includes('"private": true'));

			// The choice is on the block: it is still the text after a reload.
			await until("the runner has the views", () => runnerFiles("**/.yard/canvas/*.json"), (files) => files.filter((f) => f.includes('"view":"raw"') || f.includes('"view": "raw"')).length >= 2, 15_000);
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await page.locator(TOP, { hasText: "package.json" }).locator("[data-file-view='raw']").waitFor(T);
		}),
		60_000,
	);
});

describe("the file workbench", () => {
	const STAMP = "Edited in the workbench";

	test(
		"a note's file in the workspace is edited and saved; leaving unsaved changes asks first",
		journey("code-files-edit", pages, async () => {
			await page.goto(`${wsUrl}/files`, { waitUntil: "domcontentloaded" });
			await workbenchReady("workspace");
			const path = await openFile();
			expect(path).toMatch(/\.md$/);
			// A Markdown file opens rendered; Source, a switch away, is the editor.
			const preview = page.locator("[data-file-workbench='workspace'] [data-workbench-md-preview] .file-md");
			await preview.waitFor(T);
			expect(await page.locator("[data-file-workbench='workspace'] [data-code-editor]").count()).toBe(0);
			expect(await page.locator("[data-workbench-md-view] [role='radio']").allInnerTexts()).toEqual(["Preview", "Source"]);
			await toSource("workspace");
			const original = await editorText();
			await page.click(".monaco-editor .view-lines");
			await page.keyboard.press("Control+End");
			await page.keyboard.type(`\n${STAMP}\n`);
			await page.waitForSelector("[data-file-workbench][data-dirty='true']", T);
			await page.keyboard.press("Control+s");
			await page.waitForSelector("[data-file-workbench][data-dirty='false']", T);
			// It is a file on the runner now.
			await until("the saved file on the runner", () => runnerFiles("**/canvas/*.md"), (files) => files.some((f) => f.includes(STAMP)));

			// Back in Preview, the saved text is rendered; the choice is kept for the file through a reload.
			await page.locator("[data-workbench-md-view] [data-view='preview']").click();
			await until("the preview shows the saved text", () => preview.innerText(), (t) => t.includes(STAMP));
			await page.locator("[data-workbench-md-view] [data-view='raw']").click();
			await page.reload({ waitUntil: "domcontentloaded" });
			await workbenchReady("workspace");
			await page.click(`[role=treeitem]:has-text("${path}")`);
			await editorReady("workspace");
			await editorShows(STAMP);
			expect(await editorText()).toContain(original.split("\n")[0]!);

			// Unsaved changes are not thrown away without asking.
			await page.click(".monaco-editor .view-lines");
			await page.keyboard.type("x");
			await page.waitForSelector("[data-file-workbench][data-dirty='true']", T);
			const other = page.locator("[role=treeitem][aria-selected='false']:not([aria-expanded])").first();
			const otherName = (await other.innerText()).split("\n")[0]!.trim();
			await other.click();
			await page.waitForSelector("[role='dialog'] >> text=Discard unsaved changes?", T);
			await page.click("[role='dialog'] >> text=Cancel");
			await page.waitForSelector("[role='dialog']", { state: "detached", ...T });
			expect(await page.locator("[data-file-workbench]").getAttribute("data-dirty")).toBe("true");
			expect(await openFile()).toBe(path);
			await other.click();
			await page.click("[role='dialog'] >> text=Discard changes");
			await page.waitForSelector("[data-file-workbench][data-dirty='false']", T);
			await until("the other file is open", openFile, (name) => name === otherName);
		}),
		60_000,
	);

	test(
		"the workspace's Files page lists the repositories of its boards under its own files: one unfolds to its files, a file is read in place of the editor with its branch, and is added to the canvas as a read-only block; the repository's clone refuses writes",
		journey("code-files-repositories", pages, async () => {
			await workbenchReady("workspace");
			const repos = page.locator("[data-repo-files]");
			const repoRow = (key: string) => repos.locator(`[data-file-row="${key}"] [role='treeitem']`);
			// The repository is one row, with the branch the workspace reads it at; its files are listed once it is unfolded.
			await repoRow("atlas").waitFor(T);
			expect(await repoRow("atlas").innerText()).toContain("main");
			expect(await repos.locator("[data-file-row^='atlas/']").count()).toBe(0);
			await repoRow("atlas").click();
			await repoRow("atlas/README.md").click();

			// The file is read where the editor was: which repository and branch, and that it is only read here.
			const file = page.locator("[data-repo-file='atlas/README.md']");
			await until("the file's text", () => file.innerText().catch(() => ""), (t) => t.includes("The Northport web app"));
			const head = await file.locator("[data-repo-file-head]").innerText();
			expect(head).toContain("atlas / README.md");
			expect(head).toContain("main");
			expect(head).toContain("Read-only");
			expect(await file.getByRole("link", { name: "Open on GitHub" }).getAttribute("href")).toBe("https://github.com/northport/atlas/blob/main/README.md");
			// Nothing of a repository is edited, renamed or deleted here: no editor, no Save, and its rows' menu only reads.
			expect(await page.locator("[data-file-workbench] [data-code-editor]").count()).toBe(0);
			expect(await page.locator("[data-file-workbench] button:text-is('Save')").count()).toBe(0);
			expect(await repoRow("atlas/README.md").getAttribute("aria-selected")).toBe("true");
			const menuLabels = () => page.locator("[role='menu'] [role='menuitem']").evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()));
			await repoRow("atlas/README.md").click({ button: "right" });
			await page.waitForSelector("[role='menu'] [role='menuitem']", T);
			expect(await menuLabels()).toEqual(["Add to canvas", "Open on GitHub", "Copy path"]);
			await page.keyboard.press("Escape");
			await page.waitForSelector("[role='menu']", { state: "detached", ...T });
			// The repository's own row can also leave the workspace, asked first.
			await repoRow("atlas").click({ button: "right" });
			await page.waitForSelector("[role='menu'] [role='menuitem']", T);
			expect(await menuLabels()).toEqual(["Open on GitHub", "Copy path", "Remove from workspace…"]);
			await page.locator("[data-menu-remove-repo] [role='menuitem']").click();
			await page.waitForSelector("[role='dialog'] >> text=Remove atlas from the workspace?", T);
			await page.click("[role='dialog'] >> text=Cancel");
			await page.waitForSelector("[role='dialog']", { state: "detached", ...T });
			expect(await repoRow("atlas").count()).toBe(1);

			// "Add to canvas" makes a read-only block of the file, linked to the repository; asking again adds no second one.
			// (A file no journey above has put on the canvas: README.md is there since the explorer's "Extract this file".)
			await repoRow("atlas/apps/web/src").click();
			await repoRow("atlas/apps/web/src/assets").click();
			await repoRow("atlas/apps/web/src/assets/useAssets.ts").click();
			const source = page.locator("[data-repo-file='atlas/apps/web/src/assets/useAssets.ts']");
			await source.locator("[data-repo-file-head]").waitFor(T);
			await source.getByRole("button", { name: "Add to canvas" }).click();
			await toast(page, /Added useAssets\.ts to .+, read-only/).waitFor(T);
			await source.getByRole("button", { name: "Add to canvas" }).click();
			await toast(page, /useAssets\.ts is already on /).waitFor(T);

			// A file of the workspace takes the editor back.
			await page.locator("[data-workbench-sections] [data-file-section]").first().locator("[role='treeitem']:not([aria-expanded])").first().click();
			await workbenchReady("workspace");
			expect(await page.locator("[data-repo-file]").count()).toBe(0);

			const res = await fetch(`${e2e.apiUrl}/v1/workspaces/${e2e.seeded.workspace!.id}/fs/file?scope=repo&repo=atlas&path=README.md`, {
				method: "PUT",
				headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, "content-type": "application/json" },
				body: JSON.stringify({ content: "x" }),
			});
			expect(res.status).toBe(403);
		}),
		60_000,
	);

	test(
		"the workspace's files and a project's worktree have the same keys: Ctrl+F finds in the file, Ctrl+P opens by name, Ctrl+click opens a relative import, Ctrl+Shift+F finds across the files",
		journey("code-files-navigate-everywhere", pages, async () => {
			// Code in the workspace's own files, one file importing the other.
			const put = (path: string, content: string) =>
				fetch(`${e2e.apiUrl}/v1/workspaces/${e2e.seeded.workspace!.id}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`, { method: "PUT", headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, "content-type": "application/json" }, body: JSON.stringify({ content }) }).then((res) => expect(res.status).toBe(200));
			await put("tools/shelf.ts", 'import { stackOf } from "./stack-of";\n\nexport const shelf = stackOf(3);\n');
			await put("tools/stack-of.ts", "export function stackOf(n: number) {\n\treturn Array.from({ length: n }, (_, i) => `crate ${i}`);\n}\n");
			const project = e2e.seeded.container!.slug;
			const places = [
				{ scope: "workspace", url: `${wsUrl}/files?path=${encodeURIComponent("tools/shelf.ts")}`, start: "export const shelf", open: "stack", opened: "stack-of.ts", openedText: "export function stackOf", importText: "./stack-of", find: "crate", hit: "tools/stack-of.ts:" },
				{ scope: "worktree", url: `${wsUrl}/c/${project}?tab=files&root=atlas&path=${encodeURIComponent("apps/web/src/users/UserTable.tsx")}`, start: "export function UserTable()", open: "bulkaction", opened: "BulkActionBar.tsx", openedText: "export function BulkActionBar", importText: "./BulkActionBar", find: "onClear", hit: "apps/web/src/users/UserTable.tsx:" },
			];
			for (const place of places) {
				await page.goto(place.url, { waitUntil: "domcontentloaded" });
				await editorReady(place.scope);
				await editorShows(place.start);
				const tab = (name: string) => page.locator(`[data-file-workbench='${place.scope}'] [data-editor-tabs] [role='tab'][aria-selected='true']:text-is('${name}')`);

				// Ctrl+F: Monaco's find in the open file.
				await page.click(".monaco-editor .view-lines");
				await page.keyboard.press("Control+f");
				await page.locator(".monaco-editor .find-widget.visible").waitFor(T);
				await page.keyboard.press("Escape");
				await page.locator(".monaco-editor .find-widget.visible").waitFor({ state: "detached", ...T });

				// Ctrl+click on the relative import opens the file it names.
				await page.locator(".monaco-editor .view-line span[class*='mtk']", { hasText: place.importText }).first().click({ modifiers: ["Control"] });
				await editorShows(place.openedText);
				await tab(place.opened).waitFor(T);
				// The file opened before is still a tab.
				expect(await page.locator(`[data-file-workbench='${place.scope}'] [data-editor-tabs] [role='tab']`).count()).toBeGreaterThanOrEqual(2);

				// Ctrl+P: back to the first by name.
				await page.click(".monaco-editor .view-lines");
				await page.keyboard.press("Control+p");
				await page.waitForSelector("[data-quick-open]", T);
				await page.keyboard.type(place.start === "export const shelf" ? "shelf" : "usertable");
				await page.keyboard.press("Enter");
				await page.waitForSelector("[data-quick-open]", { state: "detached", ...T });
				await editorShows(place.start);

				// Ctrl+Shift+F: a hit in another file opens it.
				await page.click(".monaco-editor .view-lines");
				await page.keyboard.press("Control+Shift+f");
				const search = page.locator("[data-workbench-search] input[aria-label='Search in files']");
				await search.waitFor(T);
				await search.fill(place.find);
				await page.keyboard.press("Enter");
				const hit = page.locator(`[data-search-hit^='${place.hit}']`).first();
				await hit.waitFor(T);
				await hit.click();
				await page.locator(".monaco-editor .yard-code-found").first().waitFor(T);
			}
		}),
		90_000,
	);
});

describe("git", () => {
	const LINE = "Bulk select is on its way.";
	const worktree = () => page.locator("[data-worktree='atlas']");

	test(
		"a change written in a container's worktree shows under Uncommitted with its diff, and can be committed",
		journey("code-git-commit", pages, async () => {
			await page.goto(`${wsUrl}/c/${e2e.seeded.container!.slug}?tab=files&root=atlas`, { waitUntil: "domcontentloaded" });
			await workbenchReady("worktree");
			await page.click("[role=treeitem]:has-text('README.md')");
			await toSource("worktree");
			await editorShows("The Northport web app");
			await page.click(".monaco-editor .view-lines");
			await page.keyboard.press("Control+End");
			await page.keyboard.type(`\n${LINE}\n`);
			await page.click("[data-file-workbench] button:text-is('Save')");
			await page.waitForSelector("[data-file-workbench][data-dirty='false']", T);
			// The tree marks the file as modified.
			await page.waitForSelector("[role=treeitem]:has-text('README.md') >> text=M", T);

			await page.goto(`${wsUrl}/c/${e2e.seeded.container!.slug}?tab=git`, { waitUntil: "domcontentloaded" });
			await page.waitForSelector("[data-worktree='atlas'] [role='option']:has-text('Uncommitted changes')", T);
			await page.waitForSelector("[data-worktree='atlas'][data-git-selected='uncommitted']", T);
			await until("the diff shows the new line", async () => plain(await page.locator("[data-git-diff]").innerText().catch(() => "")), (t) => t.includes(LINE));
			const card = await worktree().innerText();
			expect(card).toContain("README.md");
			expect(card).toMatch(/\+[1-9]/);

			await page.click("[data-worktree='atlas'] >> text=Commit >> nth=0");
			await page.fill("[data-worktree='atlas'] textarea", "Say bulk select is coming");
			await page.click("[data-git-diff] button:has-text('Commit')");
			await page.waitForSelector("[data-worktree='atlas'] [role='option']:has-text('Say bulk select is coming')", T);
			await until("Uncommitted changes is gone", () => worktree().innerText(), (t) => !t.includes("Uncommitted changes"));
			const head = await worktree().locator("> div > div").first().innerText();
			expect(head).toMatch(/\+[1-9]\d*/);
			expect(head).toContain("Push");
			// The commit's own diff is the same line.
			await until("the commit's diff", async () => plain(await page.locator("[data-git-diff]").innerText().catch(() => "")), (t) => t.includes(LINE));
			const state = await e2e.api<{ repos: { commits: number; pushed: boolean }[] }>("alex", `/v1/containers/${e2e.seeded.container!.id}`);
			expect(state.repos[0]!.commits).toBe(1);
			expect(state.repos[0]!.pushed).toBe(false);
		}),
		90_000,
	);

	test(
		"Shift-clicking a second commit shows the commits between as one change",
		journey("code-git-range", pages, async () => {
			const ws = e2e.seeded.workspace!.id;
			const query = `scope=worktree&container=${e2e.seeded.container!.slug}&repo=atlas`;
			for (const n of ["one", "two", "three"]) {
				await e2e.api("alex", `/v1/workspaces/${ws}/fs/file?${query}&path=docs/range-${n}.md`, { method: "PUT", json: { content: `Range ${n}\n` } });
				await e2e.api("alex", `/v1/workspaces/${ws}/git/commit?${query}`, { method: "POST", json: { message: `Range ${n}` } });
			}
			await page.goto(`${wsUrl}/c/${e2e.seeded.container!.slug}?tab=git`, { waitUntil: "domcontentloaded" });
			const option = (name: string) => worktree().locator(`[role='option']:has-text('${name}')`);
			await option("Range three").waitFor(T);
			await option("Range one").click();
			await page.waitForSelector("[data-worktree='atlas'][data-git-selected]:not([data-git-selected='all'])", T);
			await option("Range three").click({ modifiers: ["Shift"] });
			await page.waitForSelector("[data-worktree='atlas'][data-git-selected^='range:']", T);
			// The three commits are selected, one span; the heading names it and the files are all three.
			expect(await worktree().locator("[role='option'][aria-selected='true']").count()).toBe(3);
			await until("the heading names the span", () => worktree().locator("[data-git-diff] > span").first().innerText(), (t) => /^3 commits · [0-9a-f]{7}\.\.[0-9a-f]{7}$/.test(t));
			await until("the combined change", async () => plain(await page.locator("[data-git-diff]").innerText().catch(() => "")), (t) => ["range-one.md", "range-two.md", "range-three.md"].every((f) => t.includes(f)));
			await keepShot(page, "git-commit-range");
			// A plain click goes back to one commit.
			await option("Range two").click();
			await until("one commit", () => worktree().locator("[role='option'][aria-selected='true']").count(), (n) => n === 1);
		}),
		60_000,
	);

	test(
		"a worktree collapses from the chevron before its name, stays collapsed after a reload and reads no git until expanded",
		journey("code-git-collapse", pages, async () => {
			await page.goto(`${wsUrl}/c/${e2e.seeded.container!.slug}?tab=git`, { waitUntil: "domcontentloaded" });
			const toggle = worktree().locator("button[aria-expanded]").first();
			await page.waitForSelector("[data-worktree='atlas'] [data-git-diff]", T);
			expect(await toggle.innerText()).toContain("atlas");
			expect(await toggle.getAttribute("aria-expanded")).toBe("true");
			await toggle.click();
			await page.waitForSelector("[data-worktree='atlas'][data-collapsed='true']", T);
			expect(await worktree().locator("[data-git-diff]").count()).toBe(0);
			expect(await worktree().locator("[data-git-summary]").innerText()).toMatch(/\d+ changed files?/);
			expect(await page.locator(`#${await toggle.getAttribute("aria-controls")}`).count()).toBe(1);

			// After a reload it is still collapsed, and nothing asks git about its worktree.
			const gitCalls: string[] = [];
			const onRequest = (r: { url(): string }) => void (r.url().includes("/git/") && r.url().includes("scope=worktree") && gitCalls.push(r.url()));
			page.on("request", onRequest);
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForSelector("[data-worktree='atlas'][data-collapsed='true'] [data-git-summary]", T);
			await page.waitForTimeout(1000);
			expect(gitCalls).toEqual([]);

			// The keyboard opens it again, and only then is the diff read.
			await toggle.focus();
			await page.keyboard.press("Enter");
			await page.waitForSelector("[data-worktree='atlas'][data-collapsed='false'] [data-git-diff]", T);
			expect(await toggle.getAttribute("aria-expanded")).toBe("true");
			await until("git is read", () => gitCalls.length, (n) => n > 0);
			page.off("request", onRequest);
		}),
		60_000,
	);

	test(
		"the commit is pushed, a pull request opened and merged from the worktree card",
		journey("code-git-pr", pages, async () => {
			await page.click("[data-worktree='atlas'] button:has-text('Push')");
			await page.waitForSelector("[data-worktree='atlas'] button:has-text('Open PR')", T);
			await page.click("[data-worktree='atlas'] button:has-text('Open PR')");
			// The pull request is a link, its state a word beside it.
			await until("the pull request is open", () => worktree().innerText(), (t) => /PR #\d+\s*Open/.test(t), 15_000);
			expect(await worktree().locator("a:has-text('PR #')").first().getAttribute("href")).toContain("/pull/");
			await page.click("[data-worktree='atlas'] button:has-text('Merge')");
			await page.click("[role='dialog'] >> text=Merge pull request >> nth=-1");
			await until("the pull request is merged", () => worktree().innerText(), (t) => /PR #\d+\s*Merged/.test(t), 15_000);
			expect(await worktree().locator("a:has-text('PR #')").first().getAttribute("href")).toContain("/pull/");
			// Nothing is left to do on the card.
			for (const label of ["Merge", "Open PR", "Push", "Commit"]) expect(await worktree().getByRole("button", { name: label, exact: true }).count()).toBe(0);
			expect(await worktree().getByRole("button", { name: "Merged", exact: true }).isDisabled()).toBe(true);
			const state = await e2e.api<{ repos: { pushed: boolean; unpushed: number }[] }>("alex", `/v1/containers/${e2e.seeded.container!.id}`);
			expect(state.repos[0]!.pushed).toBe(true);
			expect(state.repos[0]!.unpushed).toBe(0);
		}),
		90_000,
	);

	test("the container knows about a pull request that was opened and merged from the worktree card", async () => {
		const state = await e2e.api<{ repos: { pr: { state: string } | null }[] }>("alex", `/v1/containers/${e2e.seeded.container!.id}`);
		expect(state.repos[0]!.pr?.state).toBe("merged");
	});
});

test("the code views logged no errors", () => {
	// The refused write to a read-only repository is logged by the browser as a failed resource.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
