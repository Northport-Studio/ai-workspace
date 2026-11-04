import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { join } from "node:path";
import { blockAction, type E2E, startE2E, until } from "./harness.ts";
import { barOf, byId, journey, openCanvas, selectionOf, TOP, viewOf, WIDE } from "./helpers.ts";

/**
 * Stats on boards.
 *
 * A stat: "Add", then "Stat" with a database and a question puts a block on the tab that shows Working (on the
 * canvas and in the list) until its agent has a query; the query does not run before "Approve and run"; the block
 * then shows the answer; a changed question brings a new query to approve while the earlier answer stays. The
 * block's log opens in the chat panel and is there after a reload.
 *
 * A stat needs a Postgres the runner can reach (its tables are read before the first question, and an approved query
 * runs there): set `MONITORS_PG_URL` (`yard pg start` prints one). Without it the stat journeys are skipped, as the
 * query half of `apps/runner/src/insights-stack.test.ts` is; Quick start always runs.
 *
 * Getting started: the guide is Home while it is open: ten rows, done from what the workspace holds; "Hide the guide"
 * and the workspace menu's way back. (`home.test.ts` has its groups, its primary row and what each row opens.)
 */
const PG = process.env.MONITORS_PG_URL;
const YARD = `bun ${join(import.meta.dir, "../docker/box/yard.ts")}`;
const T = { timeout: 20_000 };
let e2e: E2E;
let alex: Page;
let ws = "";

type Stat = { id: string; blockId: string | null; status: string; sql: string; proposal: { sql: string } | null; latest: { result: { rows: Record<string, unknown>[] } | null } | null };
const stats = async () => (await e2e.api<{ stats: Stat[] }>("alex", `/v1/workspaces/${ws}/stats?sheet=first`)).stats;
/** Nothing selected: the work composer floats over the bottom of the board, where a block's own buttons may be. */
async function deselect(page: Page) {
	await page.locator("[data-canvas]").first().focus();
	await page.keyboard.press("Escape");
	await until("nothing is selected", () => selectionOf(page), (ids) => ids.length === 0);
	// A stat with a query to approve is taller than when it was placed: the whole board in view, so its buttons are too.
	await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
	// The stat is the lowest block: a press on one of its buttons selects it, and the work composer that then comes up
	// over the bottom of the board must not come up under the pointer. The board is moved up so the block is clear of it.
	const area = await page.locator("[data-canvas-area]").boundingBox();
	const before = await viewOf(page);
	await page.mouse.move(area!.x + 24, area!.y + 24);
	await page.mouse.wheel(0, 320);
	await until("the board moved up", () => viewOf(page), (view) => view.y < before.y - 200, 5000);
}
const statBlock = (page: Page) => page.locator(`${TOP}:has([data-stat-block])`);
/** A question, and what the scripted agent does with it: wait, then hand in a query with `yard insight ask`. */
const ask = (question: string, sql: string, title: string, waitMs = 2500) => `${question}\n@@sleep ${waitMs}\n@@run ${YARD} insight ask --sql "${sql}" --title "${title}" --viz stat --value value`;

beforeAll(async () => {
	e2e = await startE2E();
	ws = e2e.seeded.workspace!.id;
	if (PG) {
		const { SQL } = await import("bun");
		const db = new SQL(PG);
		await db.unsafe("create table if not exists insight_orders (id int primary key, total int, secret_note text)");
		await db.unsafe("delete from insight_orders");
		await db.unsafe("insert into insight_orders values (1, 40, 'x'), (2, 60, 'y')");
		await db.close();
	}
	// Its tables are not read here: the stat form reads them when the first question is asked.
	if (PG) await e2e.api("alex", `/v1/workspaces/${ws}/insights/sources`, { json: { name: "shop-replica", url: PG, sslMode: "disable" } });
	alex = await openCanvas(e2e, "alex", WIDE);
}, 120_000);
afterAll(() => e2e?.stop());

describe.skipIf(!PG)("stats on boards", () => {
	let blockId = "";

	test(
		"Add, then Stat: the block shows Working on the canvas and in the list until the agent has a query, which has not run",
		journey("stat-add", () => [alex], async () => {
			await alex.locator("[aria-label='Canvas tools'] [data-tool='add']").click();
			await alex.locator("[data-add-menu] [data-add='stat']").click();
			const form = alex.locator("[data-add-stat] [data-stat-form]");
			await form.waitFor(T);
			// The workspace's database is offered, and the form says a person approves before anything runs.
			await until("the database is picked", async () => (await form.locator("[data-stat-form-source]").innerText()).trim(), (text) => text.includes("shop-replica"));
			expect(await form.innerText()).toContain("You approve the query before it runs.");
			expect(await form.getByRole("button", { name: "Ask" }).isDisabled()).toBe(true);
			await form.locator("textarea").fill(ask("How many orders are there?", "select count(*)::int as value from insight_orders", "Orders", 6000));
			const before = await alex.locator(TOP).count();
			await form.getByRole("button", { name: "Ask" }).click();

			// At once: a block on the tab, working.
			await until("the stat block is on the tab", () => alex.locator(TOP).count(), (n) => n === before + 1);
			const block = statBlock(alex);
			await block.locator("[data-stat-block][data-stat-state='working']").waitFor(T);
			blockId = (await block.getAttribute("data-bid"))!;
			expect((await block.locator("[data-stat-working]").innerText()).trim()).toContain("Working");
			await form.waitFor({ state: "detached", ...T });

			// "Open its log": the block's own chat in the chat panel, titled with the block, saying what it is about.
			// (The new block is selected, and the work composer of a selection floats over the bottom of the board.)
			await deselect(alex);
			await block.locator("[data-stat-log]").click();
			const chat = alex.locator("[data-sidebar='right']");
			await until("the log is open", () => chat.locator("[data-chat-scope]").getAttribute("data-chat-place"), (id) => id === blockId);
			await until("the line under the composer names the stat", async () => (await chat.locator("[data-chat-reads]").innerText()).trim(), (text) => text.startsWith("Reads this stat"));
			// The log is a room of its own: its band says so and has a back arrow, and the workspace's tabs are not mixed in.
			expect((await chat.locator("[data-chat-kind]").innerText()).trim()).toBe("Stat");
			expect(await chat.locator("[data-chat-back]").count()).toBe(1);
			expect(await chat.getByRole("tab").count()).toBe(0);

			// The list view says the same of the block.
			await alex.locator("[data-board-view-switch] [data-board-view='list']").click();
			const row = alex.locator(`[data-board-list-view] [data-list-row="${blockId}"]`);
			await row.waitFor(T);
			await until("the row says Working", async () => (await row.locator("[data-list-state]").innerText().catch(() => "")).trim(), (text) => text === "Working", 10_000);
			await alex.locator("[data-board-view-switch] [data-board-view='canvas']").click();

			// The agent hands in its query: the block shows it with the database, and nothing has run.
			await byId(alex, blockId).locator("[data-stat-block][data-stat-state='proposed']").waitFor({ timeout: 45_000 });
			expect((await byId(alex, blockId).locator("[data-stat-sql]").innerText()).trim()).toBe("select count(*)::int as value from insight_orders");
			expect((await byId(alex, blockId).locator("[data-stat-database]").innerText()).trim()).toBe("shop-replica");
			expect(await byId(alex, blockId).getByRole("button", { name: "Approve and run" }).count()).toBe(1);
			expect(await byId(alex, blockId).getByRole("button", { name: "Edit the query" }).count()).toBe(1);
			const [stat] = await stats();
			expect(stat).toMatchObject({ blockId, status: "proposed", sql: "", latest: null });
			// The log shows that agent's messages and its tool call.
			await until("the log has the agent's command", async () => (await chat.innerText()).includes("insight ask"), Boolean, 20_000);
			// A block chat is not one of the workspace's chat tabs.
			const tabs = await e2e.api<{ chats: { id: string; blockId: string | null }[] }>("alex", `/v1/workspaces/${ws}/chats`);
			expect(tabs.chats.some((entry) => entry.blockId)).toBe(false);
		}),
		120_000,
	);

	test(
		"the log is still there after a reload, opened from the block's menu; its back arrow brings the workspace's chat back",
		journey("stat-log", () => [alex], async () => {
			await alex.reload();
			await byId(alex, blockId).locator("[data-stat-block][data-stat-state='proposed']").waitFor(T);
			const chat = alex.locator("[data-sidebar='right']");
			// After a reload the panel shows the workspace's chat again: a log is opened from its block.
			await until("the workspace's chat is shown", () => chat.locator("[data-chat-band]").getAttribute("data-chat-band"), (kind) => kind === "workspace");
			await byId(alex, blockId).click({ position: { x: 20, y: 12 } });
			await blockAction(barOf(alex, blockId), "Open its log");
			await until("the log is open", () => chat.locator("[data-chat-scope]").getAttribute("data-chat-place"), (id) => id === blockId);
			await until("the log has the agent's command", async () => (await chat.innerText()).includes("insight ask"), Boolean, 20_000);
			await chat.locator("[data-chat-back] button").click();
			await until("the workspace's chat is back", () => chat.locator("[data-chat-band]").getAttribute("data-chat-band"), (kind) => kind === "workspace");
			expect((await chat.locator("[data-chat-reads]").innerText()).trim()).not.toContain("this stat");
		}),
		90_000,
	);

	test(
		"Edit the query shows the query in a field; Cancel leaves the proposal as it was",
		journey("stat-edit", () => [alex], async () => {
			const block = byId(alex, blockId);
			await deselect(alex);
			await block.getByRole("button", { name: "Edit the query" }).click();
			await block.locator("[data-stat-block][data-stat-state='editing']").waitFor(T);
			expect(await block.locator("textarea").inputValue()).toBe("select count(*)::int as value from insight_orders");
			// A press inside a block selects it, and the work composer then floats over the bottom of the board.
			await deselect(alex);
			await block.getByRole("button", { name: "Cancel" }).click();
			await block.locator("[data-stat-block][data-stat-state='proposed']").waitFor(T);
			expect((await stats())[0]).toMatchObject({ status: "proposed", sql: "" });
		}),
		60_000,
	);

	test(
		"Approve and run shows the answer; a changed question keeps it until the new query is approved; Show as redraws it",
		journey("stat-approve", () => [alex], async () => {
			const block = byId(alex, blockId);
			await deselect(alex);
			await block.getByRole("button", { name: "Approve and run" }).click();
			await deselect(alex);
			await block.locator("[data-stat-block][data-stat-state='result']").waitFor(T);
			expect((await block.locator("[data-insight-value]").innerText()).trim()).toBe("2");
			expect((await stats())[0]).toMatchObject({ status: "approved", sql: "select count(*)::int as value from insight_orders", proposal: null });

			// A new question goes to the block's chat: the earlier answer stays while the agent works and while its query waits.
			await block.click({ position: { x: 20, y: 12 } });
			await blockAction(barOf(alex, blockId), "Change the question");
			const form = alex.locator("[data-add-stat] [data-stat-form]");
			await form.waitFor(T);
			expect((await form.locator("[data-stat-form-source]").innerText()).trim()).toContain("shop-replica");
			await form.locator("textarea").fill(ask("What is the total of all orders?", "select sum(total)::int as value from insight_orders", "Order total", 3000));
			await form.getByRole("button", { name: "Ask" }).click();
			await deselect(alex);
			await block.locator("[data-stat-block][data-stat-state='working']").waitFor(T);
			expect((await block.locator("[data-stat-answer] [data-insight-value]").innerText()).trim()).toBe("2");
			await block.locator("[data-stat-block][data-stat-state='proposed']").waitFor({ timeout: 45_000 });
			expect((await block.locator("[data-stat-sql]").innerText()).trim()).toBe("select sum(total)::int as value from insight_orders");
			expect((await block.locator("[data-stat-answer] [data-insight-value]").innerText()).trim()).toBe("2");
			expect((await stats())[0]).toMatchObject({ status: "approved", sql: "select count(*)::int as value from insight_orders" });

			// The block is taller now (the answer and the query under it): the board is fitted again so its buttons show.
			await deselect(alex);
			await block.getByRole("button", { name: "Approve and run" }).click();
			await until("the new answer is in", async () => (await block.locator("[data-insight-value]").innerText().catch(() => "")).trim(), (text) => text === "100", 20_000);
			await block.locator("[data-stat-block][data-stat-state='result']").waitFor(T);

			// "Show as": only how it is drawn.
			await block.click({ position: { x: 20, y: 12 } });
			await blockAction(barOf(alex, blockId), "Show as");
			await alex.getByRole("menu", { name: "Show as" }).locator("[data-stat-viz='table']").click();
			await deselect(alex);
			await block.locator("[data-insight-card='table']").waitFor(T);
			expect((await stats())[0]).toMatchObject({ sql: "select sum(total)::int as value from insight_orders" });
		}),
		150_000,
	);
});
