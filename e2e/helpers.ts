/**
 * What several journeys share: opening the workspace canvas, pointing at
 * blocks on it, and keeping a picture when a test fails.
 */
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { type E2E, snapshotFailure, type Who } from "./harness.ts";

/** A block drawn on the canvas itself (not a tile inside a context or container). */
export const TOP = "[data-canvas-layer] > [data-bid]";
/** The workspace canvas once its document has arrived. */
export const CANVAS_READY = "[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]";

export const WIDE = { width: 1920, height: 1080 };

/**
 * The bare workspace address opens the place a person visited last in this browser, and Home for a browser that has
 * none (the harness forgets it on every load). This browser remembers the workspace's own document for `who`, on every
 * load, so the bare address (a reload, a `goto`) stays on its canvas, as it does for a person who works there.
 */
export async function rememberCanvas(e2e: E2E, context: BrowserContext, who: Who): Promise<void> {
	await context.addInitScript((key) => {
		try {
			const places = JSON.parse(localStorage.getItem("yard:last-place") ?? "{}") as Record<string, string>;
			localStorage.setItem("yard:last-place", JSON.stringify({ ...places, [key]: "" }));
		} catch {
			// A document without storage (a sandboxed frame): nothing to remember.
		}
	}, `${await userId(e2e, who)}:${e2e.seeded.workspace!.id}`);
}

/** A page on the workspace canvas, at the bare workspace address (`rememberCanvas`). */
export async function openCanvas(e2e: E2E, who: Who, viewport?: { width: number; height: number }): Promise<Page> {
	const context = await e2e.context(who, viewport);
	await rememberCanvas(e2e, context, who);
	const page = await context.newPage();
	await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`, { waitUntil: "domcontentloaded" });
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
 * "New project" on the Projects page: it goes to Home, where the work composer asks what the project is for. Work that
 * starts from blocks on a board uses the board's own bar (`boardRequest`), which has the selection as its context.
 */
export async function newProject(page: Page): Promise<void> {
	await showProjects(page);
	await page.locator("[data-view='projects'] [data-new-project] button").click();
	await page.locator("[data-view='home'] [data-composer='work']").first().waitFor({ timeout: 20_000 });
}

/** The work composer of the board's bar: shown while blocks are selected (or after "R"). */
export const boardRequest = (page: Page) => page.locator("[data-board-request] [data-composer='work']");

/** What the work composer starts: the old request kinds, where "spec" is Work with "Create a spec first" on. */
export type WorkKind = "ask" | "work" | "spec" | "prototype" | "investigate" | "goal";

/**
 * Sets a work composer (`[data-composer='work']`: the dock, Home's, the board's bar) to start `kind`: picks its mode and,
 * for Work, sets "Create a spec first" (on for "spec", off for "work").
 */
export async function workMode(composer: Locator, kind: WorkKind): Promise<void> {
	const mode = kind === "spec" ? "work" : kind;
	await composer.locator(`[data-composer-mode='${mode}']`).click();
	if (mode !== "work") return;
	const toggle = composer.locator("[data-composer-spec-first]");
	await toggle.waitFor({ timeout: 10_000 });
	const on = (await toggle.getAttribute("data-composer-spec-first")) === "on";
	if (on !== (kind === "spec")) await toggle.getByRole("switch").click();
	await composer.locator(`[data-composer-spec-first='${kind === "spec" ? "on" : "off"}']`).waitFor({ timeout: 10_000 });
}

/** Writes in a work composer and starts what it is set to (its primary button: "Start work", "Ask", "Investigate", …). */
export async function startFrom(composer: Locator, kind: WorkKind, text: string): Promise<void> {
	await composer.waitFor({ timeout: 15_000 });
	await workMode(composer, kind);
	await composer.locator("[data-composer-text]").fill(text);
	await composer.locator("[data-composer-submit]").click();
}

/** An entry of the selection's "More" menu on a board: Pin to the sidebar, Frame, Show on sheet, Draft monitors. */
export async function selectionAction(page: Page, action: "pin-nav" | "frame" | "show-on-sheet" | "draft-monitors"): Promise<void> {
	await page.locator("[data-selection-more]").first().click();
	await page.locator(`[data-selection-action='${action}']`).click();
}

/**
 * Asks for something from the board's bar with what is selected as its context: picks the mode (a spec is Work with
 * "Create a spec first"), writes the request and starts it. There is no dialog: work and spec go to the new project's
 * page, a prototype is a block on the tab, an investigation a new tab.
 */
export async function requestFromBoard(page: Page, kind: "work" | "spec" | "prototype" | "investigate", text: string): Promise<void> {
	await startFrom(boardRequest(page), kind, text);
}

/** The floating work composer (⌘J, "Start work"), open. */
export const dock = (page: Page) => page.locator("[data-work-dock='open'], [data-work-dock='sheet']").locator("[data-composer='work']");

/** Opens the floating work composer with ⌘J (Control+J off a Mac) and waits for it. */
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
	// The page itself (also a finished project's, read-only), or a view with its way back to the page.
	await page.locator("[data-view='container'] :is([data-project-page], [data-view-tab='page'])").first().waitFor({ timeout: 20_000 });
	if (await page.locator("[data-view='container'] [data-view-tab='page']").count()) await page.locator("[data-view='container'] [data-view-tab='page']").click();
	await page.locator("[data-view='container'] [data-project-page]").waitFor({ timeout: 15_000 });
}

/** Which form the project's page has: `spec` (the spec is the page, with "Start work" at its foot) or `project` (the cards). */
export const projectForm = async (page: Page) => (await page.locator("[data-view='container'][data-project-form]").getAttribute("data-project-form")) as "spec" | "project";

/**
 * The project's spec in its editor (`[data-spec-pane]`). On the spec page it is the page itself; on the project page
 * it is opened from the Spec card ("Open the spec"), beside the cards on a wide page and over them otherwise.
 */
export async function openProjectSpec(page: Page): Promise<void> {
	await projectPage(page);
	if ((await projectForm(page)) === "spec") {
		await page.locator("[data-spec-page] [data-spec-pane]").waitFor({ timeout: 15_000 });
		return;
	}
	// An address that asks for the spec (`?open=spec`) opens it by itself, a moment after the page is there.
	const asked = /[?&]open=(spec|plan)/.test(page.url());
	if (!asked && !(await page.locator("[data-spec-opened]").count())) await page.locator("[data-project-card='spec'] [data-spec-open]").click();
	await page.locator("[data-spec-opened] [data-spec-pane]").waitFor({ timeout: 15_000 });
}

/** Puts the opened spec away, so the project page's cards are all there is. Nothing to do on the spec page: there the spec is the page. */
export async function closeProjectSpec(page: Page): Promise<void> {
	if (!(await page.locator("[data-spec-opened]").count())) return;
	await page.locator("[data-spec-opened] [data-spec-close]").click();
	await page.locator("[data-spec-opened]").waitFor({ state: "detached", timeout: 15_000 });
}

/** A tab of the spec page's chat column: the chat, or "Context N" (the linked blocks and the repositories). */
export async function specTab(page: Page, tab: "chat" | "context"): Promise<void> {
	await page.locator(`[data-chat-pin-tabs] [data-chat-pin-tab='${tab}']`).click();
	if (tab === "context") await page.locator("[data-chat-pin-context]").waitFor({ timeout: 15_000 });
	else await page.locator("[data-chat-pin-context]").waitFor({ state: "detached", timeout: 15_000 });
}

/** Opens a project's page at its address (projects are not rows of the sidebar: they are listed on the Projects page). */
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
 * `"projects"` (the default): the Projects page (`<base>/projects`), where the open projects, the merge queue and the
 * done ones are listed (rows `[data-container-row]`). It is a page of its own now, so this leaves the page it was called on.
 * `"sidebar"`: the sidebar's list beside the rail of places, shown again when it was hidden (the choice is kept per
 * browser), or the drawer behind ☰ in the top bar on a narrow window and a phone.
 */
export async function showProjects(page: Page, section: "projects" | "sidebar" = "projects"): Promise<void> {
	const width = page.viewportSize()?.width ?? 1440;
	if (section === "projects") {
		if (!(await page.locator("[data-view='projects']").count())) {
			await openProjectsPage(page);
		}
		await page.locator("[data-view='projects'] [data-projects-list]").waitFor({ timeout: 20_000 });
		return;
	}
	if (width < 900) {
		if (!(await page.locator("[data-projects-panel='drawer']").count())) await page.locator("[data-sidebar-open]").click();
		await page.locator("[data-projects-panel='drawer']").waitFor({ timeout: 20_000 });
		return;
	}
	const panel = page.locator("[data-projects-panel]").first();
	await panel.waitFor({ timeout: 20_000 });
	// The list is hidden: its "Show the list" button is for the keyboard and screen readers, so it is pressed by its event.
	if ((await panel.getAttribute("data-projects-panel")) === "rail") await panel.getByRole("button", { name: "Show the list" }).dispatchEvent("click");
	await page.locator("[data-projects-panel='open']").waitFor({ timeout: 20_000 });
}

/** The Projects page: it has no row in the sidebar any more, the palette's "Go to projects" goes there. */
export async function openProjectsPage(page: Page): Promise<void> {
	await viaPalette(page, "Go to projects");
}

/**
 * A kind of the Library's list ("docs", "prototypes", "canvases"), unfolded and showing every row (its chip picked), or
 * Work's list of open projects ("projects", grouped by what they wait for). Going there opens the place's page when
 * its list is not the one shown. Its rows are `[data-nav-doc]`.
 */
/** A new doc from the sidebar: the Library's "+" menu, New doc (the Library list is shown first when another place's is). */
export async function newDocFromSidebar(page: Page): Promise<void> {
	await showProjects(page, "sidebar");
	const sidebar = page.locator("[data-sidebar='left']").first();
	const library = sidebar.locator("[data-place-list='library']");
	if (!(await library.count())) await sidebar.locator("[data-rail-place='library']").first().click();
	await library.locator("[data-place-list-add] button").first().click();
	await page.getByRole("menuitem", { name: "New doc" }).click();
}

export async function navSection(page: Page, section: "docs" | "prototypes" | "projects" | "canvases"): Promise<Locator> {
	await showProjects(page, "sidebar");
	const sidebar = page.locator("[data-sidebar='left']").first();
	const place = section === "projects" ? "work" : "library";
	// On the Files view the list keeps the Library's rows under "From the Library", so a file is dropped on one without leaving.
	const files = sidebar.locator("[data-place-list='files'] [data-nav-kind-section='library']");
	if (place === "library" && (await files.count())) {
		if ((await files.getAttribute("data-folded")) !== null) await files.locator("[data-nav-section-fold='library']").first().click();
		await sidebar.locator("[data-place-list='files'] [data-nav-kind-section='library']:not([data-folded])").waitFor({ timeout: 10_000 });
		return files;
	}
	const list = sidebar.locator(`[data-place-list='${place}']`);
	if (!(await list.count())) {
		await sidebar.locator(`[data-rail-place='${place}']`).first().click();
		// In a drawer, going to a place closes it: it is opened again on that place's list.
		if ((page.viewportSize()?.width ?? 1440) < 900) {
			await page.locator("[data-projects-drawer]").waitFor({ state: "detached", timeout: 20_000 });
			await showProjects(page, "sidebar");
		}
	}
	const shown = page.locator("[data-sidebar='left']").first().locator(`[data-place-list='${place}']`);
	await shown.waitFor({ timeout: 20_000 });
	if (section === "projects") {
		// Drafts start folded: every group of Work's list is unfolded, so each open project has a row.
		for (const fold of await list.locator("[data-nav-kind-section][data-folded] [data-nav-section-fold]").all()) await fold.click();
		return list;
	}
	const chip = list.locator(`[data-place-list-chip='${section}']`);
	if ((await chip.getAttribute("aria-pressed")) !== "true") await chip.click();
	const box = sidebar.locator(`[data-nav-kind-section='${section}']`);
	await box.waitFor({ timeout: 20_000 });
	if ((await box.getAttribute("data-folded")) !== null) await box.locator(`[data-nav-section-fold='${section}']`).first().click();
	await sidebar.locator(`[data-nav-kind-section='${section}']:not([data-folded])`).waitFor({ timeout: 10_000 });
	return box;
}

/**
 * The workspace's Files page (`<base>/files`), from "Files" at the top of the sidebar, and its tree. It took the place
 * of the Files panel: it is a page of its own, so this leaves the page it was called on (the Start work dock stays).
 * Rows are `[data-file-row='<path>'] [role='treeitem']`; a file deeper down is found with `findInFiles`.
 */
export async function openFilesPage(page: Page): Promise<Locator> {
	const tree = page.locator("[data-view='files'] [data-workbench-tree]").first();
	if (!(await tree.count())) {
		await showProjects(page, "sidebar");
		await page.locator("[data-sidebar='left'] [data-sidebar-nav='files']").first().click();
	}
	await tree.locator("[role='treeitem']").first().waitFor({ timeout: 20_000 });
	return tree;
}

/** "Find a file" on the Files page: the hits of the workspace's own files for what is typed, as the list shows them. */
export async function findInFiles(page: Page, query: string): Promise<Locator> {
	const finder = page.locator("[data-view='files'] [data-file-finder]").first();
	await finder.getByRole("combobox").fill(query);
	const hits = finder.getByRole("group", { name: "Workspace files" }).getByRole("option");
	await hits.first().waitFor({ timeout: 20_000 });
	return hits;
}

/**
 * A command of the palette (the top bar's search), by its title: "Go to files", "Go to monitors". The places that are
 * not rows of the sidebar are reached this way, without leaving the app.
 */
export async function viaPalette(page: Page, command: string): Promise<void> {
	const palette = page.getByRole("dialog", { name: "Command palette" });
	if (!(await palette.count())) await page.locator("[data-top-search]:visible").first().click();
	const search = palette.getByRole("combobox", { name: "Search commands" });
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

/** Opens a doc from the workspace's Docs page (the first, or the one with that title), going there first, and waits for its page. */
export async function openDoc(page: Page, title?: string): Promise<void> {
	if (!(await page.locator("[data-section-overview='docs']").count())) {
		const url = new URL(page.url());
		await page.goto(`${url.origin}${url.pathname.match(/^\/[^/]+\/w\/[^/]+/)![0]}/docs`);
	}
	const cards = page.locator("[data-section-overview='docs'] [data-overview-card]", title ? { hasText: title } : undefined);
	await cards.first().locator("a").first().click({ timeout: 20_000 });
	await page.waitForSelector("[data-doc-page] [data-doc-body] .paper-doc", { timeout: 20_000 });
}
