import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, navSection, toast } from "./helpers.ts";

/**
 * Several rows of a sidebar section selected at once, outside Work: two canvases picked with Ctrl-click and Shift-click,
 * the selection bar under their section, and Delete on both after its confirm; two docs archived together from Home,
 * where their doc page is opened for it.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 15_000 };

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
}, 120_000);
afterAll(() => e2e?.stop());

const sheetsUrl = () => `/v1/workspaces/${e2e.seeded.workspace!.id}/sheets`;

describe("selecting several rows of the sidebar", () => {
	test(
		"two canvases selected with Ctrl- and Shift-click are deleted together from the bar",
		journey("sidebar-select-canvases", () => [alex], async () => {
			const one = await e2e.api<{ id: string }>("alex", sheetsUrl(), { method: "POST", json: { name: "Scratch one", kind: "canvas" } });
			const two = await e2e.api<{ id: string }>("alex", sheetsUrl(), { method: "POST", json: { name: "Scratch two", kind: "canvas" } });
			const section = await navSection(alex, "canvases");
			const row = (id: string) => section.locator(`[data-nav-doc='${id}'][data-nav-kind='canvas']`).first();
			await row(two.id).waitFor(T);
			const url = alex.url();
			await row(one.id).locator("a").click({ modifiers: ["ControlOrMeta"] });
			await row(two.id).locator("a").click({ modifiers: ["Shift"] });
			// Selecting goes nowhere: the page stays, the rows are marked and the bar counts them.
			expect(alex.url()).toBe(url);
			const bar = section.locator("[data-selection-bar]");
			await bar.waitFor(T);
			expect(Number(await bar.getAttribute("data-selection-bar"))).toBeGreaterThanOrEqual(2);
			expect(await row(one.id).getAttribute("data-selected")).toBe("");
			expect(await row(two.id).getAttribute("data-selected")).toBe("");
			await alex.screenshot({ path: "test-results/screenshots/sidebar-select-canvases.png" });
			await bar.locator("[data-bulk-action='delete']").click();
			const dialog = alex.getByRole("dialog");
			await dialog.locator("[data-bulk-confirm-list]").waitFor(T);
			await dialog.getByRole("button", { name: /^Delete \d+ canvases$/ }).click();
			await toast(alex, /Deleted \d+ canvases/).waitFor(T);
			await until("both canvases are gone", () => e2e.api<{ sheets: { id: string }[] }>("alex", sheetsUrl()), ({ sheets }) => !sheets.some((sheet) => sheet.id === one.id || sheet.id === two.id));
			await row(one.id).waitFor({ state: "detached", ...T });
			expect(await section.locator("[data-selection-bar]").count()).toBe(0);
		}),
	);

	test(
		"two docs selected from Home are archived together",
		journey("sidebar-select-docs", () => [alex], async () => {
			const doc = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `ws:${e2e.seeded.workspace!.id}` });
			let ids: string[];
			try {
				ids = [doc.addDoc("Bulk notes one"), doc.addDoc("Bulk notes two")];
			} finally {
				doc.close();
			}
			// The sidebar reads docs from the server's list: once it has them, the page is opened again.
			await until("the docs are in the library", () => e2e.api<{ docs: { id: string }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/library`), (lib) => ids.every((id) => lib.docs.some((d) => d.id === id)));
			await alex.reload();
			const section = await navSection(alex, "docs");
			const row = (id: string) => section.locator(`[data-nav-doc='${id}']`).first();
			await row(ids[1]!).waitFor({ timeout: 20_000 });
			for (const id of ids) await row(id).locator("a").click({ modifiers: ["ControlOrMeta"] });
			const bar = section.locator("[data-selection-bar='2']");
			await bar.waitFor(T);
			await alex.screenshot({ path: "test-results/screenshots/sidebar-select-docs.png" });
			await bar.locator("[data-bulk-action='archive']").click();
			await toast(alex, "Archived 2 docs").waitFor({ timeout: 20_000 });
			await until("both docs are archived", () => e2e.api<{ docs: { id: string; archived?: boolean }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/library`), (lib) => ids.every((id) => lib.docs.find((d) => d.id === id)?.archived));
			// They leave the list for its "Archived" fold.
			for (const id of ids) await section.locator(`[data-nav-doc='${id}']:not([data-archived])`).waitFor({ state: "detached", ...T });
		}),
	);

	test("the sidebar selection journey logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
