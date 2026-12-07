import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { servePreviewFixture } from "../apps/web/scripts/preview-fixture.ts";
import { type E2E, startE2E, until, addOnCanvas, blockAction } from "./harness.ts";
import { blockWith, boxOf, byId, drag, idOf, journey, openCanvas, posOf, selectionOf, WIDE } from "./helpers.ts";

/**
 * A link block showing its page ("Show page"): the page live in a sandboxed frame, a cover that keeps the pointer
 * for the canvas until the block is selected on its own, a notice for a site that refuses frames, and the larger
 * view with its address bar. Two people: the choice is stored on the block. One journey.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
/** Local web pages: `/article` may be framed, `/private` refuses (`X-Frame-Options: DENY`, `frame-ancestors 'none'`). */
let site: ReturnType<typeof servePreviewFixture>;
const both = () => [alex, hannah];
const T = { timeout: 15_000 };

const tools = (page: Page) => page.getByRole("toolbar", { name: "Canvas tools" });
/** A block action by name: an icon in the bar, or an entry in its "…" menu. */
const action = (page: Page, id: string, name: string) => ({ click: () => blockAction(byId(page, id).getByRole("toolbar", { name: "Block actions" }), name) });
const frameIn = (page: Page, id: string) => byId(page, id).locator("[data-link-view='web'] iframe");
const covered = (page: Page, id: string) => byId(page, id).locator("[data-web-cover]").count();
const pane = (page: Page) => page.locator("[data-expand-pane] [role='dialog']");
/** What the runner stored for a block. */
async function stored(id: string): Promise<Record<string, unknown> | null> {
	for (const file of new Glob(`**/.yard/canvas/${id}.json`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })) {
		try {
			return JSON.parse(await Bun.file(file).text()) as Record<string, unknown>;
		} catch {
			return null;
		}
	}
	return null;
}

async function addLink(url: string, title: string): Promise<string> {
	await addOnCanvas(tools(alex), "Link");
	await alex.locator("input[name='link-url']").fill(url);
	await alex.locator("input[name='link-title']").fill(title);
	await alex.getByRole("button", { name: "Add link" }).click();
	for (const page of both()) await blockWith(page, title).waitFor(T);
	// The page has been read: its site shows on the card.
	await until("the preview arrived", () => blockWith(alex, title).locator("[data-link-site]").count(), (n) => n === 1, 15_000);
	return idOf(alex, title);
}

/** A point on the canvas with nothing on it or over it. */
async function emptySpot(page: Page): Promise<{ x: number; y: number }> {
	const spot = await page.evaluate(() => {
		const surface = document.querySelector("[data-canvas-surface]")!;
		const frame = surface.getBoundingClientRect();
		for (let y = frame.bottom - 120; y > frame.top + 80; y -= 40) {
			for (let x = frame.right - 40; x > frame.left + 40; x -= 40) {
				if ([[0, 0], [-24, -24], [24, -24], [-24, 24], [24, 24]].every(([dx, dy]) => document.elementFromPoint(x + dx!, y + dy!) === surface)) return { x, y };
			}
		}
		return null;
	});
	if (!spot) throw new Error("no empty spot on the canvas");
	return spot;
}

/** Selects a block by its top bar, which is a handle in both views. */
const select = async (page: Page, id: string) => {
	await byId(page, id).click({ position: { x: 60, y: 10 } });
	await until("the block is selected", () => selectionOf(page), (ids) => ids.length === 1 && ids[0] === id);
};

/**
 * A selected block has the board's work composer over the bottom of the board, and a new block can land under it:
 * the board is moved up, as a person would, until the block is clear of the field and its page can be pressed.
 */
async function clearOfRequest(page: Page, id: string): Promise<void> {
	const field = page.locator("[data-board-request]");
	if (!(await field.count())) return;
	const top = (await boxOf(field)).y;
	const bottomOf = async () => {
		const box = await boxOf(byId(page, id));
		return box.y + box.height;
	};
	const over = (await bottomOf()) - top;
	if (over <= 0) return;
	const free = await emptySpot(page);
	await page.mouse.move(free.x, free.y);
	await page.mouse.wheel(0, over + 16);
	await until("the block is clear of the request field", bottomOf, (bottom) => bottom <= top);
}

beforeAll(async () => {
	site = servePreviewFixture();
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex", WIDE);
	hannah = await openCanvas(e2e, "hannah", WIDE);
}, 120_000);
afterAll(async () => {
	await e2e?.stop();
	await site?.stop();
});

describe("a link block showing its page", () => {
	let page = "";

	test(
		"Show page frames the page for both, sandboxed; the canvas keeps the pointer until the block is selected",
		journey("webview-show", both, async () => {
			page = await addLink(`${site.url}/article?web`, "Framed page");
			await select(alex, page);
			await action(alex, page, "Show page").click();
			for (const who of both()) {
				const frame = frameIn(who, page);
				await frame.waitFor(T);
				expect(await frame.evaluate((el) => [el.getAttribute("src"), el.getAttribute("sandbox"), el.getAttribute("referrerpolicy"), el.getAttribute("loading")])).toEqual([
					`${site.url}/article?web`,
					"allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox",
					"no-referrer",
					"lazy",
				]);
				// The page loaded inside the block.
				await until("the framed page shows", () => who.frameLocator(`[data-bid="${page}"] iframe`).locator("[data-fixture-title]").innerText().catch(() => ""), (text) => text.length > 0, 15_000);
			}
			// It opens at a size that shows the page, and the block still stands for its address.
			const frame = await byId(alex, page).evaluate((el) => ({ w: parseFloat((el as HTMLElement).style.width), h: parseFloat((el as HTMLElement).style.height) }));
			expect(frame.w).toBeGreaterThanOrEqual(420);
			expect(frame.h).toBeGreaterThanOrEqual(300);
			await until("the runner stored the view", () => stored(page), (block) => block?.view === "web" && block.url === `${site.url}/article?web`, 15_000);

			// Selected on its own the page takes the pointer; for Hannah, who has not selected it, a cover lies over it.
			expect(await covered(alex, page)).toBe(0);
			expect(await covered(hannah, page)).toBe(1);
			await clearOfRequest(alex, page);
			const button = alex.frameLocator(`[data-bid="${page}"] iframe`).locator("[data-fixture-button]");
			await button.click();
			await until("the click reached the page", () => button.innerText(), (text) => text === "Clicked");

			// Not selected, a press on the page moves the block: the frame does not swallow it. (Esc would go to the
			// page, which has the keyboard now: a click on the canvas is what lets go of the block.)
			const free = await emptySpot(alex);
			await alex.mouse.click(free.x, free.y);
			await until("nothing selected", () => selectionOf(alex), (ids) => ids.length === 0);
			expect(await covered(alex, page)).toBe(1);
			const before = await posOf(alex, page);
			const box = await boxOf(byId(alex, page));
			const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
			await drag(alex, from, { x: from.x + 90, y: from.y + 40 });
			for (const who of both()) await until("the block moved", () => posOf(who, page), (at) => at.x > before.x + 40 && at.y > before.y + 15);
			// The drag selected it; while it was moving the cover stayed, and now it is the page's again.
			expect(await selectionOf(alex)).toEqual([page]);
			expect(await covered(alex, page)).toBe(0);
		}),
		90_000,
	);

	test(
		"expanded, the page is larger under its address with Reload and Open",
		journey("webview-expand", both, async () => {
			await byId(alex, page).dblclick({ position: { x: 60, y: 10 } });
			const bar = pane(alex).locator("[data-web-urlbar]");
			await bar.waitFor(T);
			expect(await bar.innerText()).toContain(`${site.url}/article?web`);
			const big = alex.frameLocator("[data-expand-pane] iframe").locator("[data-fixture-button]");
			// The pane's frame can still be loading its page when the button first shows (a click on the document it
			// replaces is lost with it): press again until the page that stays has it.
			for (let tries = 0; tries < 3; tries++) {
				await big.click();
				if (await until("the click reached the larger page", () => big.innerText().catch(() => ""), (text) => text === "Clicked", 4_000).then(() => true, () => false)) break;
			}
			expect(await big.innerText()).toBe("Clicked");
			await bar.getByRole("button", { name: "Reload" }).click();
			await until("the page loaded again", () => big.innerText().catch(() => ""), (text) => text === "Try it", 15_000);
			const opened = alex.context().waitForEvent("page", T);
			await bar.getByRole("button", { name: "Open", exact: true }).click();
			const tab = await opened;
			await until("the address opened in a tab of its own", () => tab.url(), (url) => url === `${site.url}/article?web`);
			await tab.close();
			await pane(alex).getByRole("button", { name: /Close/ }).click();
			await pane(alex).waitFor({ state: "detached", ...T });
		}),
		60_000,
	);

	test(
		"a site that refuses frames shows a notice with Open; Show card goes back to the card for both",
		journey("webview-refused", both, async () => {
			// Back to the card first: the new block must not land under the page.
			await select(alex, page);
			await action(alex, page, "Show card").click();
			for (const who of both()) await until("the card is back", () => byId(who, page).locator("[data-link-view='web']").count(), (n) => n === 0);
			expect(await byId(alex, page).evaluate((el) => (el as HTMLElement).style.height)).toBe("auto");

			const denied = await addLink(`${site.url}/private`, "Refusing page");
			await until("the preview read the headers", () => stored(denied), (block) => block?.frameable === false, 15_000);
			await select(alex, denied);
			await action(alex, denied, "Show page").click();
			for (const who of both()) {
				const notice = byId(who, denied).locator("[data-web-notice]");
				await notice.waitFor(T);
				expect(await notice.innerText()).toContain("This site does not allow being shown inside other pages.");
				expect(await byId(who, denied).locator("iframe").count()).toBe(0);
			}
			await clearOfRequest(alex, denied);
			const opened = alex.context().waitForEvent("page", T);
			await byId(alex, denied).locator("[data-web-notice]").getByRole("button", { name: "Open", exact: true }).click();
			const tab = await opened;
			await until("the refusing page opened in a tab", () => tab.url(), (url) => url === `${site.url}/private`);
			await tab.close();
		}),
		60_000,
	);
});

test("the page views logged no errors", () => {
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
