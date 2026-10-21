import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, navSection, toast } from "./helpers.ts";

/**
 * A file of the workspace dragged out of the Files view, onto the places that take it without opening them: the
 * chat's message box, a doc's row and a canvas's row in the sidebar. One person, one journey each.
 */
let e2e: E2E;
let wsUrl: string;
const T = { timeout: 15_000 };

/** Writes a text file of the workspace through the API. */
const put = (path: string, content: string) => e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });

/** The Markdown file the doc "Main" is kept in. */
const docFile = () => e2e.api<{ content: string }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/fs/file?scope=workspace&path=${encodeURIComponent("docs/main.md")}`);

beforeAll(async () => {
	e2e = await startE2E();
	wsUrl = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
}, 120_000);
afterAll(() => e2e?.stop());

describe("a file dragged out of the Files view", () => {
	/** A browser with docs, so the sidebar lists a doc to drop on; it starts on the Files view. */
	let alex: Page;
	const near = () => [alex];
	const fileRow = (path: string) => alex.locator(`[data-workbench-tree] [data-file-row="${path}"] [role='treeitem']`);
	const filesView = async () => {
		await alex.goto(`${wsUrl}/files?editor`, { waitUntil: "domcontentloaded" });
		await alex.locator("[data-workbench-tree] [role='treeitem']").first().waitFor({ timeout: 20_000 });
	};
	beforeAll(async () => {
		alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	}, 60_000);

	test(
		"dropped on the chat's message box, it goes with the next message as an attachment",
		journey("files-drag-to-chat", near, async () => {
			await put("drag-to-chat.md", "# Drag me to the chat\n");
			await filesView();
			const composer = alex.locator("[data-sidebar='right'] [data-composer]").first();
			await composer.waitFor(T);
			await fileRow("drag-to-chat.md").dragTo(composer);
			await alex.locator("[data-sidebar='right'] [data-attachment='drag-to-chat.md']").waitFor(T);
			await alex.screenshot({ path: "test-results/screenshots/files-drag-to-chat.png" });
		}),
	);

	test(
		"dropped on a doc's row in the sidebar, the doc gets a reference to the file, not a link to the Files page",
		journey("files-drag-to-doc-row", near, async () => {
			await put("drag-to-doc.md", "# Drag me to a doc\n");
			await filesView();
			const doc = (await navSection(alex, "docs")).locator("[data-nav-doc][data-nav-kind='doc']", { hasText: "Main" }).first();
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
		"dropped on a canvas's row in the sidebar, it becomes a file block on that canvas without leaving the Files view",
		journey("files-drag-to-canvas-row", near, async () => {
			const sheet = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/sheets`, { method: "POST", json: { name: "Drop zone", kind: "canvas" } });
			await put("drag-to-canvas.md", "# Drag me to a canvas\n");
			await filesView();
			const canvas = (await navSection(alex, "canvases")).locator(`[data-nav-doc='${sheet.id}'][data-nav-kind='canvas']`).first();
			await canvas.waitFor({ timeout: 20_000 });
			await fileRow("drag-to-canvas.md").dragTo(canvas);
			await toast(alex, "Added drag-to-canvas.md to Drop zone").waitFor(T);
			expect(alex.url()).toContain("/files");
			await alex.screenshot({ path: "test-results/screenshots/files-drag-to-canvas-row.png" });
			await canvas.click();
			await alex.locator("[data-bid]", { hasText: "drag-to-canvas.md" }).first().waitFor({ timeout: 20_000 });
		}),
	);
});

test("dragging files logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
