/**
 * What several journeys share: opening the workspace canvas, pointing at
 * blocks on it, and keeping a picture when a test fails.
 */
import type { Locator, Page } from "@playwright/test";
import { type E2E, snapshotFailure, type Who } from "./harness.ts";

/** A block drawn on the canvas itself (not a tile inside a context or container). */
export const TOP = "[data-canvas-layer] > [data-bid]";
/** The workspace canvas once its document has arrived. */
export const CANVAS_READY = "[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]";

export const WIDE = { width: 1920, height: 1080 };

export async function openCanvas(e2e: E2E, who: Who, viewport?: { width: number; height: number }): Promise<Page> {
	const page = await e2e.open(who, "/:org/w/:workspace", viewport);
	try {
		await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
	} catch (err) {
		// Often in a `beforeAll`, where no journey would keep what the page showed.
		await snapshotFailure(`open-canvas-${who}`, [page]);
		throw err;
	}
	return page;
}

/** Blocks on the canvas itself: a frame's members are drawn on it too, inside their frame. */
export const topCount = (page: Page) => page.locator(`${TOP}:not([data-frame-member])`).count();
export const blockWith = (page: Page, text: string) => page.locator(TOP, { hasText: text }).first();
export const byId = (page: Page, id: string) => page.locator(`${TOP}[data-bid="${id}"]`);
/** A selected block's action bar: in the block, or for a frame drawn over everything just above it. */
export const barOf = (page: Page, id: string) => page.locator(`[data-canvas-layer] > :is([data-bid="${id}"], [data-frame-bar="${id}"])`).getByRole("toolbar", { name: "Block actions" });
export const idOf = async (page: Page, text: string) => (await blockWith(page, text).getAttribute("data-bid"))!;

/** Where a block is on the canvas, in canvas units (not screen pixels). */
export const posOf = (page: Page, id: string) =>
	byId(page, id).evaluate((el) => ({ x: parseFloat((el as HTMLElement).style.left), y: parseFloat((el as HTMLElement).style.top) }));

/** Every block on the canvas with its place, as comparable strings. */
export const layout = (page: Page) =>
	page.locator(TOP).evaluateAll((els) => els.map((el) => `${el.getAttribute("data-bid")}@${(el as HTMLElement).style.left},${(el as HTMLElement).style.top}`).sort());

/** The ids of the selected blocks. */
export const selectionOf = (page: Page) =>
	page.locator(TOP).evaluateAll((els) => els.filter((el) => el.hasAttribute("data-selected")).map((el) => el.getAttribute("data-bid")!).sort());

/** Pan and zoom of the canvas. */
export async function viewOf(page: Page): Promise<{ x: number; y: number; zoom: number }> {
	const transform = await page.locator("[data-canvas-layer]").first().evaluate((el) => (el as HTMLElement).style.transform);
	const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(transform);
	if (!m) throw new Error(`unexpected canvas transform: ${transform}`);
	return { x: Number(m[1]), y: Number(m[2]), zoom: Number(m[3]) };
}

export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + 6, from.y + 6, { steps: 2 });
	await page.mouse.move(to.x, to.y, { steps: 12 });
	await page.mouse.up();
}

/** A point on a block's label row: part of the block, not text and not a control. */
export async function grip(block: Locator): Promise<{ x: number; y: number }> {
	const box = await block.boundingBox();
	if (!box) throw new Error("the block is not on screen");
	return { x: box.x + box.width - 30, y: box.y + 14 };
}

export async function boxOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
	const box = await locator.boundingBox();
	if (!box) throw new Error("the element is not on screen");
	return box;
}

/**
 * Puts the caret after the last character of `target` (a note's editor, or one paragraph of it)
 * by clicking there, the way a person would. Starting to edit puts the caret where the
 * double-click landed a moment after the editor takes focus, which can overtake a click made
 * straight away: click until the caret is there. Other people's caret labels are not text.
 */
export async function caretToEnd(page: Page, target: Locator): Promise<void> {
	const deadline = Date.now() + 10_000;
	// The editor finishes taking focus on the next frame; let that happen first.
	await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
	for (;;) {
		const at = await target.evaluate((el) => {
			const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (node) => (node.textContent && !node.parentElement?.closest(".collab-caret") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
			let last: Text | null = null;
			while (texts.nextNode()) last = texts.currentNode as Text;
			if (!last) {
				const box = el.getBoundingClientRect();
				return { x: box.left + box.width / 2, y: box.top + box.height / 2, there: el.contains(getSelection()?.focusNode ?? null) };
			}
			const end = document.createRange();
			end.setStart(last, last.length - 1);
			end.setEnd(last, last.length);
			const rects = end.getClientRects();
			const rect = rects[rects.length - 1] ?? el.getBoundingClientRect();
			const selection = getSelection();
			let there = false;
			if (selection?.focusNode && selection.isCollapsed && el.contains(selection.focusNode)) {
				const rest = document.createRange();
				rest.setStart(selection.focusNode, selection.focusOffset);
				rest.setEnd(last, last.length);
				there = rest.toString() === "";
			}
			return { x: rect.right + 1, y: rect.top + rect.height / 2, there };
		});
		if (at.there) return;
		if (Date.now() > deadline) throw new Error("the caret could not be put at the end of the text");
		await page.mouse.click(at.x, at.y);
	}
}

/** A toast (or any live status line) with this text. */
export const toast = (page: Page, text: string | RegExp) => page.locator("[role='status'], [role='alert']").filter({ hasText: text }).first();

/** Hannah's (or anyone's) user id, for the share API. */
export async function userId(e2e: E2E, who: Who): Promise<string> {
	return (await e2e.api<{ user: { id: string } }>(who, "/v1/auth/me")).user.id;
}

/** Sets what one person may do in the seeded workspace. */
export async function setRole(e2e: E2E, who: Who, role: "viewer" | "editor"): Promise<void> {
	await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/share/members/${await userId(e2e, who)}`, { method: "PUT", json: { role } });
}

/** Runs a test body and, when it throws, saves what each page looked like. */
export function journey(name: string, pages: () => (Page | undefined)[], run: () => Promise<void>): () => Promise<void> {
	return async () => {
		try {
			await run();
		} catch (err) {
			await snapshotFailure(name, pages().filter((page): page is Page => !!page && !page.isClosed()));
			throw err;
		}
	};
}

/**
 * Opens the projects panel where it is a rail (on the board and the workspace files it starts collapsed). The
 * choice is kept per browser, so it stays open on later visits to the same kind of page.
 */
/** Back to the workspace's first board from anywhere in it: the sidebar's Workspace row, then the Board view and the first board's tab. */
export async function toFirstBoard(page: Page): Promise<void> {
	await showProjects(page);
	await page.locator("[data-sidebar='left'] [data-sidebar-nav='workspace']").first().click();
	await page.locator("[data-view-tab='board']").first().click();
	await page.locator("[data-canvas-dock] [data-sheet-tab='first'] [role='tab']").click();
	await page.waitForSelector("[data-view='canvas'][data-sheet='first'] [data-canvas][data-sync='synced'] [data-bid]", { timeout: 15_000 });
}

export async function showProjects(page: Page): Promise<void> {
	// A narrow window has no panel: the top bar's Projects button opens them as a drawer.
	if ((page.viewportSize()?.width ?? 1440) < 900) {
		await page.locator("[data-projects-button]").click();
		await page.locator("[data-projects-panel='drawer']").waitFor({ timeout: 20_000 });
		return;
	}
	const panel = page.locator("[data-projects-panel]").first();
	await panel.waitFor({ timeout: 20_000 });
	if ((await panel.getAttribute("data-projects-panel")) === "rail") await panel.getByRole("button", { name: "Show projects" }).click();
	await page.locator("[data-projects-panel='open']").waitFor({ timeout: 20_000 });
}
