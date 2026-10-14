import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { addOnCanvas, type E2E, startE2E, until } from "./harness.ts";
import { byId, journey, openCanvas, requestFromBoard, selectionOf, showProjects, toFirstBoard, TOP, WIDE } from "./helpers.ts";

/**
 * The acceptance criteria of the context-first redesign that no other journey checks in a browser. Each test is
 * titled with the first words of its criterion (the spec's "Acceptance criteria"). One stack for all of them: a test
 * may use what an earlier one left (the tabs and boards of the first, the projects of "A workspace can hold several
 * spec blocks", the prototype of "The first round includes a capture").
 *
 * The scripted agent (`docker/box/fake-agent.ts`) stands in for a model: it makes a tiny prototype, runs the real
 * `yard` commands a message gives it (`@@yard …`), and repeats the context it was given (`@@context`).
 *
 * The journeys about stats need a Postgres the runner can reach: `MONITORS_PG_URL=$(yard pg url | tail -1)`. Without
 * it they are skipped, as in `e2e/stats.test.ts`.
 */
const PG = process.env.MONITORS_PG_URL;
const YARD = `bun ${join(import.meta.dir, "../docker/box/yard.ts")}`;
const T = { timeout: 20_000 };
let e2e: E2E;
let alex: Page;
/** A page a journey opened beside Alex's, for the picture a failure leaves. */
let beside: Page | undefined;
let ws = "";
let base = "";
let source = "";

type Ctr = { id: string; slug: string; title: string; status: string; specBlockId: string | null; sourceSheetId: string | null; closedAt: string | null };
type Monitor = { id: string; name: string; liveAt: string | null; containerId: string | null; active?: boolean };
type Sheets = { sheets: { id: string | null; name: string; boardId: string }[]; boards: { id: string; name: string; first: boolean }[] };
const containers = async () => (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${ws}/containers`)).containers;
const flows = async () => (await e2e.api<{ flows: Monitor[] }>("alex", `/v1/workspaces/${ws}/monitors/flows`)).flows;
const crons = async () => (await e2e.api<{ monitors: Monitor[] }>("alex", `/v1/workspaces/${ws}/monitors/cron`)).monitors;
const environments = async () => (await e2e.api<{ environments: Monitor[] }>("alex", `/v1/workspaces/${ws}/monitors/environments`)).environments;
const sheets = () => e2e.api<Sheets>("alex", `/v1/workspaces/${ws}/sheets`);
const mainDoc = () => openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `ws:${ws}` });
const sheetDoc = (id: string) => openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `sheet:${ws}:${id}` });

const tabs = (page: Page) => page.getByRole("tablist", { name: "Tabs of this board" });
const tab = (page: Page, name: string) => tabs(page).locator(`xpath=.//*[@role='tab'][normalize-space(text()[normalize-space()][1])='${name}']`);
const tabNames = (page: Page) => tabs(page).getByRole("tab").evaluateAll((els) => els.map((el) => [...el.childNodes].filter((node) => !(node instanceof Element && node.matches("[data-sheet-count]"))).map((node) => node.textContent).join("").trim()));
const openTab = (page: Page) => tabs(page).locator("[data-sheet-tab][data-active]").getAttribute("data-sheet-tab");
const synced = (page: Page) => page.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { state: "attached", ...T });
const nav = (page: Page) => page.locator("[data-workspace-nav='open']");
const boardNames = (page: Page) => nav(page).locator("[data-nav-board] [data-sidebar-nav='board'] span[title]:not([data-nav-board-tabs])").evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()));
const chat = (page: Page) => page.locator("[data-sidebar='right']");
const bar = (page: Page) => page.locator("[data-canvas-selection-bar]");
const specPanel = (page: Page) => page.locator("[data-spec-panel]");
const review = (page: Page) => page.locator("[data-prototype-review]");
const goto = (page: Page, path: string) => page.goto(`${e2e.baseUrl}${e2e.path(path)}`, { waitUntil: "domcontentloaded" });

/** Adds a tab to the open board and names it; its id. */
async function addTab(page: Page, name: string): Promise<string> {
	const before = await tabNames(page);
	await page.locator("[data-sheet-tabs]").getByRole("button", { name: "New tab" }).click();
	await until("a new tab opens", () => tabNames(page), (names) => names.length === before.length + 1);
	await until("the new tab's address", async () => new URL(page.url()).searchParams.get("sheet") === (await openTab(page)), Boolean);
	const id = (await openTab(page))!;
	await tabs(page).locator(`[data-sheet-tab='${id}'] [role='tab']`).dblclick();
	const field = page.locator("[data-sheet-rename]");
	await field.waitFor(T);
	await field.fill(name);
	await field.press("Enter");
	await until(`the tab is named ${name}`, () => tabNames(page), (names) => names.includes(name));
	await synced(page);
	return id;
}

/** A command of a tab's menu (Rename, Move left, Move right, Access, Delete). */
async function tabCommand(page: Page, id: string, command: "rename" | "left" | "right" | "delete") {
	const holder = tabs(page).locator(`[data-sheet-tab='${id}']`);
	await holder.hover();
	await holder.locator("[data-sheet-menu-button]").click();
	await page.locator(`[role='menu'] [data-sheet-command='${command}']`).click();
}

/** "New board" in the sidebar, named; the id of its one tab. */
async function addBoard(page: Page, name: string): Promise<string> {
	await showProjects(page, "boards");
	const before = await nav(page).locator("[data-nav-board]").count();
	await nav(page).getByRole("button", { name: "New board" }).click();
	const field = nav(page).locator("[data-nav-board-rename]");
	await field.waitFor(T);
	await field.fill(name);
	await field.press("Enter");
	await until(`the board ${name} is listed`, () => boardNames(page), (names) => names.length === before + 1 && names.includes(name));
	await until("its one tab", () => tabNames(page), (names) => names.join() === "Tab 1");
	await synced(page);
	return new URL(page.url()).searchParams.get("sheet")!;
}

/** A command of a board's menu in the sidebar. */
async function boardCommand(page: Page, name: string, command: "rename" | "up" | "down" | "delete") {
	const row = nav(page).locator(`[data-nav-board]:has(span[title="${name}"])`);
	await row.hover();
	await row.locator("[data-nav-board-menu]").click();
	await page.locator(`[role='menu'] [data-board-command='${command}']`).click();
}

/** "Add", then "Spec" on the open tab, with a title and one line; the block's id. The panel stays open. */
async function addSpec(page: Page, title: string): Promise<string> {
	const before = await page.locator("[data-spec-block]").count();
	await addOnCanvas(page.locator("[data-canvas-toolbar]"), "Spec");
	await specPanel(page).waitFor(T);
	await until("a spec block more", () => page.locator("[data-spec-block]").count(), (n) => n === before + 1);
	const id = (await page.locator("[data-spec-pane]").getAttribute("data-spec-pane"))!;
	const editor = specPanel(page).locator("[data-spec-editor] .ProseMirror");
	await until("the spec can be written in", () => editor.getAttribute("contenteditable").catch(() => null), (v) => v === "true", 20_000);
	await editor.locator("h1").click();
	await page.keyboard.type(title);
	await page.keyboard.press("Enter");
	await page.keyboard.type("What this spec asks for, in one line.");
	await until("the block shows the title", () => byId(page, id).locator("[data-spec-title]").innerText().catch(() => ""), (text) => text.trim() === title);
	return id;
}

/** "Write spec" in the opened spec, confirmed: the project made from that block. */
async function writeSpec(page: Page, blockId: string): Promise<Ctr> {
	await specPanel(page).getByRole("button", { name: "Write spec" }).click();
	const dialog = page.locator("[data-dialog='create-spec'][data-spec-mode='block']");
	await dialog.waitFor(T);
	await dialog.getByRole("button", { name: "Write spec" }).click();
	const made = await until("the project of the spec", containers, (list) => list.some((c) => c.specBlockId === blockId), 30_000);
	return made.find((c) => c.specBlockId === blockId)!;
}

async function closeSpec(page: Page) {
	if (!(await specPanel(page).count())) return;
	await specPanel(page).locator("[data-spec-close]").click();
	await specPanel(page).waitFor({ state: "detached", ...T });
}

/** Brings a block of the open tab into view from its row under "On this tab" (a block off screen is not drawn), selected. */
async function showBlock(page: Page, id: string) {
	await showProjects(page, "boards");
	await nav(page).locator(`[data-tab-outline] [data-list-row='${id}']`).click();
	await until("the block is selected", () => selectionOf(page), (ids) => ids.join() === id, 15_000);
	await byId(page, id).waitFor(T);
}

/** A message to a project's chat, for the scripted agent to act on. */
async function tellProject(containerId: string, text: string) {
	const list = await e2e.api<{ chats: { id: string }[] }>("alex", `/v1/workspaces/${ws}/chats?container=${containerId}`);
	await e2e.api("alex", `/v1/chats/${list.chats[0]!.id}/messages`, { json: { text, provider: "fake" } });
}

/** "Close project" from the project's row in the sidebar, up to the question about its unmerged monitors. */
async function closeFromSidebar(page: Page, slug: string): Promise<Locator> {
	await showProjects(page);
	const item = page.locator(`[data-container-row='${slug}']`);
	await item.waitFor(T);
	await item.getByRole("button").first().hover();
	await item.getByRole("button", { name: /^Close project \(archive\)/ }).click();
	await page.getByRole("dialog", { name: /^Close project/ }).getByRole("button", { name: /^Close (project|anyway)$/ }).click();
	const ask = page.locator("[data-unmerged-outputs='close']");
	await ask.waitFor(T);
	return ask;
}

/** The accent-filled (primary) buttons inside `scope`, by their text. The current place (a lichen fill too) is not one. */
const filled = (scope: Locator) =>
	scope.evaluate((root) => {
		const probe = document.createElement("span");
		probe.style.color = "var(--accent)";
		document.body.append(probe);
		const accent = getComputedStyle(probe).color;
		probe.remove();
		return [...root.querySelectorAll("button, a")].filter((el) => !el.matches("[aria-current], [aria-selected='true']") && getComputedStyle(el).backgroundColor === accent && el.getClientRects().length > 0).map((el) => (el.textContent ?? "").trim());
	});

/**
 * Moves the keyboard's focus to `target` with the Tab key: the control before it in the tab order is given the focus,
 * then Tab is pressed (Shift+Tab from the one after it, for the first control of a page). It then says how the focus
 * is drawn. A control that is not in the tab order, or that shows nothing when it has the focus, fails the journey.
 */
async function tabTo(page: Page, target: Locator, what: string): Promise<void> {
	await target.first().waitFor({ state: "attached", ...T });
	const from = await target.first().evaluate((el) => {
		el.scrollIntoView({ block: "center", inline: "nearest" });
		const shown = (node: HTMLElement) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden" && !node.closest("[inert]");
		const order = [...document.querySelectorAll<HTMLElement>("a[href], button, input:not([type='hidden']), select, textarea, summary, [tabindex], [contenteditable='true']")].filter((node) => node.tabIndex >= 0 && !(node as HTMLButtonElement).disabled && shown(node));
		const at = order.indexOf(el as HTMLElement);
		if (at < 0) return "absent" as const;
		const before = order[at - 1];
		const after = order[at + 1];
		if (before) return (before.focus(), "before" as const);
		if (after) return (after.focus(), "after" as const);
		return "alone" as const;
	});
	expect({ what, inTabOrder: from !== "absent" }).toEqual({ what, inTabOrder: true });
	// The only control there is: Tab away and back.
	if (from === "alone") await target.first().focus();
	await page.keyboard.press(from === "after" ? "Shift+Tab" : "Tab");
	if (from === "alone") await page.keyboard.press("Shift+Tab");
	const seen = await target.first().evaluate((el) => {
		const active = document.activeElement as HTMLElement | null;
		// A text field in a field wrapper draws its ring on the wrapper's edge.
		const drawn = active?.matches("input, textarea") ? (active.closest<HTMLElement>("[data-field]") ?? active) : active;
		const style = drawn ? getComputedStyle(drawn) : null;
		return {
			reached: active === el,
			active: active ? `${active.tagName.toLowerCase()} ${(active.getAttribute("aria-label") ?? active.textContent ?? "").trim().slice(0, 40)}` : "nothing",
			focusVisible: !!active?.matches(":focus-visible"),
			outline: !!style && style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0,
			ring: !!style && style.boxShadow !== "none",
			border: style?.borderColor ?? "",
		};
	});
	expect({ what, reached: seen.reached, focused: seen.active }).toEqual({ what, reached: true, focused: seen.active });
	expect({ what, focusVisible: seen.focusVisible, shown: seen.outline || seen.ring }).toEqual({ what, focusVisible: true, shown: true });
}

/** Whether the element with the keyboard's focus matches `selector`, and whether its focus is drawn. */
const focusShown = (page: Page, selector: string) =>
	page.evaluate((sel) => {
		const active = document.activeElement as HTMLElement | null;
		const style = active ? getComputedStyle(active) : null;
		return { there: !!active?.matches(sel), shown: !!style && ((style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== "none") };
	}, selector);

beforeAll(async () => {
	e2e = await startE2E();
	ws = e2e.seeded.workspace!.id;
	base = e2e.path("/:org/w/:workspace");
	if (PG) {
		const { SQL } = await import("bun");
		const db = new SQL(PG);
		await db.unsafe("create table if not exists criteria_orders (id int primary key, total int)");
		await db.unsafe("delete from criteria_orders");
		await db.unsafe("insert into criteria_orders values (1, 40), (2, 60), (3, 25)");
		await db.close();
		source = (await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/insights/sources`, { json: { name: "shop-replica", url: PG, sslMode: "disable" } })).id;
	}
	// Its tables are read once, as the stat form does before the first question: the agent is told what it may query.
	if (source) await e2e.api("alex", `/v1/insights/sources/${source}/introspect`, { method: "POST", json: {} });
	alex = await openCanvas(e2e, "alex", WIDE);
}, 120_000);
afterAll(() => e2e?.stop());

describe("redesign criteria: navigation and boards", () => {
	let plans = "";
	let research = "";

	test(
		"A board has tabs in its top row; a tab can be added, renamed, reordered and deleted, and a board can be added, renamed and deleted from the sidebar",
		journey("criteria-tabs", () => [alex], async () => {
			// The board that was there before boards had names is the first one, with its canvas as the tab "Main".
			// (A sheet row from before boards, without `boardId`, becomes a board with that one tab the first time the
			// list is read: `apps/api/src/lib/boards.test.ts` inserts such a row and reads the list. Here the same list
			// is what the board's top row and the sidebar draw.)
			expect(await tabNames(alex)).toEqual(["Main"]);

			// Added and renamed.
			plans = await addTab(alex, "Plans");
			const later = await addTab(alex, "Later");
			expect(await tabNames(alex)).toEqual(["Main", "Plans", "Later"]);
			await tabCommand(alex, later, "rename");
			await alex.locator("[data-sheet-rename]").fill("Someday");
			await alex.locator("[data-sheet-rename]").press("Enter");
			await until("renamed from the menu", () => tabNames(alex), (names) => names.join() === "Main,Plans,Someday");

			// Reordered: "Move left" puts it before Plans, and the order is the workspace's (a reload shows the same).
			await tabCommand(alex, later, "left");
			await until("moved left", () => tabNames(alex), (names) => names.join() === "Main,Someday,Plans");
			await until("the API has the order", async () => (await sheets()).sheets.map((s) => s.name).filter((name) => name === "Someday" || name === "Plans"), (names) => names.join() === "Someday,Plans");
			await alex.reload();
			await synced(alex);
			await until("the order after a reload", () => tabNames(alex), (names) => names.join() === "Main,Someday,Plans", 20_000);

			// Every tab is reachable from the board's top row: each opens its own canvas.
			for (const [name, id] of [["Plans", plans], ["Main", "first"], ["Someday", later]] as const) {
				await tab(alex, name).click();
				await until(`${name} is open`, () => tab(alex, name).getAttribute("aria-selected"), (v) => v === "true");
				await alex.waitForSelector(`[data-view='canvas'][data-sheet='${id}'] [data-canvas][data-sync='synced']`, { state: "attached", ...T });
			}

			// Deleted, after a question.
			await tabCommand(alex, later, "delete");
			await alex.getByRole("dialog").getByRole("button", { name: "Delete tab" }).click();
			await until("the tab is gone", () => tabNames(alex), (names) => names.join() === "Main,Plans", 20_000);
			expect((await sheets()).sheets.some((s) => s.id === later)).toBe(false);

			// Boards, from the sidebar: added (with one tab of its own), renamed, and deleted.
			research = await addBoard(alex, "Research");
			expect(await boardNames(alex)).toEqual(["Board", "Research"]);
			await boardCommand(alex, "Research", "rename");
			await nav(alex).locator("[data-nav-board-rename]").fill("Research notes");
			await nav(alex).locator("[data-nav-board-rename]").press("Enter");
			await until("the board is renamed", () => boardNames(alex), (names) => names.join() === "Board,Research notes");
			await until("the API has the name", async () => (await sheets()).boards.map((b) => b.name), (names) => names.includes("Research notes"));

			await addBoard(alex, "Scrap");
			expect(await boardNames(alex)).toEqual(["Board", "Research notes", "Scrap"]);
			await boardCommand(alex, "Scrap", "delete");
			await alex.getByRole("dialog").getByRole("button", { name: "Delete board" }).click();
			await until("the board is gone", () => boardNames(alex), (names) => names.join() === "Board,Research notes", 20_000);
			expect((await sheets()).boards.map((b) => b.name)).toEqual(["Board", "Research notes"]);
			// Its tab went with it; the first board is on screen again, with its own tabs.
			await until("the first board's tabs", () => tabNames(alex), (names) => names.join() === "Main,Plans", 20_000);
		}),
		180_000,
	);

	test(
		"On this tab in the sidebar lists the open tab's blocks with groups nested, and a click brings the block into view",
		journey("criteria-outline", () => [alex], async () => {
			await toFirstBoard(alex);
			// A group far from everything else, with a note inside it.
			const doc = await mainDoc();
			const group = doc.add({ type: "context", x: 9000, y: 7000, w: 320, h: 240, title: "Far group", by: "Alex" });
			const inside = doc.add({ type: "note", x: 0, y: 0, title: "", parent: group, by: "Alex" }, "**Far note**\n\nA long way from the rest.\n");
			const outline = nav(alex).locator("[data-tab-outline]");
			await until("the outline lists the group", () => outline.locator(`[data-list-row='${group}']`).count(), (n) => n === 1, 20_000);
			doc.close();

			// The group is a row at the top level; its note is a row under it, one level in.
			expect(await outline.locator(`[data-list-row='${group}']`).getAttribute("data-depth")).toBe("0");
			await until("the note is nested in the group", () => outline.locator(`[data-list-row='${inside}']`).getAttribute("data-depth").catch(() => null), (depth) => depth === "1");
			expect(await outline.locator(`[data-list-row='${inside}']`).getAttribute("aria-level")).toBe("2");
			// The seeded group's two rules are nested the same way, and the blocks outside a group are not.
			const rules = outline.locator("[data-list-row]").filter({ hasText: "UI rules" }).first();
			expect(await rules.getAttribute("data-depth")).toBe("0");
			expect(await outline.locator("[data-list-row][data-depth='1']").count()).toBeGreaterThanOrEqual(3);
			expect(await outline.locator(`[data-list-row='${e2e.seeded.blocks!.brief}']`).getAttribute("data-depth")).toBe("0");

			// The far note is not on screen (a block off screen is not even drawn). A click on its row shows it.
			expect(await byId(alex, inside).count()).toBe(0);
			await outline.locator(`[data-list-row='${inside}']`).click();
			await until("the block is selected", () => selectionOf(alex), (ids) => ids.join() === inside, 15_000);
			await until(
				"the block is inside the window",
				async () => {
					const box = await byId(alex, inside).boundingBox().catch(() => null);
					const area = await alex.locator("[data-view='canvas'] [data-canvas]").first().boundingBox();
					return !!box && !!area && box.x >= area.x && box.y >= area.y && box.x + box.width <= area.x + area.width && box.y + box.height <= area.y + area.height;
				},
				Boolean,
				15_000,
			);
			expect(await outline.locator(`[data-list-row='${inside}']`).getAttribute("data-selected")).toBe("");
			await alex.locator("[data-canvas]").first().focus();
			await alex.keyboard.press("Escape");
		}),
		90_000,
	);

	test(
		"Addresses that worked before (?sheet=, monitors?section=…, monitors/insights/<id>) still open the right place",
		journey("criteria-addresses", () => [alex, beside], async () => {
			const page = (beside = await e2e.open("alex", `/:org/w/:workspace?sheet=${plans}`, WIDE));
			// ?sheet=<id>: that tab of its board.
			await page.waitForSelector(`[data-view='canvas'][data-sheet='${plans}'] [data-canvas][data-sync='synced']`, { state: "attached", timeout: 30_000 });
			expect(await tab(page, "Plans").getAttribute("aria-selected")).toBe("true");
			await goto(page, `/:org/w/:workspace?sheet=${research}`);
			await page.waitForSelector(`[data-view='canvas'][data-sheet='${research}'] [data-canvas][data-sync='synced']`, { state: "attached", ...T });
			await showProjects(page, "boards");
			await until("its board is the open one", () => nav(page).locator("[data-nav-board][data-current]").innerText().catch(() => ""), (text) => text.includes("Research notes"));

			// monitors?section=…: the one Monitors list, with the part the address names open.
			// (Made by hand, so they run in the workspace at once: an empty list has no sections to open.)
			await e2e.api("alex", `/v1/workspaces/${ws}/monitors/cron`, { json: { name: "Weekly digest", schedule: "1h" } });
			await e2e.api("alex", `/v1/workspaces/${ws}/monitors/environments`, { json: { name: "local" } });
			await goto(page, "/:org/w/:workspace/monitors?section=cron");
			await page.locator("[data-view='monitors'] [data-monitors-group='running'][data-open='true']").waitFor({ timeout: 30_000 });
			expect(await page.locator("[data-view='monitors']").getAttribute("data-monitors-filter")).toBe("running");
			// The environments are the editor at the right, always open; their old address is the same page.
			await goto(page, "/:org/w/:workspace/monitors?section=environments");
			await page.locator("[data-view='monitors'] [data-monitors-group='environments'][data-open='true'] [data-environment-editor] [data-environment='local']").waitFor(T);
			for (const section of ["alerts", "status", "incidents"]) {
				await goto(page, `/:org/w/:workspace/monitors?section=${section}`);
				await page.locator(`[data-view='monitors'] [data-monitors-group='alerts'][data-open='true'] [data-monitors-part='${section}']`).waitFor(T);
			}

			// monitors/insights/<id>: an insight board from before stats opens as the tab of the board "Stats" it became.
			const database = source || (await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/insights/sources`, { json: { name: "old-replica", url: "postgres://reader:reader@127.0.0.1:1/old", sslMode: "disable" } })).id;
			const old = await e2e.api<{ id: string; holder: boolean }>("alex", `/v1/workspaces/${ws}/insights/boards`, { json: { name: "Signups", sourceId: database } });
			expect(old.holder).toBe(false);
			await goto(page, `/:org/w/:workspace/monitors/insights/${old.id}`);
			await page.waitForURL(/\?sheet=sht_/, { timeout: 30_000 });
			const moved = await e2e.api<{ holder: boolean; sheetId: string | null }>("alex", `/v1/insights/boards/${old.id}`);
			expect(moved.holder).toBe(true);
			expect(new URL(page.url()).searchParams.get("sheet")).toBe(moved.sheetId);
			await page.waitForSelector(`[data-view='canvas'][data-sheet='${moved.sheetId}'] [data-canvas][data-sync='synced']`, { state: "attached", ...T });
			expect(await tab(page, "Signups").getAttribute("aria-selected")).toBe("true");
			await showProjects(page, "boards");
			await until("the board Stats is the open one", () => nav(page).locator("[data-nav-board][data-current]").innerText().catch(() => ""), (text) => text.includes("Stats"));
			// The old address of the Insights section leads to Insights, where the databases are listed as its sources.
			await goto(page, "/:org/w/:workspace/monitors?section=insights");
			await page.waitForURL(/\/insights$/, { timeout: 30_000 });
			await page.locator("[data-view='insights'] [data-insights-sources] [data-database-row]").first().waitFor({ timeout: 30_000 });
			await page.context().close();
			beside = undefined;
		}),
		240_000,
	);

	// The project page's old addresses (the project page is another step's subject: left as it was, in a journey of its own).
	test(
		"Addresses of a project that worked before (c/<slug>?tab=…) still open the right place",
		journey("criteria-addresses-project", () => [alex, beside], async () => {
			const page = (beside = await e2e.open("alex", "/:org/w/:workspace", WIDE));
			// The seeded project's spec waits for its review, so its page is the spec itself (nothing opens over it).
			// c/<slug>?tab=spec: that page, with the spec in its editor. ?tab=progress: the plan under the spec. ?tab=context
			// and ?tab=canvas (the project's board, which is gone): the page, at #context. ?tab=files|git: those views.
			const project = `/:org/w/:workspace/c/${e2e.seeded.container!.slug}`;
			await goto(page, `${project}?tab=spec`);
			await page.locator("[data-view='container'][data-project-form='spec'] [data-spec-page] [data-spec-pane]").waitFor({ timeout: 30_000 });
			// On a spec in review the spec is the page: the old address loses its `tab`, and no `open` stays behind to open the spec over the project once it starts.
			await until("?tab=spec leads to the bare page", () => new URL(page.url()).search, (search) => search === "", 20_000);
			expect(await page.locator("[data-spec-opened]").count()).toBe(0);
			await goto(page, `${project}?tab=progress`);
			await page.locator("[data-view='container'] [data-spec-page] [data-project-progress]").waitFor(T);
			expect(new URL(page.url()).searchParams.get("open")).toBe("plan");
			for (const old of ["context", "canvas"]) {
				await goto(page, `${project}?tab=${old}`);
				await until(`?tab=${old} leads to the Context section`, () => new URL(page.url()).hash, (hash) => hash === "#context", 20_000);
				// (That the context is then on screen is the journey after this one: on the spec's page it is a tab of the chat column.)
				await page.locator("[data-view='container'][data-project-view='page'] [data-project-page]").waitFor(T);
				expect(new URL(page.url()).searchParams.get("tab")).toBeNull();
				expect(await page.locator("[data-spec-opened]").count()).toBe(0);
			}
			for (const view of ["files", "git"]) {
				await goto(page, `${project}?tab=${view}`);
				await page.locator(`[data-view='container'][data-project-view='${view}']`).waitFor(T);
			}

			await page.context().close();
			beside = undefined;
		}),
		240_000,
	);

	test(
		"An address that asks for a project's context (c/<slug>?tab=context) shows that context while its spec waits for review",
		journey("criteria-address-context", () => [beside], async () => {
			// On its own, apart from the addresses above: on the spec's page the context is the tab "Context" of the chat
			// column, and the old address has to bring it on screen as it does the Context card of a started project.
			const page = (beside = await e2e.open("alex", `/:org/w/:workspace/c/${e2e.seeded.container!.slug}?tab=context`, WIDE));
			await page.locator("[data-view='container'][data-project-form='spec'] [data-spec-page]").waitFor({ timeout: 30_000 });
			await until("?tab=context leads to #context", () => new URL(page.url()).hash, (hash) => hash === "#context", 20_000);
			await page.locator("[data-project-section='context']").waitFor(T);
			await page.context().close();
			beside = undefined;
		}),
		90_000,
	);

	test(
		"A workspace can hold several spec blocks on several boards and tabs, each with a project of its own or none",
		journey("criteria-specs", () => [alex], async () => {
			const before = new Set((await containers()).map((c) => c.id));
			// One on the first board's first tab, with a project.
			await toFirstBoard(alex);
			const first = await addSpec(alex, "Bulk delete for assets");
			const firstProject = await writeSpec(alex, first);
			// "Write spec" opens the project's page (its spec, to review): back to the board for the next one.
			await alex.waitForURL(new RegExp(`/c/${firstProject.slug}`), T);
			await toFirstBoard(alex);
			await closeSpec(alex);
			// One on another tab of the same board, with a project of its own.
			await tab(alex, "Plans").click();
			await alex.waitForSelector(`[data-view='canvas'][data-sheet='${plans}'] [data-canvas][data-sync='synced']`, { state: "attached", ...T });
			const second = await addSpec(alex, "Folders for the asset library");
			const secondProject = await writeSpec(alex, second);
			await alex.waitForURL(new RegExp(`/c/${secondProject.slug}`), T);
			// One on another board, left without a project.
			await showProjects(alex, "boards");
			await nav(alex).locator("[data-nav-board]:has(span[title='Research notes']) [data-sidebar-nav='board']").click();
			await alex.waitForSelector(`[data-view='canvas'][data-sheet='${research}'] [data-canvas][data-sync='synced']`, { state: "attached", ...T });
			const third = await addSpec(alex, "Search across folders");
			await closeSpec(alex);

			// Two projects, each made from its own block, each from its own tab; the third block made none.
			const made = (await containers()).filter((c) => !before.has(c.id));
			expect(made.map((c) => c.specBlockId).sort()).toEqual([first, second].sort());
			expect(firstProject.id).not.toBe(secondProject.id);
			expect(made.find((c) => c.id === firstProject.id)).toMatchObject({ title: "Bulk delete for assets", sourceSheetId: null });
			expect(made.find((c) => c.id === secondProject.id)).toMatchObject({ title: "Folders for the asset library", sourceSheetId: plans });
			expect(made.some((c) => c.specBlockId === third)).toBe(false);

			// Each block says so where it is: the third has no project, the other two name theirs and open it.
			expect((await byId(alex, third).locator("[data-spec-state]").innerText()).trim()).toBe("No project yet");
			expect(await byId(alex, third).getByRole("button", { name: "Write spec" }).count()).toBe(1);
			await showProjects(alex, "boards");
			await nav(alex).locator("[data-nav-board]:has(span[title='Board']) [data-sidebar-nav='board']").click();
			await tab(alex, "Plans").click();
			await byId(alex, second).waitFor(T);
			await until("the second block mirrors its project", () => byId(alex, second).locator("[data-spec-block]").getAttribute("data-spec-project"), (label) => !!label, 30_000);
			expect(await byId(alex, second).getByRole("button", { name: "Open project" }).count()).toBe(1);
			expect(await alex.locator("[data-spec-block]").count()).toBe(1);
			await tab(alex, "Main").click();
			await byId(alex, first).waitFor(T);
			await until("the first block mirrors its project", () => byId(alex, first).locator("[data-spec-block]").getAttribute("data-spec-project"), (label) => !!label, 30_000);
			await byId(alex, first).getByRole("button", { name: "Open project" }).click();
			await alex.waitForURL(new RegExp(`/c/${firstProject.slug}`), T);
			await toFirstBoard(alex);
			// Both projects are in the sidebar, as two rows.
			await showProjects(alex);
			for (const project of [firstProject, secondProject]) await alex.locator(`[data-container-row='${project.slug}']`).waitFor(T);
			// The agents complete the two drafts: nothing is left working when the next journey starts.
			await until("both specs are ready for review", containers, (list) => [firstProject, secondProject].every((p) => list.find((c) => c.id === p.id)?.status === "draft"), 120_000);
		}),
		300_000,
	);
});

describe("redesign criteria: what a project makes", () => {
	const HOST = "http://127.0.0.1:9";
	const PROTOTYPE_PAGE = encodeURIComponent("prototypes/folder-picker-in-the-move-dialog/round-1/bulk-bar.html");
	/**
	 * A project whose work was started. The seeded project's spec waits for its review, so its page is the spec, which
	 * does not list what the project made: "Made by this project" is a section of the page of a started project. The
	 * seeded project is asked for the same things (the journeys about closing use what it made); this one shows them.
	 */
	let shown: Ctr | undefined;
	async function startedProject(): Promise<Ctr> {
		if (shown) return shown;
		const made = await e2e.api<Ctr>("alex", `/v1/workspaces/${ws}/containers`, { json: { title: "Move dialog for assets", flow: "direct", instructions: "Tidy the move dialog.", blockIds: [], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] } });
		return (shown = await until("the started project is done", () => e2e.api<Ctr & { agentState: string }>("alex", `/v1/containers/${made.id}`), (c) => c.status === "done" && c.agentState !== "running", 90_000));
	}

	test(
		"A prototype asked for inside a project appears on the project page and not on a board",
		journey("criteria-project-prototype", () => [alex, beside], async () => {
			const seeded = e2e.seeded.container!;
			const board = await mainDoc();
			const onBoard = () => board.blocks().filter((b) => b.type === "prototype").length;
			const before = onBoard();
			const tabsBefore = (await sheets()).sheets.length;
			await tellProject(seeded.id, "Make a prototype: Folder picker in the move dialog");
			const project = await startedProject();
			await tellProject(project.id, "Make a prototype: Folder picker in the move dialog");
			const page = (beside = await e2e.open("alex", `/:org/w/:workspace/c/${project.slug}`, WIDE));
			await page.locator("[data-view='container'][data-project-form='project'] [data-project-cards]").waitFor({ timeout: 30_000 });
			const made = page.locator("[data-view='container'] [data-project-section='made']");
			// Under "Made by this project": the gallery, with the same screens a board's prototype block has.
			const listed = made.locator("[data-project-prototype] [data-prototype-block]");
			await listed.waitFor({ timeout: 90_000 });
			await until("the gallery", () => listed.getAttribute("data-prototype-state"), (state) => state === "ready", 60_000);
			expect(await made.getAttribute("data-made")).toBe("1");
			expect(await made.innerText()).toContain("Made by this project");
			expect(await made.innerText()).toContain("1 prototype");
			expect(await listed.locator("[data-prototype-screen]").evaluateAll((els) => els.map((el) => el.getAttribute("data-prototype-screen")))).toEqual(["today", "selecting", "bulk-bar"]);
			expect((await listed.locator("[data-prototype-title]").innerText()).trim()).toContain("Folder picker in the move dialog");
			// Its pages are files of the project, not of the workspace.
			const inProject = await e2e.api<{ content: string }>("alex", `/v1/workspaces/${ws}/fs/file?scope=container&container=${project.slug}&path=${PROTOTYPE_PAGE}`);
			expect(inProject.content).toContain("Bulk bar");
			// The same for the project whose spec waits for review: its prototype is in its own files (its page has no list of them).
			await until("the seeded project's prototype", () => e2e.api<{ content: string }>("alex", `/v1/workspaces/${ws}/fs/file?scope=container&container=${seeded.slug}&path=${PROTOTYPE_PAGE}`).then((file) => file.content, () => ""), (content) => content.includes("Bulk bar"), 90_000);
			// Not on a board: no prototype block on the first tab, none on any other tab, and no tab more.
			expect(onBoard()).toBe(before);
			const all = await sheets();
			expect(all.sheets.length).toBe(tabsBefore);
			for (const sheet of all.sheets.filter((s) => s.id)) {
				const doc = await sheetDoc(sheet.id!);
				expect({ tab: sheet.name, prototypes: doc.blocks().filter((b) => b.type === "prototype").length }).toEqual({ tab: sheet.name, prototypes: 0 });
				doc.close();
			}
			board.close();
			await toFirstBoard(alex);
			expect(await alex.locator(`${TOP}:has([data-prototype-block])`).count()).toBe(0);
			await page.context().close();
			beside = undefined;
		}),
		240_000,
	);

	test(
		"A flow, cron monitor or environment that a project's agent creates appears under Made by this project with the files it came from",
		journey("criteria-project-monitors", () => [alex, beside], async () => {
			const seeded = e2e.seeded.container!;
			// The started project of the journey before shows what it made on its page; the seeded one is asked for the same
			// under the names the journeys about closing look for. (Two projects cannot share a monitor's name.)
			const project = await startedProject();
			const asked = (names: { flow: string; cron: string; env: string }) =>
				[
					"@@write menu.json",
					JSON.stringify({ name: names.flow, steps: [{ id: "s1", name: "Menu", method: "GET", url: `${HOST}/health`, assertions: [{ type: "status_code", expected: 200 }] }] }),
					"@@end",
					"@@yard flow create menu.json --source atlas:README.md --source atlas:package.json",
					"@@write export.json",
					JSON.stringify({ name: names.cron, schedule: "0 2 * * *", graceSeconds: 600 }),
					"@@end",
					"@@yard cron create export.json --source atlas:package.json",
					`@@yard env set ${names.env} HOST ${HOST} --create --source atlas:README.md`,
				].join("\n");
			const NAMES = { flow: "Move endpoint", cron: "Nightly move", env: "preview" };
			await tellProject(seeded.id, asked({ flow: "Menu endpoint", cron: "Nightly export", env: "staging" }));
			await tellProject(project.id, asked(NAMES));
			const monitorsOf = async (id: string) => [...(await flows()), ...(await crons()), ...(await environments())].filter((m) => m.containerId === id);
			await until("the seeded project's three monitors", async () => (await monitorsOf(seeded.id)).map((m) => m.name).sort(), (names) => names.join() === "Menu endpoint,Nightly export,staging", 90_000);
			await until("the started project's three monitors", async () => (await monitorsOf(project.id)).map((m) => m.name).sort(), (names) => names.join() === "Move endpoint,Nightly move,preview", 90_000);
			// Each is a draft of its project: it does not run.
			for (const monitor of [...(await monitorsOf(seeded.id)), ...(await monitorsOf(project.id))]) expect({ name: monitor.name, liveAt: monitor.liveAt }).toEqual({ name: monitor.name, liveAt: null });

			const page = (beside = await e2e.open("alex", `/:org/w/:workspace/c/${project.slug}`, WIDE));
			const made = page.locator("[data-view='container'] [data-project-section='made']");
			await until("the three are listed", () => made.locator("[data-monitor-outputs] [data-output]").count(), (n) => n === 3, 30_000);
			expect(await made.innerText()).toContain("3 monitors");
			const files = async (name: string) => (await made.locator(`[data-output-name='${name}'] [data-output-files]`).innerText()).replace(/\s+/g, " ").trim();
			expect(await files(NAMES.flow)).toMatch(/^From (README\.md|package\.json) and 1 more file in atlas$/);
			expect(await files(NAMES.cron)).toBe("From package.json in atlas");
			expect(await files(NAMES.env)).toBe("From README.md in atlas");
			// Each row says what kind it is.
			expect((await made.locator(`[data-output-name='${NAMES.flow}']`).innerText()).replace(/\s+/g, " ")).toContain("Flow");
			expect((await made.locator(`[data-output-name='${NAMES.cron}']`).innerText()).replace(/\s+/g, " ")).toContain("Cron");
			expect((await made.locator(`[data-output-name='${NAMES.env}']`).innerText()).replace(/\s+/g, " ")).toContain("Environment");
			// The prototype of the journey before is in the same section.
			expect(await made.locator("[data-project-prototype]").count()).toBe(1);
			await page.context().close();
			beside = undefined;
			// The started project goes, with what it made: the journeys after this one are about the seeded project's monitors.
			await e2e.api("alex", `/v1/containers/${project.id}?force=true&outputs=delete`, { method: "DELETE" });
			shown = undefined;
		}),
		180_000,
	);

	test(
		"Closing a project with unmerged monitors asks whether to merge or delete them: Merge turns them on in the workspace and closes the project",
		journey("criteria-close-merge", () => [alex], async () => {
			const project = e2e.seeded.container!;
			await toFirstBoard(alex);
			const ask = await closeFromSidebar(alex, project.slug);
			// The question: both answers and a way out. One primary button, the merge.
			await ask.getByRole("button", { name: "Delete them with the project" }).waitFor();
			await ask.getByRole("button", { name: "Cancel" }).waitFor();
			expect((await ask.innerText()).replace(/\s+/g, " ")).toContain("made monitors that are not merged");
			await ask.getByRole("button", { name: "Merge them into the workspace" }).click();
			await ask.waitFor({ state: "detached", ...T });

			// The project is closed, and its monitors are the workspace's: live, and not the project's any more.
			await until("the project is closed", async () => (await e2e.api<Ctr>("alex", `/v1/containers/${project.id}`)).closedAt, (at) => !!at, 60_000);
			const merged = await until("the monitors run in the workspace", async () => [...(await flows()), ...(await crons()), ...(await environments())].filter((m) => ["Menu endpoint", "Nightly export", "staging"].includes(m.name)), (list) => list.length === 3 && list.every((m) => !!m.liveAt && m.containerId === null), 30_000);
			expect(merged.find((m) => m.name === "Menu endpoint")).toMatchObject({ active: true });
			await until("the project's row is gone from the open ones", () => alex.locator(`[data-container-row='${project.slug}']`).count(), (n) => n === 0, 20_000);
			// The Monitors page lists them under Running, and nothing waits in a project.
			await goto(alex, "/:org/w/:workspace/monitors");
			await alex.locator("[data-monitors-group='running'] [data-flow-name='Menu endpoint']").waitFor({ timeout: 30_000 });
			await alex.locator("[data-monitors-group='running'] [data-cron-name='Nightly export']").waitFor(T);
			expect(await alex.locator(`[data-waiting-project='${project.slug}']`).count()).toBe(0);
		}),
		180_000,
	);

	test(
		"Closing a project with unmerged monitors asks whether to merge or delete them: Delete removes them with the project",
		journey("criteria-close-delete", () => [alex], async () => {
			// One of the projects made from a spec block: its agent makes a flow, which waits in the project.
			const project = (await containers()).find((c) => c.title === "Folders for the asset library")!;
			const flow = JSON.stringify({ name: "Folders endpoint", steps: [{ id: "s1", name: "Folders", method: "GET", url: `${HOST}/folders`, assertions: [{ type: "status_code", expected: 200 }] }] });
			await tellProject(project.id, `@@write folders.json\n${flow}\n@@end\n@@yard flow create folders.json --source atlas:README.md`);
			const made = await until("the project's flow", async () => (await flows()).find((f) => f.name === "Folders endpoint") ?? null, (f) => !!f, 90_000);
			expect(made).toMatchObject({ liveAt: null, containerId: project.id });

			await toFirstBoard(alex);
			const ask = await closeFromSidebar(alex, project.slug);
			await ask.getByRole("button", { name: "Merge them into the workspace" }).waitFor();
			await ask.getByRole("button", { name: "Delete them with the project" }).click();
			await ask.waitFor({ state: "detached", ...T });
			await until("the project is closed", async () => (await e2e.api<Ctr>("alex", `/v1/containers/${project.id}`)).closedAt, (at) => !!at, 60_000);
			// The flow is gone: not a draft, not running, not found.
			await until("the flow is gone", async () => (await flows()).some((f) => f.name === "Folders endpoint"), (there) => !there, 30_000);
			const res = await fetch(`${e2e.apiUrl}/v1/monitors/flows/${made!.id}`, { headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex } });
			expect(res.status).toBe(404);
			await goto(alex, "/:org/w/:workspace/monitors");
			await alex.locator("[data-monitors-group='running'] [data-flow-name='Menu endpoint']").waitFor({ timeout: 30_000 });
			expect(await alex.locator("[data-flow-name='Folders endpoint']").count()).toBe(0);
			expect(await alex.locator(`[data-waiting-project='${project.slug}']`).count()).toBe(0);
		}),
		180_000,
	);
});

describe("redesign criteria: prototypes", () => {
	const DIR = "prototypes/bulk-select-in-the-asset-library";
	let proto = "";
	let hannah: Page;
	const block = (page: Page) => byId(page, proto).locator("[data-prototype-block]");

	test(
		"The first round includes a capture of the page as it is today: the screen marked as the capture is shown first and labelled so",
		journey("criteria-prototype-capture", () => [alex], async () => {
			await toFirstBoard(alex);
			const brief = e2e.seeded.blocks!.brief;
			await showBlock(alex, brief);
			// "Build prototype" in the request field, with the selected block as its context: the block is on the tab at once.
			await requestFromBoard(alex, "prototype", "Bulk select in the asset library");
			await alex.locator(`${TOP}:has([data-prototype-block])`).waitFor(T);
			proto = (await alex.locator(`${TOP}:has([data-prototype-block])`).getAttribute("data-bid"))!;
			await until("the gallery", () => block(alex).getAttribute("data-prototype-state"), (state) => state === "ready", 90_000);

			// The manifest marks one screen as the capture; it is the first of the gallery, and says what it is.
			const manifest = JSON.parse((await e2e.api<{ content: string }>("alex", `/v1/workspaces/${ws}/fs/file?scope=workspace&path=${encodeURIComponent(`${DIR}/prototype.json`)}`)).content) as { rounds: { screens: { id: string; capture?: boolean; page?: string }[] }[] };
			expect(manifest.rounds[0]!.screens.filter((screen) => screen.capture).map((screen) => screen.id)).toEqual(["today"]);
			const screens = block(alex).locator("[data-prototype-screen]");
			expect(await screens.first().getAttribute("data-prototype-screen")).toBe("today");
			expect((await screens.first().innerText()).replace(/\s+/g, " ")).toContain("As it is today");
			// Only the capture says so.
			expect(await block(alex).locator("[data-prototype-screen]").filter({ hasText: "As it is today" }).count()).toBe(1);
			await until("the capture's picture loads", () => screens.first().locator("img").evaluate((el) => (el as HTMLImageElement).naturalWidth).catch(() => 0), (w) => w > 0, 20_000);

			// In the review it is first too, named as the page as it is today, with no page of its own and no comment field.
			await block(alex).locator("[data-prototype-open]").click();
			await review(alex).waitFor(T);
			const list = review(alex).locator("[data-prototype-review-list] [data-prototype-review-screen]");
			expect(await list.first().getAttribute("data-prototype-review-screen")).toBe("today");
			await list.first().click();
			await until("the capture is the open screen", () => review(alex).locator("[data-prototype-detail]").getAttribute("data-prototype-detail"), (id) => id === "today");
			const body = (await review(alex).locator("[data-prototype-review-body]").innerText()).replace(/\s+/g, " ");
			expect(body).toContain("A capture of the page as it is today");
			expect(body).toContain("This is the page as it is today. Comment on the screens that change it.");
			expect(await review(alex).locator("[data-prototype-page]").count()).toBe(0);
			expect(await review(alex).locator("[data-prototype-add]").count()).toBe(0);
			await review(alex).locator("[data-prototype-review-close]").click();
			await review(alex).waitFor({ state: "detached", ...T });
		}),
		240_000,
	);

	test(
		"A screen can be given one or more comments, and has no Approve or Reject; comments survive a reload and are seen by another person on the board",
		journey("criteria-prototype-comments", () => [alex, hannah], async () => {
			hannah = await openCanvas(e2e, "hannah", WIDE);
			await showBlock(hannah, proto);
			await until("Hannah sees the gallery", () => block(hannah).getAttribute("data-prototype-state"), (state) => state === "ready", 30_000);
			expect(await block(hannah).locator("[data-prototype-screen-comments]").count()).toBe(0);

			// Alex writes two comments on one screen.
			await block(alex).locator("[data-prototype-open]").click();
			await review(alex).waitFor(T);
			await review(alex).locator("[data-prototype-review-screen='bulk-bar']").click();
			await until("the open screen", () => review(alex).locator("[data-prototype-screen-title]").innerText(), (text) => text.trim() === "Bulk bar");
			for (const [n, text] of [[1, "Say how many assets are selected."], [2, "Move the bar above the grid."]] as const) {
				await review(alex).locator("[data-prototype-add] textarea").fill(text);
				await review(alex).locator("[data-prototype-add]").getByRole("button", { name: "Comment" }).click();
				await until(`comment ${n} is listed`, () => review(alex).locator("[data-prototype-comments] [data-prototype-comment]").count(), (count) => count === n);
			}
			expect(await review(alex).locator("[data-prototype-review-screen='bulk-bar'] [data-prototype-review-count]").getAttribute("data-prototype-review-count")).toBe("2");
			// No verdict anywhere: not in the review, not on the block.
			expect(await review(alex).getByRole("button", { name: /approve|reject/i }).count()).toBe(0);
			expect(await review(alex).getByText(/\b(approve|reject)/i).count()).toBe(0);
			expect(await block(alex).getByRole("button", { name: /approve|reject/i }).count()).toBe(0);

			// Hannah, who had the board open all along, sees both without doing anything: on the block, then in the review.
			await until("Hannah's block counts both", () => block(hannah).locator("[data-prototype-screen='bulk-bar'] [data-prototype-screen-comments]").getAttribute("data-prototype-screen-comments").catch(() => null), (n) => n === "2", 20_000);
			await block(hannah).locator("[data-prototype-open]").click();
			await review(hannah).waitFor(T);
			await review(hannah).locator("[data-prototype-review-screen='bulk-bar']").click();
			await until("Hannah reads both", () => review(hannah).locator("[data-prototype-comments] [data-prototype-comment-text]").allInnerTexts(), (texts) => texts.map((t) => t.trim()).sort().join("|") === "Move the bar above the grid.|Say how many assets are selected.");
			expect((await review(hannah).locator("[data-prototype-comments]").innerText()).replace(/\s+/g, " ")).toContain("Alex");
			expect(await review(hannah).getByRole("button", { name: /approve|reject/i }).count()).toBe(0);
			// She adds one of her own on the same screen, which Alex sees arrive in the open review.
			await review(hannah).locator("[data-prototype-add] textarea").fill("Keep Undo after a delete.");
			await review(hannah).locator("[data-prototype-add]").getByRole("button", { name: "Comment" }).click();
			await until("Alex sees the third", () => review(alex).locator("[data-prototype-comments] [data-prototype-comment]").count(), (count) => count === 3, 20_000);
			await review(hannah).locator("[data-prototype-review-close]").click();
			await review(alex).locator("[data-prototype-review-close]").click();
			await review(alex).waitFor({ state: "detached", ...T });

			// A reload: the three are still on the screen, counted on the block and listed in the review.
			await alex.reload();
			await byId(alex, proto).waitFor({ timeout: 30_000 });
			await until("the count after a reload", () => block(alex).locator("[data-prototype-screen='bulk-bar'] [data-prototype-screen-comments]").getAttribute("data-prototype-screen-comments").catch(() => null), (n) => n === "3", 30_000);
			await block(alex).locator("[data-prototype-open]").click();
			await review(alex).waitFor(T);
			await review(alex).locator("[data-prototype-review-screen='bulk-bar']").click();
			await until("the comments after a reload", () => review(alex).locator("[data-prototype-comments] [data-prototype-comment]").count(), (count) => count === 3, 20_000);
			await review(alex).locator("[data-prototype-review-close]").click();
			await review(alex).waitFor({ state: "detached", ...T });
			await hannah.context().close();
		}),
		240_000,
	);

	test(
		"Selecting a prototype, or screens in it, adds the pictures and the paths of their pages to the chat context",
		journey("criteria-prototype-context", () => [alex], async () => {
			const area = chat(alex).locator("[data-chat-composer-area]");
			// How the context names a prototype to the agent (the chat draws the line as a list item).
			const MARK = "PROTOTYPE “";
			// The agent's answer, once it has said all of it (it is written out word by word): from the last time it names the prototype.
			const reply = async (after: number) => {
				await until("the agent answers", () => chat(alex).innerText(), (text) => text.split(MARK).length - 1 > after, 60_000);
				await until("the agent is done", () => chat(alex).locator("button[data-composer-send][aria-label='Send']").count(), (n) => n === 1, 60_000);
				const said = await chat(alex).innerText();
				return said.slice(said.lastIndexOf(MARK));
			};
			const answers = async () => (await chat(alex).innerText()).split(MARK).length - 1;

			// The whole prototype: one chip (a chip shows the start of a title), and the agent is given every screen's page and picture.
			await showBlock(alex, proto);
			await until("the context names the prototype", () => area.innerText(), (text) => text.includes("Bulk select in the ass"), 15_000);
			let seen = await answers();
			await alex.fill("[data-sidebar='right'] textarea", "What is in my context?\n@@context");
			await alex.press("[data-sidebar='right'] textarea", "Enter");
			const whole = await reply(seen);
			expect(whole).toContain(`${DIR}/round-1/`);
			for (const id of ["selecting", "bulk-bar"]) {
				expect(whole).toContain(`round-1/${id}.html`);
				expect(whole).toContain(`round-1/shots/${id}.png`);
			}
			expect(whole).toContain("round-1/shots/today.png");
			expect(whole).toContain("a capture of the page as it is today");
			// The comments still open on a screen go with it.
			expect(whole).toContain("Say how many assets are selected.");

			// One screen picked in the gallery: the chip names the screen, and only that screen is given.
			await until("the agent is done", () => chat(alex).locator("button[data-composer-send][aria-label='Send']").count(), (n) => n === 1, 30_000);
			await block(alex).locator("[data-prototype-screen='selecting']").click();
			await until("the screen is picked", () => block(alex).locator("[data-prototype-screen='selecting']").getAttribute("data-selected"), (v) => v === "true");
			await until("the context names the screen", () => area.innerText(), (text) => text.includes("Selecting (Bulk select"), 15_000);
			seen = await answers();
			await alex.fill("[data-sidebar='right'] textarea", "And now?\n@@context");
			await alex.press("[data-sidebar='right'] textarea", "Enter");
			const one = await reply(seen);
			expect(one).toContain("only this screen was selected");
			expect(one).toContain("round-1/selecting.html");
			expect(one).toContain("round-1/shots/selecting.png");
			expect(one).not.toContain("round-1/bulk-bar.html");
			expect(one).not.toContain("round-1/shots/today.png");

			// A second screen picked with it: both, and still not the third.
			await until("the agent is done again", () => chat(alex).locator("button[data-composer-send][aria-label='Send']").count(), (n) => n === 1, 30_000);
			await block(alex).locator("[data-prototype-screen='bulk-bar']").click();
			await until("two chips", () => area.innerText(), (text) => text.includes("Selecting (Bulk select") && text.includes("Bulk bar (Bulk select"), 15_000);
			seen = await answers();
			await alex.fill("[data-sidebar='right'] textarea", "And with two?\n@@context");
			await alex.press("[data-sidebar='right'] textarea", "Enter");
			const two = await reply(seen);
			expect(two).toContain("only these screens were selected");
			expect(two).toContain("round-1/selecting.html");
			expect(two).toContain("round-1/bulk-bar.html");
			expect(two).not.toContain("round-1/shots/today.png");
			await alex.locator("[data-canvas]").first().focus();
			await alex.keyboard.press("Escape");
		}),
		240_000,
	);
});

describe.skipIf(!PG)("redesign criteria: stats", () => {
	test(
		"A stat that fails shows the error on the block and stays on the board",
		journey("criteria-stat-fails", () => [alex], async () => {
			// A tab of its own, so the block's buttons are not under anything else on the board.
			await toFirstBoard(alex);
			const sheet = await addTab(alex, "Numbers");
			const ask = `How many refunds are there?\n@@run ${YARD} insight ask --sql "select count(*)::int as value from criteria_refunds" --title "Refunds" --viz stat --value value`;
			const asked = await e2e.api<{ card: { id: string }; blockId: string }>("alex", `/v1/workspaces/${ws}/stats`, { json: { sheetId: sheet, sourceId: source, question: ask } });
			const stat = byId(alex, asked.blockId);
			await stat.locator("[data-stat-block][data-stat-state='proposed']").waitFor({ timeout: 60_000 });
			expect((await stat.locator("[data-stat-sql]").innerText()).trim()).toBe("select count(*)::int as value from criteria_refunds");
			await alex.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			await stat.getByRole("button", { name: "Approve and run" }).click();

			// The query ran and failed (there is no such table): the block says so, in the database's words.
			await stat.locator("[data-stat-block][data-stat-state='error']").waitFor({ timeout: 30_000 });
			await alex.locator("[data-canvas]").first().focus();
			await alex.keyboard.press("Escape");
			await alex.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			const error = (await stat.locator("[data-stat-failed] [data-stat-error]").innerText()).trim();
			expect(error).toContain("criteria_refunds");
			expect(error.toLowerCase()).toContain("does not exist");
			expect((await stat.locator("[data-stat-failed]").innerText()).replace(/\s+/g, " ")).toContain("Error");
			// One button, the way on: "Ask the agent to fix it". The log is still offered.
			expect(await stat.locator("[data-stat-footer] button").evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()))).toEqual(["Open its log", "Ask the agent to fix it"]);
			const card = await e2e.api<{ status: string; error: string | null; blockId: string | null }>("alex", `/v1/insights/cards/${asked.card.id}`);
			expect(card.blockId).toBe(asked.blockId);
			expect(card.error ?? "").toContain("criteria_refunds");

			// It stays on the board: in the tab's list with its state, and still there, failed, after a reload.
			await alex.locator("[data-board-view-switch] [data-board-view='list']").click();
			const row = alex.locator(`[data-board-list-view] [data-list-row="${asked.blockId}"]`);
			await row.waitFor(T);
			await until("the row says it failed", async () => (await row.locator("[data-list-state]").innerText().catch(() => "")).trim(), (text) => /error|failed/i.test(text), 15_000);
			await alex.locator("[data-board-view-switch] [data-board-view='canvas']").click();
			await alex.reload();
			await byId(alex, asked.blockId).locator("[data-stat-block][data-stat-state='error']").waitFor({ timeout: 30_000 });
			expect((await byId(alex, asked.blockId).locator("[data-stat-error]").innerText()).trim()).toContain("criteria_refunds");

			// "Ask the agent to fix it" sends the error to the block's own chat: the block works again, and stays.
			await alex.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			await byId(alex, asked.blockId).getByRole("button", { name: "Ask the agent to fix it" }).click();
			await until("the block's agent was asked", async () => (await e2e.api<{ chats: { blockId: string; working: boolean; status: string }[] }>("alex", `/v1/workspaces/${ws}/block-chats?sheet=${sheet}`)).chats.find((c) => c.blockId === asked.blockId) ?? null, (state) => !!state, 20_000);
			await byId(alex, asked.blockId).waitFor(T);
			expect((await sheetDoc(sheet).then((doc) => { const there = doc.blocks().some((b) => b.id === asked.blockId); doc.close(); return there; }))).toBe(true);
		}),
		240_000,
	);

	test(
		"Every card of an insight board that existed before is a stat block on a tab of the board Stats, with its last result",
		journey("criteria-insight-cards", () => [alex], async () => {
			// An insight board as it was before stats: two cards with a query each, run once; one more that was never approved.
			const old = await e2e.api<{ id: string; holder: boolean }>("alex", `/v1/workspaces/${ws}/insights/boards`, { json: { name: "Revenue", sourceId: source } });
			const answer = (sql: string, title: string) => `@@answer ${JSON.stringify({ sql, title, viz: "stat", mapping: { value: "value" } })}`;
			const cards: { id: string }[] = [];
			for (const [question, sql, title] of [
				["How many orders are there?", "select count(*)::int as value from criteria_orders", "Orders"],
				["What is the total of all orders?", "select sum(total)::int as value from criteria_orders", "Order total"],
				["What is the largest order?", "select max(total)::int as value from criteria_orders", "Largest order"],
			] as const) {
				cards.push(await e2e.api<{ id: string }>("alex", `/v1/insights/boards/${old.id}/ask`, { json: { question: `${question} ${answer(sql, title)}` } }));
			}
			for (const card of cards.slice(0, 2)) await e2e.api("alex", `/v1/insights/cards/${card.id}/approve`, { json: {} });
			const before = await e2e.api<{ holder: boolean; cards: { id: string; title: string; status: string; latest: { result: { rows: Record<string, unknown>[] } | null } | null }[] }>("alex", `/v1/insights/boards/${old.id}`);
			expect(before.cards.map((card) => card.title)).toEqual(["Orders", "Order total", "Largest order"]);

			// Its old address opens the tab it became, on the board "Stats".
			await goto(alex, `/:org/w/:workspace/monitors/insights/${old.id}`);
			await alex.waitForURL(/\?sheet=sht_/, { timeout: 30_000 });
			const sheet = new URL(alex.url()).searchParams.get("sheet")!;
			await alex.waitForSelector(`[data-view='canvas'][data-sheet='${sheet}'] [data-canvas][data-sync='synced'] [data-bid]`, { state: "attached", timeout: 30_000 });
			expect(await tab(alex, "Revenue").getAttribute("aria-selected")).toBe("true");
			await showProjects(alex, "boards");
			await until("the board Stats is the open one", () => nav(alex).locator("[data-nav-board][data-current]").innerText().catch(() => ""), (text) => text.includes("Stats"));
			const all = await sheets();
			expect(all.boards.find((b) => b.id === all.sheets.find((s) => s.id === sheet)!.boardId)!.name).toBe("Stats");

			// One stat block per card, none lost and none made up; each card knows its block.
			const stats = (await e2e.api<{ stats: { id: string; blockId: string | null; title: string; status: string; latest: { result: { rows: Record<string, unknown>[] } | null } | null }[] }>("alex", `/v1/workspaces/${ws}/stats?sheet=${sheet}`)).stats;
			expect(stats.map((s) => s.id).sort()).toEqual(cards.map((c) => c.id).sort());
			await until("three stat blocks", () => alex.locator(`${TOP}:has([data-stat-block])`).count(), (n) => n === 3, 20_000);
			await alex.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			const blockOf = (title: string) => byId(alex, stats.find((s) => s.title === title)!.blockId!);
			// The two that had run show their last result, without anything being run again.
			await blockOf("Orders").locator("[data-stat-block][data-stat-state='result']").waitFor(T);
			expect((await blockOf("Orders").locator("[data-insight-value]").innerText()).trim()).toBe("3");
			await blockOf("Order total").locator("[data-stat-block][data-stat-state='result']").waitFor(T);
			expect((await blockOf("Order total").locator("[data-insight-value]").innerText()).trim()).toBe("125");
			expect(stats.find((s) => s.title === "Orders")!.latest?.result?.rows).toEqual(before.cards.find((c) => c.title === "Orders")!.latest?.result?.rows);
			// The one that was never approved is a stat block too, still asking for approval: its query has not run.
			await blockOf("Largest order").locator("[data-stat-block][data-stat-state='proposed']").waitFor(T);
			expect((await blockOf("Largest order").locator("[data-stat-sql]").innerText()).trim()).toBe("select max(total)::int as value from criteria_orders");
			expect(stats.find((s) => s.title === "Largest order")!.latest).toBeNull();
		}),
		240_000,
	);
});

describe("redesign criteria: getting started", () => {
	test(
		"Every button on it opens the real place or dialog for that step",
		journey("criteria-quick-start", () => [beside], async () => {
			// A workspace that holds nothing yet: every step but "Invite someone" (the organization has other people) is open.
			const fresh = await e2e.api<{ id: string; slug: string }>("alex", `/v1/orgs/${e2e.seeded.org.id}/workspaces`, { json: { name: "Fresh start", runnerId: e2e.seeded.runners.online.id } });
			await until("the new workspace is ready", async () => (await e2e.api<{ status: string }>("alex", `/v1/workspaces/${fresh.id}`)).status, (status) => status === "ready", 60_000);
			const home = `/${e2e.seeded.org.slug}/w/${fresh.slug}`;
			// The guide's old address leads to Home, which is the guide while it is open.
			const page = (beside = await e2e.open("alex", `${home}/start`, WIDE));
			await page.waitForURL(/\/home$/, { timeout: 30_000 });
			const guide = page.locator("[data-view='home'] [data-getting-started]");
			const row = (step: string) => guide.locator(`[data-quick-start-row='${step}']`);
			const start = async () => {
				await page.goto(`${e2e.baseUrl}${home}/home`, { waitUntil: "domcontentloaded" });
				await until("ten rows", () => guide.locator("[data-quick-start-row]").count(), (n) => n === 10, 30_000);
			};
			const board = () => page.waitForSelector("[data-view='canvas'][data-sheet='first'] [data-canvas][data-sync='synced']", { state: "attached", timeout: 30_000 });
			await start();
			const steps = (await e2e.api<{ quickStart: { steps: Record<string, boolean>; done: number } }>("alex", `/v1/workspaces/${fresh.id}`)).quickStart;
			expect(await guide.getAttribute("data-quick-start")).toBe(`${steps.done}/10`);
			for (const step of ["repo", "context", "work", "spec", "prototype", "investigate", "monitor", "numbers", "app"]) expect({ step, done: steps.steps[step], buttons: await row(step).locator("button, a[href]").count() }).toEqual({ step, done: false, buttons: 1 });
			// One primary button on the page: the first open step's.
			expect(await filled(guide)).toEqual(["Add a repository"]);
			expect(await guide.locator("[data-quick-start-row][data-primary]").evaluateAll((els) => els.map((el) => el.getAttribute("data-quick-start-row")))).toEqual(["repo"]);

			// "Add a repository": the workspace settings, on Repositories.
			await row("repo").getByRole("button", { name: "Add a repository" }).click();
			await page.locator("[data-dialog='workspace-settings'] [data-settings-panel='repositories']").waitFor(T);
			await page.keyboard.press("Escape");
			await page.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });

			// "Invite": the share dialog (the row is open only while nobody else is in the organization).
			if (!steps.steps.invite) {
				await row("invite").getByRole("button", { name: "Invite" }).click();
				await page.locator("[data-dialog='share']").waitFor(T);
				await page.keyboard.press("Escape");
				await page.locator("[data-dialog='share']").waitFor({ state: "detached", ...T });
			} else expect(await row("invite").locator("button, a[href]").count()).toBe(0);

			// The four "Ask for something" rows: the work composer over the guide, with that mode chosen (a spec is Work with
			// "Create a spec first" on).
			const ask = page.locator("[data-view='home'] [data-home-ask] [data-composer='work']");
			for (const [step, mode, word] of [["work", "work", "Start work"], ["spec", "work", "Start with a spec"], ["prototype", "prototype", "Build prototype"], ["investigate", "investigate", "Investigate"]] as const) {
				await row(step).getByRole("button").click();
				await ask.waitFor(T);
				await until(`${step} is the mode`, () => ask.locator("[data-composer-mode-now]").getAttribute("data-composer-mode-now"), (now) => now === mode);
				await until(`its button says ${word}`, () => ask.locator("[data-composer-submit]").innerText(), (text) => text.startsWith(word));
			}
			await page.locator("[data-home-ask]").getByRole("button", { name: "Close" }).click();
			await page.locator("[data-home-ask]").waitFor({ state: "detached", ...T });

			// "Add a check": the one dialog that writes a check by hand.
			await row("monitor").getByRole("button", { name: "Add a check" }).click();
			const hand = page.locator("[data-monitor-dialog='hand']");
			await hand.waitFor(T);
			await hand.getByRole("button", { name: "Cancel" }).click();
			await hand.waitFor({ state: "detached", ...T });

			// "Open <board>": the first board.
			await row("context").getByRole("button", { name: /^Open / }).click();
			await board();

			// "Add an app": the Apps page.
			await start();
			await row("app").getByRole("button", { name: "Add an app" }).click();
			await page.waitForURL(/\/apps$/, T);

			// Without a database: "Add a source", the dialog that connects one.
			await start();
			await row("numbers").getByRole("button", { name: "Add a source" }).click();
			const connect = page.locator("[data-monitor-dialog='source']");
			await connect.waitFor(T);
			await connect.getByLabel("Connection URL").waitFor(T);
			if (PG) {
				// Connected from there, Insights opens: that is where its first stat is asked for. From then on the row says "Open Insights".
				await connect.getByLabel("Name").fill("fresh-replica");
				await connect.getByLabel("Connection URL").fill(PG);
				await connect.getByRole("button", { name: "Connect", exact: true }).click();
				await page.waitForURL(/\/insights$/, { timeout: 30_000 });
				await page.locator("[data-view='insights'] [data-insights-empty='no-stat']").waitFor({ timeout: 30_000 });
				await start();
				await row("numbers").getByRole("button", { name: "Open Insights" }).click();
				await page.waitForURL(/\/insights$/, T);
			}
			await page.context().close();
			beside = undefined;
		}),
		300_000,
	);
});

describe("redesign criteria: keyboard", () => {
	test(
		"all controls are reachable by keyboard with visible focus: the sidebar, the list rows, a spec block's footer, the review's comment field, a stat's Approve and run, the board's work composer, the Monitors rows and the getting-started guide",
		journey("criteria-keyboard", () => [beside], async () => {
			const page = (beside = await e2e.open("alex", "/:org/w/:workspace", WIDE));
			await page.waitForSelector("[data-view='canvas'][data-sheet='first'] [data-canvas][data-sync='synced'] [data-bid]", { state: "attached", timeout: 30_000 });
			await showProjects(page, "boards");

			// The sidebar: Home and Files, a board, "New board", Monitors and the rest, the foot's rows, and the first row of "On this tab".
			await tabTo(page, nav(page).locator("[data-sidebar-nav='home']"), "sidebar: Home");
			await tabTo(page, nav(page).locator("[data-sidebar-nav='files']"), "sidebar: Files");
			await tabTo(page, nav(page).locator("[data-nav-board] [data-sidebar-nav='board']").first(), "sidebar: a board");
			await tabTo(page, nav(page).getByRole("button", { name: "New board" }), "sidebar: New board");
			for (const place of ["monitors", "insights", "apps", "feedback"]) await tabTo(page, nav(page).locator(`[data-sidebar-nav='${place}']`), `sidebar: ${place}`);
			for (const row of ["repositories", "people", "settings"]) await tabTo(page, nav(page).locator(`[data-sidebar-foot='${row}']`), `sidebar: ${row}`);
			await tabTo(page, nav(page).locator("[data-tab-outline] [data-list-row][tabindex='0']").first(), "sidebar: On this tab");
			// The arrow keys move along the outline's rows, and the row moved to shows it.
			await page.keyboard.press("ArrowDown");
			expect(await focusShown(page, "[data-tab-outline] [data-list-row]")).toEqual({ there: true, shown: true });
			// The board's top row: a tab, and "New tab".
			await tabTo(page, tabs(page).getByRole("tab").first(), "board row: a tab");
			await tabTo(page, page.locator("[data-sheet-tabs]").getByRole("button", { name: "New tab" }), "board row: New tab");
			// The work composer of a selection: "+" for more context, its text, the chosen mode and the one primary.
			await showBlock(page, e2e.seeded.blocks!.brief);
			const request = page.locator("[data-board-request] [data-composer='work']");
			await tabTo(page, page.locator("[data-board-request] [data-selection-more]"), "work composer: More");
			await tabTo(page, request.locator("[data-composer-chip-add]"), "work composer: + context");
			await tabTo(page, request.locator("[data-composer-text]"), "work composer: its text");
			await page.keyboard.type("x");
			await tabTo(page, request.locator("[data-composer-mode][tabindex='0']"), "work composer: the chosen mode");
			await tabTo(page, request.locator("[data-composer-submit]"), "work composer: its button");
			await request.locator("[data-composer-text]").fill("");
			await page.locator("[data-canvas]").first().focus();
			await page.keyboard.press("Escape");

			// A spec block's footer on the canvas ("Open project" on the one that has a project).
			// The spec block and the prototype the earlier journeys left on the first tab, by what the document says they are.
			const doc = await mainDoc();
			const specId = doc.blocks().find((b) => b.type === "spec")!.id;
			const protoId = doc.blocks().find((b) => b.type === "prototype")!.id;
			doc.close();
			await showBlock(page, specId);
			const spec = byId(page, specId);
			await tabTo(page, spec.locator("[data-spec-footer] button").first(), "spec block: its footer button");

			// The prototype review: a screen in its list, the comment field, and Comment once there is text.
			await showBlock(page, protoId);
			const proto = byId(page, protoId);
			await tabTo(page, proto.locator("[data-prototype-open]"), "prototype block: Open the review");
			await page.keyboard.press("Enter");
			await review(page).waitFor(T);
			await review(page).locator("[data-prototype-review-screen='selecting']").click();
			await tabTo(page, review(page).locator("[data-prototype-review-screen='bulk-bar']"), "review: a screen");
			await tabTo(page, review(page).locator("[data-prototype-add] textarea"), "review: the comment field");
			await page.keyboard.type("Typed from the keyboard.");
			await tabTo(page, review(page).locator("[data-prototype-add]").getByRole("button", { name: "Comment" }), "review: Comment");
			await tabTo(page, review(page).locator("[data-prototype-review-close]"), "review: Close");
			await page.keyboard.press("Enter");
			await review(page).waitFor({ state: "detached", ...T });

			// The list view of the tab: the row the keyboard lands on, then the arrow keys move along the rows.
			await page.locator("[data-board-view-switch] [data-board-view='list']").click();
			const list = page.locator("[data-board-list-view]");
			await list.locator("[data-list-row]").first().waitFor(T);
			await tabTo(page, list.locator("[data-list-row][tabindex='0']").first(), "list view: a row");
			await page.keyboard.press("ArrowDown");
			expect(await focusShown(page, "[data-board-list-view] [data-list-row]")).toEqual({ there: true, shown: true });
			await tabTo(page, list.locator("[data-list-section-toggle]").first(), "list view: a section's heading");
			await page.locator("[data-board-view-switch] [data-board-view='canvas']").click();

			// A stat with a query to approve: "Approve and run" and "Edit the query".
			if (PG) {
				const all = await sheets();
				const revenue = all.sheets.find((s) => s.name === "Revenue")!;
				await goto(page, `/:org/w/:workspace?sheet=${revenue.id}`);
				await page.waitForSelector(`[data-view='canvas'][data-sheet='${revenue.id}'] [data-canvas][data-sync='synced'] [data-bid]`, { state: "attached", timeout: 30_000 });
				await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
				const stat = page.locator(`${TOP}:has([data-stat-state='proposed'])`).first();
				await stat.waitFor(T);
				await tabTo(page, stat.getByRole("button", { name: "Edit the query" }), "stat block: Edit the query");
				await tabTo(page, stat.getByRole("button", { name: "Approve and run" }), "stat block: Approve and run");
			}

			// The Monitors list: a row's name (its link), the ways to add a check, the filters and the foot's heading.
			await goto(page, "/:org/w/:workspace/monitors");
			const running = page.locator("[data-monitors-group='running'] [data-flow-name='Menu endpoint']");
			await running.waitFor({ timeout: 30_000 });
			await tabTo(page, running.locator("[data-monitor-name]"), "monitors: a row's name");
			await tabTo(page, page.locator("[data-view='monitors'] [data-add-check] button"), "monitors: New monitor");
			await tabTo(page, page.locator("[data-view='monitors'] [data-setup-monitors] button"), "monitors: Set up monitors");
			for (const way of ["hand", "repository", "openapi"]) await tabTo(page, page.locator(`[data-view='monitors'] [data-check-way='${way}'] button`), `monitors: ${way}`);
			await tabTo(page, page.locator("[data-monitors-group='alerts'] [data-list-section-toggle]"), "monitors: the foot's heading");
			await tabTo(page, page.locator("[data-environment-editor]").getByLabel("New variable name"), "monitors: a new variable's name");

			// Getting started: each open row's button, and "Hide the guide".
			await e2e.api("alex", `/v1/workspaces/${ws}/quick-start`, { method: "PUT", json: { hidden: false } });
			await goto(page, "/:org/w/:workspace/home");
			await until("ten rows", () => page.locator("[data-view='home'] [data-getting-started] [data-quick-start-row]").count(), (n) => n === 10, 30_000);
			const buttons = page.locator("[data-view='home'] [data-getting-started] [data-quick-start-row] :is(button, a[href])");
			const open = await buttons.count();
			expect(open).toBeGreaterThan(0);
			for (let i = 0; i < open; i++) await tabTo(page, buttons.nth(i), `getting started: button ${i + 1}`);
			await tabTo(page, page.locator("[data-quick-start-hide] button"), "getting started: Hide the guide");
			await e2e.api("alex", `/v1/workspaces/${ws}/quick-start`, { method: "PUT", json: { hidden: true } });
			await page.context().close();
			beside = undefined;
		}),
		300_000,
	);
});
