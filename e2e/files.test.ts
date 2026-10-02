import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { blockWith, CANVAS_READY, journey, openCanvas, posOf, selectionOf, toast, TOP, topCount, viewOf } from "./helpers.ts";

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
			await page.mouse.move(from.x + 30, from.y + from.height / 2);
			await page.mouse.down();
			await page.mouse.move(from.x + 60, from.y + from.height / 2 + 8, { steps: 4 });
			await page.mouse.move(drop.x, drop.y, { steps: 14 });
			await page.mouse.up();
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
			await menuItem("Move to workspace").click();
			await toast(page, /Moved draft\.md to the workspace · ~\/uploads\/draft\.md/).waitFor(T);
			await until("the file is in the workspace", () => existsSync(join(home, "uploads", "draft.md")), Boolean);
			expect(readFileSync(join(home, "uploads", "draft.md"), "utf8")).toContain("A draft made in the project.");
			expect(existsSync(join(project, "out", "draft.md"))).toBe(false);
			await until("the row is gone from the project", () => row("out/draft.md", slug).count(), (n) => n === 0);

			// Copy a whole folder.
			await openMenu("out", slug);
			expect(await menuLabels()).toEqual(["Copy to workspace", "Move to workspace"]);
			await menuItem("Copy to workspace").click();
			await toast(page, /Copied out to the workspace · ~\/uploads\/out\//).waitFor(T);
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
			const block = blockWith(page, "result.md");
			await block.waitFor(T);
			const id = (await block.getAttribute("data-bid"))!;
			await until("the block is selected", () => selectionOf(page), (ids) => ids.length === 1 && ids[0] === id);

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
