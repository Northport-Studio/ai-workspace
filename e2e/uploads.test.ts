import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openDoc } from "./helpers.ts";

/**
 * Uploads (a board's page, `b/<board>/uploads`): everything uploaded, pasted or dropped on the board lands there first,
 * newest on top, by day, with where it came from and where it is used. (A work composer's attachments are the
 * message's, not the board's.) "Move to…" suggests the kind's folder, makes a new folder, and keeps the block's id, so a doc
 * that placed it still shows it; "Not moved yet" hides what was moved.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";

/** The board's Uploads page, by its address: the board on screen is the first one in the sidebar. */
async function openUploads(): Promise<void> {
	const board = await alex.locator("[data-sidebar='left'] div[data-nav-board]").first().getAttribute("data-nav-board");
	await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/b/${board}/uploads`);
	await alex.locator("[data-uploads-page]").waitFor(T);
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	await openDoc(alex);
}, 180_000);
afterAll(() => e2e?.stop());

describe("uploads", () => {
	test(
		"files dropped on the doc land in Uploads, newest first under Today, saying where they came from and where they are used; Move to… files them and the doc still shows them",
		journey("uploads-move", () => [alex], async () => {
			// Two files dropped on the doc: both are in Uploads, placed in the doc where they were dropped.
			await alex.locator(DOC_READY).waitFor(T);
			await alex.evaluate(() => {
				const dt = new DataTransfer();
				dt.items.add(new File(["# Interview\n"], "interview-notes.md", { type: "text/markdown" }));
				dt.items.add(new File(["tier,price\n"], "pricing-tiers.csv", { type: "text/csv" }));
				const target = document.querySelector("[data-doc-body] .paper-doc > :first-child")!;
				const rect = target.getBoundingClientRect();
				for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: rect.left + 10, clientY: rect.top + 4 }));
			});
			await openUploads();
			await until("both are listed", () => alex.locator("[data-upload-row]").count(), (n) => n >= 2);
			expect(await alex.locator("[data-upload-day]").first().innerText()).toBe("Today");
			const names = await alex.locator("[data-upload-row]").evaluateAll((els) => els.map((el) => el.querySelector("span.truncate")?.textContent?.trim()));
			expect(names).toContain("pricing-tiers.csv");
			const row = alex.locator("[data-upload-row]", { hasText: "pricing-tiers.csv" });
			expect(await row.locator("[data-came-from]").innerText()).toBe("Dropped on Main");
			await until("it is used in Main", () => row.locator("[data-used-in]").innerText(), (t) => t.includes("Main"));
			const id = await row.getAttribute("data-upload-row");

			// Move to…: the kind's folder is suggested; a new folder is made by moving into it.
			await row.locator("[data-move-row]").click();
			await alex.locator("[data-move-to]").waitFor(T);
			expect(await alex.locator("[data-move-to]").innerText()).toContain("Moving keeps every doc and chat that uses them working");
			expect(await alex.locator("[data-move-option='group:files']").count()).toBeGreaterThan(0);
			await alex.locator("[data-new-folder]").click();
			await alex.locator("[data-move-to] input[aria-label='New folder']").fill("research/pricing");
			await alex.keyboard.press("Enter");
			await until("the row says where it went", () => row.locator("[data-moved-to]").innerText().catch(() => ""), (t) => t === "In Research › pricing");
			// Not moved yet hides it.
			await alex.locator("[data-uploads-not-moved]").click();
			await until("moved rows are hidden", () => alex.locator(`[data-upload-row='${id}']`).count(), (n) => n === 0);
			await alex.locator("[data-uploads-not-moved]").click();

			// The block kept its id: it can still be placed and opened from a doc.
			await alex.locator("[data-sidebar='left'] [data-nav-doc]").filter({ hasText: "Main" }).first().locator("a").click();
			await alex.waitForSelector(DOC_READY, T);
			await alex.evaluate((blockId) => {
				const dt = new DataTransfer();
				dt.setData("application/x-yard-block", blockId!);
				const target = document.querySelector("[data-doc-body] .paper-doc > :first-child")!;
				const rect = target.getBoundingClientRect();
				for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: rect.left + 10, clientY: rect.top + 4 }));
			}, id);
			await alex.locator(`${DOC_READY} [data-embed='${id}']`).waitFor(T);
		}),
	);

	test(
		"Delete asks first, takes the row off the board, and the toast's Undo brings it back",
		journey("uploads-delete", () => [alex], async () => {
			await openUploads();
			const row = alex.locator("[data-upload-row]", { hasText: "interview-notes.md" });
			const id = await row.getAttribute("data-upload-row");
			await row.locator("[data-delete-row]").click();
			const dialog = alex.getByRole("dialog", { name: 'Delete "interview-notes.md"?' });
			await dialog.waitFor(T);
			await dialog.getByRole("button", { name: "Delete" }).click();
			await until("the row is gone", () => alex.locator(`[data-upload-row='${id}']`).count(), (n) => n === 0);
			await alex.getByRole("button", { name: "Undo" }).click();
			await alex.locator(`[data-upload-row='${id}']`).waitFor(T);
		}),
	);
});
