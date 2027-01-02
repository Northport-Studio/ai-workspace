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
			await keepShot(alex, "items-list");

			// A click opens it beside the list.
			await alex.keyboard.press("Escape");
			await row.click();
			const detail = alex.locator(`[data-items-detail='${item.key}']`);
			await detail.waitFor(T);
			await until("the detail's key", () => detail.locator("[data-item-key]").textContent(), (text) => text?.trim() === item.key, 20_000);
			await keepShot(alex, "items-detail");

			// The divider between them moves with the pointer and the arrows, is kept over a reload, and a double click resets it.
			const divider = alex.getByRole("separator", { name: "Resize the open item" });
			const width = async () => Math.round((await detail.boundingBox())!.width);
			const start = await width();
			const at = (await divider.boundingBox())!;
			await alex.mouse.move(at.x + at.width, at.y + 200);
			await alex.mouse.down();
			await alex.mouse.move(at.x + at.width - 150, at.y + 200, { steps: 5 });
			await alex.mouse.up();
			await until("the wider detail", width, (w) => w === start + 150, 10_000);
			await divider.press("ArrowRight");
			await until("the arrow's step", width, (w) => w === start + 142, 10_000);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await detail.waitFor(T);
			await until("the width after a reload", width, (w) => w === start + 142, 10_000);
			await divider.dblclick();
			await until("the default width", width, (w) => w === start, 10_000);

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
			const markDone = alex!.getByRole("menuitem", { name: "Mark done" });
			await pageOf.locator("[data-item-menu]").click();
			await markDone.click();
			await until("the item to be done", () => byRef(item.key), (i) => i.status === "done", 20_000);
			await pageOf.locator("[data-item-reopen]").click();
			await until("the item to be open again", () => byRef(item.key), (i) => i.status !== "done", 20_000);
			await pageOf.locator("[data-item-menu]").click();
			await markDone.waitFor(T);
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
		"Conflicts opens from the page's ⋯, in a project and on a phone; the head only switches List and Board",
		journey("items-conflicts", () => [alex], async () => {
			await gotoScope(e2e, alex!, project.key, "/items?view=conflicts");
			const view = alex!.locator("[data-items-view='conflicts'] [data-items-conflicts]");
			await view.waitFor(T);
			// The seed has no conflict: the view says so (or lists what an earlier run left open), each row naming its item.
			await view.locator("[data-conflict-row]").first().or(view.getByText("No conflicts")).waitFor(T);
			for (const row of await view.locator("[data-conflict-row]").all()) expect(await row.locator("[data-conflict-item]").innerText()).not.toBe("");
			await keepShot(alex!, "items-conflicts");

			// Picked from ⋯ too, and drawn on a phone without spilling.
			await gotoScope(e2e, alex!, project.key, "/items");
			expect((await alex!.locator("[data-items-layout]").innerText()).split(/\s+/).filter(Boolean)).toEqual(["List", "Board"]);
			await alex!.locator("[data-items-more]").click();
			await alex!.getByRole("menuitem", { name: "Conflicts" }).click();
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
			await keepShot(phone, "items-phone");
		}),
		90_000,
	);
});
