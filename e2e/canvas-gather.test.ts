import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { addOnCanvas, type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, TOP } from "./helpers.ts";

/**
 * A canvas gathers: what is added to it (a note, an upload, a link) is the workspace's, kept in its library and linked
 * on the canvas, as a file dropped on a doc is. The upload is listed in Uploads with the canvas it came from; deleting
 * the canvas leaves the items; another canvas links them again with "From the workspace". One journey: each test
 * builds on the one before.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFUlEQVR4nGP8z8Dwn4EIwESMolGFAGzbAhHVVrBXAAAAAElFTkSuQmCC";
const ws = () => e2e.seeded.workspace!.id;
type Sheet = { id: string | null; name: string; kind: string };
const newCanvas = (name: string) => e2e.api<Sheet>("alex", `/v1/workspaces/${ws()}/sheets`, { method: "POST", json: { name, kind: "canvas" } }).then((sheet) => sheet.id!);
const tools = () => alex.getByRole("toolbar", { name: "Canvas tools" });
const links = () => alex.locator(`${TOP}[data-kind='mirror']`);

/** Opens a canvas at its address and waits for its document. */
async function openCanvasAt(id: string) {
	await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}?sheet=${id}`, { waitUntil: "domcontentloaded" });
	await alex.waitForSelector(`[data-view='canvas'][data-sheet='${id}'] [data-canvas][data-sync='synced']`, T);
}

let first = "";

beforeAll(async () => {
	e2e = await startE2E();
	first = await newCanvas("Moodboard");
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await openCanvasAt(first);
}, 180_000);
afterAll(() => e2e?.stop());

describe("a canvas gathers", () => {
	test(
		"a note written on it is the workspace's, linked here: no “From …” tag, written in the side pane",
		journey("gather-note", () => [alex], async () => {
			await addOnCanvas(tools(), "Note");
			const pane = alex.locator("[data-expand-pane] .ProseMirror");
			await pane.waitFor(T);
			await until("the pane takes the caret", () => pane.evaluate((el) => el.contains(document.activeElement)), Boolean);
			await alex.keyboard.type("Launch plan");
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("Three steps to ship.");
			await alex.keyboard.press("Escape");
			const link = links().first();
			await until("the note shows on the canvas", () => link.innerText(), (text) => text.includes("Three steps to ship."));
			expect(await link.locator("[data-block-badge]").count()).toBe(0);
			expect(await links().count()).toBe(1);
		}),
		120_000,
	);

	test(
		"an upload lands in the workspace's Uploads, saying which canvas it came from",
		journey("gather-upload", () => [alex], async () => {
			await alex.locator("[data-canvas-upload]").setInputFiles({ name: "hero-shot.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") });
			await until("it is linked here", () => links().count(), (n) => n === 2);
			await until("its picture arrives", () => links().locator("img").count(), (n) => n >= 1, 30_000);
			await keepShot(alex, "canvas-gather");

			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/uploads`, { waitUntil: "domcontentloaded" });
			const row = alex.locator("[data-upload-row]", { hasText: "hero-shot.png" }).first();
			await row.waitFor(T);
			expect(await row.innerText()).toContain("Added on the canvas Moodboard");
		}),
		120_000,
	);

	test(
		"deleting the canvas leaves its items; another canvas links them with “From the workspace”",
		journey("gather-existing", () => [alex], async () => {
			await e2e.api("alex", `/v1/sheets/${first}`, { method: "DELETE" });
			const second = await newCanvas("Launch");
			await openCanvasAt(second);
			await tools().locator("[data-tool='add']").click();
			await alex.locator("[data-add-menu] [data-add='existing']").click();
			const dialog = alex.locator("[data-gather-dialog]");
			await dialog.waitFor(T);
			await until("both items are offered", () => dialog.locator("[data-reference-option]").evaluateAll((els) => els.map((el) => el.getAttribute("data-reference-option"))), (names) => names.includes("Launch plan") && names.includes("hero-shot.png"), 20_000);
			await keepShot(alex, "canvas-gather-picker");
			await dialog.locator("[data-reference-option='Launch plan']").click();
			await until("the note is linked here", () => links().first().innerText().catch(() => ""), (text) => text.includes("Three steps to ship."));

			// Removing it from this canvas keeps it in the workspace.
			await alex.keyboard.press("Delete");
			const confirm = alex.getByRole("dialog");
			await until("it asks to remove, not delete", () => confirm.innerText(), (text) => text.includes("from this canvas?") && text.includes("stays in the workspace"));
			await confirm.getByRole("button", { name: "Remove" }).click();
			await until("gone from here", () => links().count(), (n) => n === 0);
			await tools().locator("[data-tool='add']").click();
			await alex.locator("[data-add-menu] [data-add='existing']").click();
			await until("still offered", () => alex.locator("[data-gather-dialog] [data-reference-option='Launch plan']").count(), (n) => n === 1);
		}),
		120_000,
	);
});
