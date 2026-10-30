import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openCanvas, setRole, showProjects } from "./helpers.ts";

/**
 * The sidebar's rail of places and its one list: on a canvas the list is that canvas's outline; ⌘\ (and ⌘B) hide the
 * list and the choice holds across a reload; "+" on the rail and ⌘J open the work composer, and a viewer has no "+";
 * the list's right edge resizes it; Chats, Files and Feedback list what they hold; a project pinned from Work's list
 * is marked and listed under Home's Pinned.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const WIDE = { width: 1440, height: 900 };

beforeAll(async () => {
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex", WIDE);
}, 120_000);
afterAll(() => e2e?.stop());

const ws = () => e2e.seeded.workspace!.id;
const sidebar = (page: Page) => page.locator("[data-sidebar='left']").first();
const place = (page: Page, id: string) => sidebar(page).locator(`[data-rail-place='${id}']`);
const list = (page: Page, id: string) => sidebar(page).locator(`[data-place-list='${id}']`);
const width = async (page: Page, selector: string) => Math.round((await page.locator(selector).first().boundingBox())!.width);

describe("the rail and the list", () => {
	test(
		"on a canvas the list is that canvas: a link back to the Library, Find on this canvas, and On this tab, whose rows show a block and select more with Ctrl",
		journey("sidebar-rail-canvas", () => [alex], async () => {
			const canvas = list(alex, "canvas");
			await canvas.waitFor(T);
			expect(await place(alex, "library").getAttribute("aria-current")).toBe("page");
			expect(await canvas.locator("[data-place-list-back]").getAttribute("href")).toMatch(/\/canvases$/);
			const find = canvas.locator("[data-place-list-filter]");
			expect(await find.getAttribute("placeholder")).toBe("Find on this canvas");
			const rows = canvas.locator("[data-tab-outline] [data-list-row]");
			await rows.first().waitFor(T);
			const all = await rows.count();
			expect(all).toBeGreaterThan(1);
			// A click shows the block: it is selected on the canvas.
			const first = (await rows.nth(0).getAttribute("data-list-row"))!;
			const second = (await rows.nth(1).getAttribute("data-list-row"))!;
			await rows.nth(0).click();
			await until("the first block is selected", () => alex.locator(`[data-canvas-layer] [data-bid='${first}']`).getAttribute("data-selected"), (v) => v !== null);
			// Ctrl-click adds the second one.
			await rows.nth(1).click({ modifiers: ["ControlOrMeta"] });
			await until("both blocks are selected", async () => [await alex.locator(`[data-canvas-layer] [data-bid='${first}']`).getAttribute("data-selected"), await alex.locator(`[data-canvas-layer] [data-bid='${second}']`).getAttribute("data-selected")], (v) => v.every((s) => s !== null));
			await alex.keyboard.press("Escape");
			// Find on this canvas keeps the blocks whose title holds what is typed.
			const title = ((await rows.nth(0).innerText()).trim().split("\n")[0] ?? "").slice(0, 6);
			await find.fill(title);
			await until("the outline is filtered", () => rows.count(), (n) => n >= 1 && n < all);
			await find.fill("zzzz no such block");
			await canvas.locator("[data-tab-outline='empty']").waitFor(T);
			expect((await canvas.locator("[data-tab-outline='empty']").innerText()).trim()).toBe("No block matches");
			await find.fill("");
			await until("every row is back", () => rows.count(), (n) => n === all);
		}),
		90_000,
	);

	test(
		"Ctrl+\\ and Ctrl+B hide and show the list; hidden, only the rail stays, the page widens, nothing peeks on hover, and it holds across a reload",
		journey("sidebar-rail-hide", () => [alex], async () => {
			const content = "[data-content]";
			await list(alex, "canvas").waitFor(T);
			const before = await width(alex, content);
			await alex.locator("[data-canvas]").first().click({ position: { x: 600, y: 400 } });
			await alex.keyboard.press("Control+Backslash");
			await alex.locator("[data-workspace-nav='rail']").waitFor(T);
			expect(await alex.locator("[data-place-list]").count()).toBe(0);
			expect(await width(alex, content)).toBeGreaterThan(before + 150);
			// No peek: hovering the rail opens nothing over the page.
			await place(alex, "home").hover();
			await alex.waitForTimeout(500);
			expect(await alex.locator("[data-sidebar-peek], [data-place-list]").count()).toBe(0);
			// It holds across a reload.
			expect(JSON.parse((await alex.evaluate(() => localStorage.getItem("yard:workspace-frame")))!).sidebarOpen).toBe(false);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]", T);
			await alex.locator("[data-workspace-nav='rail']").waitFor(T);
			// Ctrl+B shows it again, and hides it, as before.
			await alex.locator("[data-canvas]").first().click({ position: { x: 600, y: 400 } });
			await alex.keyboard.press("Control+b");
			await list(alex, "canvas").waitFor(T);
			await alex.keyboard.press("Control+b");
			await alex.locator("[data-workspace-nav='rail']").waitFor(T);
			await alex.keyboard.press("Control+Backslash");
			await list(alex, "canvas").waitFor(T);
			expect(await width(alex, content)).toBe(before);
			// The current place of the rail hides the list and shows it again, on the same page.
			const url = alex.url();
			await alex.locator("[data-sidebar='left'] [data-rail-place][data-current]").first().click();
			await alex.locator("[data-workspace-nav='rail']").waitFor(T);
			expect(await alex.locator("[data-place-list]").count()).toBe(0);
			await alex.locator("[data-sidebar='left'] [data-rail-place][data-current]").first().click();
			await list(alex, "canvas").waitFor(T);
			expect(alex.url()).toBe(url);
		}),
		90_000,
	);

	test(
		"the list's right edge resizes it between 200 and 480px; a double click and Home give the default back, and the width is kept",
		journey("sidebar-rail-resize", () => [alex], async () => {
			const panel = "[data-projects-panel='open']";
			await alex.locator(panel).waitFor(T);
			const start = await width(alex, panel);
			const drag = async (by: number) => {
				const edge = (await alex.locator("[data-sidebar-resize]").boundingBox())!;
				await alex.mouse.move(edge.x + edge.width / 2, edge.y + 200);
				await alex.mouse.down();
				await alex.mouse.move(edge.x + edge.width / 2 + by, edge.y + 200, { steps: 4 });
				await alex.mouse.up();
			};
			await drag(80);
			await until("the list is wider", () => width(alex, panel), (w) => w === start + 80);
			expect(JSON.parse((await alex.evaluate(() => localStorage.getItem("yard:workspace-frame")))!).sidebarWidth).toBe(start + 80);
			await alex.locator("[data-sidebar-resize]").dblclick();
			await until("the default width is back", () => width(alex, panel), (w) => w === start);
			await drag(-400);
			await until("never under 200px", () => width(alex, panel), (w) => w === 200);
			await drag(800);
			await until("never over 480px", () => width(alex, panel), (w) => w > 200 && w <= 480);
			await alex.locator("[data-sidebar-resize]").press("Home");
			await until("Home gives the default back", () => width(alex, panel), (w) => w === start);
		}),
		60_000,
	);

	test(
		"+ on the rail and Ctrl+J open the work composer; a viewer has no +",
		journey("sidebar-rail-start-work", () => [alex], async () => {
			const dock = alex.locator("[data-work-dock='open']");
			await place(alex, "home").click();
			await alex.locator("[data-view='home']").waitFor(T);
			await place(alex, "work").click();
			await alex.locator("[data-view='projects']").waitFor(T);
			await sidebar(alex).locator("[data-sidebar-start-work]").click();
			await dock.waitFor(T);
			await alex.keyboard.press("Escape");
			await dock.waitFor({ state: "detached", ...T });
			await alex.locator("[data-view='projects'] h1").click();
			await alex.keyboard.press("Control+j");
			await dock.waitFor(T);
			await alex.keyboard.press("Escape");
			// A viewer: the rail has no +.
			await setRole(e2e, "hannah", "viewer");
			const hannah = await e2e.open("hannah", "/:org/w/:workspace/projects", WIDE);
			try {
				await hannah.locator("[data-place-rail] [data-rail-place='work']").waitFor(T);
				expect(await hannah.locator("[data-place-rail] [data-sidebar-start-work]").count()).toBe(0);
			} finally {
				await hannah.context().close();
				await setRole(e2e, "hannah", "editor");
			}
		}),
		90_000,
	);

	test(
		"a project pinned from its row's ⋯ menu in Work's list is marked pinned there and listed under Home's Pinned",
		journey("sidebar-rail-pin", () => [alex], async () => {
			const project = e2e.seeded.container!;
			// On Work already, its place would hide the list.
			if (!(await list(alex, "work").count())) await place(alex, "work").click();
			const work = list(alex, "work");
			await work.waitFor(T);
			for (const fold of await work.locator("[data-nav-kind-section][data-folded] [data-nav-section-fold]").all()) await fold.click();
			const row = work.locator(`[data-nav-doc='${project.id}'][data-nav-kind='project']`).first();
			await row.waitFor(T);
			await row.hover();
			await row.locator(`[data-doc-menu='${project.id}']`).click();
			await alex.getByRole("menuitem", { name: "Pin to the sidebar" }).click();
			await until("the row is pinned", () => row.getAttribute("data-pinned"), (v) => v === "", 15_000);
			await place(alex, "home").click();
			await list(alex, "home").locator(`[data-nav-kind-section='pinned'] [data-nav-doc='${project.id}']`).waitFor(T);
		}),
		60_000,
	);

	test(
		"what a Library row puts on a drag, dropped on Home's Pinned, is pinned there",
		journey("sidebar-rail-pin-drop", () => [alex], async () => {
			// A browser with docs: the Docs page, whose Library list has Main.
			const page = await e2e.open("alex", "/:org/w/:workspace/docs", WIDE, { docs: true });
			try {
				const docRow = list(page, "library").locator("[data-nav-kind-section='docs'] [data-nav-doc][data-nav-kind='doc']", { hasText: "Main" }).first();
				await docRow.waitFor(T);
				const id = (await docRow.getAttribute("data-nav-doc"))!;
				// The two lists are never side by side: the row's drag payload is carried over to Home's Pinned.
				const payload = await docRow.locator("a").first().evaluate((node) => {
					const dt = new DataTransfer();
					node.dispatchEvent(new DragEvent("dragstart", { dataTransfer: dt, bubbles: true, cancelable: true }));
					return Object.fromEntries([...dt.types].map((type) => [type, dt.getData(type)]));
				});
				await place(page, "home").click();
				const pinned = list(page, "home").locator("[data-nav-kind-section='pinned']");
				await pinned.waitFor(T);
				expect(await pinned.locator(`[data-nav-doc='${id}']`).count()).toBe(0);
				await pinned.locator("[data-nav-section-fold='pinned']").first().evaluate((node, data) => {
					const dt = new DataTransfer();
					for (const [type, value] of Object.entries(data)) dt.setData(type, value);
					for (const type of ["dragenter", "dragover", "drop"]) node.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
				}, payload);
				await pinned.locator(`[data-nav-doc='${id}']`).waitFor(T);
			} finally {
				await page.context().close();
			}
		}),
		60_000,
	);

	test(
		"Chats lists the workspace chat with its unread count and the chats with unread messages; Files lists the pinned files, each a link to it on the Files page",
		journey("sidebar-rail-chats-files", () => [alex], async () => {
			await place(alex, "chats").click();
			await alex.waitForURL(/\/chats$/, T);
			const chats = list(alex, "chats");
			await chats.locator("[data-nav-doc='workspace-chat']").waitFor(T);
			await chats.locator("[data-nav-kind-section='unread']").waitFor(T);
			expect(await chats.locator("[data-place-list-link='all-chats']").getAttribute("href")).toMatch(/\/chats$/);
			// Someone else writes in a chat of the workspace: it is unread here, on Workspace chat and on the rail's Chats.
			await setRole(e2e, "hannah", "editor");
			const hers = await e2e.api<{ id: string }>("hannah", `/v1/workspaces/${ws()}/chats`, { method: "POST", json: {} });
			await alex.waitForTimeout(1500);
			await e2e.api("hannah", `/v1/chats/${hers.id}/messages`, { json: { text: "@@say Hello from Hannah.", provider: "fake" } });
			await until("the workspace chat counts it", async () => ((await chats.locator("[data-nav-doc='workspace-chat'] [data-nav-doc-count]").count()) ? Number(await chats.locator("[data-nav-doc='workspace-chat'] [data-nav-doc-count]").innerText()) : 0), (n) => n > 0, 30_000);
			await place(alex, "chats").locator("[data-rail-badge='count']").waitFor(T);

			// Files: a pinned file is a row, and opens on the Files page.
			const pins = (await e2e.api<{ preferences: { pins?: Record<string, unknown[]> } }>("alex", "/v1/auth/me/preferences")).preferences.pins ?? {};
			const mine = [...((pins[ws()] as unknown[]) ?? []), { kind: "file", id: "file:README.md", label: "README.md", path: "README.md" }];
			await e2e.api("alex", "/v1/auth/me/preferences", { method: "PATCH", json: { pins: { ...pins, [ws()]: mine } } });
			await alex.reload({ waitUntil: "domcontentloaded" });
			await place(alex, "files").click();
			await alex.waitForURL(/\/files$/, T);
			const file = list(alex, "files").locator("[data-nav-kind-section='files'] [data-nav-kind='file']").first();
			await file.waitFor(T);
			// It opens the Files page on that path (the file itself is not in the seeded workspace, so it is not opened here).
			expect(await file.locator("a").getAttribute("href")).toMatch(/\/files\?path=README\.md$/);
		}),
		90_000,
	);

	test(
		"Feedback lists the inbox by source and state with their counts; a row filters the page, and the filter holds across a reload",
		journey("sidebar-rail-feedback", () => [alex], async () => {
			await e2e.api("alex", `/v1/workspaces/${ws()}/feedback`, { json: { kind: "feature", title: "Keep folder structure when exporting" } });
			await e2e.api("alex", `/v1/workspaces/${ws()}/feedback`, { json: { title: "Love the new canvas" } });
			await showProjects(alex, "sidebar");
			await place(alex, "feedback").click();
			await alex.locator("[data-view='feedback']").first().waitFor(T);
			const feedback = list(alex, "feedback");
			const row = (id: string) => feedback.locator(`[data-nav-doc='${id}']`);
			await until("New counts the two", async () => ((await row("states:new").locator("[data-nav-doc-count]").count()) ? Number(await row("states:new").locator("[data-nav-doc-count]").innerText()) : 0), (n) => n >= 2, 20_000);
			expect(await row("sources:feedback").getAttribute("data-current")).toBe("");
			// "All states": the page shows every state, the address says so, and a reload keeps it.
			await row("states:all").locator("a").click();
			await until("the page filters", () => alex.locator("[data-feedback-states]").first().getAttribute("data-feedback-states"), (v) => v === "all", 15_000);
			await until("the address says so", () => new URL(alex.url()).searchParams.get("state"), (v) => v === "all");
			await alex.reload({ waitUntil: "domcontentloaded" });
			await until("the filter holds", () => alex.locator("[data-feedback-states]").first().getAttribute("data-feedback-states"), (v) => v === "all", 20_000);
			await until("its row is current", () => row("states:all").getAttribute("data-current"), (v) => v === "");
		}),
		90_000,
	);
});

test("the rail and list logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
