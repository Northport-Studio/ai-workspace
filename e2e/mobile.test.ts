import { afterAll, beforeAll, expect, test } from "bun:test";
import type { CDPSession, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { boxOf, journey, modeList, selectionOf, viaPalette, viewOf, workMode } from "./helpers.ts";

/**
 * The main loop on a phone (390×844, a touch screen): sign in, open the workspace, ask from the work composer of a
 * tab's list, pan and select with a finger, the sidebar as a drawer, the open tabs scrolling sideways, the Projects page
 * (from the palette), a project in the drawer's list (its page is another journey's subject), talk to the agent in the
 * chat sheet, Home, Files, the other places from More and the workspace settings from the switcher, and turn the phone
 * on its side.
 */
let e2e: E2E;
let page: Page | undefined;

beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 15_000 };
const PHONE = { width: 390, height: 844 };
const BOARD_READY = "[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]";

/** One finger, through the browser's touch input (as a phone sends it): pointer events with `pointerType: "touch"`. */
async function finger(cdp: CDPSession, path: { x: number; y: number }[], holdMs = 0) {
	const [first, ...rest] = path;
	await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: first!.x, y: first!.y }] });
	if (holdMs) await new Promise((r) => setTimeout(r, holdMs));
	for (const point of rest) {
		await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: point.x, y: point.y }] });
		await new Promise((r) => setTimeout(r, 16));
	}
	await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** `steps` points from `from` to `to`. */
const line = (from: { x: number; y: number }, to: { x: number; y: number }, steps = 10) => Array.from({ length: steps + 1 }, (_, i) => ({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }));

/** A point of empty board (nothing on it but the board) from which a swipe by `dx`, `dy` stays inside `area`. */
async function emptyPoint(p: Page, area: { x: number; y: number; width: number; height: number }, dx: number, dy: number): Promise<{ x: number; y: number }> {
	const found = await p.evaluate(
		([ax, ay, aw, ah, dx, dy]) => {
			for (let y = ay! + 20; y < ay! + ah! - 20; y += 16)
				for (let x = ax! + 20; x < ax! + aw! - 20; x += 16) {
					if (x + dx! < ax! + 8 || x + dx! > ax! + aw! - 8 || y + dy! < ay! + 8 || y + dy! > ay! + ah! - 8) continue;
					const el = document.elementFromPoint(x, y);
					if (el?.matches("[data-canvas-surface], [data-canvas-layer]")) return { x, y };
				}
			return null;
		},
		[area.x, area.y, area.width, area.height, dx, dy],
	);
	if (!found) throw new Error("no empty board to swipe from");
	return found;
}

/** The page is not wider than the window, and no bar of the frame clips what it holds. */
const overflow = (p: Page) =>
	p.evaluate(() => ({
		page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
		clipped: [...document.querySelectorAll<HTMLElement>("[data-no-clip]")].filter((el) => el.offsetParent && el.scrollWidth > el.clientWidth + 1).map((el) => el.dataset.noClip || el.tagName),
	}));

test(
	"a phone: ☰ opens the sidebar as a drawer, the chat field at the bottom, the board's tabs at the top, a tab as a list with the work composer, the Projects page, Home, chat sheet, one-finger pan, long press, the other places from More, settings, and rotation",
	journey("mobile", () => [page], async () => {
		const context = await e2e.context(undefined, PHONE, { touch: true });
		page = await context.newPage();
		const p = page;
		const cdp = await context.newCDPSession(p);

		// Sign in.
		await p.goto(`${e2e.baseUrl}/signin`);
		await p.fill("form[data-page='signin'] input[name='email']", "alex@northport.dev");
		await p.fill("form[data-page='signin'] input[name='password']", e2e.seeded.password);
		await p.click("form[data-page='signin'] button[type='submit']");
		await p.waitForURL((url) => url.pathname !== "/signin", T);

		// The workspace: no top bar, sidebar or bottom place bar; ☰ at the start of the tabs opens the sidebar as a drawer. The workspace's own canvas has no chat: nothing is under it. The open board's tabs are a row at the top.
		await p.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`);
		await p.waitForSelector(BOARD_READY, { state: "attached", timeout: 20_000 });
		expect(await p.locator("[data-top-nav]").count()).toBe(0);
		expect(await p.locator("[data-sidebar='left']").count()).toBe(0);
		expect(await p.locator("[data-projects-panel]").count()).toBe(0);
		expect(await p.locator("[data-projects-button]").count()).toBe(0);
		expect(await p.locator("[data-place-bar]").count()).toBe(0);
		const menu = p.locator("[data-tab-strip] [data-sidebar-open]");
		// The board's tab, tapped while it is on screen, stays: the journey comes back to it by that tab.
		await p.locator("[data-tab-strip] [data-tab='canvas:main'][data-tab-active] a").tap();
		await p.locator("[data-tab-strip] [data-tab='canvas:main']:not([data-tab-preview])").waitFor(T);
		expect((await boxOf(menu)).height).toBeGreaterThanOrEqual(44);
		const drawer = p.locator("[data-projects-drawer]");
		// ☰, then a row of More: the drawer closes on the way.
		const go = async (id: string) => {
			if (!(await drawer.count())) await menu.tap();
			// The places other than Home, Inbox and Everything are in More in workspace.
			await drawer.locator("[data-sidebar-more]").tap();
			await p.locator(`[data-more-item='${id}']`).tap();
			await drawer.waitFor({ state: "detached", ...T });
		};
		expect(await p.locator("[data-chat-bar-phone]").count()).toBe(0);
		// The tabs of the board: a row of their own above the tools, which scrolls sideways.
		expect(await p.locator("[data-canvas-dock]").count()).toBe(0);
		const tabsRow = p.locator("[data-view='canvas'] [data-board-tabs-row]");
		expect(Math.round((await boxOf(tabsRow)).height)).toBe(44);
		expect(await tabsRow.evaluate((el) => getComputedStyle(el).overflowX)).toBe("auto");
		expect(await tabsRow.locator("[data-sheet-tabs] [data-sheet-tab]").count()).toBe(1);
		expect((await boxOf(tabsRow)).y).toBeLessThan((await boxOf(p.locator("[data-canvas-topbar]"))).y);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });

		// A tab opens as a list on a phone: its blocks in sections, nothing wider than the screen.
		expect(await p.locator("[data-view='canvas']").getAttribute("data-board-view")).toBe("list");
		const list = p.locator("[data-board-list-view]");
		await list.locator("[data-list-row]").first().waitFor(T);
		expect(await list.locator("[data-list-section]").count()).toBeGreaterThan(1);
		for (const section of await list.locator("section[data-list-section]").all()) {
			const box = await boxOf(section);
			expect(box.x >= 0 && box.x + box.width <= PHONE.width).toBe(true);
		}
		// A tap on a row selects its block: the one phone bulk bar docks above the bottom bars ("1 selected", "Project…", "Remove", More), so the board keeps its height.
		const brief = e2e.seeded.blocks!.brief;
		await list.locator(`[data-list-row='${brief}']`).tap();
		await until("the row's block is selected", () => selectionOf(p), (ids) => ids.join() === brief);
		const bar = p.locator("[data-canvas-selection-bar='docked']");
		await until("the line says so", () => bar.locator("[data-selection-count]").innerText().catch(() => ""), (t) => t.trim() === "1 selected");
		expect(await bar.getAttribute("data-board-request")).toBe("closed");
		expect(await bar.locator("[data-composer]").count()).toBe(0);
		expect((await bar.locator("button").evaluateAll((els) => els.map((el) => el.textContent?.trim()))).join()).toBe("Project…,Remove,More");
		expect((await boxOf(bar)).height).toBeLessThanOrEqual(64);
		expect((await boxOf(bar.locator("[data-selection-project]"))).height).toBeGreaterThanOrEqual(44);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });
		// "Project…" opens the whole work composer in Work, with the block as a chip.
		await bar.locator("[data-selection-project]").tap();
		const request = p.locator("[data-canvas-selection-bar='docked'] [data-board-request] [data-composer='start']");
		await request.waitFor(T);
		expect(await request.locator("[data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")))).toEqual([`block:${brief}`]);
		// The four modes, and one primary whose word follows the mode (and, for Work, "Create a spec first").
		expect((await modeList(request)).map((item) => item.split(":")[0])).toEqual(["ask", "work", "prototype"]);
		await workMode(request, "work");
		const submit = request.locator("[data-composer-submit]");
		expect(await submit.innerText()).toMatch(/^New project/);
		await workMode(request, "spec");
		await until("the button follows the mode", () => submit.innerText(), (t) => t.startsWith("Start with a spec"));
		await workMode(request, "work");
		for (const part of ["[data-composer-text]", "[data-composer-submit]", "[data-composer-attach]"]) {
			const box = await boxOf(request.locator(part));
			expect({ part, inside: box.x >= 0 && box.x + box.width <= PHONE.width && box.y + box.height <= PHONE.height }).toEqual({ part, inside: true });
		}
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });
		// Its Close collapses it to the one line again.
		await request.getByRole("button", { name: "Close" }).tap();
		await p.locator("[data-canvas-selection-bar='docked'][data-board-request='closed']").waitFor(T);
		// Add to a chat, Pin and the rest are in "More", a finger tall, and Clear ends it.
		expect((await boxOf(bar.locator("[data-selection-more]"))).height).toBeGreaterThanOrEqual(44);
		await bar.locator("[data-selection-more]").tap();
		const moreMenu = p.locator("[data-selection-menu]");
		await moreMenu.waitFor({ timeout: 10_000 });
		const inMore = await moreMenu.locator("[data-bulk-action]").evaluateAll((els) => els.map((el) => el.textContent?.trim()));
		expect(inMore.slice(0, 2)).toEqual(["Add to a chat…", "Pin"]);
		expect(inMore).toContain("Ask for something");
		await moreMenu.locator("[data-selection-menu-clear]").waitFor();
		// From there it is pinned to the sidebar, and the menu then offers to unpin it; that puts it back as it was.
		await moreMenu.locator("[data-bulk-action='pin-nav']").tap();
		await moreMenu.waitFor({ state: "detached", timeout: 10_000 });
		await bar.locator("[data-selection-more]").tap();
		await until("the menu offers Unpin", () => moreMenu.locator("[data-bulk-action='pin-nav']").innerText().catch(() => ""), (t) => t.trim() === "Unpin");
		await moreMenu.locator("[data-bulk-action='pin-nav']").tap();
		await moreMenu.waitFor({ state: "detached", timeout: 10_000 });
		// A section folds from its heading.
		const firstSection = list.locator("section[data-list-section]").first();
		await firstSection.locator("[data-list-section-toggle]").tap();
		expect(await firstSection.getAttribute("data-open")).toBe("false");
		await firstSection.locator("[data-list-section-toggle]").tap();
		await p.keyboard.press("Escape");

		// The toolbar row: Canvas and List as icons, Add, and "…". The canvas is one tap away, with Select and Hand.
		const row = p.locator("[data-canvas-topbar]");
		expect(await row.locator("[data-view-tab]").count()).toBe(0);
		expect(await row.locator("[data-board-view-switch] [role='radio']").evaluateAll((els) => els.map((el) => [el.getAttribute("data-board-view"), el.getAttribute("aria-label"), el.getAttribute("aria-checked")]))).toEqual([
			["canvas", "Canvas", "false"],
			["list", "List", "true"],
		]);
		await row.locator("[data-board-view='canvas']").tap();
		await until("the canvas shows", () => p.locator("[data-view='canvas']").getAttribute("data-board-view"), (v) => v === "canvas");
		await p.waitForSelector(BOARD_READY, { timeout: 20_000 });
		expect(await p.locator("[data-canvas-list]").count()).toBe(0);
		// Nothing is selected: no selection bar takes room from the board.
		await until("nothing selected", () => p.locator("[data-canvas-selection-bar='docked']").count(), (n) => n === 0);
		expect(await row.locator("[data-tool]").evaluateAll((els) => els.map((el) => el.getAttribute("data-tool")))).toEqual(["add", "overflow"]);
		for (const part of ["[data-board-view='list']", "[data-canvas-mode-switch]", "[data-tool='add']", "[data-tool='overflow']"]) {
			const box = await boxOf(row.locator(part).first());
			expect({ part, inside: box.x >= 0 && box.x + box.width <= PHONE.width }).toEqual({ part, inside: true });
		}
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });

		// One finger on empty canvas pans; Select mode stays on.
		const area = await boxOf(p.locator("[data-canvas-area]"));
		const empty = { x: area.x + area.width - 30, y: area.y + area.height - 40 };
		const before = await viewOf(p);
		await finger(cdp, line(empty, { x: empty.x - 120, y: empty.y - 90 }));
		const after = await viewOf(p);
		expect(Math.round(after.x - before.x)).toBe(-120);
		expect(Math.round(after.y - before.y)).toBe(-90);
		expect(await p.locator("[data-canvas]").getAttribute("data-mode")).toBe("select");

		// Two fingers pinch: the board zooms.
		const mid = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
		await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: mid.x - 30, y: mid.y, id: 1 }, { x: mid.x + 30, y: mid.y, id: 2 }] });
		for (let i = 1; i <= 8; i++) {
			await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: mid.x - 30 - i * 8, y: mid.y, id: 1 }, { x: mid.x + 30 + i * 8, y: mid.y, id: 2 }] });
			await new Promise((r) => setTimeout(r, 16));
		}
		await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		expect((await viewOf(p)).zoom).toBeGreaterThan(after.zoom * 1.5);
		await p.locator("[data-tool='overflow']").click();
		await p.getByRole("menuitem", { name: "Fit to screen" }).click();

		// A tap on a block selects it; a long press on empty canvas then starts a marquee that selects what it crosses.
		const block = await boxOf(p.locator(`[data-canvas-layer] > [data-bid='${brief}']`));
		await p.touchscreen.tap(block.x + block.width / 2, block.y + block.height / 3);
		expect(await selectionOf(p)).toEqual([brief]);
		const fresh = await boxOf(p.locator("[data-canvas-area]"));
		const corner = { x: fresh.x + 6, y: fresh.y + 6 };
		await finger(cdp, line(corner, { x: block.x + 30, y: block.y + 30 }), 650);
		const marquee = await selectionOf(p);
		expect(marquee).toContain(brief);
		// With a block selected the board keeps its height: only the one line is under it.
		expect((await boxOf(p.locator("[data-canvas-area]"))).height).toBeGreaterThan(300);
		expect(await p.locator("[data-canvas-selection-bar='docked']").getAttribute("data-board-request")).toBe("closed");

		// Text longer than its note scrolls with a finger: at 100%, the note made short from its corner, then a swipe up in it.
		await p.locator("[data-tool='overflow']").click();
		await p.getByRole("menuitem", { name: /Zoom to 100%/ }).click();
		const note = p.locator(`[data-canvas-layer] > [data-bid='${brief}']`);
		// Bring it to the top left of the view with a finger, in swipes short enough to stay on the screen.
		let box = await boxOf(note);
		for (let i = 0; i < 16; i++) {
			const dx = Math.max(-150, Math.min(150, area.x + 24 - box.x));
			const dy = Math.max(-150, Math.min(150, area.y + 24 - box.y));
			if (Math.abs(dx) < 2 && Math.abs(dy) < 2) break;
			const from = await emptyPoint(p, area, dx, dy);
			await finger(cdp, line(from, { x: from.x + dx, y: from.y + dy }));
			box = await boxOf(note);
		}
		// A long press on a block opens its menu (iOS sends no contextmenu).
		await finger(cdp, [{ x: box.x + box.width / 2, y: box.y + 40 }], 650);
		await p.getByRole("menu", { name: "More block actions" }).waitFor(T);
		await p.keyboard.press("Escape");
		await p.getByRole("menu", { name: "More block actions" }).waitFor({ state: "detached", ...T });

		await p.touchscreen.tap(box.x + box.width / 2, box.y + 16);
		const grip = await boxOf(note.locator("[data-resize='sw']"));
		await finger(cdp, line({ x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 }, { x: grip.x + grip.width / 2, y: box.y + 150 }));
		const body = note.locator("[data-scroll]").first();
		await body.waitFor(T);
		expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
		const text = await boxOf(body);
		await finger(cdp, line({ x: text.x + text.width / 2, y: text.y + text.height - 6 }, { x: text.x + text.width / 2, y: text.y + 4 }));
		await p.waitForFunction((id) => (document.querySelector(`[data-canvas-layer] > [data-bid='${id}'] [data-scroll]`)?.scrollTop ?? 0) > 0, brief, T);

		// ☰: the whole sidebar as a full-height drawer, the focus kept inside, closed by Escape.
		// A tap right after a swipe only stops the fling the swipe left behind (no click): a moment later, as a person would.
		await p.waitForTimeout(800);
		await menu.tap();
		await drawer.waitFor(T);
		expect(await drawer.locator("[data-sidebar='left']").count()).toBe(1);
		// Drawer rows are 40px; the switcher and the close button a finger's 44px.
		for (const part of ["[data-context-switcher]", "[data-sidebar-nav='search']", "[data-new-project]", "[data-sidebar-nav='everything']", "[data-nav-section-fold]", "[data-sidebar-foot='settings']", "[data-sidebar-more]", "[data-account-menu]", "[data-notifications] button"]) {
			const box = await boxOf(drawer.locator(part).first());
			expect({ part, finger: box.height >= 40, inside: box.x >= 0 && box.x + box.width <= PHONE.width }).toEqual({ part, finger: true, inside: true });
		}
		const drawerBox = await boxOf(drawer);
		expect(drawerBox.height).toBeGreaterThan(PHONE.height - 4);
		expect(drawerBox.x).toBe(0);
		expect(drawerBox.width).toBeLessThanOrEqual(PHONE.width);
		for (let i = 0; i < 40; i++) await p.keyboard.press("Tab");
		expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);
		await p.keyboard.press("Escape");
		await drawer.waitFor({ state: "detached", ...T });
		await menu.tap();
		await drawer.locator("[data-sidebar-toggle] button").tap();
		await drawer.waitFor({ state: "detached", ...T });

		// Projects is a page: the palette goes there, with the projects by name.
		const project = e2e.seeded.container!;
		const { containers } = await e2e.api<{ containers: { slug: string; title: string }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/containers`);
		const title = containers.find((c) => c.slug === project.slug)!.title;
		await viaPalette(p, "Go to projects");
		const projects = p.locator("[data-view='projects']");
		await projects.locator("[data-projects-list]").waitFor(T);
		await p.waitForURL(/\/projects$/, T);
		await projects.locator(`[data-container-row='${project.slug}']`).getByText(title).waitFor(T);
		expect((await boxOf(projects.locator("[data-new-project] button"))).height).toBeGreaterThanOrEqual(44);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });


		// Picking a project goes to its page; in the drawer, Projects' list has it, marked.
		await projects.locator(`[data-container-row='${project.slug}'] button`).first().tap();
		await p.waitForURL(new RegExp(`/c/${project.slug}`), T);
		await menu.tap();
		const work = drawer.locator("[data-nav-kind-section='active']");
		await work.locator("[data-nav-doc][data-nav-kind='project'] [aria-current='page']").waitFor(T);
		await p.keyboard.press("Escape");
		await drawer.waitFor({ state: "detached", ...T });
		// A project has no canvas tabs: only the chat field is under it, and the page has the full width.
		expect(await p.locator("[data-canvas-dock]").count()).toBe(0);
		expect(await p.locator("[data-board-tabs-row]").count()).toBe(0);
		const content = await boxOf(p.locator("[data-content]"));
		expect(Math.round(content.x)).toBe(0);
		expect(Math.round(content.width)).toBe(PHONE.width);
		await p.locator("[data-view='container']").waitFor(T);

		// The chat: the header's Chat shows it across the whole width; after a send it stays and shows the reply.
		await p.locator("[data-project-chat-toggle] button").tap();
		const sheet = p.locator("[data-chat-side='left']");
		await sheet.waitFor(T);
		expect((await boxOf(sheet)).width).toBe(PHONE.width);
		await sheet.locator("textarea").fill("@@say Hello from the phone.");
		await sheet.locator("textarea").press("Enter");
		await sheet.getByText("Hello from the phone.", { exact: true }).waitFor({ timeout: 30_000 });
		expect(await sheet.isVisible()).toBe(true);
		await p.locator("[data-project-chat-toggle] button").tap();
		await sheet.waitFor({ state: "detached", ...T });
		await p.locator("[data-project-work]").waitFor(T);

		// Home: the work composer in the phone's width.
		await viaPalette(p, "Go to Home");
		await p.locator("[data-view='home'] [data-composer='start']").waitFor(T);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });
		// The monitors too.
		await go("monitors");
		await p.locator("[data-view='monitors']").waitFor(T);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });

		// More in workspace has the other places, a phone's 40px rows (44px is for the thumb bars), and the people and settings.
		await menu.tap();
		await drawer.locator("[data-sidebar-more]").tap();
		const moreRows = await p.locator("[data-more-item]").evaluateAll((els) => els.map((el) => el.getAttribute("data-more-item")));
		for (const id of ["repositories", "insights", "feedback", "history", "people", "settings"]) expect(moreRows).toContain(id);
		for (const row of await p.getByRole("menu", { name: "More" }).getByRole("menuitem").all()) expect(Math.round((await boxOf(row)).height)).toBeGreaterThanOrEqual(40);
		await p.keyboard.press("Escape");
		await p.getByRole("menu", { name: "More" }).waitFor({ state: "detached", ...T });
		// The bottom bar has the branch and the status; the rest is behind its "…", and the panels open as a sheet (Git here: a live terminal's first try for a direct line is an expected 409, which this journey counts as an error).
		if (await drawer.count()) await p.keyboard.press("Escape");
		await drawer.waitFor({ state: "detached", ...T });
		await p.locator("[data-footer-more] button").tap();
		expect(await p.locator("[data-footer-item]").evaluateAll((els) => els.map((el) => el.getAttribute("data-footer-item")))).toEqual(["history", "git", "terminal", "runner", "feedback"]);
		await p.locator("[data-footer-item='git']").tap();
		await p.locator("[data-panel-sheet][data-panel='git']").waitFor(T);
		await p.locator("[data-panel-sheet]").getByRole("button", { name: /^Close/ }).last().tap();
		await p.locator("[data-panel-sheet]").waitFor({ state: "detached", ...T });
		if (await drawer.count()) await drawer.locator("[data-sidebar-toggle] button").tap();
		await drawer.waitFor({ state: "detached", ...T });
		// A section folds and unfolds in the drawer; Files is a page in the phone's width (from the palette).
		await menu.tap();
		const fold = drawer.locator("[data-nav-section-fold]").first();
		const section = (await fold.getAttribute("data-nav-section-fold"))!;
		if ((await fold.getAttribute("aria-expanded")) === "false") await fold.tap();
		await drawer.locator(`[data-nav-kind-section='${section}']:not([data-folded])`).waitFor(T);
		await p.keyboard.press("Escape");
		await drawer.waitFor({ state: "detached", ...T });
		await viaPalette(p, "Go to files");
		await p.locator("[data-view='everything']").waitFor(T);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });
		await go("insights");
		await p.locator("[data-view='insights']").waitFor(T);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });

		// Back to the board by its tab: the canvas, as it was left on this tab.
		await p.locator("[data-tab-strip] [data-tab='canvas:main'] a").tap();
		await p.waitForSelector(BOARD_READY, { timeout: 20_000 });
		expect(await p.locator("[data-view='canvas']").getAttribute("data-board-view")).toBe("canvas");

		// The switcher's sheet → Settings, and close it.
		await menu.tap();
		await drawer.locator("[data-context-switcher]").tap();
		await p.locator("[data-nav-panel='context'] [data-nav-action='workspace-settings']").tap();
		const settings = p.getByRole("dialog", { name: /settings/i });
		await settings.waitFor(T);
		await p.keyboard.press("Escape");
		await settings.waitFor({ state: "detached", ...T });
		if (await drawer.count()) await drawer.locator("[data-sidebar-toggle] button").tap();
		await drawer.waitFor({ state: "detached", ...T });

		// On its side: nothing overflows.
		await p.setViewportSize({ width: PHONE.height, height: PHONE.width });
		await p.waitForSelector(BOARD_READY, { timeout: 20_000 });
		await p.waitForTimeout(300);
		expect((await overflow(p)).page).toBe(0);
		await p.setViewportSize(PHONE);
		await p.waitForTimeout(300);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });
		expect(e2e.errors).toEqual([]);
	}),
	180_000,
);


test(
	"the open tabs on a phone are one row that scrolls sideways: the page does not get wider, and the tab on screen is in view",
	journey("mobile-tabs", () => [page], async () => {
		page = await e2e.open("alex", "/:org/w/:workspace", PHONE, { touch: true });
		const p = page;
		await p.waitForSelector(BOARD_READY, { state: "attached", timeout: 20_000 });
		const drawer = p.locator("[data-projects-drawer]");
		const strip = p.locator("[data-tab-strip]");
		// The board's tab, tapped while it is on screen, stays when the places below open.
		await strip.locator("[data-tab='canvas:main'][data-tab-active] a").tap();
		await strip.locator("[data-tab='canvas:main']:not([data-tab-preview])").waitFor(T);
		for (const place of ["monitors", "insights", "apps", "feedback", "repositories"]) {
			await strip.locator("[data-sidebar-open]").tap();
			await drawer.locator("[data-sidebar-more]").tap();
			await p.locator(`[data-more-item='${place}']`).tap();
			await drawer.waitFor({ state: "detached", ...T });
			// Tapped again it stays; else the next place takes its spot.
			const opened = strip.locator(`[data-tab='page:${place === "repositories" ? "repos" : place}'][data-tab-active]`);
			await opened.waitFor(T);
			await opened.locator("a").tap();
			await strip.locator(`[data-tab='page:${place === "repositories" ? "repos" : place}']:not([data-tab-preview])`).waitFor(T);
			expect(await overflow(p)).toEqual({ page: 0, clipped: [] });
		}
		expect(await strip.locator("[data-tab]").count()).toBeGreaterThanOrEqual(6);
		// One row: no taller than it was, and the row holds more than the window.
		expect((await boxOf(strip)).width).toBeLessThanOrEqual(PHONE.width);
		const scroller = await strip.evaluate((el) => {
			const box = [el, ...el.querySelectorAll<HTMLElement>("*")].find((node) => node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) as HTMLElement | undefined;
			if (!box) return null;
			const before = box.scrollLeft;
			box.scrollLeft = before === 0 ? 40 : 0;
			const moved = box.scrollLeft !== before;
			box.scrollLeft = before;
			return { moved, tabs: !!box.querySelector("[data-tab]") };
		});
		expect(scroller).toEqual({ moved: true, tabs: true });
		// The tab on screen is in view; the first one is scrolled to with a finger's reach, and opens.
		await until("the tab on screen is in view", () => boxOf(strip.locator("[data-tab-active]")), (active) => active.x >= 0 && active.x + active.width <= PHONE.width + 1);
		await strip.locator("[data-tab='canvas:main'] a").scrollIntoViewIfNeeded();
		await strip.locator("[data-tab='canvas:main'] a").tap();
		await p.waitForSelector(BOARD_READY, { state: "attached", timeout: 20_000 });
		await strip.locator("[data-tab='canvas:main'][data-tab-active]").waitFor(T);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });
		await p.context().close();
	}),
	90_000,
);

test(
	"resizing across 900px re-applies the layout without a reload: overlays close when narrow, the saved layout comes back when wide",
	journey("mobile-resize", () => [page], async () => {
		// A sheet: it has a chat of its own, which the workspace's own canvas does not.
		const sheet = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/sheets`, { json: { name: "On a phone", kind: "canvas" } });
		page = await e2e.open("alex", `/:org/w/:workspace/canvases/${sheet.id}`, { width: 1440, height: 900 });
		const p = page;
		await p.locator("[data-view='canvas'] [data-canvas]").first().waitFor(T);
		// Wide: the sidebar beside the page, the chat open.
		await p.locator("[data-workspace-row] > [data-sidebar='left']").waitFor(T);
		await p.locator("[data-chat-window='open']").waitFor(T);

		// A canvas tab's chat is a box floating over the canvas, on a wide window and under 1150px alike; never a column or a sheet.
		await p.locator("[data-chat-window='open'][data-chat-floating]").waitFor(T);
		await p.setViewportSize({ width: 1100, height: 900 });
		await p.locator("[data-chat-window='open'][data-chat-floating]").waitFor(T);
		expect(await p.locator("[data-chat-docked], [data-chat-sheet]").count()).toBe(0);

		// A phone's width: no sidebar and no place bar, ☰ at the start of the tabs, the chat a field at the bottom.
		await p.setViewportSize({ width: 600, height: 900 });
		await p.locator("[data-chat-bar-phone] [data-chat-field]").waitFor(T);
		expect(await p.locator("[data-sidebar='left']").count()).toBe(0);
		expect(await p.locator("[data-place-bar]").count()).toBe(0);
		await p.locator("[data-tab-strip] [data-sidebar-open]").waitFor(T);

		// Narrow, not a phone: no sidebar, the chat minimised to its button; the drawer is the way to the sidebar.
		await p.setViewportSize({ width: 800, height: 900 });
		await p.locator("[data-chat-window='minimised']").waitFor(T);
		expect(await p.locator("[data-sidebar='left']").count()).toBe(0);
		expect(await p.locator("[data-place-bar]").count()).toBe(0);
		await p.locator("[data-sidebar-open]").click();
		await p.locator("[data-projects-drawer] [data-sidebar='left'] [data-sidebar-more]").waitFor(T);

		// Wide again: the drawer goes, the sidebar and the chat are back as they were.
		await p.setViewportSize({ width: 1440, height: 900 });
		await p.locator("[data-projects-drawer]").waitFor({ state: "detached", ...T });
		await p.locator("[data-workspace-row] > [data-sidebar='left']").waitFor(T);
		await p.locator("[data-chat-window='open'][data-chat-floating]").waitFor(T);
		await p.context().close();
	}),
	90_000,
);

test(
	"a phone's bar along the bottom: Home, Inbox, Everything, Chats and Search, the one on screen marked, one tap each",
	journey("mobile-tabbar", () => [page], async () => {
		page = await e2e.open("alex", "/:org/w/:workspace", PHONE, { touch: true });
		const p = page;
		const bar = p.locator("[data-phone-tabbar]");
		await bar.waitFor(T);
		expect(await bar.locator("[data-phone-tab]").count()).toBe(5);
		// Every target is at least 44px tall, and the bar is on screen at the bottom.
		const box = (await bar.boundingBox())!;
		expect(box.y + box.height).toBeLessThanOrEqual(PHONE.height + 1);
		expect(box.height).toBeGreaterThanOrEqual(44);

		await bar.locator("[data-phone-tab='everything']").tap();
		await p.locator("[data-view='everything']").waitFor(T);
		expect(await bar.locator("[data-phone-tab='everything']").getAttribute("aria-current")).toBe("page");
		await bar.locator("[data-phone-tab='inbox']").tap();
		await p.waitForURL(/\/inbox$/, T);
		await bar.locator("[data-phone-tab='chats']").tap();
		await p.waitForURL(/\/inbox\?filter=messages/, T);
		expect(await bar.locator("[data-phone-tab='chats']").getAttribute("aria-current")).toBe("page");
		// The workspace's address can open the last tab; Home from the bar is Home.
		await bar.locator("[data-phone-tab='home']").tap();
		await p.waitForURL((url) => url.pathname.endsWith(`/w/${e2e.seeded.workspace!.slug}`), T);
		expect(await bar.locator("[data-phone-tab='home']").getAttribute("aria-current")).toBe("page");
		await bar.locator("[data-phone-tab='search']").tap();
		await p.getByRole("dialog", { name: "Search and run" }).waitFor(T);
		expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
		await p.context().close();
	}),
	60_000,
);
