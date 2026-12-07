/**
 * What several journeys share: opening the workspace canvas, pointing at
 * blocks on it, and keeping a picture when a test fails.
 */
import type { Locator, Page } from "@playwright/test";
import { type E2E, snapshotFailure, until, type Who } from "./harness.ts";

/** A block drawn on the canvas itself (not a tile inside a context or container). */
export const TOP = "[data-canvas-layer] > [data-bid]";
/** The workspace canvas once its document has arrived. */
export const CANVAS_READY = "[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]";

export const WIDE = { width: 1920, height: 1080 };

/** A page on the workspace's own document as a canvas (`/canvases/main`; the harness sends the bare address there for a canvas journey). */
export async function openCanvas(e2e: E2E, who: Who, viewport?: { width: number; height: number }): Promise<Page> {
	const context = await e2e.context(who, viewport);
	const page = await context.newPage();
	await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/canvases/main")}`, { waitUntil: "domcontentloaded" });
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
export async function userId(e2e: E2E, who: Who): Promise<string> {
	return (await e2e.api<{ user: { id: string } }>(who, "/v1/auth/me")).user.id;
}

/** Sets what one person may do in the seeded workspace. */
export async function setRole(e2e: E2E, who: Who, role: "viewer" | "editor"): Promise<void> {
	await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/share/members/${await userId(e2e, who)}`, { method: "PUT", json: { role } });
}

/**
 * "New project" in the sidebar: it goes to Home, where the start box asks what the project is for. Work that
 * starts from blocks on a board uses the board's own bar (`boardRequest`), which has the selection as its context.
 */
export async function newProject(page: Page): Promise<void> {
	await showProjects(page, "sidebar");
	await page.locator("[data-sidebar='left'] [data-new-project]").first().click();
	await page.locator("[data-view='home'] [data-composer='start']").first().waitFor({ timeout: 20_000 });
}

/** The work composer a project request lands in ("Write spec" on a spec block, a spec card, "New project from this"): Home's, the dock or the board's bar. */
export const requestComposer = (page: Page) => page.locator("[data-view='home'] [data-composer='start'], [data-work-dock='open'] [data-composer='start'], [data-board-request] [data-composer='start']").first();

/** The work composer of the board's bar: shown while blocks are selected (or after "R"). */
export const boardRequest = (page: Page) => page.locator("[data-board-request] [data-composer='start']");

/** What the work composer starts: the old request kinds, where "spec" is Work with "Create a spec first" on. */
export type WorkKind = "ask" | "work" | "spec" | "prototype" | "investigate";

/**
 * Sets a work composer (`[data-composer='start']`: the dock, Home's, the board's bar) to start `kind`: picks its mode and,
 * for Work, sets "Create a spec first" (on for "spec", off for "work").
 */
export async function workMode(composer: Locator, kind: WorkKind): Promise<void> {
	const mode = kind === "spec" ? "work" : kind;
	await pickMode(composer, mode);
	if (mode !== "work") return;
	const toggle = composer.locator("[data-composer-spec-first]");
	await toggle.waitFor({ timeout: 10_000 });
	const on = (await toggle.getAttribute("data-composer-spec-first")) === "on";
	if (on !== (kind === "spec")) await setSpecFirst(composer, kind === "spec");
	await composer.locator(`[data-composer-spec-first='${kind === "spec" ? "on" : "off"}']`).waitFor({ timeout: 10_000 });
}

/** Picks what a start composer starts, from its mode menu (the menu is drawn at the end of the page). */
export async function pickMode(composer: Locator, mode: string): Promise<void> {
	if ((await composer.locator("[data-composer-mode-now]").getAttribute("data-composer-mode-now")) === mode) return;
	if (mode === "investigate") {
		// Research has no row of its own in the menu (research is an Ask): its command still starts one.
		const text = composer.locator("[data-composer-text]");
		await text.fill("/investigate");
		await text.press("Enter");
	} else {
		await composer.locator("[data-composer-modes]").click();
		await composer.page().locator(`[role='menu'] [data-composer-mode='${mode}']`).click();
	}
	await composer.locator(`[data-composer-mode-now='${mode}']`).waitFor({ timeout: 10_000 });
}

/** Ticks or unticks "Write a spec first", Project's checkbox in the start composer's mode menu (the menu stays open on it). */
export async function setSpecFirst(composer: Locator, on: boolean): Promise<void> {
	if ((await composer.locator("[data-composer-spec-first]").getAttribute("data-composer-spec-first")) === (on ? "on" : "off")) return;
	await composer.locator("[data-composer-modes]").click();
	const item = composer.page().locator("[role='menu'] [data-composer-spec-first-item]");
	await item.click();
	await item.and(composer.page().locator(`[aria-checked='${on}']`)).waitFor({ timeout: 10_000 });
	await composer.page().keyboard.press("Escape");
}

/** The modes a start composer's menu offers, each as `mode:checked`, read from the open menu (closed again after). */
export async function modeList(composer: Locator): Promise<string[]> {
	await composer.locator("[data-composer-modes]").click();
	const items = composer.page().locator("[role='menu'] [data-composer-mode]");
	await items.first().waitFor({ timeout: 10_000 });
	const list = await items.evaluateAll((els) => els.map((el) => `${el.getAttribute("data-composer-mode")}:${el.getAttribute("aria-checked")}`));
	await composer.page().keyboard.press("Escape");
	await items.first().waitFor({ state: "detached", timeout: 10_000 });
	return list;
}

/** "Create an empty project", from the start composer's + menu. */
export async function createEmpty(composer: Locator): Promise<void> {
	await composer.locator("[data-composer-attach]").click();
	await composer.page().locator("[role='menu'] [data-composer-empty]").click();
}

/** "Add context" in the start composer's + menu: the workspace picker. */
export async function addContext(composer: Locator): Promise<void> {
	await composer.locator("[data-composer-attach]").click();
	await composer.page().locator("[role='menu'] [data-attach-from='context']").click();
}

/** Writes in a work composer and starts what it is set to (its primary button: "Start work", "Ask", "Investigate", …). */
export async function startFrom(composer: Locator, kind: WorkKind, text: string): Promise<void> {
	await composer.waitFor({ timeout: 15_000 });
	await workMode(composer, kind);
	await composer.locator("[data-composer-text]").fill(text);
	await composer.locator("[data-composer-submit]").click();
}

/** A new prototype's agent asks before its first round: the answers, in the chat beside its page. */
export async function answerPrototypeQuestions(page: Page): Promise<void> {
	const card = page.locator("[data-chat-questions='open']").first();
	await card.waitFor({ timeout: 60_000 });
	await card.locator("textarea").first().fill("The asset library, for the people who keep it tidy.");
	await card.locator("[role='radio']", { hasText: "Web" }).click();
	await card.locator("[role='radio']", { hasText: "No references, just start" }).click();
	await card.getByRole("button", { name: "Submit", exact: true }).click();
	await card.waitFor({ state: "detached", timeout: 30_000 });
}

/** An entry of the selection's "More" menu on a board: Pin to the sidebar, Frame, Show on sheet, Draft monitors. */
export async function selectionAction(page: Page, action: "pin-nav" | "frame" | "show-on-sheet" | "draft-monitors"): Promise<void> {
	await page.locator("[data-selection-more]").first().click();
	await page.locator(`[data-selection-menu] [data-bulk-action='${action}']`).click();
}

/**
 * Asks for something from the board's bar with what is selected as its context: picks the mode (a spec is Work with
 * "Create a spec first"), writes the request and starts it. There is no dialog: work and spec go to the new project's
 * page, a prototype is a block on the tab, an investigation a new tab.
 */
export async function requestFromBoard(page: Page, kind: "work" | "spec" | "prototype" | "investigate", text: string): Promise<void> {
	await startFrom(boardRequest(page), kind, text);
}

/** Home's start box: where New project (⌘J) and every "Start work" land. */
export const dock = (page: Page) => page.locator("[data-view='home'] [data-composer='start']");

/** New project with ⌘J (Control+J off a Mac): Home's start box opens with the draft, and takes the focus. */
export async function openDock(page: Page): Promise<Locator> {
	await page.keyboard.press("ControlOrMeta+j");
	const composer = dock(page);
	await composer.waitFor({ timeout: 15_000 });
	return composer;
}

/**
 * A project's page, from any of its views (Files, Git, Apps): the spec page while the spec is written or reviewed
 * (`[data-project-form='spec']`), the project page with its cards after that (`'project'`). An opened spec stays as it is.
 */
export async function projectPage(page: Page): Promise<void> {
	// Its work tabs, or a finished project's read-only page.
	await page.locator("[data-view='container'] [data-project-page]").first().waitFor({ timeout: 20_000 });
}

/** Which form the project's page has: `spec` (the spec is the page, with "Start work" at its foot) or `project` (the cards). */
export const projectForm = async (page: Page) => (await page.locator("[data-view='container'][data-project-form]").getAttribute("data-project-form")) as "spec" | "project";

/**
 * The project's spec in its editor (`[data-spec-pane]`). On the spec page it is the page itself; on the project page
 * it is opened from the Spec card ("Open the spec"), beside the cards on a wide page and over them otherwise.
 */
export async function openProjectSpec(page: Page): Promise<void> {
	await projectPage(page);
	const plan = page.locator("[data-project-tabs] a", { hasText: "Plan" });
	await plan.waitFor({ timeout: 15_000 });
	if ((await page.locator("[data-view='container']").getAttribute("data-project-view")) !== "plan") await plan.click();
	await page.locator("[data-project-panel='plan'] [data-spec-pane]").waitFor({ timeout: 15_000 });
}

/** Leaves the Plan tab for the first other tab. */
export async function closeProjectSpec(page: Page): Promise<void> {
	if ((await page.locator("[data-view='container']").getAttribute("data-project-view")) !== "plan") return;
	await page.locator("[data-project-tabs] a", { hasText: "Files" }).click();
	await page.locator("[data-project-panel='files']").waitFor({ timeout: 15_000 });
}

/** What the spec page's chat column had as tabs: the chat is always there now, and "context" is the Context tab. */
export async function specTab(page: Page, tab: "chat" | "context"): Promise<void> {
	if (tab === "context") {
		await page.locator("[data-project-attached-count]").click();
		await page.locator("[data-project-context]").waitFor({ timeout: 15_000 });
	} else await page.locator("[data-project-tabs] a", { hasText: "Plan" }).click();
}

/** A new canvas of the seeded workspace, and its address: the page whose chat is a column of its own, with tabs, list, collapse and minimise. */
export async function canvasChatPath(e2e: E2E, who: Who = "alex", name = "Chats"): Promise<string> {
	const made = await e2e.api<{ id: string }>(who, `/v1/workspaces/${e2e.seeded.workspace!.id}/sheets`, { json: { name } });
	return `/:org/w/:workspace/canvases/${made.id}`;
}

/** A new direct project, not started, for a journey about its chat: a project is where a conversation lives now. */
export async function chatProject(e2e: E2E, who: Who, title = "A conversation"): Promise<{ id: string; slug: string; chatId: string }> {
	return e2e.api(who, `/v1/workspaces/${e2e.seeded.workspace!.id}/containers`, { json: { instructions: title, title, flow: "direct", start: false, blockIds: [] } });
}

/** Opens a project's page at its address. */
export async function gotoProject(e2e: E2E, page: Page, slug: string, query = ""): Promise<void> {
	await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${slug}${query}`, { waitUntil: "domcontentloaded" });
	await projectPage(page);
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

/** The canvases as tabs: on the strip along the bottom of a canvas, or on a phone the row above the tools. */
export const SHEET_TABS = ":is([data-board-dock], [data-board-tabs-row]) [data-sheet-tabs]";

/**
 * Back to the workspace's own document as a canvas from anywhere in it: the palette's "Go to the canvas" (in the app,
 * no reload, so what lives only in memory, like a chat's draft, stays), then its tab ("Main") on the strip.
 */
export async function toWorkspaceCanvas(page: Page): Promise<void> {
	if (!(await page.locator(`${SHEET_TABS} [data-sheet-tab='first'] [role='tab']`).count())) await viaPalette(page, "Go to the canvas");
	await page.locator(`${SHEET_TABS} [data-sheet-tab='first'] [role='tab']`).first().click();
	await page.waitForSelector("[data-view='canvas'][data-sheet='first'] [data-canvas][data-sync='synced'] [data-bid]", { state: "attached", timeout: 15_000 });
}

/**
 * `"projects"` (the default): the page of all projects (`<base>/projects`), where the open projects, the merge queue and
 * the done ones are listed (rows `[data-container-row]`), so this leaves the page it was called on.
 * `"sidebar"`: the sidebar, shown again when it was hidden, or the drawer behind ☰ on a narrow window and a phone.
 */
export async function showProjects(page: Page, section: "projects" | "sidebar" = "projects"): Promise<void> {
	if (section === "projects") {
		await page.locator("[data-sidebar='left'], [data-sidebar-open]").first().waitFor({ timeout: 20_000 });
		if (!(await page.locator("[data-view='projects']").count())) await openProjectsPage(page);
		await page.locator("[data-view='projects'] [data-projects-list]").waitFor({ timeout: 20_000 });
		return;
	}
	const sidebar = page.locator("[data-sidebar='left']").first();
	// Right after a load neither is there yet: wait for the one or the other before deciding.
	await page.locator("[data-sidebar='left'], [data-sidebar-open]").first().waitFor({ timeout: 20_000 });
	if (!(await sidebar.count())) await page.locator("[data-sidebar-open]").click();
	await sidebar.waitFor({ timeout: 20_000 });
}

/** The page of all projects, from the palette. */
export async function openProjectsPage(page: Page): Promise<void> {
	await viaPalette(page, "Go to projects");
}

/**
 * What the sidebar lists of a kind. "projects" is its Active section: the open projects, rows `[data-nav-doc]`.
 * "resources" is the Files page's list of every resource (the sidebar no longer lists them): rows `[data-file-list-row]`.
 */
export async function sidebarView(page: Page, view: "projects" | "resources"): Promise<Locator> {
	if (view === "resources") return filesList(page);
	await showProjects(page, "sidebar");
	const active = page.locator("[data-sidebar='left'] [data-nav-kind-section='active']").first();
	await active.waitFor({ timeout: 20_000 });
	return active;
}

/**
 * Every resource of a kind ("docs", "prototypes", "canvases", "repos", "research"; "recent" is all of them), on the Files
 * page's list, every row shown. Its rows are `[data-file-list-row='<kind>:<id>']`.
 */
export async function resourcesFolder(page: Page, folder: "recent" | "docs" | "prototypes" | "canvases" | "repos" | "research"): Promise<Locator> {
	const list = await filesList(page);
	const filter = { recent: "all", docs: "doc", prototypes: "prototype", canvases: "sheet", repos: "repo", research: "all" }[folder];
	const chip = list.locator(`[data-files-filter='${filter}']`);
	if (await chip.count()) await chip.click();
	const all = list.getByRole("button", { name: /^Show all / });
	if (await all.count()) await all.click();
	return list;
}

/** The Files page's list of every resource, from the sidebar's Files place. */
/** The workspace's docs and prototypes, from the API (the sidebar no longer lists them). */
export async function libraryOf(e2e: E2E): Promise<{ docs: { id: string; title: string }[]; prototypes: { id: string; title: string }[] }> {
	return e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/library`);
}

/**
 * Puts these (doc, prototype, research, project; the last one given is the latest) in alex's Recents in place of what
 * was there, and returns the sidebar's Recents section on `page` (reloaded so the list is read): its rows are
 * `[data-nav-doc='recent:<id>']`, rows a drag can start from and drop onto, beside whatever page is open. Recents lists
 * five, so give at most five; opening other things later pushes these out again. The sidebar has no Pinned section any
 * more (pins are the Pinned page's cards): a sidebar row to drag from or open a menu on is a Recents row.
 *
 * The page saves a visit a moment after it opens something, and sends what is still waiting as it unloads: written
 * while the page is open, the list could be overwritten by that save. So the page waits on a blank page (nothing of the
 * app left to write) until the account's list has stopped changing, and only then is the list written and the page
 * opened again where it was.
 */
export async function recentRows(e2e: E2E, page: Page, items: { kind: "doc" | "prototype" | "research" | "project"; id: string; label: string }[]): Promise<Locator> {
	const workspace = e2e.seeded.workspace!.id;
	const now = Date.now();
	const recent = items
		.map((item, at) => {
			const when = new Date(now - (items.length - at) * 1000).toISOString();
			return { kind: item.kind, id: item.id, workspace, title: item.label, at: when, count: 1, since: when };
		})
		.reverse();
	const at = page.url();
	await page.goto("about:blank");
	const saved = async () => JSON.stringify((await e2e.api<{ preferences: { recent?: unknown } }>("alex", "/v1/auth/me/preferences")).preferences.recent ?? null);
	let last = await saved();
	await until("the page's last visit is saved", async () => {
		await new Promise((resolve) => setTimeout(resolve, 800));
		const now = await saved();
		const still = now === last;
		last = now;
		return still;
	}, Boolean);
	await e2e.api("alex", "/v1/auth/me/preferences", { method: "PATCH", json: { recent } });
	await page.goto(at, { waitUntil: "domcontentloaded" });
	await showProjects(page, "sidebar");
	const section = page.locator("[data-sidebar='left'] [data-nav-kind-section='recent']").first();
	await section.waitFor({ timeout: 20_000 });
	if ((await section.getAttribute("data-folded")) !== null) await section.locator("[data-nav-section-fold='recent']").first().click();
	for (const item of items) await section.locator(`[data-nav-doc='recent:${item.id}']`).waitFor({ timeout: 20_000 });
	return section;
}

/**
 * Opens these docs on `page` (the last one given is the latest) and returns the sidebar's Recents section: its rows are
 * `[data-nav-doc='recent:<id>']`, rows a drag can start from and drop onto, beside whatever page is open next. Recents
 * lists five: opening more things pushes these out again. Waits until the account has the visits, so a reload keeps them.
 */
export async function recentsSection(e2e: E2E, page: Page, docs: { id: string }[]): Promise<Locator> {
	const base = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
	const section = page.locator("[data-sidebar='left'] [data-nav-kind-section='recent']").first();
	for (const doc of docs) {
		await page.goto(`${base}/docs/${encodeURIComponent(doc.id)}`, { waitUntil: "domcontentloaded" });
		await page.locator(`[data-doc-page='${doc.id}']`).waitFor({ timeout: 20_000 });
		await showProjects(page, "sidebar");
		await section.locator(`[data-nav-doc='recent:${doc.id}']`).waitFor({ timeout: 20_000 });
	}
	await until(
		"the visits are kept",
		() => e2e.api<{ preferences: { recent?: { id: string }[] } }>("alex", "/v1/auth/me/preferences"),
		({ preferences }) => docs.every((doc) => preferences.recent?.some((item) => item.id === doc.id)),
		20_000,
	);
	return section;
}

export async function filesList(page: Page): Promise<Locator> {
	const list = page.locator("[data-view='everything'] [data-files-list]").first();
	if (!(await list.count())) {
		// The sidebar's Everything place (in the drawer on a narrow window or a phone).
		await showProjects(page, "sidebar");
		await page.locator("[data-sidebar='left'] [data-sidebar-nav='everything']").first().click();
	}
	await list.waitFor({ timeout: 20_000 });
	return list;
}

/** A new doc from the sidebar: More in workspace, New doc. */
export async function newDocFromSidebar(page: Page): Promise<void> {
	await (await moreItem(page, "new-doc")).click();
}

/**
 * The open projects ("projects": the sidebar's Active section, rows `[data-nav-doc]`), or every resource of a kind on
 * the Files page (rows `[data-file-list-row]`).
 */
export async function navSection(page: Page, section: "docs" | "prototypes" | "projects" | "canvases"): Promise<Locator> {
	if (section === "projects") return sidebarView(page, "projects");
	return resourcesFolder(page, section);
}

/**
 * The workspace's Files page (`<base>/files`), from the palette (in the app, no reload), and its tree: the page opens
 * on the list of every resource, and "Browse folders" shows the tree. A page of its own, so this leaves the page it was
 * called on (the draft stays). Rows are `[data-file-row='<path>'] [role='treeitem']`; a file deeper down is found with
 * `findInFiles`.
 */
export async function openFilesPage(page: Page): Promise<Locator> {
	const tree = page.locator("[data-view='everything'] [data-workbench-tree]").first();
	if (!(await tree.count())) {
		await viaPalette(page, "Go to Everything");
		await page.locator("[data-view='everything'] [data-files-browse]").click({ timeout: 20_000 });
	}
	await tree.locator("[role='treeitem']").first().waitFor({ timeout: 20_000 });
	return tree;
}

/** "Find a file" on the Files page: the hits of the workspace's own files for what is typed, as the list shows them. */
export async function findInFiles(page: Page, query: string): Promise<Locator> {
	const finder = page.locator("[data-view='everything'] [data-file-finder]").first();
	await finder.getByRole("combobox").fill(query);
	const hits = finder.getByRole("group", { name: "Workspace files" }).getByRole("option");
	await hits.first().waitFor({ timeout: 20_000 });
	return hits;
}

/**
 * A command of the palette (the sidebar's search, ⌘K), by its title: "Go to Everything", "Go to monitors". The places that
 * are not rows of the sidebar are reached this way, without leaving the app.
 */
export async function viaPalette(page: Page, command: string): Promise<void> {
	const palette = page.getByRole("dialog", { name: "Search and run" });
	// Pressed once the page has its keys: right after a load the palette may not be listening yet, so it is pressed again.
	for (let tries = 0; tries < 5 && !(await palette.count()); tries++) {
		await page.keyboard.press("ControlOrMeta+k");
		await palette.waitFor({ timeout: 2_000 }).catch(() => {});
	}
	const search = palette.getByRole("combobox", { name: /^Search / });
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

/** A row of More in workspace (the ⋯ beside Workspace settings), by its id: "settings", "people", "insights", "feedback", "history", "repositories", "new-doc", "new-canvas", … */
export async function moreItem(page: Page, id: string): Promise<Locator> {
	await showProjects(page, "sidebar");
	const item = page.locator(`[data-more-item='${id}']`);
	if (!(await item.count())) await page.locator("[data-sidebar='left'] [data-sidebar-more]").first().click();
	await item.waitFor({ timeout: 10_000 });
	return item;
}

/** Opens a doc from the Files page's list (the first, or the one with that title), and waits for its page. */
export async function openDoc(page: Page, title?: string): Promise<void> {
	const list = await resourcesFolder(page, "docs");
	const rows = list.locator("[data-file-list-row^='doc:']", title ? { hasText: title } : undefined);
	await rows.first().locator("a").first().click({ timeout: 20_000 });
	await page.waitForSelector("[data-doc-page] [data-doc-body] .paper-doc", { timeout: 20_000 });
}

/** The bare address is Home; a canvas journey's browser goes on to the canvas by the harness. Kept for the journeys that make their own context. */
export async function rememberCanvas(_e2e: E2E, _context: unknown, _who: Who): Promise<void> {}

/** Opens what the floating next-step bar keeps behind its "…", unless it is open. */
export async function openNextStep(page: Page): Promise<void> {
	if ((await page.locator("[data-next-panel]").count()) === 0) await page.locator("[data-next-more] button").click();
	await page.locator("[data-next-panel]").waitFor({ timeout: 10_000 });
}

/**
 * A button of the floating next-step bar by its name, on the bar or behind its "…": what is done with it first opens
 * the "…" when the button is not on the bar.
 */
export function nextButton(page: Page, name: string): Locator {
	const button = page.locator("[data-next-floating]").getByRole("button", { name, exact: true });
	return new Proxy(button, {
		get(target, prop) {
			const value = Reflect.get(target, prop) as unknown;
			if (typeof value !== "function" || prop === "count") return typeof value === "function" ? value.bind(target) : value;
			return async (...args: unknown[]) => {
				if ((await target.count()) === 0 && (await page.locator("[data-next-more]").count()) > 0) await openNextStep(page);
				return (value as (...a: unknown[]) => unknown).apply(target, args);
			};
		},
	});
}
