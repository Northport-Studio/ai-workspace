import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, navSection, toast } from "./helpers.ts";

/**
 * Several rows of a sidebar section selected at once, outside Work: two canvases picked with Ctrl-click and Shift-click,
 * the selection bar under their section, and Delete on both after its confirm; two docs archived together from Home,
 * where their doc page is opened for it; on a phone, two canvases picked in the drawer with a long press, a tap and "Select"
 * in a row's ⋯ menu; two projects picked, and a right-click on one of them offering the selection bar's actions.
 */
let e2e: E2E;
let alex: Page;
let phone: Page | undefined;
const T = { timeout: 15_000 };

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
}, 120_000);
afterAll(() => e2e?.stop());

const sheetsUrl = () => `/v1/workspaces/${e2e.seeded.workspace!.id}/sheets`;

interface Ctr {
	id: string;
	slug: string;
	status: string;
	mergeQueue: { state: string } | null;
}

/** A Done project whose scripted agent wrote one file in atlas and committed it; nothing pushed yet. */
async function doneProject(title: string, file: string): Promise<Ctr> {
	const made = await e2e.api<Ctr>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/containers`, {
		json: { title, flow: "direct", instructions: `${title}\n@@write atlas/${file}\n- ${title}\n@@end\n@@run cd atlas && git add -A && git commit -q -m '${title}'`, blockIds: [], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] },
	});
	return until(`${title} to be done`, () => e2e.api<Ctr>("alex", `/v1/containers/${made.id}`), (c) => c.status === "done", 60_000);
}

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
			const bar = section.page().locator("[data-selection-rows] [data-selection-bar]");
			await bar.waitFor(T);
			expect(Number(await bar.getAttribute("data-selection-bar"))).toBeGreaterThanOrEqual(2);
			expect(await row(one.id).getAttribute("data-selected")).toBe("");
			expect(await row(two.id).getAttribute("data-selected")).toBe("");
			await alex.screenshot({ path: "test-results/screenshots/sidebar-select-canvases.png" });
			// A right-click on one of them offers the bar's actions too.
			await row(one.id).locator("a").click({ button: "right" });
			const menu = alex.locator("[data-selection-menu]");
			await menu.locator("[data-bulk-action='delete']").waitFor(T);
			expect(await menu.getAttribute("aria-label")).toMatch(/^Actions for \d+ canvases selected$/);
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", ...T });
			await bar.locator("[data-bulk-action='delete']").click();
			const dialog = alex.getByRole("dialog");
			await dialog.locator("[data-bulk-confirm-list]").waitFor(T);
			await dialog.getByRole("button", { name: /^Delete \d+ canvases$/ }).click();
			await toast(alex, /Deleted \d+ canvases/).waitFor(T);
			await until("both canvases are gone", () => e2e.api<{ sheets: { id: string }[] }>("alex", sheetsUrl()), ({ sheets }) => !sheets.some((sheet) => sheet.id === one.id || sheet.id === two.id));
			await row(one.id).waitFor({ state: "detached", ...T });
			expect(await section.page().locator("[data-selection-rows] [data-selection-bar]").count()).toBe(0);
		}),
	);

	test(
		"dragging one of two selected canvases carries both onto your context",
		journey("sidebar-select-drag", () => [alex], async () => {
			const one = await e2e.api<{ id: string }>("alex", sheetsUrl(), { method: "POST", json: { name: "Drag one", kind: "canvas" } });
			const two = await e2e.api<{ id: string }>("alex", sheetsUrl(), { method: "POST", json: { name: "Drag two", kind: "canvas" } });
			const section = await navSection(alex, "canvases");
			const row = (id: string) => section.locator(`[data-nav-doc='${id}'][data-nav-kind='canvas']`).first();
			await row(two.id).waitFor(T);
			await row(one.id).locator("a").click({ modifiers: ["ControlOrMeta"] });
			await row(two.id).locator("a").click({ modifiers: ["ControlOrMeta"] });
			await section.page().locator("[data-selection-rows] [data-selection-bar='2']").waitFor(T);
			// The drag as its events, one payload: the ghost names the row and how many more go with it.
			const dataTransfer = await alex.evaluateHandle(() => new DataTransfer());
			await row(two.id).locator("a").dispatchEvent("dragstart", { dataTransfer });
			expect((await alex.locator("[data-drag-ghost]").innerText()).trim()).toBe("Drag two and 1 more");
			const target = alex.locator("[data-sidebar='left'] [data-drop-target='context']");
			await target.waitFor(T);
			await target.dispatchEvent("dragenter", { dataTransfer });
			await target.dispatchEvent("dragover", { dataTransfer });
			await target.dispatchEvent("drop", { dataTransfer });
			await alex.evaluate(() => window.dispatchEvent(new DragEvent("dragend")));
			const box = alex.locator("[data-sidebar='left'] [data-context-box]");
			await until("both in your context", () => box.locator("[data-context-chip]").count(), (n) => n === 2);
			// The selection stays for another drop; the context box is emptied for what follows.
			await section.page().locator("[data-selection-rows] [data-selection-bar='2']").waitFor(T);
			await box.locator("[data-context-head]").click();
			await alex.locator("[data-context-action='clear']").click();
			await box.waitFor({ state: "detached", ...T });
			await alex.keyboard.press("Escape");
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
			const bar = section.page().locator("[data-selection-rows] [data-selection-bar='2']");
			await bar.waitFor(T);
			await alex.screenshot({ path: "test-results/screenshots/sidebar-select-docs.png" });
			await bar.locator("[data-bulk-action='archive']").click();
			await toast(alex, "Archived 2 docs").waitFor({ timeout: 20_000 });
			await until("both docs are archived", () => e2e.api<{ docs: { id: string; archived?: boolean }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/library`), (lib) => ids.every((id) => lib.docs.find((d) => d.id === id)?.archived));
			// They leave the list for its "Archived" fold.
			for (const id of ids) await section.locator(`[data-nav-doc='${id}']:not([data-archived])`).waitFor({ state: "detached", ...T });
		}),
	);

	test(
		"on a phone, a long press starts a selection, a tap adds to it, and a row's ⋯ menu selects or deselects",
		journey("sidebar-select-touch", () => [phone], async () => {
			const one = await e2e.api<{ id: string }>("alex", sheetsUrl(), { method: "POST", json: { name: "Touch one", kind: "canvas" } });
			const two = await e2e.api<{ id: string }>("alex", sheetsUrl(), { method: "POST", json: { name: "Touch two", kind: "canvas" } });
			phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 }, { touch: true, docs: true });
			const cdp = await phone.context().newCDPSession(phone);
			const section = await navSection(phone, "canvases");
			const row = (id: string) => section.locator(`[data-nav-doc='${id}'][data-nav-kind='canvas']`).first();
			await row(two.id).waitFor(T);
			const url = phone.url();
			// A finger held on the row: it is selected, nothing opens, and the drawer stays.
			await row(two.id).scrollIntoViewIfNeeded();
			const box = (await row(one.id).locator("a").boundingBox())!;
			await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 40, y: box.y + box.height / 2 }] });
			await section.locator(`[data-nav-doc='${one.id}'][data-selected]`).waitFor(T);
			await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			// The lift's click is not a press on the bar that now lies under the finger: still one row, no composer.
			const bar = section.page().locator("[data-selection-rows] [data-selection-bar='1']");
			await bar.waitFor(T);
			expect(await phone.locator("[data-composer-chip]").count()).toBe(0);
			// While picking, a tap selects instead of opening.
			await row(two.id).locator("a").tap();
			await section.page().locator("[data-selection-rows] [data-selection-bar='2']").waitFor(T);
			expect(phone.url()).toBe(url);
			await phone.screenshot({ path: "test-results/screenshots/sidebar-select-touch.png" });
			// The ⋯ menu of a row of two picked is the selection's menu: its bulk actions, and Deselect for this row.
			await row(one.id).locator(`[data-doc-menu='${one.id}']`).tap();
			const bulkMenu = phone.locator("[data-selection-menu='2']");
			await bulkMenu.locator("[data-bulk-action='delete']").waitFor(T);
			await bulkMenu.getByRole("menuitem", { name: "Deselect", exact: true }).tap();
			await section.page().locator("[data-selection-rows] [data-selection-bar='1']").waitFor(T);
			await row(one.id).locator(`[data-doc-menu='${one.id}']`).tap();
			await phone.locator("[data-nav-item-menu]").getByRole("menuitem", { name: "Select", exact: true }).tap();
			await section.page().locator("[data-selection-rows] [data-selection-bar='2']").waitFor(T);
			await section.page().locator("[data-selection-rows] [data-selection-bar] [data-bulk-action='delete']").tap();
			await phone.getByRole("dialog").getByRole("button", { name: "Delete 2 canvases" }).tap();
			await toast(phone, "Deleted 2 canvases").waitFor(T);
			// The selection is gone: a tap opens a row again.
			expect(await section.page().locator("[data-selection-rows] [data-selection-bar]").count()).toBe(0);
			await phone.context().close();
		}),
	);

	test(
		"right-clicking one of two selected projects offers the bulk actions; Queue 2 for merge queues both",
		journey("sidebar-select-projects-menu", () => [alex], async () => {
			const workspaceId = e2e.seeded.workspace!.id;
			// Paused, the queue holds the projects at "queued": the fake GitHub would otherwise merge them before they can be read.
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue/pause`, { method: "POST" });
			const [first, second, third] = await Promise.all([doneProject("Menu first", "menu-first.md"), doneProject("Menu second", "menu-second.md"), doneProject("Menu third", "menu-third.md")]);
			const section = await navSection(alex, "projects");
			const row = (id: string) => section.locator(`[data-nav-doc='${id}'][data-nav-kind='project']`).first();
			await row(third.id).waitFor(T);
			await row(first.id).locator("a").first().click({ modifiers: ["ControlOrMeta"] });
			await row(second.id).locator("a").first().click({ modifiers: ["ControlOrMeta"] });
			const bar = alex.locator("[data-selection-projects] [data-selection-bar='2']");
			await bar.waitFor(T);

			// A row outside the selection keeps its own menu, and the selection stays.
			await row(third.id).locator("a").first().click({ button: "right" });
			await alex.locator("[data-nav-item-menu]").waitFor(T);
			expect(await alex.locator("[data-selection-menu]").count()).toBe(0);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-nav-item-menu]").waitFor({ state: "detached", ...T });
			await bar.waitFor(T);

			// A row of the selection: the bar's actions, under how many are selected.
			await row(second.id).locator("a").first().click({ button: "right" });
			const menu = alex.locator("[data-selection-menu='2']");
			await menu.waitFor(T);
			expect(await menu.getAttribute("aria-label")).toBe("Actions for 2 selected projects");
			expect(await menu.locator("[data-selection-menu-count]").innerText()).toBe("2 projects selected");
			expect(await menu.locator("[data-bulk-action='queue']").innerText()).toBe("Queue 2 for merge");
			expect(await menu.locator("[data-selection-menu-clear]").count()).toBe(1);
			await alex.screenshot({ path: "test-results/screenshots/sidebar-select-projects-menu.png" });
			await menu.getByRole("menuitem", { name: "Queue 2 for merge" }).click();
			const dialog = alex.locator("[role='dialog']").filter({ has: alex.locator("[data-queue-dialog]") });
			await dialog.waitFor(T);
			expect(await dialog.locator("[data-queue-list]").innerText()).toMatch(/1\s*Menu first\s*2\s*Menu second/);
			await dialog.getByRole("button", { name: "Queue for merge" }).click();
			await bar.waitFor({ state: "detached", ...T });
			await until("both projects to be in the merge queue", () => Promise.all([first, second].map((c) => e2e.api<Ctr>("alex", `/v1/containers/${c.id}`))), (list) => list.every((c) => c.mergeQueue?.state === "queued"));
			expect((await e2e.api<Ctr>("alex", `/v1/containers/${third.id}`)).mergeQueue).toBeNull();
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue/resume`, { method: "POST" });
		}),
		180_000,
	);

	test("the sidebar selection journey logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
