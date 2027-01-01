import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoScope, journey, keepShot, makeItem, seededProject, WIDE } from "./helpers.ts";

/**
 * Items (plan W1–W26, replacing the Tickets mod's board): a project's Items page lists its items; "New item" adds one
 * from the list's own row, a click opens it beside the list, and "Open full page" takes it to `/<org>/<KEY>/items/<KEY-n>`
 * with its tabs. Close and Reopen move it by hand. The same items show on the board (`?layout=board`) and in All items
 * (`/<org>/all/items`). On a phone the list fits the screen. One person, one page: later tests use what earlier ones made.
 */
let e2e: E2E;
let alex: Page | undefined;
let phone: Page | undefined;
let project: { id: string; key: string; name: string };
let other: { id: string; key: string };

const T = { timeout: 20_000 };
const stamp = Date.now().toString(36).slice(-5);
const TITLE = `Bulk move assets ${stamp}`;

interface ItemDto {
	id: string;
	key: string;
	title: string;
	status: string;
	repoIds?: string[];
	containerId?: string | null;
}
const itemsOf = () => e2e.api<{ items: ItemDto[] }>("alex", `/v1/projects/${project.id}/items?limit=200`);
const made = () => until(`the item "${TITLE}"`, async () => (await itemsOf()).items.find((i) => i.title === TITLE), Boolean, 20_000) as Promise<ItemDto>;
/** An item by its key: the answer wraps the item with its children and outputs. */
const byRef = async (key: string) => (await e2e.api<{ item: { item: ItemDto } }>("alex", `/v1/orgs/${e2e.seeded.org.id}/items/${key}`)).item.item;

/** One row per action, each with something the others lack: a long or a short title, labels, a priority. */
const WAITING = [
	{ statusReason: "review", title: "Search", priority: "high", labels: ["billing", "ux", "perf"] },
	{ statusReason: "conflict", title: `${"Invoices are sent twice when the payment webhook is retried ".repeat(5)}`.trim(), priority: "none", labels: [] },
	{ statusReason: "awaiting_input", title: "Which currency for refunds?", priority: "urgent", labels: ["bug"] },
	{ statusReason: "plan_approval", title: "Plan the move to the new index", priority: "none", labels: ["a label with quite a long name"] },
	{ statusReason: "error", title: "Import contacts", priority: "low", labels: [] },
];

/** The key of a `WAITING` row: the first is the project's own item `other`, so it opens; the rest are only rows. */
const waitingKey = (i: number) => (i ? `${project.key}-90${i}` : other.key);

/** The project's items with the `WAITING` rows among them, as the API would answer with agents that wait on a person. */
async function withWaiting(page: Page): Promise<void> {
	await page.route(new RegExp(`/v1/projects/${project.id}/items\\?|/v1/projects/${project.id}/items$`), async (route) => {
		if (route.request().method() !== "GET") return route.fallback();
		const response = await route.fetch();
		const real = (await response.json()) as { items: Record<string, unknown>[]; groups: { id: string; count: number }[]; total: number };
		const waiting = WAITING.map((w, i) => ({ ...real.items[0], ...w, id: i ? `itm_waiting_${i}` : other.id, key: waitingKey(i), status: "needs_you", agentState: "idle", labels: w.labels.map((name, n) => ({ id: `lbl_${name}`, name, color: n + 1 })) }));
		const groups = real.groups.some((g) => g.id === "needs_you") ? real.groups.map((g) => (g.id === "needs_you" ? { ...g, count: g.count + waiting.length } : g)) : [{ id: "needs_you", label: "Needs you", count: waiting.length }, ...real.groups];
		await route.fulfill({ response, json: { ...real, items: [...waiting, ...real.items.filter((item) => item.key !== other.key)], groups, total: real.total + waiting.length } });
	});
	await page.reload();
	for (const [i] of WAITING.entries()) await page.locator(`[data-item-row='${waitingKey(i)}'] [data-item-row-action]`).waitFor(T);
}

/** The rows line up like a table: the actions, the titles and the times each start or end at one place in every row. */
async function expectColumns(page: Page, { times = true } = {}): Promise<void> {
	const edges = await page.evaluate(() => {
		const all = (selector: string) => [...document.querySelectorAll(`[data-items-list] ${selector}`)].map((el) => el.getBoundingClientRect());
		const actions = all("[data-item-row-action]");
		return {
			rows: all("[data-item-row]").length,
			actions: actions.map((r) => r.left),
			widths: actions.map((r) => r.width),
			titles: all("[data-item-row-title]").map((r) => r.left),
			titleEnds: all("[data-item-row]:has([data-item-row-action]) [data-item-row-title]").map((r) => r.right),
			times: all("[data-item-row-when]").map((r) => r.right),
		};
	});
	const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
	expect(edges.actions.length).toBeGreaterThanOrEqual(WAITING.length);
	expect(edges.titles.length).toBe(edges.rows);
	expect(edges.rows).toBeGreaterThan(WAITING.length);
	expect(spread(edges.actions)).toBeLessThanOrEqual(1);
	expect(spread(edges.widths)).toBeLessThanOrEqual(1);
	expect(spread(edges.titles)).toBeLessThanOrEqual(1);
	expect(Math.max(...edges.titleEnds)).toBeLessThanOrEqual(Math.min(...edges.actions));
	if (times) expect(spread(edges.times)).toBeLessThanOrEqual(1);
}

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	other = await makeItem(e2e, project.id, `Board card ${stamp}`);
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("items", () => {
	test(
		"New item adds a row; a click opens it beside the list; its full page has its tabs",
		journey("items-list", () => [alex], async () => {
			alex = await e2e.open("alex", `/${e2e.seeded.org.slug}/${project.key}/items`, WIDE);
			await alex.locator("[data-items-list]").waitFor(T);
			await alex.locator(`[data-item-row='${other.key}']`).waitFor(T);

			await alex.locator("[data-items-new]").click();
			const add = alex.locator("[data-items-add]").first();
			await add.waitFor(T);
			await add.fill(TITLE);
			await add.press("Enter");
			const item = await made();
			const row = alex.locator(`[data-item-row='${item.key}']`);
			await row.waitFor(T);
			expect(await row.textContent()).toContain(TITLE);

			// Every row has the same columns, whatever its title, labels or action: in a laptop's window, and beside an item.
			await alex.keyboard.press("Escape");
			await withWaiting(alex);
			await alex.setViewportSize({ width: 1440, height: 900 });
			await expectColumns(alex);
			// Hovered, a planned row offers Start work where the actions are, and nothing in it moves.
			await row.hover();
			const start = await row.locator("[data-item-row-start]").boundingBox();
			const action = await alex.locator("[data-item-row-action]").first().boundingBox();
			expect(Math.abs(start!.x - action!.x)).toBeLessThanOrEqual(1);
			expect(await row.locator("[data-item-row-start]").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
			await expectColumns(alex);
			await keepShot(alex, "items-list");

			// A click opens it beside the list.
			await row.click();
			const detail = alex.locator(`[data-items-detail='${item.key}']`);
			await detail.waitFor(T);
			await expectColumns(alex);
			await until("the detail's key", () => detail.locator("[data-item-key]").textContent(), (text) => text?.trim() === item.key, 20_000);
			await keepShot(alex, "items-detail");
			// An action opens its item on the tab that settles it.
			await alex.locator(`[data-item-row='${other.key}'] [data-item-row-action='Review']`).click();
			await alex.locator(`[data-items-detail='${other.key}'] [data-item-tab='changes']`).waitFor(T);
			await row.click();
			await detail.waitFor(T);
			await alex.unrouteAll({ behavior: "wait" });
			await alex.setViewportSize(WIDE);

			// Its own page, with its tabs.
			await detail.locator("[data-item-full]").click();
			await alex.waitForURL(new RegExp(`/items/${item.key}(\\?|$)`), T);
			const pageOf = alex.locator(`[data-item-page='${item.key}']`);
			await pageOf.waitFor(T);
			await pageOf.locator("[data-item-tabs]").waitFor(T);
			await keepShot(alex, "items-page");
		}),
		120_000,
	);

	test(
		"Close moves the item to done and Reopen takes it back",
		journey("items-close", () => [alex], async () => {
			const item = await made();
			const pageOf = alex!.locator(`[data-item-page='${item.key}']`);
			await pageOf.waitFor(T);
			await pageOf.locator("[data-item-close]").click();
			await until("the item to be done", () => byRef(item.key), (i) => i.status === "done", 20_000);
			await pageOf.locator("[data-item-reopen]").click();
			await until("the item to be open again", () => byRef(item.key), (i) => i.status !== "done", 20_000);
			await pageOf.locator("[data-item-close]").waitFor(T);
		}),
		90_000,
	);

	test(
		"the board and All items show the same items",
		journey("items-board", () => [alex], async () => {
			const item = await made();
			await gotoScope(e2e, alex!, project.key, "/items?layout=board");
			const board = alex!.locator("[data-items-board]");
			await board.waitFor(T);
			await board.locator(`[data-card-id='${other.id}']`).first().waitFor(T);
			await keepShot(alex!, "items-board");

			await gotoScope(e2e, alex!, "all", "/items");
			const all = alex!.locator("[data-all-items]");
			await all.waitFor(T);
			await all.locator(`a[data-key='${item.key}']`).waitFor(T);
			await all.locator(`a[data-key='${item.key}']`).click();
			await alex!.waitForURL(new RegExp(`/items/${item.key}(\\?|$)`), T);
			await alex!.locator(`[data-item-page='${item.key}']`).waitFor(T);
		}),
		90_000,
	);

	test(
		"Items › Conflicts is a built-in view beside Ready to ship, in a project and on a phone",
		journey("items-conflicts", () => [alex], async () => {
			await gotoScope(e2e, alex!, project.key, "/items?view=conflicts");
			const view = alex!.locator("[data-items-view='conflicts'] [data-items-conflicts]");
			await view.waitFor(T);
			// The seed has no conflict: the view says so (or lists what an earlier run left open), each row naming its item.
			await view.locator("[data-conflict-row]").first().or(view.getByText("No conflicts")).waitFor(T);
			for (const row of await view.locator("[data-conflict-row]").all()) expect(await row.locator("[data-conflict-item]").innerText()).not.toBe("");
			await keepShot(alex!, "items-conflicts");

			// Picked from the view switch too, and drawn on a phone without spilling.
			await gotoScope(e2e, alex!, project.key, "/items");
			await alex!.locator("[data-items-layout]").getByText("Conflicts", { exact: true }).click();
			await alex!.waitForURL(/[?&]view=conflicts/, T);
			await alex!.locator("[data-items-conflicts]").waitFor(T);
			const small = await e2e.open("alex", `/${e2e.seeded.org.slug}/${project.key}/items?view=conflicts`, { width: 390, height: 844 }, { touch: true });
			await small.locator("[data-items-conflicts]").waitFor(T);
			expect(await small.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
			await small.close();
		}),
		90_000,
	);

	test(
		"the Repositories picker: a project repository picked before work starts is the box's worktree",
		journey("items-repos", () => [alex], async () => {
			const atlas = e2e.seeded.repos!.atlas!;
			const item = await makeItem(e2e, project.id, `Repos picker ${stamp}`);
			await gotoScope(e2e, alex!, project.key, `/items/${item.key}`);
			const pageOf = alex!.locator(`[data-item-page='${item.key}']`);
			await pageOf.waitFor(T);

			// Before work starts the head's button opens the project's repositories; picking one saves it on the item.
			await pageOf.locator("button[data-item-repos]").click();
			const menu = alex!.getByRole("menu", { name: "Repositories" });
			await menu.getByRole("menuitemcheckbox", { name: new RegExp(atlas.slug) }).click();
			await until("the item to have the repository", () => byRef(item.key), (i) => (i.repoIds ?? []).includes(atlas.id), 20_000);
			await alex!.keyboard.press("Escape");
			await until("the head to name it", () => pageOf.locator("[data-item-repos]").innerText(), (text) => text.includes(atlas.slug), 20_000);
			await keepShot(alex!, "items-repos");

			// Start work makes the box: its worktree is that repository, and the head's choice is fixed.
			await pageOf.locator("[data-item-start] button").first().click();
			await until("the box to be made", () => byRef(item.key), (i) => !!i.containerId, 60_000);
			const trees = await until(
				"the box's worktree",
				async () => (await e2e.api<{ worktrees: { repo: string; itemRef: string }[] }>("alex", `/v1/projects/${project.id}/home`)).worktrees.filter((w) => w.itemRef === item.key),
				(rows) => rows.length > 0,
				60_000,
			);
			expect(trees.map((w) => w.repo)).toEqual([atlas.slug]);
			await pageOf.locator("button[data-item-repos]").waitFor({ state: "detached", timeout: 20_000 });
		}),
		150_000,
	);

	test(
		"on a phone the list fits the 390px screen",
		journey("items-phone", () => [phone], async () => {
			phone = await e2e.open("alex", `/${e2e.seeded.org.slug}/${project.key}/items`, { width: 390, height: 844 }, { touch: true });
			await phone.locator(`[data-item-row='${other.key}']`).waitFor(T);
			expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
			await withWaiting(phone);
			await expectColumns(phone, { times: false });
			expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
			for (const button of await phone.locator("[data-item-row-action]").all()) expect((await button.boundingBox())!.height).toBe(44);
			await keepShot(phone, "items-phone");
			await phone.unrouteAll({ behavior: "wait" });
		}),
		90_000,
	);
});
