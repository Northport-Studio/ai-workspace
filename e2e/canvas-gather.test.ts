import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { addOnCanvas, type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, TOP } from "./helpers.ts";

/**
 * A canvas gathers: what is added to it (a note, an upload, a link) is the workspace's, kept in its library and linked
 * on the canvas, as a file dropped on a doc is. The upload is a file of the uploads folder (Files); deleting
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
		"a canvas is a page of its own: Canvases › its name and how many items it holds, no tabs beside the docs",
		journey("gather-head", () => [alex], async () => {
			const head = alex.locator(`[data-canvas-head='${first}']`);
			await head.waitFor(T);
			expect((await head.locator("[data-canvas-name]").innerText()).trim()).toBe("Moodboard");
			expect(await head.locator("[data-canvas-head-up]").getAttribute("href")).toEndWith("/canvases");
			// Share: a sheet is open to the whole workspace, so it is the workspace's Share dialog.
			await head.locator("[data-canvas-share] button").click();
			await alex.getByRole("dialog").waitFor(T);
			await alex.keyboard.press("Escape");
			await alex.getByRole("dialog").waitFor({ state: "detached", timeout: 5000 });
			expect(await alex.locator("[data-board-dock], [data-sheet-tabs]").count()).toBe(0);
			await until("it holds nothing yet", () => head.locator("[data-canvas-count]").innerText(), (text) => text.trim() === "0 items");
		}),
		60_000,
	);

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
		"an upload lands in the workspace's uploads folder, which the old Uploads address opens in Everything",
		journey("gather-upload", () => [alex], async () => {
			await alex.locator("[data-canvas-upload]").setInputFiles({ name: "hero-shot.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") });
			await until("it is linked here", () => links().count(), (n) => n === 2);
			await until("its picture arrives", () => links().locator("img").count(), (n) => n >= 1, 30_000);
			await until("the head counts both", () => alex.locator("[data-canvas-count]").innerText(), (text) => text.trim() === "2 items");
			await keepShot(alex, "canvas-gather");

			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/uploads`, { waitUntil: "domcontentloaded" });
			await alex.waitForURL((url) => url.pathname.endsWith("/everything") && url.searchParams.get("dir") === "uploads", T);
			await alex.locator("[data-view='everything'] [data-workbench-tree] [data-file-row^='uploads/'][data-file-row$='hero-shot.png']").first().waitFor(T);
		}),
		120_000,
	);

	test(
		"deleting the canvas leaves its items; another canvas links them with “From the workspace”",
		journey("gather-existing", () => [alex], async () => {
			// Deleted from its head's menu: the Canvases page is where it lands.
			await openCanvasAt(first);
			await alex.locator("[data-canvas-menu-button]").click();
			await alex.locator("[data-canvas-command='delete']").click();
			const sure = alex.getByRole("dialog");
			await until("it says the items stay", () => sure.innerText(), (text) => text.includes("stays there"));
			await sure.getByRole("button", { name: "Delete canvas" }).click();
			await alex.waitForURL(/\/canvases$/, T);
			await until("the canvas is gone", () => e2e.api<{ sheets: Sheet[] }>("alex", `/v1/workspaces/${ws()}/sheets`).then((r) => r.sheets.some((sheet) => sheet.id === first)), (there) => !there);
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

	test(
		"on a phone the canvas's name and menu are a row over the tools",
		journey("gather-phone", () => [alex], async () => {
			const id = await newCanvas("Field notes");
			const phone = await e2e.open("alex", `/:org/w/:workspace?sheet=${id}`, { width: 390, height: 844 }, { touch: true, docs: true });
			try {
				const row = phone.locator(`[data-canvas-head-row] [data-canvas-head='${id}']`);
				await row.waitFor(T);
				expect((await row.locator("[data-canvas-name]").innerText()).trim()).toBe("Field notes");
				expect(await phone.locator("[data-board-tabs-row], [data-sheet-tabs]").count()).toBe(0);
				await keepShot(phone, "canvas-gather-phone");
			} finally {
				await phone.context().close();
			}
		}),
		60_000,
	);
});
