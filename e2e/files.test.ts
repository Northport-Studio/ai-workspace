import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until, blockAction } from "./harness.ts";
import { blockWith, byId, CANVAS_READY, findInFiles, journey, newDocFromSidebar, openCanvas, selectionOf, toast, TOP, topCount } from "./helpers.ts";

/**
 * Files of a workspace and a project: the Files page (`/files`: the tree, and
 * the open file beside it; `?editor` or a link to a file open it too), putting
 * a file on a canvas from its tree, and copying or moving files between a
 * project and the workspace. One person, one journey.
 */
let e2e: E2E;
let page: Page;
let wsUrl: string;
/** The workspace home on the runner's disk, and the seeded project's directory in it. */
let home: string;
let project: string;
let slug: string;

/** A 1×1 PNG. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const T = { timeout: 15_000 };
const pages = () => [page];
/** A page opened with the workspace's docs, for the journey about a doc's file. */
let docs: Page | null = null;
/** What the editor shows. Monaco draws spaces as no-break spaces. */
const editorText = async () => (await page.locator(".monaco-editor .view-lines").innerText()).replace(/\u00a0/g, " ");

/** The tree of the Files view on screen: the workspace's, or a project's Files tab. */
const tree = () => page.locator("[data-workbench-tree]");
/** A row of the tree, by the file's path under the root (a row also carries its git status letter, so its text is not just the name). */
const row = (path: string) => tree().locator(`[data-file-row="${path}"]`);
const rowPaths = () => tree().locator("[data-file-row]").evaluateAll((els) => els.map((el) => el.getAttribute("data-file-row") ?? ""));
/**
 * Opens the workspace's Files page (`/files?editor`), or with `path` a project's Files tab instead, e.g.
 * `c/<slug>?tab=files`.
 */
async function openFiles(path = "files?editor"): Promise<void> {
	await page.goto(`${wsUrl}/${path}`, { waitUntil: "domcontentloaded" });
	await tree().locator("[role='treeitem']").first().waitFor({ timeout: 20_000 });
}
const menuItem = (label: string | RegExp) => page.locator("[role='menu'] [role='menuitem']").filter({ hasText: label }).first();
const menuLabels = () => page.locator("[role='menu'] [role='menuitem']").evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()));

/** Writes a text file through the API, the way the Files view saves one: the runner announces the change. */
async function put(scope: string, path: string, content: string): Promise<void> {
	const res = await fetch(`${e2e.apiUrl}/v1/workspaces/${e2e.seeded.workspace!.id}/fs/file?${scope}&path=${encodeURIComponent(path)}`, {
		method: "PUT",
		headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, "content-type": "application/json" },
		body: JSON.stringify({ content }),
	});
	if (!res.ok) throw new Error(`PUT ${path} → ${res.status} ${await res.text()}`);
}

/** The bytes the API serves for a file a block points at. */
async function served(path: string, container?: string): Promise<{ status: number; text: string }> {
	const res = await fetch(`${e2e.apiUrl}/v1/workspaces/${e2e.seeded.workspace!.id}/file?path=${encodeURIComponent(path)}${container ? `&container=${container}` : ""}`, { headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex } });
	return { status: res.status, text: res.ok ? await res.text() : "" };
}

async function openMenu(name: string) {
	await row(name).locator("[role='treeitem']").click({ button: "right" });
	await page.waitForSelector("[role='menu'] [role='menuitem']", T);
}

beforeAll(async () => {
	e2e = await startE2E();
	wsUrl = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
	slug = e2e.seeded.container!.slug;
	const spec = [...new Glob(`**/${slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0];
	if (!spec) throw new Error("the seeded project has no directory on the runner");
	project = dirname(spec);
	home = dirname(project);
	// What an agent would leave behind: files nobody uploaded, written straight to the disk.
	writeFileSync(join(home, "notes-from-agent.md"), "# Notes from the agent\n\nWritten on the runner.\n");
	mkdirSync(join(home, "uploads"), { recursive: true });
	writeFileSync(join(home, "uploads", "diagram.png"), PNG);
	mkdirSync(join(project, "out"), { recursive: true });
	writeFileSync(join(project, "out", "result.md"), "# Result\n\nMade in the project.\n");
	writeFileSync(join(project, "out", "draft.md"), "A draft made in the project.\n");
	// Tools leave dotfiles in the workspace: hidden from the trees until asked for.
	mkdirSync(join(home, ".claude"), { recursive: true });
	writeFileSync(join(home, ".claude", "settings.json"), '{ "hidden": "settings of a tool" }\n');
	writeFileSync(join(home, ".gitignore"), "node_modules/\n");
	page = await openCanvas(e2e, "alex");
}, 120_000);
afterAll(() => e2e?.stop());

describe("the Files view of the workspace", () => {
	test(
		"it lists the files on the runner and leaves the runner's own bookkeeping out",
		journey("files-view-lists", pages, async () => {
			await put("scope=workspace", "later.txt", "Appeared later.\n");
			await openFiles();
			await row("notes-from-agent.md").waitFor(T);
			await row("later.txt").waitFor(T);
			const paths = await rowPaths();
			expect(paths).toContain("uploads");
			expect(paths.some((path) => path.startsWith(".yard"))).toBe(false);
		}),
		60_000,
	);

	test(
		"the bare /files is the Files page, not Home: its tree, hidden files left out; Find a file narrows to a match, and the file picked opens beside the tree",
		journey("files-page", pages, async () => {
			await put("scope=workspace", "uploads/panel-note.md", "# Panel note\n\nFirst line.\n");
			await put("scope=workspace", "uploads/.tool-cache", "hidden\n");
			await page.goto(`${wsUrl}/files`, { waitUntil: "domcontentloaded" });
			// The bare page lists every resource, uploads among them, hidden files left out; Browse folders shows the tree.
			const listed = page.locator("[data-view='files'] [data-files-list]");
			await listed.locator("[data-file-list-row='upload:uploads/panel-note.md']").waitFor(T);
			expect(await listed.locator("[data-file-list-row='upload:uploads/.tool-cache']").count()).toBe(0);
			await listed.locator("[data-files-browse]").click();
			await tree().locator("[role='treeitem']").first().waitFor(T);
			expect(new URL(page.url()).pathname).toMatch(/\/files$/);
			expect(await page.locator("[data-view='home']").count()).toBe(0);
			// The tree: the workspace's folders, then the repositories.
			await row("uploads").waitFor(T);
			if (!(await row("uploads/panel-note.md").count())) await row("uploads").locator("[role='treeitem']").click();
			await row("uploads/panel-note.md").waitFor(T);
			await row("uploads/diagram.png").waitFor(T);
			expect(await row("uploads/.tool-cache").count()).toBe(0);
			await page.locator("[data-file-workbench='workspace'] [data-repo-files]").waitFor(T);
			// "Find a file" lists the one match, and picking it opens it on the right, rendered.
			const hits = await findInFiles(page, "panel-note");
			expect(await hits.count()).toBe(1);
			await hits.first().click();
			const preview = page.locator("[data-file-workbench='workspace'] [data-workbench-md-preview] .file-md");
			await until("the file is open beside the tree", () => preview.innerText().catch(() => ""), (text) => text.includes("Panel note"));
		}),
		90_000,
	);

	test(
		"hidden files stay out of the tree until “Show hidden files”, which this browser remembers; a link to one still opens it",
		journey("files-hidden", pages, async () => {
			const viewMenu = () => page.locator("[data-file-workbench='workspace'] [data-files-view-menu]");
			const showHidden = () => page.locator("[role='menu'] [role^='menuitem']").filter({ hasText: "Show hidden files" }).first();
			await openFiles();
			await row("notes-from-agent.md").waitFor(T);
			expect((await rowPaths()).filter((path) => path.startsWith("."))).toEqual([]);

			await viewMenu().click();
			expect(await showHidden().getAttribute("aria-checked")).toBe("false");
			await showHidden().click();
			await row(".claude").waitFor(T);
			await row(".gitignore").waitFor(T);
			// The runner's own bookkeeping stays out, shown or not.
			expect((await rowPaths()).some((path) => path.startsWith(".yard"))).toBe(false);
			// Shown, a hidden folder unfolds like any other.
			await row(".claude").locator("[role='treeitem']").click();
			await row(".claude/settings.json").waitFor(T);

			// Remembered on this browser.
			await page.reload({ waitUntil: "domcontentloaded" });
			await row(".gitignore").waitFor(T);

			// Hidden again from the same menu: gone from the tree.
			await page.keyboard.press("Escape");
			await viewMenu().click();
			expect(await showHidden().getAttribute("aria-checked")).toBe("true");
			await showHidden().click();
			await until("the hidden rows are gone", () => tree().locator("[data-file-row^='.']").count(), (n) => n === 0);
			await row("notes-from-agent.md").waitFor(T);

			// Only a view filter: a link to a hidden file still opens it.
			await page.goto(`${wsUrl}/files?path=${encodeURIComponent(".claude/settings.json")}`, { waitUntil: "domcontentloaded" });
			await page.waitForSelector("[data-file-workbench='workspace'] [data-code-editor][data-ready='true'] .view-line", T);
			await until("the editor shows the hidden file", editorText, (text) => text.includes("settings of a tool"), 15_000);
			expect(await tree().locator("[data-file-row^='.']").count()).toBe(0);
		}),
		90_000,
	);

	test(
		"Add to canvas makes a file block for the file where it is, once, as one undo step; the block opens the file",
		journey("files-view-add-once", pages, async () => {
			// A clean start: whatever the seed left unsaved is saved, so the add is the only change after it.
			const history = () => e2e.api<{ dirty: string[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/history`);
			await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/history/save`, { json: { message: "Before the add" } });
			await until("a clean history", history, (h) => h.dirty.length === 0);
			await page.goto(`${wsUrl}/canvases/main`, { waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			const before = await topCount(page);
			await openFiles();
			await row("notes-from-agent.md").hover();
			await row("notes-from-agent.md").locator(`button[aria-label="Add notes-from-agent.md to canvas"]`).click();
			const added = toast(page, /Added notes-from-agent\.md to the workspace canvas/);
			await added.waitFor(T);
			// It points at the file where it is: nothing was copied.
			expect(existsSync(join(home, "uploads", "notes-from-agent.md"))).toBe(false);
			expect((await served("notes-from-agent.md")).text).toContain("Written on the runner.");
			// The tree marks it, and asking again adds nothing.
			await row("notes-from-agent.md").locator("[title='On the canvas']").waitFor(T);
			await row("notes-from-agent.md").locator("[role='treeitem']").focus();
			await page.keyboard.press("Control+Enter");

			await added.getByRole("button", { name: "Show on canvas" }).click();
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			const block = blockWith(page, "notes-from-agent.md");
			await block.waitFor(T);
			const id = (await block.getAttribute("data-bid"))!;
			await until("the block is selected", () => selectionOf(page), (ids) => ids.length === 1 && ids[0] === id);
			await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			await until("one more block", () => topCount(page), (n) => n === before + 1);

			// Added while the board was not open, it is not a step of this board's own: Undo takes back what was saved before
			// the board was opened, newest first. Once the add is saved (the runner's autosave) and the board opened again,
			// one undo step takes it away, one redo brings it back.
			await until("the add is saved to history", history, (h) => h.dirty.length === 0, 40_000);
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await until("the block is there", () => topCount(page), (n) => n === before + 1);
			await page.locator("[data-canvas]").focus();
			await page.keyboard.press("Control+z");
			await until("the block is undone", () => topCount(page), (n) => n === before);
			// The board shows the older state before the runner has answered; Redo does nothing until then, so it is asked for until it takes.
			await until(
				"the block is back",
				async () => {
					await page.keyboard.press("Control+Shift+z");
					await page.waitForTimeout(250);
					return topCount(page);
				},
				(n) => n === before + 1,
				15_000,
			);

			// "Open in Files" on the block shows the file in the Files view. The floating chat is minimised first: it sits over the board's corner.
			const chatOpen = page.locator("[data-chat-window='open']");
			if (await chatOpen.count()) {
				await chatOpen.getByRole("button", { name: "Minimise chat" }).click();
				await page.locator("[data-chat-window='minimised']").waitFor(T);
			}
			await blockWith(page, "notes-from-agent.md").click({ position: { x: 20, y: 12 } });
			await page.locator("[aria-label='Block actions']").getByRole("button", { name: "Open in Files" }).click();
			await page.waitForURL(/\/files\?path=notes-from-agent\.md/, T);
			// A Markdown file opens rendered.
			const rendered = page.locator("[data-file-workbench='workspace'] [data-workbench-md-preview]");
			await until("the file is shown rendered", () => rendered.innerText().catch(() => ""), (text) => text.includes("Written on the runner."), 15_000);
			// A row of the tree opens another file there.
			await row("later.txt").locator("[role='treeitem']").click();
			await until("the editor shows the other file", editorText, (text) => text.includes("Appeared later."), 15_000);
		}),
		90_000,
	);

	test(
		"from the Files view a file is added to the canvas that is not on screen, and the toast shows it there",
		journey("files-view-add", pages, async () => {
			await put("scope=workspace", "handoff.md", "Handoff notes.\n");
			await openFiles();
			await row("handoff.md").waitFor(T);
			await row("handoff.md").hover();
			await tree().locator(`button[aria-label="Add handoff.md to canvas"]`).click();
			const note = toast(page, /Added handoff\.md to the workspace canvas/);
			await note.waitFor(T);
			await note.getByRole("button", { name: "Show on canvas" }).click();
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			const block = blockWith(page, "handoff.md");
			await block.waitFor(T);
			const id = (await block.getAttribute("data-bid"))!;
			await until("the block is selected", () => selectionOf(page), (ids) => ids.length === 1 && ids[0] === id);
		}),
		60_000,
	);

	test(
		"Delete on the Files list's bar asks nothing: the toast's Undo (or Ctrl+Z) brings the files back, and once it is no longer offered they are gone",
		journey("files-list-delete-undo", pages, async () => {
			const names = ["undo-one.md", "undo-two.md"];
			for (const name of names) writeFileSync(join(home, "uploads", name), `# ${name}\n`);
			const listRow = (name: string) => page.locator(`[data-file-list-row='upload:uploads/${name}']`);
			const onDisk = () => names.filter((name) => existsSync(join(home, "uploads", name))).length;
			await page.goto(`${wsUrl}/files`, { waitUntil: "domcontentloaded" });
			await listRow(names[1]!).waitFor({ timeout: 20_000 });
			const pickBoth = async () => {
				for (const name of names) await listRow(name).click({ modifiers: ["ControlOrMeta"], position: { x: 420, y: 12 } });
				const bar = page.locator("[data-files-selection]");
				await bar.waitFor(T);
				await bar.locator("[data-bulk-action='delete']").click();
				const said = toast(page, "2 files deleted");
				await said.waitFor(T);
				for (const name of names) await listRow(name).waitFor({ state: "detached", ...T });
				return said;
			};

			// No confirm: the rows go at once, and the toast offers Undo with its keys.
			const said = await pickBoth();
			expect(await page.getByRole("dialog").count()).toBe(0);
			expect(await said.locator("[data-toast-keys]").innerText()).toBe("Ctrl Z");
			expect(await said.locator("[data-toast-action]").getAttribute("aria-keyshortcuts")).toBe("Control+Z");
			await page.screenshot({ path: "test-results/screenshots/files-list-delete-undo.png" });
			// Held back for the window: nothing is deleted yet.
			expect(onDisk()).toBe(2);
			await said.locator("[data-toast-action]").click();
			await toast(page, "Restored 2 files").waitFor(T);
			for (const name of names) await listRow(name).waitFor(T);

			// Ctrl+Z does the same while the toast shows.
			await pickBoth();
			await page.keyboard.press("ControlOrMeta+z");
			for (const name of names) await listRow(name).waitFor(T);
			expect(onDisk()).toBe(2);

			// Left alone, the window ends and the files are deleted for good.
			await pickBoth();
			await until("the files are deleted on the runner", async () => onDisk(), (n) => n === 0, 30_000);
			await toast(page, "2 files deleted").waitFor({ state: "detached", ...T });
			await page.reload();
			await page.locator("[data-files-list]").waitFor(T);
			for (const name of names) expect(await listRow(name).count()).toBe(0);
		}),
		90_000,
	);

	test(
		"a row's menu deletes a file, after asking, and closes its tab; a folder goes with what is in it",
		journey("files-view-delete", pages, async () => {
			await put("scope=workspace", "scratch.md", "To be deleted.\n");
			await put("scope=workspace", "old-drafts/one.md", "One.\n");
			await put("scope=workspace", "old-drafts/two.md", "Two.\n");
			await openFiles("files?path=scratch.md");
			await row("scratch.md").waitFor(T);
			await page.locator("[data-file-workbench] [role='tab']", { hasText: "scratch.md" }).first().waitFor(T);

			await openMenu("scratch.md");
			expect((await menuLabels()).slice(-2)).toEqual(["Copy path", "Delete…"]);
			await page.locator("[data-menu-delete] [role='menuitem']").click();
			await page.waitForSelector("[role='dialog'] >> text=Delete scratch.md?", T);
			await page.click("[role='dialog'] button:text-is('Delete')");
			await toast(page, /Deleted scratch\.md/).waitFor(T);
			await row("scratch.md").waitFor({ state: "detached", ...T });
			expect(existsSync(join(home, "scratch.md"))).toBe(false);
			expect(await page.locator("[data-file-workbench] [role='tab']", { hasText: "scratch.md" }).count()).toBe(0);

			await openMenu("old-drafts");
			await menuItem("Delete folder…").click();
			await page.waitForSelector("[role='dialog'] >> text=A folder is deleted with everything in it.", T);
			await page.click("[role='dialog'] button:text-is('Delete')");
			await row("old-drafts").waitFor({ state: "detached", ...T });
			expect(existsSync(join(home, "old-drafts"))).toBe(false);
		}),
		60_000,
	);

	test(
		"an image file becomes an image block that shows the picture",
		journey("files-view-image", pages, async () => {
			await openFiles();
			await row("uploads").waitFor(T);
			if ((await row("uploads/diagram.png").count()) === 0) await row("uploads").locator("[role='treeitem']").click();
			await row("uploads/diagram.png").hover();
			await row("uploads/diagram.png").locator(`button[aria-label="Add diagram.png to canvas"]`).click();
			const note = toast(page, /Added diagram\.png to the workspace canvas/);
			await note.waitFor(T);
			await note.getByRole("button", { name: "Show on canvas" }).click();
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			const image = blockWith(page, "diagram.png").locator("img");
			await image.waitFor(T);
			expect(await image.getAttribute("src")).toContain(`path=${encodeURIComponent("uploads/diagram.png")}`);
			await until("the picture has loaded", () => image.evaluate((el) => (el as HTMLImageElement).naturalWidth), (width) => width > 0);
		}),
		60_000,
	);
});

describe("the repository explorer", () => {
	test(
		"a row's menu offers the code block and the file; as a file it is copied out of the reference clone onto the canvas",
		journey("files-explorer-menu", pages, async () => {
			const before = await topCount(page);
			await page.locator(TOP, { hasText: "Explore files" }).locator("[data-repo-action='explore']").click();
			const readme = page.locator("[data-explorer-tree] [data-path='README.md']");
			await readme.waitFor(T);
			await readme.locator("button", { hasText: "README.md" }).click({ button: "right" });
			await page.waitForSelector("[role='menu'] [role='menuitem']", T);
			const labels = await menuLabels();
			expect(labels.slice(0, 2)).toEqual(["Extract as code block", "Add to canvas as a file"]);
			expect(labels).toContain("Copy to workspace");
			// A reference clone is read-only: nothing is taken out of it.
			expect(labels.some((label) => label.startsWith("Move"))).toBe(false);
			await menuItem("Add to canvas as a file").click();
			await toast(page, /Copied to ~\/uploads\/README\.md and added to the workspace canvas/).waitFor(T);
			expect(readFileSync(join(home, "uploads", "README.md"), "utf8").length).toBeGreaterThan(0);
			await page.keyboard.press("Escape");
			await page.waitForSelector("[data-repo-explorer]", { state: "detached", ...T });
			await until("one more block", () => topCount(page), (n) => n === before + 1);
			await blockWith(page, "README.md").waitFor(T);
		}),
		60_000,
	);
});

describe("previews of files on the canvas", () => {
	/** A file block on the canvas, by its file name. */
	const fileBlock = (name: string) => page.locator(TOP).filter({ has: page.locator("[data-file-kind]") }).filter({ hasText: name }).first();
	const preview = (name: string) => fileBlock(name).locator("[data-file-preview]");

	/** Adds a file to the workspace canvas from the Files view's tree; the canvas is not on screen, so a toast says so. */
	async function addFromTree(name: string) {
		await row(name).waitFor(T);
		await row(name).hover();
		await row(name).locator(`button[aria-label="Add ${name} to canvas"]`).click();
		await row(name).locator("[title='On the canvas']").waitFor(T);
	}

	test(
		"each kind of file shows what is in it: Markdown rendered, code highlighted (HTML as code), media players, a PDF in the viewer, a long text cut at 64 KB",
		journey("files-previews", pages, async () => {
			writeFileSync(join(home, "preview.md"), "# Preview heading\n\nSome **bold** text and <b>raw html</b>.\n\n- one\n- two\n\n```rs\nfn main() {}\n```\n");
			writeFileSync(join(home, "main.rs"), 'fn main() {\n    let assets = load("library.json");\n    println!("{}", assets.len());\n}\n');
			writeFileSync(join(home, "App.svelte"), "<script>\n  let count = $state(0);\n</script>\n\n<button onclick={() => count++}>{count}</button>\n");
			writeFileSync(join(home, "data.json"), '{ "name": "atlas", "assets": 12, "tags": ["a", "b"] }\n');
			writeFileSync(join(home, "page.html"), '<!doctype html>\n<h1 id="rendered-heading">Not rendered</h1>\n<script>window.__ran = true</script>\n<img src="x" onerror="window.__ran = true">\n');
			writeFileSync(join(home, "clip.webm"), Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]));
			writeFileSync(join(home, "sound.mp3"), Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]));
			writeFileSync(join(home, "brief.pdf"), "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");
			writeFileSync(join(home, "long.txt"), `${"A line of a long log file.\n".repeat(4000)}THE END\n`);
			writeFileSync(join(home, "blob.bin"), Buffer.from([0, 1, 2, 3, 0, 0, 255, 254]));
			// Written straight to the disk (as an agent would): the Files view lists them when it opens.
			const names = ["preview.md", "main.rs", "App.svelte", "data.json", "page.html", "clip.webm", "sound.mp3", "brief.pdf", "long.txt", "blob.bin"];
			await openFiles();
			for (const name of names) await addFromTree(name);
			await page.goto(`${wsUrl}/canvases/main`, { waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			for (const name of names) await fileBlock(name).waitFor(T);
			await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();

			// Markdown is rendered; HTML in it is shown as text, never as markup.
			await until("the markdown is rendered", () => preview("preview.md").getAttribute("data-preview-state"), (v) => v === "ready", 15_000);
			expect(await preview("preview.md").locator("h1").innerText()).toBe("Preview heading");
			expect(await preview("preview.md").locator("strong").innerText()).toBe("bold");
			expect(await preview("preview.md").locator("li").count()).toBe(2);
			expect(await preview("preview.md").innerText()).toContain("<b>raw html</b>");
			expect(await preview("preview.md").locator("b").count()).toBe(0);

			// Code is highlighted, with line numbers.
			for (const name of ["main.rs", "App.svelte", "data.json"]) {
				await until(`${name} is highlighted`, () => preview(name).locator("[class^='hljs-']").count(), (n) => n > 0, 15_000);
				expect(await preview(name).getAttribute("data-file-preview")).toBe("code");
			}
			expect(await preview("main.rs").innerText()).toContain("println!");
			// HTML is code: its source is shown, nothing in it is rendered or run.
			await until("the HTML is shown", () => preview("page.html").getAttribute("data-preview-state"), (v) => v === "ready", 15_000);
			expect(await preview("page.html").getAttribute("data-file-preview")).toBe("code");
			expect(await preview("page.html").innerText()).toContain('<h1 id="rendered-heading">Not rendered</h1>');
			expect(await page.locator("#rendered-heading").count()).toBe(0);
			expect(await page.evaluate(() => (window as { __ran?: boolean }).__ran ?? false)).toBe(false);

			// Media play in the block; a PDF is in the browser's viewer, from a blob of the bytes (the API's sandbox would block it).
			const video = preview("clip.webm").locator("video[controls]");
			await video.waitFor(T);
			expect(await video.getAttribute("src")).toContain(`path=${encodeURIComponent("clip.webm")}`);
			await preview("sound.mp3").locator("audio[controls]").waitFor(T);
			await until("the PDF is in a viewer", () => preview("brief.pdf").locator("iframe").getAttribute("src"), (src) => !!src?.startsWith("blob:"), 15_000);

			// A long text: the first 64 KB, and it says so.
			await until("the long file is read", () => preview("long.txt").getAttribute("data-preview-state"), (v) => v === "ready", 15_000);
			expect(await preview("long.txt").locator("[data-file-preview-truncated]").innerText()).toContain("Truncated");
			expect(await preview("long.txt").innerText()).not.toContain("THE END");
			// Binary bytes are the plain card.
			expect(await fileBlock("blob.bin").locator("[data-file-preview]").count()).toBe(0);

			// Changed on the runner: the preview reads it again.
			await put("scope=workspace", "preview.md", "# Rewritten heading\n");
			await until("the preview follows the file", () => preview("preview.md").locator("h1").innerText(), (t) => t === "Rewritten heading", 15_000);

			// Expanded, a file shows whole, with its download.
			// Sent to the block itself: fitted, it sits at the foot of the canvas, where the selection bar its first click
			// brings up would take a real second click.
			await fileBlock("main.rs").dispatchEvent("dblclick");
			const expanded = page.locator("[data-file-expanded='code']");
			await expanded.waitFor(T);
			expect(await expanded.innerText()).toContain("println!");
			await expanded.getByRole("button", { name: "Download" }).waitFor(T);
			await page.keyboard.press("Escape");
			await expanded.waitFor({ state: "detached", ...T });
		}),
		120_000,
	);
});

describe("between a project and the workspace", () => {
	test(
		"a project's Files tab shows the project's directory and its worktrees; a file there is moved, and a folder copied, into the workspace",
		journey("files-project-transfer", pages, async () => {
			await openFiles(`c/${slug}?tab=files`);
			expect(await rowPaths()).toContain("spec.md");
			await row("out").locator("[role='treeitem']").click();
			await row("out/draft.md").waitFor(T);

			// Move a file out of the project.
			await openMenu("out/draft.md");
			// Copies and moves into the workspace land on the workspace canvas unless that is turned off (on by default).
			expect(await page.locator("[data-menu-to-canvas] [role='menuitemradio']").getAttribute("aria-checked")).toBe("true");
			await menuItem("Move to workspace").click();
			const moved = toast(page, /Moved draft\.md to the workspace \(~\/uploads\/draft\.md\) and added it to the workspace canvas/);
			await moved.waitFor(T);
			await until("the file is in the workspace", () => existsSync(join(home, "uploads", "draft.md")), Boolean);
			expect(readFileSync(join(home, "uploads", "draft.md"), "utf8")).toContain("A draft made in the project.");
			expect(existsSync(join(project, "out", "draft.md"))).toBe(false);
			await until("the row is gone from the project", () => row("out/draft.md").count(), (n) => n === 0);
			// On the workspace canvas: "Show on canvas" goes there, with the block selected, pointing at the moved file.
			await moved.getByRole("button", { name: "Show on canvas" }).click();
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			const [draftId] = await until("the block is selected", () => selectionOf(page), (ids) => ids.length === 1);
			await until("it is the moved file, with its preview", () => byId(page, draftId!).innerText(), (text) => text.includes("draft.md") && text.includes("A draft made in the project."));
			await openFiles(`c/${slug}?tab=files`);
			if ((await row("out/result.md").count()) === 0) await row("out").locator("[role='treeitem']").click();

			// Copy a whole folder.
			await openMenu("out");
			expect(await menuLabels()).toEqual(["Copy to workspace", "Move to workspace", "Copy path", "Delete folder…"]);
			// Turned off for once: the folder is copied and nothing goes on the canvas. The menu stays open for the choice.
			await page.locator("[data-menu-to-canvas] [role='menuitemradio']").click();
			expect(await page.locator("[data-menu-to-canvas] [role='menuitemradio']").getAttribute("aria-checked")).toBe("false");
			await menuItem("Copy to workspace").click();
			const copied = toast(page, /Copied out to the workspace \(~\/uploads\/out\/\)/);
			await copied.waitFor(T);
			expect(await copied.innerText()).not.toContain("canvas");
			await until("the folder is in the workspace", () => existsSync(join(home, "uploads", "out", "result.md")), Boolean);
			expect(existsSync(join(project, "out", "result.md"))).toBe(true);

			// A worktree's files can be copied out, not taken away.
			await openFiles(`c/${slug}?tab=files&root=atlas`);
			const readme = page.locator("[data-file-workbench='worktree'] [data-file-row='README.md']");
			await readme.waitFor(T);
			await readme.locator("[role='treeitem']").click({ button: "right" });
			await page.waitForSelector("[role='menu'] [role='menuitem']", T);
			const labels = await menuLabels();
			expect(labels).toContain("Copy to workspace");
			expect(labels).not.toContain("Move to workspace");
			await page.keyboard.press("Escape");
			await page.waitForSelector("[role='menu']", { state: "detached", ...T });
		}),
		90_000,
	);

	test(
		"a project's report and its agent's work folders are listed in its Files tab (nothing else of .yard/ is), and its pictures and links are read from the project's directory",
		journey("files-project-report", pages, async () => {
			mkdirSync(join(project, ".yard"), { recursive: true });
			mkdirSync(join(project, "uploads"), { recursive: true });
			writeFileSync(join(project, "uploads", "report-shot.png"), PNG);
			writeFileSync(join(project, ".yard", "progress.md"), "---\nstate: done\n---\n");
			writeFileSync(join(project, ".yard", "report.md"), "# The report\n\n![The shot](uploads/report-shot.png)\n\nSee [the spec](spec.md).\n");
			// What the agent makes while it works: pictures, their sources, throwaway files, Claude Code's scratchpad and its own bookkeeping.
			const cli = join(project, ".yard", "scratch", "claude-1001", "-home-ws-app", "s1");
			for (const dir of ["screenshots", "sources/chart"]) mkdirSync(join(project, ".yard", dir), { recursive: true });
			for (const dir of ["scratchpad", "tasks"]) mkdirSync(join(cli, dir), { recursive: true });
			writeFileSync(join(project, ".yard", "screenshots", "after.png"), PNG);
			writeFileSync(join(project, ".yard", "sources", "chart", "draw.py"), "print('chart')\n");
			writeFileSync(join(project, ".yard", "scratch", "out.json"), "{}\n");
			writeFileSync(join(cli, "scratchpad", "notes.md"), "Notes.\n");
			writeFileSync(join(cli, "tasks", "b1.output"), "output of a background shell\n");
			await openFiles(`c/${slug}?tab=files`);
			await row(".yard").locator("[role='treeitem']").click();
			await row(".yard/report.md").waitFor(T);
			// Every folder under .yard/ unfolded (a chain of single folders is one row), then its files read off the tree.
			const folded = tree().locator("[data-dir='true'][data-file-row^='.yard/'] [role='treeitem'][aria-expanded='false']");
			while ((await folded.count()) > 0) await folded.first().click();
			const files = () => tree().locator("[data-file-row^='.yard/']:not([data-dir])").evaluateAll((els) => els.map((el) => el.getAttribute("data-file-row") ?? "").sort());
			const session = ".yard/scratch/claude-1001/-home-ws-app/s1";
			// The CLI's `tasks/` is not listed: only the agent's scratchpad.
			await until("the agent's work files are listed, and nothing else of .yard/", files, (paths) => JSON.stringify(paths) === JSON.stringify([".yard/report.md", ".yard/scratch/out.json", `${session}/scratchpad/notes.md`, ".yard/screenshots/after.png", ".yard/sources/chart/draw.py"].sort()));
			await page.screenshot({ path: "test-results/screenshots/files-project-work-folders.png" });
			// A picture there opens in the preview like any other.
			await row(".yard/screenshots/after.png").locator("[role='treeitem']").click();
			await until("the picture is previewed", () => page.locator("[data-file-workbench] img").first().evaluate((img) => (img as HTMLImageElement).naturalWidth).catch(() => 0), (width) => width === 1);

			await row(".yard/report.md").locator("[role='treeitem']").click();
			const md = page.locator("[data-workbench-md-preview]");
			const picture = md.locator("img[alt='The shot']");
			await until("the picture loads from uploads/ of the project", () => picture.evaluate((img) => (img as HTMLImageElement).naturalWidth).catch(() => 0), (width) => width === 1);
			// A relative link opens that file here, in Files.
			await md.getByRole("link", { name: "the spec" }).click();
			await until("the spec is open in Files", () => page.url(), (url) => url.includes(`path=spec.md`) && url.includes(`/c/${slug}`));
			await page.locator("[data-workbench-md-preview]").getByText(/./).first().waitFor(T);
		}),
		60_000,
	);

	test(
		"workspace files are copied and moved into the project from the Files view, and Show opens the file where it went",
		journey("files-workspace-transfer", pages, async () => {
			await put("scope=workspace", "brief.md", "The brief for the project.\n");
			await put("scope=workspace", "scratch.md", "Scratch.\n");
			await page.goto(`${wsUrl}/files?editor`, { waitUntil: "domcontentloaded" });
			const tree = page.locator("[data-workbench-tree]");
			const item = (path: string) => tree.locator(`[data-file-row="${path}"] [role='treeitem']`);
			await item("brief.md").waitFor(T);
			const title = (await e2e.api<{ title: string }>("alex", `/v1/containers/${e2e.seeded.container!.id}`)).title;

			await item("scratch.md").click({ button: "right" });
			await menuItem(`Copy to ${title}`).click();
			await toast(page, /Copied scratch\.md to/).waitFor(T);
			await until("the copy is in the project", () => existsSync(join(project, "uploads", "scratch.md")), Boolean);
			expect(existsSync(join(home, "scratch.md"))).toBe(true);

			// With the keyboard: the menu key on a row, then the arrows.
			await item("brief.md").focus();
			await page.keyboard.press("Shift+F10");
			await menuItem(`Move to ${title}`).click();
			const moved = toast(page, /Moved brief\.md to/);
			await moved.waitFor(T);
			await until("the file is in the project", () => existsSync(join(project, "uploads", "brief.md")), Boolean);
			expect(existsSync(join(home, "brief.md"))).toBe(false);
			await until("the row is gone from the workspace", () => item("brief.md").count(), (n) => n === 0);

			await moved.getByRole("button", { name: "Show" }).click();
			await page.waitForURL(new RegExp(`/c/${slug}\\?tab=files&path=uploads%2Fbrief\\.md`), T);
			const rendered = page.locator("[data-file-workbench='container'] [data-workbench-md-preview]");
			await until("the moved file is shown rendered", () => rendered.innerText().catch(() => ""), (text) => text.includes("The brief for the project."), 15_000);
		}),
		90_000,
	);

	test(
		// A project has no board of its own: a file put "on the canvas" from the project's Files view is a row under Context,
		// beside the blocks linked from a board, and "Take into workspace" on that row moves the block and its file.
		"a project file added from its Files view is a row under Context, made in this project, beside a picture linked from the board; Take into workspace on its row moves its file into the workspace and leaves the linked picture's alone",
		journey("files-take-into-workspace", pages, async () => {
			const containerId = e2e.seeded.container!.id;
			// On the workspace canvas: the picture, linked into the project (the project gets its own copy of the file).
			await page.goto(`${wsUrl}/canvases/main`, { waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			const picture = await until("the picture's block", () => page.locator(TOP, { hasText: "diagram.png" }).first().getAttribute("data-bid"), Boolean);
			await e2e.api("alex", `/v1/containers/${containerId}/links`, { json: { blockIds: [picture] } });
			await until("the project has the picture", () => existsSync(join(project, "uploads", "diagram.png")), Boolean, 15_000);
			// Made in the project: a file there, added to what the project holds from its Files view.
			mkdirSync(join(project, "uploads"), { recursive: true });
			writeFileSync(join(project, "uploads", "findings-q3.md"), "# Findings Q3\n\nMade in the project.\n");
			const workspaceFiles = () => [...new Glob("uploads/**").scanSync({ cwd: home, dot: true })].sort();
			const before = workspaceFiles();
			await openFiles(`c/${slug}?tab=files`);
			if ((await row("uploads/findings-q3.md").count()) === 0) await row("uploads").locator("[role='treeitem']").click();
			await row("uploads/findings-q3.md").hover();
			await row("uploads/findings-q3.md").locator(`button[aria-label="Add findings-q3.md to canvas"]`).click();
			await row("uploads/findings-q3.md").locator("[title='On the canvas']").waitFor(T);

			// The project's Context tab: both are rows there.
			await page.goto(`${wsUrl}/c/${slug}?tab=context`, { waitUntil: "domcontentloaded" });
			const context = page.locator("[data-attachment-table]");
			const made = context.locator("[data-context-block]").filter({ hasText: "findings-q3.md" }).first();
			await made.waitFor(T);
			const madeId = (await made.getAttribute("data-context-block"))!;
			expect(await made.getAttribute("data-context-kind")).toBe("file");
			expect(await made.locator("[data-project-row-sub]").innerText()).toContain("Made in this project");
			// Not linked from a board: there is nothing to unlink.
			expect(await made.locator("[data-context-unlink]").count()).toBe(0);
			const linked = context.locator(`[data-context-block="${picture}"]`);
			await linked.waitFor(T);
			expect(await linked.getAttribute("data-context-kind")).toBe("image");
			expect(await linked.locator("[data-project-row-sub]").innerText()).not.toContain("Made in this project");
			expect(await linked.locator("[data-context-unlink]").getByRole("button").count()).toBe(1);
			// No board and no selection bar. "Take into workspace" is on the row made here, not on the linked one.
			expect(await page.locator("[data-view='container'] [data-canvas], [data-project-selection-bar]").count()).toBe(0);
			expect(await linked.getByRole("button", { name: "Take into workspace" }).count()).toBe(0);
			expect(await made.getByRole("button", { name: "Take into workspace" }).count()).toBe(1);

			// The row opens the file's text over the page.
			await made.locator("[data-attachment-open]").click();
			const pane = page.locator("[data-expand-pane]");
			await pane.waitFor(T);
			await until("the file's text", () => pane.innerText(), (t) => t.includes("Findings Q3"), 15_000);
			await page.keyboard.press("Escape");
			await pane.waitFor({ state: "detached", ...T });

			// Until it is taken, the file is the project's and the workspace has neither the file nor the block.
			expect(readFileSync(join(project, "uploads", "findings-q3.md"), "utf8")).toContain("Made in the project.");
			expect(workspaceFiles()).toEqual(before);
			expect((await e2e.api<{ links?: string[] }>("alex", `/v1/containers/${containerId}`)).links ?? []).not.toContain(madeId);

			// Taken into the workspace: the dialog says which file moves, and it does; the linked picture's file is left alone.
			await made.getByRole("button", { name: "Take into workspace" }).click();
			const taking = page.locator("[role='dialog']").filter({ hasText: "into the workspace?" });
			await taking.waitFor(T);
			expect(await taking.innerText()).toContain("1 file moves into the workspace: findings-q3.md.");
			await taking.getByRole("button", { name: "Take into workspace" }).click();
			await toast(page, /is on the workspace canvas now, and its file moved into the workspace/).waitFor({ timeout: 20_000 });
			expect(readFileSync(join(home, "uploads", "findings-q3.md"), "utf8")).toContain("Made in the project.");
			expect(workspaceFiles().filter((file) => !before.includes(file))).toEqual(["uploads/findings-q3.md"]);
			// The project's block is a link to the workspace's from now on: it is not offered a second time.
			await until("the project's block is linked", () => e2e.api<{ links?: string[] }>("alex", `/v1/containers/${containerId}`).then((c) => c.links ?? []), (links) => links.includes(madeId), 15_000);
			await until("the row no longer offers it", () => context.locator(`[data-context-block="${madeId}"]`).getByRole("button", { name: "Take into workspace" }).count(), (n) => n === 0, 15_000);
			// And it is on the board.
			await page.goto(`${wsUrl}/canvases/main`, { waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			// The whole board in view: the project's report may stand beside it and push the new block out of the first view.
			await page.locator("[data-view='canvas']").getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			await page.locator(`${TOP}[data-bid="${madeId}"]`).waitFor(T);
		}),
		90_000,
	);

	test(
		"a project file added to the workspace canvas is copied into the workspace, and is still there after the project is closed",
		journey("files-project-to-workspace-canvas", pages, async () => {
			await openFiles(`c/${slug}?tab=files`);
			if ((await row("out/result.md").count()) === 0) await row("out").locator("[role='treeitem']").click();
			await openMenu("out/result.md");
			await menuItem("Add to workspace canvas").click();
			const note = toast(page, /Copied to ~\/uploads\/result\.md and added to the workspace canvas/);
			await note.waitFor(T);
			expect(readFileSync(join(home, "uploads", "result.md"), "utf8")).toContain("Made in the project.");
			await note.getByRole("button", { name: "Show on canvas" }).click();
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			// The folder copied earlier put its own result.md on the canvas too: the one shown is the copy made just now.
			const [id] = await until("the block is selected", () => selectionOf(page), (ids) => ids.length === 1);
			await until("it is the file", () => byId(page, id!).innerText(), (text) => text.includes("result.md"));

			await e2e.api("alex", `/v1/containers/${e2e.seeded.container!.id}/close?force=true`, { method: "POST" });
			await until("the project's directory is gone", () => existsSync(join(project, "out", "result.md")), (there) => !there, 20_000);
			// The copy is the workspace's own.
			const file = await served("uploads/result.md");
			expect(file.status).toBe(200);
			expect(file.text).toContain("Made in the project.");
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			// It sits to the right of what was there, off the screen a reload starts at: with everything in view.
			await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			await blockWith(page, "result.md").waitFor(T);
			await openFiles();
			if ((await row("uploads/result.md").count()) === 0) await row("uploads").locator("[role='treeitem']").click();
			await row("uploads/result.md").waitFor(T);
		}),
		90_000,
	);

	test(
		"a doc's file opens as the doc: linked to, it goes to the doc's page; with &raw the file stays open and a bar leads to the doc",
		journey("files-doc-opens-as-doc", () => (docs ? [docs] : [page]), async () => {
			// A page that shows the workspace's docs (the others here drive the old canvas).
			docs = await e2e.open("alex", "/:org/w/:workspace?home", { width: 1440, height: 900 }, { docs: true });
			await docs.locator("[data-view='home']").waitFor({ timeout: 30_000 });
			await newDocFromSidebar(docs);
			await docs.waitForURL(/\/docs\/doc_[a-z0-9]+/, { timeout: 30_000 });
			const id = new URL(docs.url()).pathname.match(/\/docs\/(doc_[a-z0-9]+)/)![1]!;
			const file = `docs/${id.slice("doc_".length, "doc_".length + 8)}-untitled.md`;

			await docs.goto(`${wsUrl}/files?path=${encodeURIComponent(file)}`, { waitUntil: "domcontentloaded" });
			await docs.waitForURL(new RegExp(`/docs/${id}`), { timeout: 20_000 });

			await docs.goto(`${wsUrl}/files?path=${encodeURIComponent(file)}&raw`, { waitUntil: "domcontentloaded" });
			const bar = docs.locator("[data-file-view='doc']");
			await bar.waitFor({ timeout: 20_000 });
			expect(docs.url()).toContain("/files?");
			await bar.locator("[data-file-view-open]").click();
			await docs.waitForURL(new RegExp(`/docs/${id}`), T);
			await docs.context().close();
			docs = null;
		}),
		60_000,
	);
});

describe("without the runner", () => {
	test(
		"the Files view keeps its listing and offers nothing that would change a file; it offers it again when the runner is back",
		journey("files-offline", pages, async () => {
			await openFiles();
			await row("notes-from-agent.md").waitFor(T);
			await e2e.stack.runner.stop();
			await until("nothing can be added", () => tree().locator("button[aria-label^='Add '][aria-label$=' to canvas']").count(), (n) => n === 0, 20_000);
			await openMenu("notes-from-agent.md");
			expect(await menuItem("The runner is offline.").isDisabled()).toBe(true);
			await page.keyboard.press("Escape");
			await page.waitForSelector("[role='menu']", { state: "detached", ...T });

			await e2e.stack.runner.start();
			await row("notes-from-agent.md").hover();
			await row("notes-from-agent.md").locator(`button[aria-label="Add notes-from-agent.md to canvas"]`).waitFor({ timeout: 30_000 });
		}),
		120_000,
	);
});

test("the file views logged no errors", () => {
	// Requests refused while the runner was away are logged by the browser as failed resources.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
