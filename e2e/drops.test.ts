import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, navSection, openCanvas, openDoc, recentsSection, toast, TOP } from "./helpers.ts";

/**
 * Drops through the kind registry: what a dragged thing becomes is its kind's (`becomes`), on every surface. A doc
 * dragged from the sidebar lands on a canvas as a block, and so do a prototype and a file; a row of the sidebar
 * takes what its kind accepts and says why it refuses the rest; a block of another sheet dropped into a doc is a
 * link card, not a placement that would show nothing.
 */
let e2e: E2E;
let alex: Page;
/** Alex on the workspace canvas, the sidebar beside it. */
let board: Page;

const T = { timeout: 20_000 };
const CANVAS = "[data-view='canvas'] [data-canvas]";
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";

interface Item {
	type: string;
	id: string;
	label: string;
	source: Record<string, unknown>;
	data?: Record<string, unknown>;
}

/** Drops app items (the one drag payload) on `target` at its centre, as a drag from elsewhere in the app does. */
async function dropItems(target: Locator, items: Item[]): Promise<void> {
	await target.evaluate((node, list) => {
		const dt = new DataTransfer();
		dt.setData("application/x-yard-item", JSON.stringify(list));
		const rect = node.getBoundingClientRect();
		const at = { clientX: rect.left + rect.width / 2, clientY: rect.top + Math.min(rect.height / 2, 40) };
		// A drag starts on the page before it reaches anything: that is how the page knows it is its own.
		document.body.dispatchEvent(new DragEvent("dragstart", { dataTransfer: dt, bubbles: true, cancelable: true, ...at }));
		for (const type of ["dragenter", "dragover", "drop"]) node.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, ...at }));
	}, items);
}

/**
 * Drags the sidebar row `from` (its link, where a drag starts) over `to`, near its bottom edge or over its middle, as
 * the browser does: the row puts what it stands for on the drag. `check` runs while it is over `to`, before the drop.
 */
async function dragRow(from: Locator, to: Locator, check: () => Promise<void>, where: "bottom" | "middle" | "right" = "bottom"): Promise<void> {
	await from.evaluate((node) => {
		const dt = new DataTransfer();
		(window as unknown as { __rowDrag: DataTransfer }).__rowDrag = dt;
		const rect = node.getBoundingClientRect();
		node.dispatchEvent(new DragEvent("dragstart", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: rect.left + 10, clientY: rect.top + rect.height / 2 }));
	});
	// Near the bottom edge of `to`, where a row goes after it; over its middle, where a row that takes it takes it; or
	// over its right half, where a card of a grid goes after it.
	const fire = (types: string[]) =>
		to.evaluate(
			(node, { list, where }) => {
				const dt = (window as unknown as { __rowDrag: DataTransfer }).__rowDrag;
				const rect = node.getBoundingClientRect();
				const clientY = where === "bottom" ? rect.bottom - 3 : rect.top + rect.height / 2 + 1;
				const clientX = where === "right" ? rect.right - 10 : rect.left + rect.width / 2;
				for (const type of list) node.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX, clientY }));
			},
			{ list: types, where },
		);
	await fire(["dragenter", "dragover"]);
	await check();
	await fire(["dragover", "drop"]);
	await from.evaluate((node) => node.dispatchEvent(new DragEvent("dragend", { dataTransfer: (window as unknown as { __rowDrag: DataTransfer }).__rowDrag, bubbles: true })));
}

const kinds = () => board.locator(TOP).evaluateAll((els) => els.map((el) => el.getAttribute("data-kind") ?? ""));
const count = (list: string[], kind: string) => list.filter((k) => k === kind).length;

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "closed", sidebarOpen: true })));
	await alex.reload();
	board = await openCanvas(e2e, "alex");
}, 180_000);
afterAll(() => e2e?.stop());

/** The first doc of the workspace, from the API: the sidebar lists projects and pins, not docs. */
const firstDoc = async () => (await e2e.api<{ docs: { id: string; title: string }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/library`)).docs[0]!;

describe("drops through each kind's becomes", () => {
	test(
		"a doc dragged from Recents in the sidebar onto a canvas lands as a block, and so do a prototype and a file",
		journey("drops-canvas", () => [board, alex], async () => {
			// A doc opened lately is a row of Recents in the sidebar beside the canvas, to drag from (Pinned left the sidebar).
			// It is opened where boards open on their docs (the board here shows its old canvas, a doc's address too).
			const recentDoc = await firstDoc();
			await recentsSection(e2e, alex, [recentDoc]);
			const recents = board.locator("[data-sidebar='left'] [data-nav-kind-section='recent']").first();
			await board.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/canvases/main")}`, { waitUntil: "domcontentloaded" });
			await board.waitForSelector(`${CANVAS}[data-sync='synced'] [data-bid]`, T);
			const row = recents.locator(`[data-nav-doc='recent:${recentDoc.id}'] a`);
			await row.waitFor(T);
			const title = (await row.innerText()).trim();
			const before = await kinds();
			// The row itself, dragged with the pointer: what the sidebar puts on the drag is what the canvas reads.
			await row.dragTo(board.locator(CANVAS), { targetPosition: { x: 700, y: 420 } });
			await until("the doc is a block on the canvas", kinds, (list) => count(list, "link") === count(before, "link") + 1);
			expect(await board.locator(`${TOP}[data-kind='link']`, { hasText: title }).count()).toBeGreaterThan(0);

			// A prototype and a file, as the Prototypes page and the Files page carry them.
			const origin = new URL(board.url()).origin;
			await dropItems(board.locator(CANVAS), [
				{ type: "prototype", id: "blk_dropproto0000000000000000", label: "Checkout flow", source: { sheetId: null }, data: { href: `${origin}/prototypes/checkout` } },
				{ type: "file", id: "uploads/drop-sketch.png", label: "drop-sketch.png", source: { path: "uploads/drop-sketch.png" } },
			]);
			await until("the prototype and the file are blocks", kinds, (list) => count(list, "link") === count(before, "link") + 2 && count(list, "image") === count(before, "image") + 1);
		}),
	);

	test(
		"a doc dropped on a project's row in the sidebar is added to it; a project dropped there is refused, and the toast says why",
		journey("drops-project-row", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const make = (instructions: string) => e2e.api<{ id: string; slug: string; title: string }>("alex", `/v1/workspaces/${ws}/containers`, { json: { instructions, start: false } });
			const target = await make("Take a doc dropped on my row");
			const other = await make("Another project to drop");
			// A doc of the Library, dropped on the project's row in Work's list (two places now, so the doc is carried as
			// a drag does): the project gets it as context.
			const { id: docId, title: docTitle } = await firstDoc();
			const projects = await navSection(alex, "projects");
			const row = projects.locator(`[data-nav-doc='${target.id}'][data-nav-kind='project']`);
			await row.waitFor(T);
			await dropItems(row, [{ type: "doc", id: docId, label: docTitle, source: {} }]);
			await until("the project has the doc", () => e2e.api<{ context?: { key: string }[] }>("alex", `/v1/containers/${target.id}`), (c) => !!c.context?.some((entry) => entry.key.startsWith(`doc:${docId}`)), 30_000);

			// Another project is not something a project takes: nothing is added, and the reason is said.
			await dropItems(row, [{ type: "project", id: other.id, label: other.title || "Another project", source: {} }]);
			await toast(alex, /does not take a project/i).waitFor(T);
		}),
	);

	test(
		"a project dragged onto another in Active goes after it, with no refusal, and keeps that place after a reload",
		journey("drops-project-order", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const make = (instructions: string) => e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/containers`, { json: { instructions, start: false } });
			const first = await make("First project to put in order");
			const second = await make("Second project to put in order");
			const active = await navSection(alex, "projects");
			const rowOf = (id: string) => active.locator(`[data-nav-doc='${id}'][data-nav-kind='project']`);
			// A new project is "working" while its box is made: both are drafts, one group, before they are put in order.
			const notes = () => Promise.all([first.id, second.id].map((id) => rowOf(id).locator("[data-nav-note]").innerText().catch(() => "")));
			await until("both are drafts", notes, (words) => words.every((word) => word === "draft"), 30_000);
			const order = () => active.locator("[data-nav-kind='project']").evaluateAll((els) => els.map((el) => el.getAttribute("data-nav-doc")));
			const before = await order();
			// The test before leaves its own refusal on screen for a while: none is added.
			const refusals = await alex.locator("[role='status'], [role='alert']").filter({ hasText: /does not take/i }).count();
			// Oldest first, until the person moves them.
			expect(before.indexOf(first.id)).toBeLessThan(before.indexOf(second.id));
			await dragRow(rowOf(first.id).locator("a").first(), rowOf(second.id), async () => {
				// Over the other project: a line where it goes, not "A project does not take a project".
				await rowOf(second.id).and(alex.locator("[data-drop='move-after']")).waitFor(T);
				expect(await alex.locator("[data-drop-layer='refused']").count()).toBe(0);
			});
			await until("the first goes after the second", order, (ids) => ids.indexOf(first.id) === ids.indexOf(second.id) + 1);
			expect(await alex.locator("[role='status'], [role='alert']").filter({ hasText: /does not take/i }).count()).toBeLessThanOrEqual(refusals);
			// Remembered in this browser.
			await alex.reload();
			const again = await navSection(alex, "projects");
			const ids = () => again.locator("[data-nav-kind='project']").evaluateAll((els) => els.map((el) => el.getAttribute("data-nav-doc")));
			await until("the order holds after a reload", ids, (list) => list.includes(first.id) && list.indexOf(first.id) === list.indexOf(second.id) + 1);
		}),
	);

	test(
		"a pinned project dropped over another pinned project on the Pinned page moves there, not refused",
		journey("drops-pinned-order", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const make = (instructions: string) => e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/containers`, { json: { instructions, start: false } });
			const first = await make("First pinned project");
			const second = await make("Second pinned project");
			await e2e.api("alex", "/v1/auth/me/preferences", { method: "PATCH", json: { pins: { [ws]: [{ kind: "project", id: first.id, label: "First" }, { kind: "project", id: second.id, label: "Second" }] } } });
			// Pins left the sidebar for their own page (plan 6): its grid is where they are put in order.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/pinned")}`, { waitUntil: "domcontentloaded" });
			const pinned = alex.locator("[data-overview-section='pinned'] [data-pinned-grid]");
			await pinned.waitFor(T);
			const rowOf = (id: string) => pinned.locator(`[data-pinned-card*='${id}']`);
			await rowOf(second.id).waitFor(T);
			await dragRow(
				rowOf(first.id).locator("a").first(),
				rowOf(second.id),
				async () => {
					// The grid marks where the project goes, and nothing is refused.
					await pinned.and(alex.locator("[data-drop='pin']")).waitFor(T);
					expect(await alex.locator("[data-drop-layer='refused']").count()).toBe(0);
				},
				"right",
			);
			const pinsOf = async () => (await e2e.api<{ preferences: { pins?: Record<string, { id: string }[]> } }>("alex", "/v1/auth/me/preferences")).preferences.pins?.[ws]?.map((pin) => pin.id) ?? [];
			await until("the first goes after the second", pinsOf, (ids) => ids.join() === [second.id, first.id].join());
		}),
	);

	test(
		"a block of another sheet dropped into a doc is a link card, not a placement",
		journey("drops-doc-other-sheet", () => [alex], async () => {
			await openDoc(alex);
			await alex.locator(DOC_READY).waitFor(T);
			const id = "blk_othersheet000000000000000";
			await dropItems(alex.locator(`${DOC_READY} > :first-child`), [{ type: "block:note", id, label: "Note on another tab", source: { sheetId: "sht_othertab00000000000000000" }, data: { href: "https://example.com/other-tab-note" } }]);
			await until("the link card is written in", () => alex.locator(DOC_READY).innerText(), (text) => text.includes("Note on another tab"));
			expect(await alex.locator(`${DOC_READY} [data-embed='${id}']`).count()).toBe(0);
		}),
	);
});
