import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, navSection, toast } from "./helpers.ts";

/**
 * Several rows selected at once, outside Active: two sheets picked on the Files list with Ctrl-click and Shift-click,
 * the selection bar, and Delete on both with the toast's Undo, then for good once it ends; two docs archived together from the Files list; on a phone,
 * two projects picked in the drawer with a long press, a tap and "Select" in a row's ⋯ menu, then deselected; two
 * projects picked in Active, and a right-click on one of them offering the selection bar's actions.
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
		"two sheets selected with Ctrl- and Shift-click on the Files list are deleted together from the bar",
		journey("sidebar-select-canvases", () => [alex], async () => {
			const one = await e2e.api<{ id: string }>("alex", sheetsUrl(), { method: "POST", json: { name: "Scratch one", kind: "canvas" } });
			const two = await e2e.api<{ id: string }>("alex", sheetsUrl(), { method: "POST", json: { name: "Scratch two", kind: "canvas" } });
			const section = await navSection(alex, "canvases");
			const row = (id: string) => section.locator(`[data-nav-doc='${id}'][data-nav-kind='canvas']`).first();
			await row(two.id).waitFor(T);
			const url = alex.url();
			// The first by its box (a Ctrl-click on a row while nothing is picked opens it beside), the second by a
			// Shift-click on the row itself, beside its name.
			const beside = { x: 420, y: 12 };
			await row(one.id).locator("[data-list-check]").click();
			await row(two.id).click({ modifiers: ["Shift"], position: beside });
			// Selecting goes nowhere: the page stays, the rows are marked and the bar counts them.
			expect(alex.url()).toBe(url);
			const bar = alex.locator("[data-files-selection]");
			await bar.waitFor(T);
			expect(Number(await bar.getAttribute("data-selection-bar"))).toBeGreaterThanOrEqual(2);
			expect(await row(one.id).getAttribute("data-selected")).toBe("true");
			expect(await row(two.id).getAttribute("data-selected")).toBe("true");
			await alex.screenshot({ path: "test-results/screenshots/sidebar-select-canvases.png" });
			// A right-click on one of them offers the bar's actions too.
			await row(one.id).click({ button: "right", position: beside });
			const menu = alex.locator("[data-selection-menu]");
			await menu.locator("[data-bulk-action='delete']").waitFor(T);
			expect(await menu.getAttribute("aria-label")).toMatch(/selected$/);
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", ...T });
			await bar.locator("[data-bulk-action='delete']").click();
			// No confirm: they leave the list, and the toast offers Undo; a sheet is deleted only once it no longer is.
			await toast(alex, /\d+ files deleted/).waitFor(T);
			expect(await alex.getByRole("dialog").count()).toBe(0);
			await row(one.id).waitFor({ state: "detached", ...T });
			const listed = () => e2e.api<{ sheets: { id: string }[] }>("alex", sheetsUrl());
			expect((await listed()).sheets.filter((sheet) => sheet.id === one.id || sheet.id === two.id).length).toBe(2);
			await until("both sheets are gone", listed, ({ sheets }) => !sheets.some((sheet) => sheet.id === one.id || sheet.id === two.id), 30_000);
			expect(await alex.locator("[data-files-selection]").count()).toBe(0);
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
			const beside = { x: 420, y: 12 };
			// The first by its box (a Ctrl-click while nothing is picked opens the row beside), then a Ctrl-click adds.
			await row(one.id).locator("[data-list-check]").click();
			await row(two.id).click({ modifiers: ["ControlOrMeta"], position: beside });
			const bar = alex.locator("[data-files-selection]");
			await bar.waitFor(T);
			// The drag as its events, one payload: the ghost names the row and how many more go with it.
			const dataTransfer = await alex.evaluateHandle(() => new DataTransfer());
			await row(two.id).dispatchEvent("dragstart", { dataTransfer });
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
			expect(await row(one.id).getAttribute("data-selected")).toBe("true");
			expect(await row(two.id).getAttribute("data-selected")).toBe("true");
			await box.locator("[data-context-head]").click();
			await alex.locator("[data-context-action='clear']").click();
			await box.waitFor({ state: "detached", ...T });
			await alex.keyboard.press("Escape");
		}),
	);

	test(
		"two docs selected on the Files list are archived together",
		journey("sidebar-select-docs", () => [alex], async () => {
			const doc = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `ws:${e2e.seeded.workspace!.id}` });
			let ids: string[];
			try {
				ids = [doc.addDoc("Bulk notes one"), doc.addDoc("Bulk notes two")];
			} finally {
				doc.close();
			}
			// The list reads docs from the server's list: once it has them, the page is opened again.
			await until("the docs are in the library", () => e2e.api<{ docs: { id: string }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/library`), (lib) => ids.every((id) => lib.docs.some((d) => d.id === id)));
			await alex.reload();
			const section = await navSection(alex, "docs");
			const row = (id: string) => section.locator(`[data-nav-doc='${id}']`).first();
			await row(ids[1]!).waitFor({ timeout: 20_000 });
			// The first by its box (a Ctrl-click while nothing is picked opens the row beside), then a Ctrl-click adds.
			await row(ids[0]!).locator("[data-list-check]").click();
			await row(ids[1]!).click({ modifiers: ["ControlOrMeta"], position: { x: 420, y: 12 } });
			const bar = alex.locator("[data-files-selection][data-selection-bar='2']");
			await bar.waitFor(T);
			await alex.screenshot({ path: "test-results/screenshots/sidebar-select-docs.png" });
			await bar.locator("[data-selection-more]").click();
			await alex.locator("[data-bulk-action='archive']").last().click();
			await until("both docs are archived", () => e2e.api<{ docs: { id: string; archived?: boolean }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/library`), (lib) => ids.every((id) => lib.docs.find((d) => d.id === id)?.archived), 30_000);
			// They leave the list (it shows archived docs only when searched for).
			for (const id of ids) await row(id).waitFor({ state: "detached", ...T });
		}),
	);

	test(
		"on a phone, a long press on a project's row starts a selection, a tap adds to it, and a row's ⋯ menu selects or deselects",
		journey("sidebar-select-touch", () => [phone], async () => {
			// The drawer's rows that select are its projects' (pins left the sidebar for their own page, and Recents rows
			// do not select): two drafts, so nothing runs while they are picked.
			const ws = e2e.seeded.workspace!.id;
			const make = (instructions: string) => e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/containers`, { json: { instructions, start: false } });
			const one = await make("Touch one");
			const two = await make("Touch two");
			phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 }, { touch: true, docs: true });
			const cdp = await phone.context().newCDPSession(phone);
			const section = await navSection(phone, "projects");
			const row = (id: string) => section.locator(`[data-nav-doc='${id}'][data-nav-kind='project']`).first();
			await row(two.id).waitFor(T);
			await row(one.id).waitFor(T);
			const url = phone.url();
			// A finger held on the row opens its action sheet; its Select selects it, nothing opens, and the drawer stays.
			await row(two.id).scrollIntoViewIfNeeded();
			const sheet = phone.locator("[data-action-sheet]");
			// A raw touch lands on a point, not on a row: the drawer still settling (it slides in, its lists fill) can move
			// another row under that point. Press where the row has stopped, and check the sheet is the row's (it is titled
			// by it); a sheet for its neighbour is closed and the press made again.
			for (let tries = 0; ; tries++) {
				const where = () => row(one.id).locator("a").first().boundingBox();
				const box = await until("the row has stopped moving", async () => [await where(), await phone!.waitForTimeout(300).then(where)] as const, ([a, b]) => !!a && !!b && a.x === b.x && a.y === b.y).then(([, b]) => b!);
				await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 40, y: box.y + box.height / 2 }] });
				await sheet.waitFor(T);
				await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				if (await sheet.getByRole("menu", { name: "Touch one", exact: true }).count()) break;
				if (tries === 2) throw new Error(`the long press kept opening another row's sheet: ${await sheet.getByRole("menu").getAttribute("aria-label")}`);
				await phone.keyboard.press("Escape");
				await sheet.waitFor({ state: "detached", ...T });
			}
			await sheet.locator("[data-sheet-action='select']").tap();
			await section.locator(`[data-nav-doc='${one.id}'][data-selected]`).waitFor(T);
			// The lift's click is not a press on the bar that now lies under the finger: still one row, no composer.
			const bar = (n: number) => phone!.locator(`[data-selection-projects] [data-selection-bar='${n}']`);
			await bar(1).waitFor(T);
			expect(await phone.locator("[data-composer-chip]").count()).toBe(0);
			// While picking, a tap selects instead of opening.
			await row(two.id).locator("a").first().tap();
			await bar(2).waitFor(T);
			expect(phone.url()).toBe(url);
			await phone.screenshot({ path: "test-results/screenshots/sidebar-select-touch.png" });
			// The ⋯ menu of a row of two picked is the selection's menu: its bulk actions, and Deselect for this row.
			await row(one.id).locator(`[data-doc-menu='${one.id}']`).tap();
			const bulkMenu = phone.locator("[data-selection-menu='2']");
			await bulkMenu.locator("[data-bulk-action='start']").waitFor(T);
			await bulkMenu.getByRole("menuitem", { name: "Deselect", exact: true }).tap();
			await bar(1).waitFor(T);
			await row(one.id).locator(`[data-doc-menu='${one.id}']`).tap();
			await phone.locator("[data-nav-item-menu]").getByRole("menuitem", { name: "Select", exact: true }).tap();
			await bar(2).waitFor(T);
			// Deselected one by one, the selection ends and its bar goes.
			for (const id of [one.id, two.id]) {
				await row(id).locator(`[data-doc-menu='${id}']`).tap();
				await phone.locator("[data-selection-menu], [data-nav-item-menu]").getByRole("menuitem", { name: "Deselect", exact: true }).first().tap();
			}
			await phone.locator("[data-selection-projects] [data-selection-bar]").waitFor({ state: "detached", ...T });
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
