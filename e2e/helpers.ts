/**
 * What several journeys share: opening the workspace canvas, pointing at
 * blocks on it, and keeping a picture when a test fails.
 */
import type { Locator, Page } from "@playwright/test";
import { type E2E, snapshotFailure, type Who } from "./harness.ts";

/** A block drawn on the canvas itself (not a tile inside a context or container). */
export const TOP = "[data-canvas-layer] > [data-bid]";
/** The project's main canvas (the Canvas app, `/<org>/<KEY>/canvas`) once its document has arrived. */
export const CANVAS_READY = "[data-canvas-app] [data-canvas][data-sync='synced'] [data-bid]";

export const WIDE = { width: 1920, height: 1080 };

/**
 * The seeded project's main canvas in the Canvas app. It opens at the old address (`/w/<workspace>/canvases/main`),
 * which redirects to `/<org>/<KEY>/canvas` (A77), so the journey follows the redirect too.
 */
export async function openCanvas(e2e: E2E, who: Who, viewport?: { width: number; height: number }): Promise<Page> {
	const context = await e2e.context(who, viewport);
	const page = await context.newPage();
	await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/canvases/main")}`, { waitUntil: "domcontentloaded" });
	try {
		await page.waitForSelector(CANVAS_READY, { state: "attached", timeout: 20_000 });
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
			// In the middle of its pane: not above the fold, under the tabs, nor under the floating next step.
			last.parentElement?.scrollIntoView({ block: "center" });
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
async function userId(e2e: E2E, who: Who): Promise<string> {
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
 * A command of the palette (the sidebar's search, ⌘K), by its title: "Go to Everything", "Go to monitors". The places that
 * are not rows of the sidebar are reached this way, without leaving the app.
 */
export async function viaPalette(page: Page, command: string): Promise<void> {
	const palette = page.locator(".p-palette[role='dialog']");
	// Pressed once the page has its keys: right after a load the palette may not be listening yet, so it is pressed again.
	for (let tries = 0; tries < 5 && !(await palette.count()); tries++) {
		await page.keyboard.press("ControlOrMeta+k");
		await palette.waitFor({ timeout: 2_000 }).catch(() => {});
	}
	const search = palette.getByRole("combobox");
	await search.waitFor({ timeout: 10_000 });
	await search.fill(command);
	await palette.locator("[role='option']", { hasText: command }).first().click();
	await palette.waitFor({ state: "detached", timeout: 10_000 });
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

/**
 * The seeded project as the new routes name it: its id (the workspace's) and its key, the `[scope]` of
 * `/<org>/<KEY>/…`. Read from the project home, which is what the page itself reads.
 */
export async function seededProject(e2e: E2E): Promise<{ id: string; key: string; name: string }> {
	const id = e2e.seeded.workspace!.id;
	const home = await e2e.api<{ project: { key: string | null; name: string } }>("alex", `/v1/projects/${id}/home`);
	if (!home.project.key) throw new Error("the seeded project has no key, so it has no /<org>/<KEY> pages");
	return { id, key: home.project.key, name: home.project.name };
}

/** Opens a page of a scope (`/<org>/<scope><rest>`: `""` for its home, `/items`, `/docs/<doc>`, …). */
export async function gotoScope(e2e: E2E, page: Page, scope: string, rest = ""): Promise<void> {
	await page.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/${scope}${rest}`, { waitUntil: "domcontentloaded" });
}

/** Makes an item in a project through the API; returns its id and key (`KEY-n`). */
export async function makeItem(e2e: E2E, project: string, title: string): Promise<{ id: string; key: string }> {
	return e2e.api<{ id: string; key: string }>("alex", `/v1/projects/${project}/items`, { json: { title } });
}

/**
 * A tab of the shell's right panel ("Ask", "Chat", "Inspector", "Activity", "Comments"), opened: the panel opens first
 * when it is closed. The object's tabs show once the page has told the panel what it is about, so this waits for them.
 */
export async function panelTab(page: Page, name: string): Promise<Locator> {
	const panel = page.locator("[data-mount='right-panel']");
	const toggle = page.locator("[data-shell='panel-toggle']").first();
	await toggle.waitFor({ timeout: 20_000 });
	if ((await toggle.getAttribute("aria-pressed")) !== "true") await toggle.click();
	const tab = panel.getByRole("tab", { name, exact: true });
	await tab.waitFor({ timeout: 20_000 });
	if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
	return panel;
}

/**
 * A prototype bundle (`.yard/prototypes/<name>.yproto`) in a project, made through the API, with one round of two
 * screens (a page and a picture each) so the player has something to play. `madeBy` names the item it was made in.
 */
export async function makePrototype(e2e: E2E, project: string, title: string, opts: { madeBy?: string } = {}): Promise<{ id: string; name: string; path: string }> {
	const made = await e2e.api<{ id: string; name: string; path: string }>("alex", `/v1/projects/${project}/objects`, { json: { kind: "proto", title, ...(opts.madeBy ? { madeBy: opts.madeBy } : {}) } });
	const put = async (path: string, content: string) => {
		const res = await e2e.api<{ ok: boolean; errors?: unknown }>("alex", `/v1/objects/${made.id}/file?path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });
		if (!res.ok) throw new Error(`${path} was not written: ${JSON.stringify(res)}`);
	};
	const screens = ["home", "settings"];
	for (const s of screens) {
		await put(`round-1/${s}.html`, `<!doctype html><title>${title}</title><h1>${title}: ${s}</h1>\n`);
		await put(`round-1/${s}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#eef"/><text x="20" y="40">${s}</text></svg>\n`);
	}
	const clips = screens.map((s, i) => ({ id: s, kind: "html", src: `round-1/${s}.html`, image: `round-1/${s}.svg`, name: s[0]!.toUpperCase() + s.slice(1), startMs: i * 5000, durationMs: 5000 }));
	// The rest of what the API wrote (where it was made, its sources) is kept.
	const was = JSON.parse((await e2e.api<{ content: string }>("alex", `/v1/objects/${made.id}/file?path=prototype.json`)).content) as Record<string, unknown>;
	await put("prototype.json", JSON.stringify({ ...was, schema: "yard/proto@2", title, rounds: [{ round: 1, tracks: [{ id: "screen", kind: "screen", name: "Screens", clips }] }] }, null, 2));
	// The app names a bundle without its suffix: `/prototypes/<name>`.
	return { ...made, name: made.name.replace(/\.yproto$/, "") };
}
