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
		await page.waitForSelector(CANVAS_READY, { state: "attached", timeout: 20_000 });
		// Under 900px a tab opens as a list: these journeys are about the canvas, which is one press away.
		if ((viewport?.width ?? 1440) < 900) await page.locator("[data-view-row] [data-board-view='canvas']").click();
		await page.waitForSelector(`[data-view='canvas'][data-board-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]`, { timeout: 20_000 });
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

/**
 * "New project" in the workspace's sidebar (its rail when it is collapsed): the dialog that asks what the project is
 * for, with what is selected on the board as its context. The board's own bar only has "Create spec" and "Start work".
 */
export async function newProject(page: Page): Promise<void> {
	await page.locator("[aria-label='New project']:visible").first().click();
}

/** A project's page (its sections: Spec, Worktrees, Context), from any of its views. The opened spec, if any, stays as it is. */
export async function projectPage(page: Page): Promise<void> {
	if (await page.locator("[data-view='container'] [data-view-tab='page']").count()) await page.locator("[data-view='container'] [data-view-tab='page']").click();
	await page.locator("[data-view='container'] [data-project-page]").waitFor({ timeout: 15_000 });
}

/** The project's spec, opened from its page ("Open the spec"): the editor, beside the sections on a wide window and over them otherwise. */
export async function openProjectSpec(page: Page): Promise<void> {
	if (!(await page.locator("[data-spec-opened]").count())) {
		await projectPage(page);
		await page.locator("[data-project-section='spec'] [data-spec-open]").click();
	}
	await page.locator("[data-spec-opened] [data-spec-pane]").waitFor({ timeout: 15_000 });
}

/** Puts the opened spec away, so the page's sections (and the Spec section's footer) are all there is. */
export async function closeProjectSpec(page: Page): Promise<void> {
	if (!(await page.locator("[data-spec-opened]").count())) return;
	await page.locator("[data-spec-opened] [data-spec-close]").click();
	await page.locator("[data-spec-opened]").waitFor({ state: "detached", timeout: 15_000 });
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

/** Back to the workspace's first board from anywhere in it: its row in the sidebar, then its first tab in the bottom bar. */
export async function toFirstBoard(page: Page): Promise<void> {
	await showProjects(page, "boards");
	await page.locator("[data-sidebar='left'] [data-nav-board] [data-sidebar-nav='board']").first().click();
	await page.locator("[data-canvas-dock] [data-sheet-tab='first'] [role='tab']").click();
	await page.waitForSelector("[data-view='canvas'][data-sheet='first'] [data-canvas][data-sync='synced'] [data-bid]", { state: "attached", timeout: 15_000 });
}

/**
 * Opens the workspace's sidebar where it is a rail (a new browser starts with it collapsed). The choice is kept per
 * browser, so it stays open on later visits. A narrow window has it as a drawer from the top bar; a phone has its
 * Projects (or Boards) section as a list opened from the bottom bar.
 */
export async function showProjects(page: Page, section: "projects" | "boards" = "projects"): Promise<void> {
	const width = page.viewportSize()?.width ?? 1440;
	if (width < 640) {
		if (!(await page.locator(`[data-place-list='${section}']`).count())) await page.locator(`[data-place-bar] [data-place='${section}']`).click();
		await page.locator(`[data-place-list='${section}'] [data-projects-panel='drawer']`).waitFor({ timeout: 20_000 });
		return;
	}
	if (width < 900) {
		if (!(await page.locator("[data-projects-panel='drawer']").count())) await page.locator("[data-projects-button]").click();
		await page.locator("[data-projects-panel='drawer']").waitFor({ timeout: 20_000 });
		return;
	}
	const panel = page.locator("[data-projects-panel]").first();
	await panel.waitFor({ timeout: 20_000 });
	if ((await panel.getAttribute("data-projects-panel")) === "rail") await panel.getByRole("button", { name: "Show the sidebar" }).click();
	await page.locator("[data-projects-panel='open']").waitFor({ timeout: 20_000 });
}

/**
 * Keeps a picture of a page as a journey leaves it, in light and in dark, when `YARD_E2E_SHOTS` names a directory
 * (`YARD_E2E_SHOTS=uploads bun test ./e2e/monitor-drafts.test.ts`). Without it nothing is written: journeys assert,
 * they do not depend on pictures.
 */
export async function keepShot(page: Page, name: string): Promise<void> {
	const dir = process.env.YARD_E2E_SHOTS;
	if (!dir) return;
	for (const scheme of ["light", "dark"] as const) {
		await page.emulateMedia({ colorScheme: scheme });
		// Colours change over a short transition: the picture is taken once it has run.
		await page.waitForTimeout(450);
		await page.screenshot({ path: `${dir}/${name}${scheme === "dark" ? "-dark" : ""}.png` });
	}
	await page.emulateMedia({ colorScheme: "light" });
}
