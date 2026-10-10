import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { join } from "node:path";
import { blockAction, type E2E, startE2E, until } from "./harness.ts";
import { barOf, byId, journey, openCanvas, selectionOf, TOP, WIDE } from "./helpers.ts";

/**
 * Stats on boards, and Quick start.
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
 * Quick start: five rows, done from what the workspace holds; "Hide this guide" and the workspace menu's way back.
 */
const PG = process.env.MONITORS_PG_URL;
const YARD = `bun ${join(import.meta.dir, "../docker/box/yard.ts")}`;
const T = { timeout: 20_000 };
let e2e: E2E;
let alex: Page;
let ws = "";

type Stat = { id: string; blockId: string | null; status: string; sql: string; proposal: { sql: string } | null; latest: { result: { rows: Record<string, unknown>[] } | null } | null };
const stats = async () => (await e2e.api<{ stats: Stat[] }>("alex", `/v1/workspaces/${ws}/stats?sheet=first`)).stats;
/** Nothing selected: the selection bar floats over the bottom of the board, where a block's own buttons may be. */
async function deselect(page: Page) {
	await page.locator("[data-canvas]").first().focus();
	await page.keyboard.press("Escape");
	await until("nothing is selected", () => selectionOf(page), (ids) => ids.length === 0);
	// A stat with a query to approve is taller than when it was placed: the whole board in view, so its buttons are too.
	await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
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
			await block.locator("[data-stat-log]").click();
			const chat = alex.locator("[data-sidebar='right']");
			await until("the log is open", () => chat.locator("[data-chat-scope]").getAttribute("data-chat-log"), (id) => id === blockId);
			await until("the context line names the stat", async () => (await chat.locator("[data-context-place]").innerText()).trim(), (text) => text === "Context: this stat");
			// The log is one more tab; the workspace's own chats are still there beside it.
			expect(await chat.getByRole("tab").count()).toBeGreaterThan(1);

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
		"the log is still there after a reload, opened from the block's menu; closing its tab brings the workspace's chat back",
		journey("stat-log", () => [alex], async () => {
			await alex.reload();
			await byId(alex, blockId).locator("[data-stat-block][data-stat-state='proposed']").waitFor(T);
			const chat = alex.locator("[data-sidebar='right']");
			// After a reload the panel shows the workspace's chat again: a log is opened from its block.
			await until("the workspace's chat is shown", async () => (await chat.locator("[data-chat-scope]").innerText()).trim(), (text) => text === "Workspace agent");
			await byId(alex, blockId).click({ position: { x: 20, y: 12 } });
			await blockAction(barOf(alex, blockId), "Open its log");
			await until("the log is open", () => chat.locator("[data-chat-scope]").getAttribute("data-chat-log"), (id) => id === blockId);
			await until("the log has the agent's command", async () => (await chat.innerText()).includes("insight ask"), Boolean, 20_000);
			await chat.locator("[data-chat-tab-close='block-log']").click();
			await until("the workspace's chat is back", async () => (await chat.locator("[data-chat-scope]").innerText()).trim(), (text) => text === "Workspace agent");
			expect((await chat.locator("[data-context-place]").innerText()).trim()).not.toBe("Context: this stat");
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
			// A press inside a block selects it, and the selection bar then floats over the bottom of the board.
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

describe("quick start", () => {
	let page: Page;
	const guide = async () => (await e2e.api<{ quickStart: { steps: Record<string, boolean>; done: number; total: number; hiddenAt: string | null } }>("alex", `/v1/workspaces/${ws}`)).quickStart;

	test(
		"a workspace whose guide is not hidden opens on Quick start: five rows, done from what the workspace holds",
		journey("quick-start-open", () => [page], async () => {
			await e2e.api("alex", `/v1/workspaces/${ws}/quick-start`, { method: "PUT", json: { hidden: false } });
			// A browser that has not been here before: the bare address opens the guide.
			page = await e2e.open("alex", "/:org/w/:workspace", WIDE);
			await page.waitForURL(/\/start$/, T);
			const rows = page.locator("[data-view='start'] [data-quick-start-row]");
			await until("five rows", () => rows.count(), (n) => n === 5, 20_000);
			expect(await rows.evaluateAll((els) => els.map((el) => el.getAttribute("data-quick-start-row")))).toEqual(["repo", "pin", "spec", "monitors", "stats"]);
			// The seeded workspace has a repository on its board; nothing is pinned yet.
			const now = await guide();
			expect(now.steps.repo).toBe(true);
			expect(now.steps.pin).toBe(false);
			expect(await page.locator("[data-quick-start-row='repo']").getAttribute("data-done")).toBe("");
			expect(await page.locator("[data-quick-start-row='pin']").getAttribute("data-done")).toBeNull();
			// A done row has no button; every open one has exactly one.
			expect(await page.locator("[data-quick-start-row='repo']").getByRole("button").count()).toBe(0);
			for (const step of ["pin", "spec", "monitors", "stats"]) expect({ step, buttons: await page.locator(`[data-quick-start-row='${step}']`).getByRole("button").count() }).toEqual({ step, buttons: now.steps[step] ? 0 : 1 });
			// It is a page, not a dialog.
			expect(await page.getByRole("dialog").count()).toBe(0);
		}),
		90_000,
	);

	test(
		"a row is marked done once the workspace holds what it describes: pinning a block on the board",
		journey("quick-start-done", () => [page], async () => {
			const done = (await guide()).done;
			await page.locator("[data-quick-start-row='pin']").getByRole("button").click();
			await page.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]", T);
			await byId(page, e2e.seeded.blocks!.brief).locator("[data-note-head]").click();
			await page.locator("[data-canvas-selection-bar] [data-selection-pin]").click();
			await until("the API counts the pin", async () => (await guide()).steps.pin, Boolean, 20_000);
			await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/start")}`);
			await until("the row is done", () => page.locator("[data-quick-start-row='pin']").getAttribute("data-done"), (value) => value === "", 20_000);
			expect(await page.locator("[data-view='start']").getAttribute("data-quick-start")).toBe(`${done + 1}/5`);
		}),
		90_000,
	);

	test(
		"Hide this guide puts it away for the workspace; the workspace menu brings it back",
		journey("quick-start-hide", () => [page], async () => {
			await page.locator("[data-quick-start-hide]").click();
			await page.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]", T);
			expect((await guide()).hiddenAt).not.toBeNull();
			expect(await page.locator("[data-sidebar-nav='start']").count()).toBe(0);
			await page.locator("[data-nav-menu='workspace']").click();
			await page.locator("[data-nav-panel='workspace'] [data-nav-action='quick-start']").click();
			await page.waitForURL(/\/start$/, T);
			await until("the guide is shown again", async () => (await guide()).hiddenAt, (at) => at === null);
			await until("five rows", () => page.locator("[data-view='start'] [data-quick-start-row]").count(), (n) => n === 5);
			await until("the sidebar lists it", () => page.locator("[data-sidebar-nav='start']").count(), (n) => n > 0);
		}),
		90_000,
	);
});

test("stats and quick start logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
