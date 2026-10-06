import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until, blockAction } from "./harness.ts";
import { blockWith, byId, CANVAS_READY, journey, openCanvas, posOf, selectionOf, toast, TOP, topCount, viewOf } from "./helpers.ts";

/**
 * Files beside the canvas: the sidebar's Files section, putting a file on a
 * canvas from a tree, and copying or moving files between a project and the
 * workspace. One person, one journey.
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
/** What the editor shows. Monaco draws spaces as no-break spaces. */
const editorText = async () => (await page.locator(".monaco-editor .view-lines").innerText()).replace(/\u00a0/g, " ");

const panel = (which = "workspace") => page.locator(`[data-files-panel='${which}']`);
/** A row of the section, by the file's path under the root (a row also carries its git status letter, so its text is not just the name). */
const row = (path: string, which = "workspace") => panel(which).locator(`[data-file-row="${path}"]`);
const rowPaths = (which = "workspace") => panel(which).locator("[data-file-row]").evaluateAll((els) => els.map((el) => el.getAttribute("data-file-row") ?? ""));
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

async function openMenu(name: string, which = "workspace") {
	await row(name, which).locator("[role='treeitem']").click({ button: "right" });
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

describe("the Files section beside the workspace canvas", () => {
	test(
		"it lists a file written on the runner, leaves the runner's own bookkeeping out, and shows a new file when one appears",
		journey("files-panel-lists", pages, async () => {
			await panel().locator("[role='treeitem']").first().waitFor(T);
			await row("notes-from-agent.md").waitFor(T);
			const paths = await rowPaths();
			expect(paths).toContain("uploads");
			expect(paths.some((path) => path.startsWith(".yard"))).toBe(false);

			await put("scope=workspace", "later.txt", "Appeared later.\n");
			await row("later.txt").waitFor(T);

			// Folded away and back: the choice is remembered across a reload.
			await panel().getByRole("button", { name: /FILES/ }).click();
			await page.waitForSelector("[data-files-panel='workspace'][data-open='false']", T);
			expect(await panel().locator("[role='treeitem']").count()).toBe(0);
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await page.waitForSelector("[data-files-panel='workspace'][data-open='false']", T);
			await panel().getByRole("button", { name: /FILES/ }).click();
			await row("later.txt").waitFor(T);
		}),
		60_000,
	);

	test(
		"hidden files stay out of both trees until “Show hidden files”, which this browser remembers; a link to one still opens it",
		journey("files-hidden", pages, async () => {
			const viewMenu = (scope: string) => page.locator(`${scope} [data-files-view-menu]`);
			const showHidden = () => page.locator("[role='menu'] [role^='menuitem']").filter({ hasText: "Show hidden files" }).first();
			await row("notes-from-agent.md").waitFor(T);
			expect((await rowPaths()).filter((path) => path.startsWith("."))).toEqual([]);

			await viewMenu("[data-files-panel='workspace']").click();
			expect(await showHidden().getAttribute("aria-checked")).toBe("false");
			await showHidden().click();
			await row(".claude").waitFor(T);
			await row(".gitignore").waitFor(T);
			// The runner's own bookkeeping stays out, shown or not.
			expect((await rowPaths()).some((path) => path.startsWith(".yard"))).toBe(false);
			// Shown, a hidden folder unfolds like any other.
			await row(".claude").locator("[role='treeitem']").click();
			await row(".claude/settings.json").waitFor(T);

			// Remembered on this browser, and the Files view follows the same choice.
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await row(".gitignore").waitFor(T);
			await page.goto(`${wsUrl}/files`, { waitUntil: "domcontentloaded" });
			const bench = page.locator("[data-file-workbench='workspace']");
			await bench.locator("[data-file-row='.claude']").waitFor(T);

			// Hidden again from the Files view's own menu: gone from its tree.
			await viewMenu("[data-file-workbench='workspace']").click();
			expect(await showHidden().getAttribute("aria-checked")).toBe("true");
			await showHidden().click();
			await until("the hidden rows are gone", () => bench.locator("[data-file-row^='.']").count(), (n) => n === 0);
			await bench.locator("[data-file-row='notes-from-agent.md']").waitFor(T);

			// Only a view filter: a link to a hidden file still opens it.
			await page.goto(`${wsUrl}/files?path=${encodeURIComponent(".claude/settings.json")}`, { waitUntil: "domcontentloaded" });
			await page.waitForSelector("[data-file-workbench='workspace'] [data-code-editor][data-ready='true'] .view-line", T);
			await until("the editor shows the hidden file", editorText, (text) => text.includes("settings of a tool"), 15_000);
			expect(await bench.locator("[data-file-row^='.']").count()).toBe(0);

			await page.goto(wsUrl, { waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await row("notes-from-agent.md").waitFor(T);
			expect((await rowPaths()).filter((path) => path.startsWith("."))).toEqual([]);
		}),
		90_000,
	);

	test(
		"Add to canvas makes a file block for the file where it is, once, as one undo step; the block opens the file",
		journey("files-panel-add", pages, async () => {
			const before = await topCount(page);
			await row("notes-from-agent.md").hover();
			await row("notes-from-agent.md").getByRole("button", { name: "Add notes-from-agent.md to canvas" }).click();
			await until("one more block", () => topCount(page), (n) => n === before + 1);
			const block = blockWith(page, "notes-from-agent.md");
			await block.waitFor(T);
			const id = (await block.getAttribute("data-bid"))!;
			expect(await selectionOf(page)).toEqual([id]);
			// It points at the file where it is: nothing was copied.
			expect(existsSync(join(home, "uploads", "notes-from-agent.md"))).toBe(false);
			expect((await served("notes-from-agent.md")).text).toContain("Written on the runner.");
			// The tree marks it.
			await row("notes-from-agent.md").locator("[title='On the canvas']").waitFor(T);

			// Asking again shows the block that is there.
			await page.keyboard.press("Escape");
			await until("nothing selected", () => selectionOf(page), (ids) => ids.length === 0);
			await row("notes-from-agent.md").locator("[role='treeitem']").focus();
			await page.keyboard.press("Control+Enter");
			await until("the block is selected again", () => selectionOf(page), (ids) => ids.length === 1 && ids[0] === id);
			expect(await topCount(page)).toBe(before + 1);

			// One undo step takes it away, one redo brings it back.
			await page.locator("[data-canvas]").focus();
			await page.keyboard.press("Control+z");
			await until("the block is undone", () => topCount(page), (n) => n === before);
			await page.keyboard.press("Control+Shift+z");
			await until("the block is back", () => topCount(page), (n) => n === before + 1);

			// "Open in Files" on the block shows the file in the Files view.
			await blockWith(page, "notes-from-agent.md").click({ position: { x: 20, y: 12 } });
			await page.locator("[aria-label='Block actions']").getByRole("button", { name: "Open in Files" }).click();
			await page.waitForURL(/\/files\?path=notes-from-agent\.md/, T);
			await page.waitForSelector("[data-file-workbench='workspace'] [data-code-editor][data-ready='true'] .view-line", T);
			await until("the editor shows the file", editorText, (text) => text.includes("Written on the runner."), 15_000);
			// A row of the panel opens a file there too.
			await row("later.txt").locator("[role='treeitem']").click();
			await page.waitForURL(/\/files\?path=later\.txt/, T);
			await until("the editor shows the other file", editorText, (text) => text.includes("Appeared later."), 15_000);
		}),
		90_000,
	);

	test(
		"from the Files view a file is added to the canvas that is not on screen, and the toast shows it there",
		journey("files-view-add", pages, async () => {
			await put("scope=workspace", "handoff.md", "Handoff notes.\n");
			const tree = page.locator("[data-workbench-tree]");
			await tree.locator("[data-file-row='handoff.md']").waitFor(T);
			await tree.locator("[data-file-row='handoff.md']").hover();
			await tree.getByRole("button", { name: "Add handoff.md to canvas" }).click();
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
		"an image file becomes an image block that shows the picture",
		journey("files-panel-image", pages, async () => {
			const before = await topCount(page);
			if ((await row("uploads/diagram.png").count()) === 0) await row("uploads").locator("[role='treeitem']").click();
			await row("uploads/diagram.png").hover();
			await row("uploads/diagram.png").getByRole("button", { name: "Add diagram.png to canvas" }).click();
			const image = blockWith(page, "diagram.png").locator("img");
			await image.waitFor(T);
			// The block went to the right of everything and was brought into view; blocks that are then far off screen are not mounted. Counted with all of them in view.
			await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			await until("one more block", () => topCount(page), (n) => n === before + 1);
			expect(await image.getAttribute("src")).toContain(`path=${encodeURIComponent("uploads/diagram.png")}`);
			await until("the picture has loaded", () => image.evaluate((el) => (el as HTMLImageElement).naturalWidth), (width) => width > 0);
		}),
		60_000,
	);

	test(
		"a row dragged onto the canvas becomes a block at the drop point",
		journey("files-panel-drag", pages, async () => {
			const before = await topCount(page);
			const from = (await row("later.txt").locator("[role='treeitem']").boundingBox())!;
			const area = (await page.locator("[data-canvas]").boundingBox())!;
			const drop = { x: Math.round(area.x + area.width * 0.62), y: Math.round(area.y + area.height * 0.72) };
			// Pointer events, not HTML5 drag and drop: press, move past the threshold, a chip follows, the canvas lights up.
			expect(await row("later.txt").locator("[role='treeitem']").getAttribute("draggable")).toBeNull();
			await page.mouse.move(from.x + 30, from.y + from.height / 2);
			await page.mouse.down();
			await page.mouse.move(from.x + 33, from.y + from.height / 2 + 1);
			// Not past the threshold yet: nothing follows the pointer.
			expect(await page.locator("[data-file-drag-ghost]").count()).toBe(0);
			await page.mouse.move(from.x + 60, from.y + from.height / 2 + 8, { steps: 4 });
			const ghost = page.locator("[data-file-drag-ghost]");
			await ghost.waitFor(T);
			expect(await ghost.innerText()).toContain("later.txt");
			expect(await ghost.getAttribute("data-over")).toBe("false");
			await page.mouse.move(drop.x, drop.y, { steps: 14 });
			await until("the chip is over the canvas", () => ghost.getAttribute("data-over"), (v) => v === "true");
			expect(await ghost.innerText()).toContain("Release to add it to the canvas");
			await page.getByText("Drop to add to the canvas").waitFor(T);
			// The chip is under the pointer.
			const chip = (await ghost.boundingBox())!;
			expect(Math.abs(chip.x - (drop.x + 14))).toBeLessThan(3);
			await page.mouse.up();
			await ghost.waitFor({ state: "detached", ...T });
			expect(await page.getByText("Drop to add to the canvas").count()).toBe(0);
			// Letting go did not also open the file (the click that follows a drag is not one).
			expect(page.url()).not.toContain("/files?");
			await until("one more block", () => topCount(page), (n) => n === before + 1);
			const block = blockWith(page, "later.txt");
			await block.waitFor(T);
			const id = (await block.getAttribute("data-bid"))!;
			const view = await viewOf(page);
			const wanted = { x: (drop.x - area.x - view.x) / view.zoom, y: (drop.y - area.y - view.y) / view.zoom };
			const at = await posOf(page, id);
			// A block that would sit exactly on another is stepped aside; otherwise it is where it was let go.
			expect(Math.abs(at.x - wanted.x)).toBeLessThan(60);
			expect(Math.abs(at.y - wanted.y)).toBeLessThan(60);
			expect(await selectionOf(page)).toEqual([id]);
		}),
		60_000,
	);
});

describe("the repository explorer", () => {
	test(
		"a row's menu offers the code block and the file; as a file it is copied out of the reference clone onto the canvas",
		journey("files-explorer-menu", pages, async () => {
			const before = await topCount(page);
			await page.locator(TOP, { hasText: "Explore & extract files" }).getByRole("button", { name: /Explore & extract files/ }).click();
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

	async function addFromPanel(name: string) {
		await row(name).waitFor(T);
		await row(name).hover();
		await row(name).getByRole("button", { name: `Add ${name} to canvas` }).click();
		await fileBlock(name).waitFor(T);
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
			// Written straight to the disk (as an agent would): the page lists them when it opens.
			await page.goto(wsUrl, { waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			for (const name of ["preview.md", "main.rs", "App.svelte", "data.json", "page.html", "clip.webm", "sound.mp3", "brief.pdf", "long.txt", "blob.bin"]) await addFromPanel(name);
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
			expect(await preview("long.txt").locator("[data-file-preview-truncated]").innerText()).toContain("truncated");
			expect(await preview("long.txt").innerText()).not.toContain("THE END");
			// Binary bytes are the plain card.
			expect(await fileBlock("blob.bin").locator("[data-file-preview]").count()).toBe(0);

			// Changed on the runner: the preview reads it again.
			await put("scope=workspace", "preview.md", "# Rewritten heading\n");
			await until("the preview follows the file", () => preview("preview.md").locator("h1").innerText(), (t) => t === "Rewritten heading", 15_000);

			// Expanded, a file shows whole, with its download.
			await fileBlock("main.rs").dblclick();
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
		"on a project's page the section shows the project's directory and its worktrees; a file there is moved, and a folder copied, into the workspace",
		journey("files-project-transfer", pages, async () => {
			await page.goto(`${wsUrl}/c/${slug}`, { waitUntil: "domcontentloaded" });
			await panel(slug).locator("[role='treeitem']").first().waitFor(T);
			expect(await rowPaths(slug)).toContain("spec.md");
			await row("out", slug).locator("[role='treeitem']").click();
			await row("out/draft.md", slug).waitFor(T);

			// Move a file out of the project.
			await openMenu("out/draft.md", slug);
			// Copies and moves into the workspace land on the workspace canvas unless that is turned off (on by default).
			expect(await page.locator("[data-menu-to-canvas] [role='menuitemradio']").getAttribute("aria-checked")).toBe("true");
			await menuItem("Move to workspace").click();
			const moved = toast(page, /Moved draft\.md to the workspace · ~\/uploads\/draft\.md · added it to the workspace canvas/);
			await moved.waitFor(T);
			await until("the file is in the workspace", () => existsSync(join(home, "uploads", "draft.md")), Boolean);
			expect(readFileSync(join(home, "uploads", "draft.md"), "utf8")).toContain("A draft made in the project.");
			expect(existsSync(join(project, "out", "draft.md"))).toBe(false);
			await until("the row is gone from the project", () => row("out/draft.md", slug).count(), (n) => n === 0);
			// On the workspace canvas: "Show on canvas" goes there, with the block selected, pointing at the moved file.
			await moved.getByRole("button", { name: "Show on canvas" }).click();
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			const [draftId] = await until("the block is selected", () => selectionOf(page), (ids) => ids.length === 1);
			await until("it is the moved file, with its preview", () => byId(page, draftId!).innerText(), (text) => text.includes("draft.md") && text.includes("A draft made in the project."));
			await page.goto(`${wsUrl}/c/${slug}`, { waitUntil: "domcontentloaded" });
			await panel(slug).locator("[role='treeitem']").first().waitFor(T);
			if ((await row("out/result.md", slug).count()) === 0) await row("out", slug).locator("[role='treeitem']").click();

			// Copy a whole folder.
			await openMenu("out", slug);
			expect(await menuLabels()).toEqual(["Copy to workspace", "Move to workspace"]);
			// Turned off for once: the folder is copied and nothing goes on the canvas. The menu stays open for the choice.
			await page.locator("[data-menu-to-canvas] [role='menuitemradio']").click();
			expect(await page.locator("[data-menu-to-canvas] [role='menuitemradio']").getAttribute("aria-checked")).toBe("false");
			await menuItem("Copy to workspace").click();
			const copied = toast(page, /Copied out to the workspace · ~\/uploads\/out\//);
			await copied.waitFor(T);
			expect(await copied.innerText()).not.toContain("canvas");
			await until("the folder is in the workspace", () => existsSync(join(home, "uploads", "out", "result.md")), Boolean);
			expect(existsSync(join(project, "out", "result.md"))).toBe(true);

			// A worktree's files can be copied out, not taken away.
			await panel(slug).locator("[data-files-worktree='atlas']").click();
			const readme = panel(slug).locator("[data-files-tree='worktree'] [data-file-row='README.md']");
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
		"workspace files are copied and moved into the project from the Files view, and Show opens the file where it went",
		journey("files-workspace-transfer", pages, async () => {
			await put("scope=workspace", "brief.md", "The brief for the project.\n");
			await put("scope=workspace", "scratch.md", "Scratch.\n");
			await page.goto(`${wsUrl}/files`, { waitUntil: "domcontentloaded" });
			const tree = page.locator("[data-workbench-tree]");
			const item = (path: string) => tree.locator(`[data-file-row="${path}"] [role='treeitem']`);
			await item("brief.md").waitFor(T);
			const title = (await e2e.api<{ title: string }>("alex", `/v1/containers/${e2e.seeded.container!.id}`)).title;

			await item("scratch.md").click({ button: "right" });
			await menuItem(`Copy to project ▸ ${title}`).click();
			await toast(page, /Copied scratch\.md to/).waitFor(T);
			await until("the copy is in the project", () => existsSync(join(project, "uploads", "scratch.md")), Boolean);
			expect(existsSync(join(home, "scratch.md"))).toBe(true);

			// With the keyboard: the menu key on a row, then the arrows.
			await item("brief.md").focus();
			await page.keyboard.press("Shift+F10");
			await menuItem(`Move to project ▸ ${title}`).click();
			const moved = toast(page, /Moved brief\.md to/);
			await moved.waitFor(T);
			await until("the file is in the project", () => existsSync(join(project, "uploads", "brief.md")), Boolean);
			expect(existsSync(join(home, "brief.md"))).toBe(false);
			await until("the row is gone from the workspace", () => item("brief.md").count(), (n) => n === 0);

			await moved.getByRole("button", { name: "Show" }).click();
			await page.waitForURL(new RegExp(`/c/${slug}\\?tab=files&path=uploads%2Fbrief\\.md`), T);
			await page.waitForSelector("[data-file-workbench='container'] [data-code-editor][data-ready='true'] .view-line", T);
			await until("the editor shows the moved file", editorText, (text) => text.includes("The brief for the project."), 15_000);
		}),
		90_000,
	);

	test(
		"Take into workspace on a project's canvas moves the files of blocks made there, leaves those of linked blocks alone, and puts the blocks on the workspace canvas",
		journey("files-take-into-workspace", pages, async () => {
			const ws = e2e.seeded.workspace!.id;
			const containerId = e2e.seeded.container!.id;
			// On the workspace canvas: the picture, linked into the project (the project gets its own copy of the file).
			await page.goto(wsUrl, { waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			const picture = await until("the picture's block", () => page.locator(TOP, { hasText: "diagram.png" }).first().getAttribute("data-bid"), Boolean);
			await e2e.api("alex", `/v1/containers/${containerId}/links`, { json: { blockIds: [picture] } });
			await until("the project has the picture", () => existsSync(join(project, "uploads", "diagram.png")), Boolean, 15_000);
			// Made in the project: a file there, put on the project's canvas.
			mkdirSync(join(project, "uploads"), { recursive: true });
			writeFileSync(join(project, "uploads", "findings-q3.md"), "# Findings Q3\n\nMade in the project.\n");
			await page.goto(`${wsUrl}/c/${slug}`, { waitUntil: "domcontentloaded" });
			await panel(slug).locator("[role='treeitem']").first().waitFor(T);
			if ((await row("uploads/findings-q3.md", slug).count()) === 0) await row("uploads", slug).locator("[role='treeitem']").click();
			await row("uploads/findings-q3.md", slug).hover();
			await row("uploads/findings-q3.md", slug).getByRole("button", { name: "Add findings-q3.md to canvas" }).click();
			// The project's page may still be on its Files tab from before.
			await page.getByRole("tab", { name: "Canvas + spec" }).click();
			await page.locator("[data-canvas][data-sync='synced']").waitFor(T);
			const made = page.locator(TOP, { hasText: "findings-q3.md" }).first();
			await made.waitFor(T);
			const madeId = (await made.getAttribute("data-bid"))!;
			const linked = page.locator(`${TOP}[data-bid="${picture}"]`);
			await linked.waitFor(T);

			// Both in view. The block made here is taken from its action bar; the linked one is in the workspace already.
			await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			const inView = async (block: typeof made) => {
				const [b, c] = await Promise.all([block.boundingBox(), page.locator("[data-canvas]").boundingBox()]);
				return !!b && !!c && b.x >= c.x && b.y >= c.y && b.x + b.width <= c.x + c.width && b.y + b.height <= c.y + c.height;
			};
			await until("both blocks are in view", async () => (await inView(made)) && (await inView(linked)), Boolean);
			const grip = async (block: typeof made) => {
				const box = (await block.boundingBox())!;
				return { x: box.x + box.width - 24, y: box.y + 10 };
			};
			const at = await grip(made);
			await page.mouse.click(at.x, at.y);
			await until("it is selected", () => selectionOf(page), (ids) => ids.length === 1);
			expect(await page.locator("[data-project-selection-bar]").count()).toBe(0);
			await blockAction(made.getByRole("toolbar", { name: "Block actions" }), "Take into workspace");
			const dialog = page.locator("[role='dialog']").filter({ hasText: "into the workspace?" });
			await dialog.waitFor(T);
			const text = await dialog.innerText();
			expect(text).toContain("1 file moves into the workspace: findings-q3.md.");
			const workspaceFiles = () => [...new Glob("uploads/**").scanSync({ cwd: home, dot: true })].sort();
			const before = workspaceFiles();
			await dialog.getByRole("button", { name: "Take into workspace" }).click();
			await toast(page, /is on the workspace canvas now, and its file moved into the workspace/).waitFor({ timeout: 20_000 });

			// The file is the workspace's now, where it was in the project; the linked picture's file was left alone.
			expect(readFileSync(join(home, "uploads", "findings-q3.md"), "utf8")).toContain("Made in the project.");
			expect(workspaceFiles().filter((file) => !before.includes(file))).toEqual(["uploads/findings-q3.md"]);
			// The project's block is a link to the workspace's from now on: it is not taken a second time.
			await until("the project's block is linked", () => e2e.api<{ links?: string[] }>("alex", `/v1/containers/${containerId}`).then((c) => c.links ?? []), (links) => links.includes(madeId), 15_000);
			// On the workspace canvas, pointing at the moved file, with its preview.
			await page.goto(wsUrl, { waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			const taken = page.locator(`${TOP}[data-bid="${madeId}"]`);
			await taken.waitFor(T);
			// Fitted below 50% the canvas shows titles only: zoom in on the block until its contents show again.
			for (let i = 0; i < 12 && (await page.locator("[data-canvas][data-detail='titles']").count()); i++) {
				const box = (await taken.boundingBox())!;
				await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
				await page.keyboard.down("Control");
				await page.mouse.wheel(0, -120);
				await page.keyboard.up("Control");
			}
			await until("with the moved file's text", () => taken.innerText(), (t) => t.includes("Findings Q3"), 15_000);
			const served = await fetch(`${e2e.apiUrl}/v1/workspaces/${ws}/file?path=${encodeURIComponent("uploads/findings-q3.md")}`, { headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex } });
			expect(served.status).toBe(200);
		}),
		90_000,
	);

	test(
		"a project file added to the workspace canvas is copied into the workspace, and is still there after the project is closed",
		journey("files-project-to-workspace-canvas", pages, async () => {
			await page.goto(`${wsUrl}/c/${slug}`, { waitUntil: "domcontentloaded" });
			await panel(slug).locator("[role='treeitem']").first().waitFor(T);
			if ((await row("out/result.md", slug).count()) === 0) await row("out", slug).locator("[role='treeitem']").click();
			await openMenu("out/result.md", slug);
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
			await row("uploads").waitFor(T);
		}),
		90_000,
	);
});

describe("without the runner", () => {
	test(
		"the section keeps its last listing and offers nothing that would change a file; it lists again when the runner is back",
		journey("files-offline", pages, async () => {
			await row("notes-from-agent.md").waitFor(T);
			await e2e.stack.runner.stop();
			await panel().locator("[data-files-stale]").waitFor({ timeout: 20_000 });
			await row("notes-from-agent.md").hover();
			expect(await panel().getByRole("button", { name: /^Add .* to canvas$/ }).count()).toBe(0);
			await openMenu("notes-from-agent.md");
			expect(await menuLabels()).toEqual(["Open in Files", "The runner is offline."]);
			expect(await menuItem("The runner is offline.").isDisabled()).toBe(true);
			await page.keyboard.press("Escape");
			await page.waitForSelector("[role='menu']", { state: "detached", ...T });

			// Opened while the runner is away there is nothing to list, and the section says why.
			await page.reload({ waitUntil: "domcontentloaded" });
			await panel().locator("[data-files-error]").waitFor({ timeout: 20_000 });
			expect(await panel().locator("[data-files-error]").innerText()).toContain("The runner is offline");

			await e2e.stack.runner.start();
			await row("notes-from-agent.md").waitFor({ timeout: 30_000 });
			await row("notes-from-agent.md").hover();
			await row("notes-from-agent.md").getByRole("button", { name: "Add notes-from-agent.md to canvas" }).waitFor(T);
		}),
		120_000,
	);
});

test("the file views logged no errors", () => {
	// Requests refused while the runner was away are logged by the browser as failed resources.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
