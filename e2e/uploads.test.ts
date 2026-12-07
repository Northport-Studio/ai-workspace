import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openDoc, toast } from "./helpers.ts";

/**
 * Uploads: everything uploaded, pasted or dropped lands in the workspace's `uploads/` folder first. The Uploads page
 * went: its address (and a board's old `b/<board>/uploads`) opens that folder in Everything (`everything?dir=uploads`),
 * and Everything's Files (a tree, a folder per kind) has Uploads, the folder's files; files dropped on Home's Recent files go there too. A file there is placed in the doc it was dropped on, and is deleted
 * from its row's menu in Everything's tree.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
const tree = () => alex.locator("[data-view='everything'] [data-workbench-tree]").first();
/** A row of the uploads folder on the Files page, by the file's name. */
const uploadRow = (name: string) => tree().locator(`[data-file-row^='uploads/'][data-file-row$='${name}']`).first();

/** The old Uploads address: the uploads folder in Everything's tree, with its files shown. */
async function openUploads(): Promise<void> {
	await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/uploads`);
	await alex.waitForURL((url) => url.pathname.endsWith("/everything") && url.searchParams.get("dir") === "uploads", T);
	await tree().locator("[role='treeitem']").first().waitFor(T);
	expect(await alex.locator("[data-uploads-page]").count()).toBe(0);
	const folder = tree().locator("[data-file-row='uploads'] [role='treeitem']").first();
	if ((await tree().locator("[data-file-row^='uploads/']").count()) === 0 && (await folder.getAttribute("aria-expanded")) === "false") await folder.click();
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
		"files dropped on the doc or on Home's Recent files land in the uploads folder, which the old Uploads address opens and the Files page's Uploads lists; the doc shows them where they were dropped",
		journey("uploads-move", () => [alex], async () => {
			// Two files dropped on the doc: both are in uploads/, placed in the doc where they were dropped.
			await alex.locator(DOC_READY).waitFor(T);
			await alex.evaluate(() => {
				const dt = new DataTransfer();
				dt.items.add(new File(["# Interview\n"], "interview-notes.md", { type: "text/markdown" }));
				dt.items.add(new File(["tier,price\n"], "pricing-tiers.csv", { type: "text/csv" }));
				const target = document.querySelector("[data-doc-body] .paper-doc > :first-child")!;
				const rect = target.getBoundingClientRect();
				for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: rect.left + 10, clientY: rect.top + 4 }));
			});
			for (const name of ["interview-notes.md", "pricing-tiers.csv"]) await alex.locator(`${DOC_READY} [data-doc-embed]`, { hasText: name }).first().waitFor(T);
			await openUploads();
			await uploadRow("interview-notes.md").waitFor(T);
			await uploadRow("pricing-tiers.csv").waitFor(T);

			// Everything's Files lists every upload: its Uploads folder counts them and shows them.
			const listed = alex.locator("[data-view='everything'] [data-files-list] [data-everything-tree]");
			const uploadsGroup = listed.locator("[data-file-row='group:upload']");
			const listedUpload = (name: string) => listed.locator(`[data-file-row^='upload:uploads/'][data-file-row$='${name}']`).first();
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/everything?kind=files`);
			await until("Everything's Files counts the uploads", () => uploadsGroup.innerText().catch(() => ""), (text) => /Uploads\s+[2-9]/.test(text));
			// A file from the computer dropped on Home's Recent files goes into uploads/ too; All files lists it there.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`);
			const recent = alex.locator("[data-overview] [data-home-section='recent']");
			await recent.locator("[data-home-row]").first().waitFor(T);
			await alex.evaluate(() => {
				const dt = new DataTransfer();
				dt.items.add(new File(["kick-off\n"], "kickoff-notes.txt", { type: "text/plain" }));
				const target = document.querySelector("[data-overview] [data-home-section='recent']")!;
				for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
			});
			await toast(alex, /Uploaded .*kickoff-notes\.txt/).waitFor(T);
			await recent.getByRole("link", { name: "All files" }).click();
			await until("Everything's Files counts it", () => uploadsGroup.innerText().catch(() => ""), (text) => /Uploads\s+[3-9]/.test(text));
			for (const name of ["kickoff-notes.txt", "interview-notes.md", "pricing-tiers.csv"]) await listedUpload(name).waitFor(T);

			// The doc still shows them.
			await openDoc(alex, "Main");
			await alex.locator(`${DOC_READY} [data-doc-embed]`, { hasText: "pricing-tiers.csv" }).first().waitFor(T);
		}),
	);

	test(
		"Delete in an upload's row menu asks first and takes the file away",
		journey("uploads-delete", () => [alex], async () => {
			await openUploads();
			const row = uploadRow("interview-notes.md");
			await row.waitFor(T);
			await row.locator("[role='treeitem']").click({ button: "right" });
			await alex.locator("[data-menu-delete] [role='menuitem']").click();
			const dialog = alex.getByRole("dialog").filter({ hasText: /Delete .*interview-notes\.md\?/ });
			await dialog.waitFor(T);
			await dialog.getByRole("button", { name: "Delete", exact: true }).click();
			await toast(alex, /Deleted .*interview-notes\.md/).waitFor(T);
			await row.waitFor({ state: "detached", ...T });
			await uploadRow("pricing-tiers.csv").waitFor(T);
		}),
	);
});
