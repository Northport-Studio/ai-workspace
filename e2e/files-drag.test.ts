import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, libraryOf, recentRows, resourcesFolder, toast } from "./helpers.ts";

/**
 * A file of the workspace dragged out of the Files view, onto the places that take it without opening them: the
 * chat's message box, a doc's row, a canvas's row and a prototype's row in the sidebar. One person, one journey each.
 */
let e2e: E2E;
let wsUrl: string;
const T = { timeout: 15_000 };

/** Writes a text file of the workspace through the API. */
const put = (path: string, content: string) => e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });

/** The workspace's own document, as a browser has it: where the seeded prototype is kept. */
const workspaceDoc = () => openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `ws:${e2e.seeded.workspace!.id}` });

/**
 * A prototype on the workspace's own document with one round of one screen, and its folder as `yard-canvas prototype`
 * leaves it (`prototype.json`, the page and its picture). The stack seeds none. Returns the prototype block's id.
 */
async function seedPrototype(title: string): Promise<string> {
	const dir = "prototypes/drop-target";
	const screen = { id: "home", name: "Home", page: `${dir}/round-1/home.html`, image: `${dir}/round-1/shots/home.svg` };
	await put(screen.page, `<!doctype html><title>${title}</title><h1>${title}</h1>\n`);
	await put(screen.image, `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#eef"/></svg>\n`);
	await put(`${dir}/prototype.json`, JSON.stringify({ title, rounds: [{ round: 1, screens: [{ id: "home", name: "Home", page: "round-1/home.html", image: "round-1/shots/home.svg" }] }] }, null, 2));
	const doc = await workspaceDoc();
	try {
		const changes = { changed: [], untouched: [] };
		const id = doc.add({ type: "prototype", x: 1000, y: 60, title, dir, round: 1, screens: [screen], rounds: [{ round: 1, screens: [screen], changes }], changes, by: "Alex" });
		await until("the prototype is in the library", () => e2e.api<{ prototypes: { id: string; sheetId: string | null }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/library`), (lib) => lib.prototypes.some((p) => p.id === id && p.sheetId === null));
		return id;
	} finally {
		doc.close();
	}
}

/** The blocks titled `title` on the workspace's own document, and the connectors between them and `to`. */
async function placed(title: string, to: string): Promise<{ blocks: string[]; edges: number }> {
	const doc = await workspaceDoc();
	try {
		const blocks = doc.blocks().filter((b) => b.title === title).map((b) => b.id);
		const edges = doc.edges().filter((e) => (blocks.includes(e.from) && e.to === to) || (blocks.includes(e.to) && e.from === to)).length;
		return { blocks, edges };
	} finally {
		doc.close();
	}
}

/** The Markdown file the doc "Main" is kept in. */
const read = (path: string) => e2e.api<{ content: string }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`);
const docFile = async () => read((JSON.parse((await read(".yard/docs.json")).content) as { title: string; file: string }[]).find((d) => d.title === "Main")!.file);

beforeAll(async () => {
	e2e = await startE2E();
	wsUrl = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
}, 120_000);
afterAll(() => e2e?.stop());

describe("a file dragged out of the Files view", () => {
	/** A browser with docs, so the sidebar lists a doc to drop on; it starts on the Files view. */
	let alex: Page;
	let prototypeId: string;
	const near = () => [alex];
	const fileRow = (path: string) => alex.locator(`[data-workbench-tree] [data-file-row="${path}"] [role='treeitem']`);
	const filesView = async () => {
		await alex.goto(`${wsUrl}/files?editor`, { waitUntil: "domcontentloaded" });
		await alex.locator("[data-workbench-tree] [role='treeitem']").first().waitFor({ timeout: 20_000 });
	};
	beforeAll(async () => {
		// Before the page opens, so the library it reads lists the prototype.
		prototypeId = await seedPrototype("Drop target");
		alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	}, 60_000);

	test(
		"dropped on the chat's message box, it goes with the next message as an attachment",
		journey("files-drag-to-chat", near, async () => {
			// A chat beside files: a project's Files tab.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${e2e.seeded.container!.slug}?tab=files`, { waitUntil: "domcontentloaded" });
			const composer = alex.locator("[data-sidebar='right'] [data-composer]").first();
			await composer.waitFor(T);
			await fileRow("spec.md").dragTo(composer);
			await alex.locator("[data-sidebar='right'] [aria-label='Remove spec.md'], [data-sidebar='right'] [data-attachment='spec.md']").first().waitFor(T);
			await alex.screenshot({ path: "test-results/screenshots/files-drag-to-chat.png" });
		}),
	);

	test(
		"dropped on a doc's row in the sidebar (in Recents), the doc gets a reference to the file, not a link to the Files page",
		journey("files-drag-to-doc-row", near, async () => {
			await put("drag-to-doc.md", "# Drag me to a doc\n");
			await filesView();
			const main = (await libraryOf(e2e)).docs.find((d) => d.title === "Main")!;
			const doc = (await recentRows(e2e, alex, [{ kind: "doc", id: main.id, label: main.title }])).locator(`[data-nav-doc='recent:${main.id}']`);
			await fileRow("drag-to-doc.md").waitFor(T);
			await doc.waitFor(T);
			await fileRow("drag-to-doc.md").dragTo(doc);
			// The doc opens, with the reference at its end; its file has it too.
			const placed = await until("the doc's file has the reference", () => docFile().then((f) => f.content), (text) => text.includes("drag-to-doc.md"), 20_000);
			expect(placed).toContain("[[file:drag-to-doc.md]]");
			expect(placed).not.toMatch(/\[\[link:[^\]]*\/files\]\]/);
			await alex.locator("[data-doc-page] [data-reference='file'][data-target='drag-to-doc.md']").waitFor({ timeout: 20_000 });
			await alex.screenshot({ path: "test-results/screenshots/files-drag-to-doc-row.png" });
		}),
	);

	test(
		"dropped on a sheet's row in the Files list, it becomes a file block on that sheet without leaving the Files page",
		journey("files-drag-to-canvas-row", near, async () => {
			const sheet = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/sheets`, { method: "POST", json: { name: "Drop zone", kind: "canvas" } });
			// An upload, on the Files list beside the sheet's own row: dragged from its row onto the sheet's.
			await put("uploads/drag-to-canvas.md", "# Drag me to a canvas\n");
			const list = await resourcesFolder(alex, "recent");
			const canvas = list.locator(`[data-file-list-row='sheet:${sheet.id}']`);
			await canvas.waitFor({ timeout: 20_000 });
			await list.locator("[data-file-list-row='upload:uploads/drag-to-canvas.md']").dragTo(canvas);
			await toast(alex, "Added drag-to-canvas.md to Drop zone").waitFor(T);
			// The Files page is Everything now (`/files` lands there).
			expect(alex.url()).toContain("/everything");
			await alex.screenshot({ path: "test-results/screenshots/files-drag-to-canvas-row.png" });
			await canvas.locator("a").first().click();
			await alex.locator("[data-bid]", { hasText: "drag-to-canvas.md" }).first().waitFor({ timeout: 20_000 });
		}),
	);

	test(
		"dropped on a prototype's row in the sidebar (in Recents), it goes beside the prototype, connected to it, without leaving the Files view; dropped again, nothing is added",
		journey("files-drag-to-prototype-row", near, async () => {
			await put("drag-to-prototype.md", "# Drag me to a prototype\n");
			await filesView();
			const row = (await recentRows(e2e, alex, [{ kind: "prototype", id: prototypeId, label: "Drop target" }])).locator(`[data-nav-doc='recent:${prototypeId}']`);
			await fileRow("drag-to-prototype.md").waitFor(T);
			await row.waitFor({ timeout: 20_000 });
			await fileRow("drag-to-prototype.md").dragTo(row);
			await toast(alex, "Added drag-to-prototype.md to Drop target").waitFor(T);
			// The Files page is Everything now (`/files` lands there).
			expect(alex.url()).toContain("/everything");
			// On the prototype's canvas: one file block, and one connector from it to the prototype, so its agent reads it.
			const first = await until("the file block and its connector are on the prototype's canvas", () => placed("drag-to-prototype.md", prototypeId), (p) => p.blocks.length > 0 && p.edges > 0, 20_000);
			expect(first).toEqual({ blocks: [first.blocks[0]!], edges: 1 });
			await alex.screenshot({ path: "test-results/screenshots/files-drag-to-prototype-row.png" });
			// The same file again: it is already there, and nothing more is added.
			await fileRow("drag-to-prototype.md").dragTo(row);
			await toast(alex, "drag-to-prototype.md is already on Drop target").waitFor(T);
			// A second block or connector would have reached the document with the toast; give it time to arrive.
			await Bun.sleep(1000);
			expect(await placed("drag-to-prototype.md", prototypeId)).toEqual(first);
		}),
	);
});

test("dragging files logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
