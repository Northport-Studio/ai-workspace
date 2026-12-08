import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { byId, journey, libraryOf, openCanvas, requestFromBoard, selectionOf, showProjects, toWorkspaceCanvas, WIDE } from "./helpers.ts";

/**
 * The acceptance criteria of the context-first redesign that no other journey checks in a browser. Each test is
 * titled with the first words of its criterion (the spec's "Acceptance criteria"). One stack for all of them: a test
 * may use what an earlier one left (the prototype of "The first round includes a capture").
 *
 * The scripted agent (`docker/box/fake-agent.ts`) stands in for a model: it makes a tiny prototype.
 */
const T = { timeout: 20_000 };
let e2e: E2E;
let alex: Page;
/** A page a journey opened beside Alex's, for the picture a failure leaves. */
let beside: Page | undefined;
let ws = "";

const tabs = (page: Page) => page.getByRole("tablist", { name: "Canvases" });
const review = (page: Page) => page.locator("[data-prototype-page]");
const goto = (page: Page, path: string) => page.goto(`${e2e.baseUrl}${e2e.path(path)}`, { waitUntil: "domcontentloaded" });

/** Brings a block of the open tab into view from its row under "On this tab" (a block off screen is not drawn), selected. */
async function showBlock(page: Page, id: string) {
	await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
	await byId(page, id).click({ position: { x: 30, y: 12 } });
	await until("the block is selected", () => selectionOf(page), (ids) => ids.join() === id, 15_000);
	await byId(page, id).waitFor(T);
}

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
	alex = await openCanvas(e2e, "alex", WIDE);
}, 120_000);
afterAll(() => e2e?.stop());

describe("redesign criteria: addresses", () => {
	// The project page's old addresses (the project page is another step's subject: left as it was, in a journey of its own).
	test(
		"A project's tabs have addresses (c/<slug>?tab=…), and what had a tab of its own leads to where it is now",
		journey("criteria-addresses-project", () => [alex, beside], async () => {
			const page = (beside = await e2e.open("alex", "/:org/w/:workspace", WIDE));
			// c/<slug>?tab=<the tab>: that tab. What had a tab of its own before leads to where it is now.
			const project = `/:org/w/:workspace/c/${e2e.seeded.container!.slug}`;
			const shows = async (tab: string) => {
				await page.locator(`[data-view='container'] [data-project-work='${tab}']`).waitFor({ timeout: 30_000 });
				await until(`the address says ${tab}`, () => new URL(page.url()).searchParams.get("tab"), (now) => now === tab, 20_000);
			};
			for (const tab of ["plan", "context", "files", "apps", "crew"]) {
				await goto(page, `${project}?tab=${tab}`);
				await shows(tab);
			}
			for (const [old, now] of [["spec", "plan"], ["progress", "plan"], ["attached", "context"]] as const) {
				await goto(page, `${project}?tab=${old}`);
				await shows(now);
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
			await page.locator("[data-view='container'] [data-project-work='context']").waitFor({ timeout: 30_000 });
			await page.locator("[data-project-section='context']").waitFor(T);
			await page.context().close();
			beside = undefined;
		}),
		90_000,
	);
});

describe("redesign criteria: prototypes", () => {
	const DIR = "prototypes/bulk-select-in-the-asset-library";
	let proto = "";
	let protoUrl = "";
	let hannah: Page;

	test(
		"The first round includes a capture of the page as it is today: the screen marked as the capture is shown first and labelled so",
		journey("criteria-prototype-capture", () => [alex], async () => {
			await toWorkspaceCanvas(alex);
			const brief = e2e.seeded.blocks!.brief;
			await showBlock(alex, brief);
			// "Build prototype" in the request field, with the selected block as its context: its page opens by itself, and it is listed.
			await requestFromBoard(alex, "prototype", "Bulk select in the asset library");
			await alex.waitForURL((url) => /\/prototypes\/[^/]+$/.test(url.pathname), { timeout: 30_000 });
			proto = decodeURIComponent(new URL(alex.url()).pathname.split("/").pop()!);
			expect(await review(alex).getAttribute("data-prototype-page")).toBe(proto);
			expect((await libraryOf(e2e)).prototypes.map((p) => p.id)).toContain(proto);
			protoUrl = alex.url();
			const cards = review(alex).locator("[data-screen-card]");
			await cards.first().waitFor({ timeout: 90_000 });

			// The manifest marks one screen as the capture; it is the first, and says what it is.
			const manifest = JSON.parse((await e2e.api<{ content: string }>("alex", `/v1/workspaces/${ws}/fs/file?scope=workspace&path=${encodeURIComponent(`${DIR}/prototype.json`)}`)).content) as { rounds: { screens: { id: string; capture?: boolean }[] }[] };
			expect(manifest.rounds[0]!.screens.filter((screen) => screen.capture).map((screen) => screen.id)).toEqual(["today"]);
			expect(await cards.first().getAttribute("data-screen-card")).toBe("today");
			expect((await cards.first().innerText()).replace(/\s+/g, " ")).toContain("As it is today");
			// Only the capture says so.
			expect(await cards.filter({ hasText: "As it is today" }).count()).toBe(1);
			await until("the capture's picture loads", () => cards.first().locator("img").evaluate((el) => (el as HTMLImageElement).naturalWidth).catch(() => 0), (w) => w > 0, 20_000);
		}),
		240_000,
	);

	test(
		"A screen can be given one or more comments, and has no Approve or Reject; comments survive a reload and are seen by another person on its page",
		journey("criteria-prototype-comments", () => [alex, hannah], async () => {
			hannah = await (await e2e.context("hannah", WIDE)).newPage();
			await hannah.goto(protoUrl.split("?")[0]!, { waitUntil: "domcontentloaded" });
			await review(hannah).locator("[data-screen-card]").first().waitFor({ timeout: 30_000 });

			// Alex writes two comments on one screen, from the field under it shown large.
			const count = (page: Page) => review(page).locator("[data-screen-comments-button='bulk-bar']").innerText().then((text) => text.trim());
			await review(alex).locator("[data-screen-open='bulk-bar']").click();
			await review(alex).locator("[data-screen-view='bulk-bar']").waitFor(T);
			for (const [n, text] of [[1, "Say how many assets are selected."], [2, "Move the bar above the grid."]] as const) {
				await review(alex).locator("[data-screen-comment-box] textarea").fill(text);
				await review(alex).locator("[data-screen-comment-box]").getByRole("button", { name: "Comment", exact: true }).click();
				await until(`comment ${n} is counted`, () => count(alex), (shown) => shown === String(n));
			}
			// No verdict anywhere.
			expect(await review(alex).getByRole("button", { name: /approve|reject/i }).count()).toBe(0);
			expect(await review(alex).getByText(/\b(approve|reject)/i).count()).toBe(0);

			// Hannah, who had the page open all along, sees both without doing anything.
			await until("Hannah's page counts both", () => count(hannah), (shown) => shown === "2", 20_000);
			await review(hannah).locator("[data-screen-comments-button='bulk-bar']").click();
			const listed = hannah.locator("[data-screen-comments] [data-screen-comment]");
			await until("Hannah reads both", () => listed.allInnerTexts(), (texts) => texts.length === 2 && texts.some((t) => t.includes("Move the bar above the grid.")) && texts.some((t) => t.includes("Say how many assets are selected.")), 20_000);
			expect((await hannah.locator("[data-screen-comments]").innerText()).replace(/\s+/g, " ")).toContain("Alex");
			expect(await review(hannah).getByRole("button", { name: /approve|reject/i }).count()).toBe(0);
			// She adds one of her own on the same screen, which Alex sees arrive.
			await hannah.locator("[data-screen-comment-field]").fill("Keep Undo after a delete.");
			await hannah.keyboard.press("Enter");
			await until("Alex sees the third", () => count(alex), (shown) => shown === "3", 20_000);

			// A reload: the three are still on the screen.
			await alex.reload();
			await until("the comments after a reload", () => count(alex).catch(() => ""), (shown) => shown === "3", 20_000);
			await hannah.context().close();
		}),
		240_000,
	);
});

describe("redesign criteria: keyboard", () => {
	test(
		"all controls are reachable by keyboard with visible focus: the sidebar, the list rows, a prototype's comment field, the canvas's work composer and the Monitors rows",
		journey("criteria-keyboard", () => [beside], async () => {
			const page = (beside = await openCanvas(e2e, "alex", WIDE));
			await page.waitForSelector("[data-view='canvas'][data-sheet='first'] [data-canvas][data-sync='synced'] [data-bid]", { state: "attached", timeout: 30_000 });
			await showProjects(page, "sidebar");

			// The sidebar: search, its places, Recents' fold, and its foot.
			const sidebar = page.locator("[data-sidebar='left']").first();
			for (const place of ["search", "home", "inbox", "everything"]) await tabTo(page, sidebar.locator(`[data-sidebar-places] [data-sidebar-nav='${place}']`), `sidebar: ${place}`);
			await tabTo(page, sidebar.locator("[data-nav-section-fold='recent']"), "sidebar: Recents");
			await tabTo(page, sidebar.locator("[data-sidebar-foot] button").first(), "sidebar: its foot");
			// The board's top row: a tab, and "New tab".
			await tabTo(page, tabs(page).getByRole("tab").first(), "board row: a tab");
			await tabTo(page, page.locator("[data-sheet-tabs]").getByRole("button", { name: "New canvas" }), "board row: New tab");
			// The work composer of a selection: "+" for more context, its text, the chosen mode and the one primary.
			await showBlock(page, e2e.seeded.blocks!.brief);
			const request = page.locator("[data-board-request] [data-composer='start']");
			await tabTo(page, page.locator("[data-board-request] [data-bulk-action='pin-nav']"), "selection bar: Pin");
			await tabTo(page, request.locator("[data-composer-text]"), "work composer: its text");
			await page.keyboard.type("x");
			await tabTo(page, request.locator("[data-composer-attach]"), "work composer: + context and actions");
			await tabTo(page, request.locator("[data-composer-modes]"), "work composer: what it starts");
			await tabTo(page, request.locator("[data-composer-submit]"), "work composer: its button");
			await request.locator("[data-composer-text]").fill("");
			await page.locator("[data-canvas]").first().focus();
			await page.keyboard.press("Escape");

			// The list view of the tab: the row the keyboard lands on, then the arrow keys move along the rows.
			await page.locator("[data-board-view-switch] [data-board-view='list']").click();
			const list = page.locator("[data-board-list-view]");
			await list.locator("[data-list-row]").first().waitFor(T);
			await tabTo(page, list.locator("[data-list-row][tabindex='0']").first(), "list view: a row");
			await page.keyboard.press("ArrowDown");
			expect(await focusShown(page, "[data-board-list-view] [data-list-row]")).toEqual({ there: true, shown: true });
			await tabTo(page, list.locator("[data-list-section-toggle]").first(), "list view: a section's heading");
			await page.locator("[data-board-view-switch] [data-board-view='canvas']").click();

			// The prototype's page: a screen of its grid, the field under it shown large, and Comment once there is text.
			const { prototypes } = await e2e.api<{ prototypes: { id: string }[] }>("alex", `/v1/workspaces/${ws}/library`);
			await goto(page, `/:org/w/:workspace/prototypes/${prototypes[0]!.id}`);
			await review(page).locator("[data-screen-open='bulk-bar']").waitFor({ timeout: 30_000 });
			await tabTo(page, review(page).locator("[data-screen-open='bulk-bar']"), "prototype: a screen");
			await page.keyboard.press("Enter");
			await tabTo(page, review(page).locator("[data-screen-comment-box] textarea"), "prototype: the comment field");
			await page.keyboard.type("Typed from the keyboard.");
			await tabTo(page, review(page).locator("[data-screen-comment-box]").getByRole("button", { name: "Comment", exact: true }), "prototype: Comment");

			// The Monitors list: a row's name (its link), its More menu, Environments, New check and the foot's heading.
			await e2e.api("alex", `/v1/workspaces/${ws}/monitors/flows`, { json: { name: "Menu endpoint", steps: [{ id: "s1", name: "Health", method: "GET", url: `${e2e.apiUrl}/health`, headers: {} }], schedule: "5m", active: true } });
			// The editor shows its variable fields once an environment exists.
			await e2e.api("alex", `/v1/workspaces/${ws}/monitors/environments`, { json: { name: "local" } });
			await goto(page, "/:org/w/:workspace/monitors");
			const running = page.locator("[data-monitors-group='running'] [data-flow-name='Menu endpoint']");
			await running.waitFor({ timeout: 30_000 });
			await tabTo(page, running.locator("[data-monitor-name]"), "monitors: a row's name");
			await tabTo(page, running.getByRole("button", { name: "More for Menu endpoint" }), "monitors: a row's More menu");
			await tabTo(page, page.locator("[data-monitors-group='alerts'] [data-list-section-toggle]"), "monitors: the foot's heading");
			await tabTo(page, page.locator("[data-view='monitors'] [data-environments-toggle] button"), "monitors: Environments");
			await tabTo(page, page.locator("[data-view='monitors'] [data-add-check] button"), "monitors: New check");
			await page.locator("[data-view='monitors'] [data-environments-toggle] button").click();
			await tabTo(page, page.locator("[data-environment-editor]").getByLabel("New variable name"), "monitors: a new variable's name");

			await page.context().close();
			beside = undefined;
		}),
		300_000,
	);
});
