import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, navSection } from "./helpers.ts";

/**
 * A sheet is a quick group of resources, and a resource itself: listed in Resources, opened in a tab, items where they
 * are put, with pan and zoom; pasted text and links become items; only Add is left of its tools. Dragged, it brings what
 * is on it. A group from an older sheet goes, its members staying where they are.
 */
let e2e: E2E;
let alex: Page;
let sheet = "";
const T = { timeout: 20_000 };
const ws = () => e2e.seeded.workspace!.id;
const base = () => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
const SYNCED = "[data-view='canvas'] [data-canvas][data-sync='synced']";

async function paste(text: string): Promise<void> {
	await alex.evaluate((value) => {
		const data = new DataTransfer();
		data.setData("text/plain", value);
		window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
	}, text);
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	const made = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws()}/sheets`, { json: { name: "Dev" } });
	sheet = made.id;
}, 240_000);
afterAll(() => e2e?.stop());

describe("sheets", () => {
	test(
		"listed in Resources, opens in a tab; only Add is left of the tools; pasted text and links are items where they were put",
		journey("sheets-resource", () => [alex], async () => {
			await alex.goto(base(), { waitUntil: "domcontentloaded" });
			const resources = await navSection(alex, "canvases");
			const row = resources.locator(`[data-nav-doc='${sheet}'][data-nav-kind='canvas']`);
			await row.waitFor(T);
			await row.locator("a").first().click();
			await alex.locator(SYNCED).waitFor(T);
			await alex.locator("[data-tab-strip] [data-tab-active]", { hasText: "Dev" }).waitFor(T);

			const tools = await alex.locator("[aria-label='Canvas tools'] [data-tool]").evaluateAll((els) => els.map((el) => el.getAttribute("data-tool")));
			expect(tools).toEqual(["add"]);
			await alex.locator("[aria-label='Canvas tools'] [data-tool='add']").click();
			const menu = alex.locator("[data-add-menu]");
			await menu.waitFor(T);
			expect(await menu.locator("[data-add='group'], [data-add='tree']").count()).toBe(0);
			await alex.keyboard.press("Escape");

			// Left of the chat box, which floats over the right of the canvas.
			await alex.locator(SYNCED).click({ position: { x: 400, y: 300 } });
			await paste("A note about uploads");
			await paste("https://northport.dev/limits");
			const blocks = alex.locator(`${SYNCED} [data-bid]`);
			await until("both are items", () => blocks.count(), (n) => n === 2);
			await keepShot(alex, "sheet");
			await until("kept on the sheet", () => e2e.api<{ blocks: number }>("alex", `/v1/workspaces/${ws()}/sheets`).then(() => blocks.count()), (n) => n === 2);

			// Where they are put, after a reload too.
			const first = blocks.first();
			const before = (await first.boundingBox())!;
			await alex.mouse.move(before.x + 40, before.y + 10);
			await alex.mouse.down();
			await alex.mouse.move(before.x + 140, before.y + 90, { steps: 6 });
			await alex.mouse.up();
			const id = await first.getAttribute("data-bid");
			const moved = (await alex.locator(`[data-bid='${id}']`).boundingBox())!;
			expect(Math.round(moved.x - before.x)).toBeGreaterThan(40);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.locator(SYNCED).waitFor(T);
			await alex.locator(`[data-bid='${id}']`).waitFor(T);
		}),
	);

	test(
		"dragged onto your context it is added there, once",
		journey("sheets-drag", () => [alex], async () => {
			await alex.goto(`${base()}/history`, { waitUntil: "domcontentloaded" });
			const resources = await navSection(alex, "canvases");
			const row = resources.locator(`[data-nav-doc='${sheet}'][data-nav-kind='canvas'] a`).first();
			await row.waitFor(T);
			const box = alex.locator("[data-sidebar='left'] [data-context-box]");
			const drop = async () => {
				const dataTransfer = await alex.evaluateHandle(() => new DataTransfer());
				await row.dispatchEvent("dragstart", { dataTransfer });
				const zone = alex.locator("[data-sidebar='left'] [data-drop-target='context']");
				await zone.waitFor(T);
				await zone.dispatchEvent("dragenter", { dataTransfer });
				await zone.dispatchEvent("dragover", { dataTransfer });
				await zone.dispatchEvent("drop", { dataTransfer });
				await alex.evaluate(() => window.dispatchEvent(new DragEvent("dragend")));
			};
			await drop();
			await box.locator(`[data-context-chip='canvas:${sheet}']`).waitFor(T);
			const keys = await box.locator("[data-context-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-context-chip")));
			expect(new Set(keys).size).toBe(keys.length);
			expect(keys.filter((key) => key === `canvas:${sheet}`).length).toBe(1);
			await box.locator("[data-context-head]").click();
			await alex.locator("[data-context-action='clear']").click();
			await box.waitFor({ state: "detached", ...T });
		}),
	);

	test(
		"a group from an older sheet goes when it is opened, and its members stay where they are",
		journey("sheets-old-groups", () => [alex], async () => {
			const doc = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `sheet:${ws()}:${sheet}` });
			let member = "";
			try {
				const group = doc.add({ type: "context", x: 900, y: 500, title: "Group" });
				member = doc.add({ type: "note", x: 920, y: 540, parent: group }, "In a group");
			} finally {
				doc.close();
			}
			await alex.goto(`${base()}/canvases/${sheet}`, { waitUntil: "domcontentloaded" });
			await alex.locator(SYNCED).waitFor(T);
			await alex.locator(`[data-bid='${member}']`).waitFor({ state: "attached", ...T });
			await until("the group is gone", () => alex.locator(`${SYNCED} [data-block-type='context']`).count(), (n) => n === 0);
		}),
	);
});
