import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, sidebarView } from "./helpers.ts";

/**
 * A canvas placed in a doc (`[[canvas:<sheet id>]](label)`): one row with its name, block count and last change; Expand
 * shows a read-only miniature in place (kept on the node through a reload), Full screen puts it over the page until
 * Esc, Open goes to the canvas's tab. One that is gone reads as not available. The doc's "/" menu adds an existing
 * canvas or a new one.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
const ws = () => e2e.seeded.workspace!.id;
const file = (path: string) => e2e.api<{ content: string }>("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`);
const put = (path: string, content: string) => e2e.api("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });
/** The file the doc "Main" is kept in (`docs/<id prefix>-main.md`), from the workspace's index of docs. */
const mainFile = async () => (JSON.parse((await file(".yard/docs.json")).content) as { title: string; file: string }[]).find((d) => d.title === "Main")!.file;
type Sheet = { id: string | null; name: string; kind: string };
const sheets = () => e2e.api<{ sheets: Sheet[] }>("alex", `/v1/workspaces/${ws()}/sheets`).then((r) => r.sheets);
const embed = (id: string) => alex.locator(`${DOC_READY} [data-reference='canvas'][data-target='${id}']`);

let canvasId = "";

beforeAll(async () => {
	e2e = await startE2E();
	const made = await e2e.api<Sheet>("alex", `/v1/workspaces/${ws()}/sheets`, { method: "POST", json: { name: "Checkout evidence", kind: "canvas" } });
	canvasId = made.id!;
	// Two notes on it, as an agent writes them.
	await put(`sheets/${canvasId}/canvas/where-it-slows.md`, "# Where it slows\n\nThe cart total is computed twice.\n");
	await put(`sheets/${canvasId}/canvas/what-to-try.md`, "# What to try\n\nCache the total per cart.\n");
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	// The workspace may open on Home: the doc is in the sidebar.
	await sidebarView(alex, "resources");
	await alex.locator("[data-nav-doc][data-nav-kind='doc']", { hasText: "Main" }).first().click(T);
	await alex.waitForSelector(DOC_READY, T);
}, 180_000);
afterAll(() => e2e?.stop());

describe("a canvas in a doc", () => {
	test(
		"renders as a row with its name, block count and last change; Expand shows the read-only miniature and survives a reload; Full screen closes with Esc; Open goes to its tab",
		journey("canvas-embed", () => [alex], async () => {
			const main = await mainFile();
			const { content } = await file(main);
			await put(main, `${content.trimEnd()}\n\n[[canvas:${canvasId}]](Evidence)\n\n[[canvas:sht_gone_for_good]](Old evidence)\n`);
			const row = embed(canvasId);
			await row.locator("[data-doc-embed='canvas'][data-embed-size='compact']").waitFor({ timeout: 30_000 });
			// Its sheet's name, not the label it was written with, and never the raw id.
			await until("the row says what it holds", () => row.innerText(), (text) => text.includes("Checkout evidence") && /2 blocks/.test(text), 30_000);
			expect(await row.innerText()).not.toContain(canvasId);
			// A canvas that is gone is not available, and opens nothing.
			const gone = alex.locator(`${DOC_READY} [data-reference='canvas'][data-target='sht_gone_for_good']`);
			await gone.locator("[data-doc-embed='missing']").waitFor(T);
			expect(await gone.innerText()).toContain("Not available");
			await keepShot(alex, "canvas-embed-row");

			// Expand: the miniature, read-only, with its two notes.
			await row.locator("[data-embed-expand]").click();
			const preview = row.locator(`[data-canvas-preview='${canvasId}']`);
			await preview.waitFor(T);
			await until("the miniature shows its blocks", () => preview.locator("[data-bid]").count(), (n) => n >= 2, 30_000);
			expect(await preview.locator("[contenteditable='true']").count()).toBe(0);
			await row.scrollIntoViewIfNeeded();
			await keepShot(alex, "canvas-embed-expanded");

			// The doc keeps it expanded.
			await alex.reload();
			await alex.waitForSelector(DOC_READY, T);
			await embed(canvasId).locator(`[data-canvas-preview='${canvasId}']`).waitFor({ timeout: 30_000 });

			// Full screen over the page, closed with Esc.
			await embed(canvasId).locator("[data-embed-fullscreen]").click();
			const full = alex.locator(`[data-canvas-fullscreen='${canvasId}']`);
			await full.waitFor(T);
			await until("the full-screen view shows its blocks", () => full.locator("[data-bid]").count(), (n) => n >= 2, 30_000);
			await keepShot(alex, "canvas-embed-fullscreen");
			await alex.keyboard.press("Escape");
			await full.waitFor({ state: "detached", ...T });

			// Collapse: back to the row.
			await embed(canvasId).locator("[data-embed-collapse]").click();
			await embed(canvasId).locator("[data-embed-size='compact']").waitFor(T);

			// Open: the canvas's tab.
			await embed(canvasId).locator("[data-embed-title]").click();
			await until("the canvas's tab opens", () => alex.evaluate(() => location.pathname), (path) => path.includes(`/canvases/${canvasId}`));
			await alex.goBack();
			await alex.waitForSelector(DOC_READY, T);
		}),
	);

	test(
		"the doc's “/” menu adds an existing canvas, or makes a new one on the board and places it",
		journey("canvas-embed-slash", () => [alex], async () => {
			const body = alex.locator(DOC_READY);
			const slash = async (pick: string) => {
				await body.click();
				await alex.keyboard.press("ControlOrMeta+End");
				await alex.keyboard.press("Enter");
				await alex.keyboard.type("/canvas");
				await alex.locator("[data-slash-option='blocks:canvas']").click();
				await alex.getByRole("option", { name: new RegExp(pick) }).first().click();
			};
			await slash("Checkout evidence");
			await until("a second embed of the canvas", () => embed(canvasId).count(), (n) => n === 2);

			const before = (await sheets()).filter((s) => s.kind === "canvas").length;
			await slash("New canvas");
			const made = await until("a new canvas on the board", sheets, (list) => list.filter((s) => s.kind === "canvas").length === before + 1);
			const fresh = made.find((s) => s.kind === "canvas" && s.id !== canvasId)!;
			await embed(fresh.id!).locator("[data-doc-embed='canvas']").waitFor(T);
			await until("it is in the doc's file", async () => file(await mainFile()).then((f) => f.content), (text) => text.includes(`[[canvas:${fresh.id}]]`), 20_000);
		}),
	);

	test(
		"a canvas referenced from its sidebar row lands in the doc as a canvas embed, not a link to the workspace",
		journey("canvas-embed-sidebar", () => [alex], async () => {
			const main = alex.locator("[data-sidebar='left'] [data-nav-doc][data-nav-kind='doc']", { hasText: "Main" }).first();
			const mainId = (await main.getAttribute("data-nav-doc"))!;
			const before = (await file(await mainFile())).content.split(`[[canvas:${canvasId}]]`).length - 1;
			const row = alex.locator(`[data-sidebar='left'] [data-nav-doc='${canvasId}'][data-nav-kind='canvas']`).first();
			await row.hover();
			await row.locator("[data-doc-menu]").click();
			const menu = alex.locator("[data-nav-item-menu='canvas']");
			await menu.waitFor(T);
			await menu.locator("[data-nav-item-refer]", { hasText: "Reference in" }).click();
			await alex.locator(`[data-nav-item-target='${mainId}']`).click();
			const count = (text: string) => text.split(`[[canvas:${canvasId}]]`).length - 1;
			const placed = await until("it is in the doc's file", async () => file(await mainFile()).then((f) => f.content), (text) => count(text) === before + 1, 20_000);
			expect(placed).not.toContain("[[link:");
		}),
	);
});
