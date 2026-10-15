import { afterAll, beforeAll, expect, test } from "bun:test";
import type { CDPSession, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { boxOf, journey, selectionOf, viaPalette, viewOf, workMode } from "./helpers.ts";

/**
 * The main loop on a phone (390×844, a touch screen): sign in, open the workspace, ask from the work composer of a
 * tab's list, pan and select with a finger, the Boards list and the Projects page (from the palette), a project under
 * its board in the tree (its page is another journey's subject), talk to the agent in the chat sheet, Home, the Files
 * sheet, the other places and the workspace settings from the Menu, and turn the phone on its side.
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
	"a phone: ☰ opens the whole tree as a drawer, the chat field at the bottom, the board's tabs at the top, a tab as a list with the work composer, the Projects page, Home, chat sheet, one-finger pan, long press, the other places from the tree, settings, and rotation",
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

		// The workspace: no rail and no bottom place bar; ☰ in the top bar opens the tree. At the bottom: the chat field. The open board's tabs are a row at the top.
		await p.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`);
		await p.waitForSelector(BOARD_READY, { state: "attached", timeout: 20_000 });
		expect(await p.locator("[data-projects-panel]").count()).toBe(0);
		expect(await p.locator("[data-projects-button]").count()).toBe(0);
		expect(await p.locator("[data-place-bar]").count()).toBe(0);
		const menu = p.locator("[data-top-nav] [data-sidebar-open]");
		expect((await boxOf(menu)).height).toBeGreaterThanOrEqual(44);
		const drawer = p.locator("[data-projects-drawer]");
		// ☰, then a row of the tree: the drawer closes on the way.
		const go = async (id: string) => {
			if (!(await drawer.count())) await menu.tap();
			await drawer.locator("[data-sidebar-section='nav']").waitFor(T);
			await drawer.locator(`[data-sidebar-nav='${id}']`).first().tap();
			await drawer.waitFor({ state: "detached", ...T });
		};
		const field = await boxOf(p.locator("[data-chat-bar-phone]"));
		expect(Math.abs(field.y + field.height - PHONE.height)).toBeLessThanOrEqual(1);
		expect((await boxOf(p.locator("[data-chat-bar-phone] [data-chat-field]"))).height).toBeGreaterThanOrEqual(44);
		// The tabs of the board: a row of their own above the tools, which scrolls sideways; nothing but the chat field is below it.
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
		// A tap on a row selects its block: one line docks above the bottom bars (the count, "More", "Ask for something"), so the board keeps its height.
		const brief = e2e.seeded.blocks!.brief;
		await list.locator(`[data-list-row='${brief}']`).tap();
		await until("the row's block is selected", () => selectionOf(p), (ids) => ids.join() === brief);
		const bar = p.locator("[data-canvas-selection-bar='docked']");
		await until("the line says so", () => bar.locator("[data-selection-count]").innerText().catch(() => ""), (t) => t.trim() === "1 selected");
		expect(await bar.getAttribute("data-board-request")).toBe("closed");
		expect(await bar.locator("[data-composer]").count()).toBe(0);
		expect((await bar.locator("button").evaluateAll((els) => els.map((el) => el.textContent?.trim()))).join()).toBe("More,Ask for something");
		expect((await boxOf(bar)).height).toBeLessThanOrEqual(64);
		expect((await boxOf(bar.locator("[data-request-open]"))).height).toBeGreaterThanOrEqual(44);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });
		// "Ask for something" opens the whole work composer, with the block as a chip.
		await bar.locator("[data-request-open]").tap();
		const request = p.locator("[data-canvas-selection-bar='docked'] [data-board-request] [data-composer='work']");
		await request.waitFor(T);
		expect(await request.locator("[data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")))).toEqual([`block:${brief}`]);
		// The four modes, and one primary whose word follows the mode (and, for Work, "Create a spec first").
		expect(await request.locator("[data-composer-mode]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-mode")))).toEqual(["ask", "work", "prototype", "investigate"]);
		await workMode(request, "work");
		const submit = request.locator("[data-composer-submit]");
		expect(await submit.innerText()).toMatch(/^Start work/);
		await workMode(request, "spec");
		await until("the button follows the mode", () => submit.innerText(), (t) => t.startsWith("Start with a spec"));
		await workMode(request, "work");
		for (const part of ["[data-composer-text]", "[data-composer-submit]", "[data-composer-chip-add]"]) {
			const box = await boxOf(request.locator(part));
			expect({ part, inside: box.x >= 0 && box.x + box.width <= PHONE.width && box.y + box.height <= PHONE.height }).toEqual({ part, inside: true });
		}
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });
		// Its Close collapses it to the one line again.
		await request.getByRole("button", { name: "Close" }).tap();
		await p.locator("[data-canvas-selection-bar='docked'][data-board-request='closed']").waitFor(T);
		// Pin and the rest are in "More", a finger tall.
		expect((await boxOf(bar.locator("[data-selection-more]"))).height).toBeGreaterThanOrEqual(44);
		await bar.locator("[data-selection-more]").tap();
		const moreMenu = p.getByRole("menu", { name: "More for the selection" });
		await moreMenu.waitFor({ timeout: 10_000 });
		expect((await moreMenu.locator("[data-selection-action]").first().innerText()).trim()).toBe("Pin");
		// "Pin" from there pins the block, and the menu then offers "Unpin"; that puts it back as it was.
		await moreMenu.locator("[data-selection-action='pin']").tap();
		await moreMenu.waitFor({ state: "detached", timeout: 10_000 });
		await bar.locator("[data-selection-more]").tap();
		await until("the menu offers Unpin", () => moreMenu.locator("[data-selection-action='pin']").innerText().catch(() => ""), (t) => t.trim() === "Unpin");
		await moreMenu.locator("[data-selection-action='pin']").tap();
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

		// ☰: the whole tree as a full-height drawer (Home and Files, Boards, Monitors and the rest, the foot), the open board marked, the focus kept inside, closed by Escape.
		// A tap right after a swipe only stops the fling the swipe left behind (no click): a moment later, as a person would.
		await p.waitForTimeout(800);
		await menu.tap();
		await drawer.waitFor(T);
		expect(await drawer.locator("[data-sidebar-section]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-section")).filter((id) => id !== "outline"))).toEqual(["nav", "boards", "lower", "foot"]);
		expect(await drawer.locator("[data-nav-board]").count()).toBeGreaterThan(0);
		expect(await drawer.locator("[data-nav-board][data-current]").count()).toBe(1);
		for (const row of await drawer.locator(":is([data-nav-board] [data-sidebar-nav='board'], [data-sidebar-section='lower'] [data-sidebar-nav])").all()) expect((await boxOf(row)).height).toBeGreaterThanOrEqual(44);
		expect((await boxOf(drawer)).height).toBeGreaterThan(PHONE.height - 4);
		for (let i = 0; i < 40; i++) await p.keyboard.press("Tab");
		expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);
		await p.keyboard.press("Escape");
		await drawer.waitFor({ state: "detached", ...T });
		await menu.tap();
		await drawer.locator("[data-sidebar-toggle] button").tap();
		await drawer.waitFor({ state: "detached", ...T });

		// Projects is a page: the palette goes there (the tree has no row for it), with the projects by name.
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

		// Picking a project goes to its page; in the tree, it is under its board's Projects, marked.
		await projects.locator(`[data-container-row='${project.slug}'] button`).first().tap();
		await p.waitForURL(new RegExp(`/c/${project.slug}`), T);
		await menu.tap();
		const boardRow = drawer.locator("div[data-nav-board]").first();
		await boardRow.waitFor(T);
		if ((await boardRow.getAttribute("data-expanded")) === null) await boardRow.locator("[data-nav-board-expand]").tap();
		const projectsGroup = drawer.locator(`[data-nav-board-docs='${await boardRow.getAttribute("data-nav-board")}'] [data-nav-group='projects']`);
		await projectsGroup.waitFor(T);
		if ((await projectsGroup.getAttribute("data-folded")) !== null) await projectsGroup.tap();
		await drawer.locator("[data-nav-doc][data-nav-kind='project'] [aria-current='page']").waitFor(T);
		await p.keyboard.press("Escape");
		await drawer.waitFor({ state: "detached", ...T });
		// A project has no board tabs: only the chat field is under it, and the page has the full width.
		expect(await p.locator("[data-canvas-dock]").count()).toBe(0);
		expect(await p.locator("[data-board-tabs-row]").count()).toBe(0);
		const content = await boxOf(p.locator("[data-content]"));
		expect(Math.round(content.x)).toBe(0);
		expect(Math.round(content.width)).toBe(PHONE.width);
		await p.locator("[data-view='container']").waitFor(T);

		// The chat: a full-screen sheet with a close button; after a send it stays open and shows the reply.
		await p.locator("[data-chat-bar-phone] [data-chat-bar]").tap();
		const sheet = p.locator("[data-chat-sheet]");
		await sheet.waitFor(T);
		const sheetBox = await boxOf(sheet);
		expect(sheetBox).toEqual({ x: 0, y: 0, width: PHONE.width, height: PHONE.height });
		await sheet.locator("textarea").fill("@@say Hello from the phone.");
		await sheet.locator("textarea").press("Enter");
		await sheet.getByText("Hello from the phone.", { exact: true }).waitFor({ timeout: 30_000 });
		expect(await sheet.isVisible()).toBe(true);
		await sheet.getByRole("button", { name: "Close chat" }).tap();
		await sheet.waitFor({ state: "detached", ...T });

		// Home, from the tree: the work composer in the phone's width.
		await go("home");
		await p.locator("[data-view='home'] [data-composer='work']").waitFor(T);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });
		// Monitors too.
		await go("monitors");
		await p.locator("[data-view='monitors']").waitFor(T);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });

		// Home and Files are at the top of the tree; Monitors, Insights, Apps and Feedback below the boards; Repositories and the settings are in its foot.
		await menu.tap();
		expect(await drawer.locator("[data-sidebar-section='nav'] [data-sidebar-nav]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-nav")))).toEqual(["home", "files"]);
		expect(await drawer.locator("[data-sidebar-section='lower'] [data-sidebar-nav]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-nav")))).toEqual(["monitors", "insights", "apps", "feedback"]);
		expect(await drawer.locator("[data-sidebar-section='foot'] [data-sidebar-foot]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-foot")))).toEqual(["repositories", "people", "settings"]);
		await p.keyboard.press("Escape");
		await drawer.waitFor({ state: "detached", ...T });
		// Pinned (from the palette): nothing is pinned yet, and it says what pinning does and where to go.
		await viaPalette(p, "Go to Pinned");
		await p.locator("[data-view='pinned'] [data-pinned-state='empty']").waitFor(T);
		expect(await p.locator("[data-chat-bar-phone] [data-chat-field]").innerText()).toContain("Ask about what is pinned");
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });
		// Files: on a phone the Files panel is a sheet, over Home.
		await go("files");
		const filesSheet = p.locator("[data-files-panel-body='sheet']");
		await filesSheet.waitFor(T);
		expect((await boxOf(filesSheet)).width).toBeLessThanOrEqual(PHONE.width);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });
		await p.keyboard.press("Escape");
		await filesSheet.waitFor({ state: "detached", ...T });
		await go("insights");
		await p.locator("[data-view='insights']").waitFor(T);
		expect(await overflow(p)).toEqual({ page: 0, clipped: [] });

		// Back to the board from the tree: the canvas, as it was left on this tab.
		await go("board");
		await p.waitForSelector(BOARD_READY, { timeout: 20_000 });
		expect(await p.locator("[data-view='canvas']").getAttribute("data-board-view")).toBe("canvas");

		// The switcher's sheet → Settings, and close it.
		await p.locator("[data-top-nav] [data-context-switcher]").tap();
		await p.locator("[data-nav-panel='context'] [data-nav-action='workspace-settings']").tap();
		const settings = p.getByRole("dialog", { name: /settings/i });
		await settings.waitFor(T);
		await p.keyboard.press("Escape");
		await settings.waitFor({ state: "detached", ...T });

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
	"resizing across 900px re-applies the layout without a reload: overlays close when narrow, the saved layout comes back when wide",
	journey("mobile-resize", () => [page], async () => {
		page = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 });
		const p = page;
		await p.waitForSelector(BOARD_READY, { timeout: 20_000 });
		// Wide: the projects panel open over the board, the chat open.
		const rail = p.locator("[data-projects-panel='rail']");
		if (await rail.count()) await rail.getByRole("button", { name: "Show the sidebar" }).click();
		await p.locator("[data-projects-panel='open']").waitFor(T);
		await p.locator("[data-chat-window='open']").waitFor(T);

		// On a wide window the chat is a column beside the page; under 1150px it floats over it.
		await p.locator("[data-chat-window='open'][data-chat-docked]").waitFor(T);
		await p.setViewportSize({ width: 1100, height: 900 });
		await p.locator("[data-chat-window='open']:not([data-chat-docked])").waitFor(T);

		// A phone's width: no panel and no place bar, ☰ in the top bar, the chat a field at the bottom.
		await p.setViewportSize({ width: 600, height: 900 });
		await p.locator("[data-chat-bar-phone] [data-chat-field]").waitFor(T);
		expect(await p.locator("[data-projects-panel]").count()).toBe(0);
		expect(await p.locator("[data-place-bar]").count()).toBe(0);
		await p.locator("[data-top-nav] [data-sidebar-open]").waitFor(T);

		// Narrow, not a phone: no panel, no rail, the chat minimised to its button; the drawer is the way to the sidebar.
		await p.setViewportSize({ width: 800, height: 900 });
		await p.locator("[data-chat-window='minimised']").waitFor(T);
		expect(await p.locator("[data-projects-panel]").count()).toBe(0);
		expect(await p.locator("[data-place-bar]").count()).toBe(0);
		await p.locator("[data-sidebar-open]").click();
		await p.locator("[data-projects-drawer] [data-sidebar-nav='home']").waitFor(T);
		expect(await p.locator("[data-projects-drawer] [data-sidebar-section='lower'] [data-sidebar-nav]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-nav")))).toEqual(["monitors", "insights", "apps", "feedback"]);

		// Wide again: the drawer goes, the panel and the chat are back as they were.
		await p.setViewportSize({ width: 1440, height: 900 });
		await p.locator("[data-projects-drawer]").waitFor({ state: "detached", ...T });
		await p.locator("[data-projects-panel='open']").waitFor(T);
		await p.locator("[data-chat-window='open']").waitFor(T);
		await p.context().close();
	}),
	90_000,
);
