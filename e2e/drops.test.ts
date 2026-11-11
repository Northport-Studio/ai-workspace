import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, navSection, openCanvas, openDoc, toast, TOP } from "./helpers.ts";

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
		"a doc dragged from Pinned in the sidebar onto a canvas lands as a block, and so do a prototype and a file",
		journey("drops-canvas", () => [board], async () => {
			// A pinned doc is a row of the sidebar beside the canvas, to drag from.
			const pinnedDoc = await firstDoc();
			await e2e.api("alex", "/v1/auth/me/preferences", { method: "PATCH", json: { pins: { [e2e.seeded.workspace!.id]: [{ kind: "doc", id: pinnedDoc.id, label: pinnedDoc.title }] } } });
			await board.reload({ waitUntil: "domcontentloaded" });
			const pinned = board.locator("[data-sidebar='left'] [data-nav-kind-section='pinned']");
			if ((await pinned.locator("[data-nav-section-fold='pinned']").getAttribute("aria-expanded")) === "false") await pinned.locator("[data-nav-section-fold='pinned']").click();
			const row = pinned.locator(`[data-nav-doc='${pinnedDoc.id}'] a`);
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
