import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, WIDE, moreItem } from "./helpers.ts";

/**
 * Insights: the workspace's stats as cards, with the chat about them as part of the page.
 *
 * Without a database the page says so and offers "Add source". With one (a stand-in Postgres the runner can reach:
 * `MONITORS_PG_URL`, which `yard pg start` prints; without it the journeys that need answers are skipped, as in
 * `stats.test.ts`): the stats are cards; a column the tables' reading detected as personal starts as "Only people",
 * with its lock in the table; a stat's "more" menu sets another column to "Only people" and the table shows the lock
 * at once; "Field access" opens that settings tab, and a change there applies to a stat that has no choice of its own.
 * The chat is a fixed column from 1150px ("Ask about Insights", the button "Ask", the chip "Stats: …", no way to put
 * it away) and a sheet from the chat button below that. An answer of a turn that was given stats ends with the line
 * the API adds ("Read: … Not read: …"), and "Edit context" adds a repository and blocks to a question.
 */
const PG = process.env.MONITORS_PG_URL;
const YARD = `bun ${join(import.meta.dir, "../docker/box/yard.ts")}`;
const T = { timeout: 20_000 };
let e2e: E2E;
let alex: Page;
let ws = "";
let sourceId = "";

type Column = { name: string; access: "ai" | "people"; own?: string | null; detected?: string | null };
type Stat = { id: string; title: string; status: string; sql: string; columns: Column[]; latest: { result: { rows: Record<string, unknown>[] } | null } | null };
const stats = async () => (await e2e.api<{ stats: Stat[] }>("alex", `/v1/workspaces/${ws}/stats?place=insights`)).stats;
const insightsUrl = () => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace/insights")}`;
/** A question, and what the scripted agent does with it: hand in a query with `yard insight ask`. */
const ask = (question: string, sql: string, title: string, viz = "table") => `${question}\n@@run ${YARD} insight ask --sql "${sql}" --title "${title}" --viz ${viz}`;
const card = (page: Page, title: string) => page.locator(`[data-view='insights'] [data-insight-stat][data-insight-stat-title="${title}"]`);
const chatColumn = (page: Page) => page.locator("[data-chat-window][data-chat-pinned]");
const lastAnswer = (page: Page) => page.locator("[data-chat-window] [data-chat-message='agent']").last();

/** Asks for a stat through the API, waits for the agent's query and approves it: the stat then has a result. */
async function approvedStat(question: string, sql: string, title: string): Promise<Stat> {
	const asked = await e2e.api<{ card: { id: string } }>("alex", `/v1/workspaces/${ws}/stats`, { json: { place: "insights", sourceId, question: ask(question, sql, title) } });
	await until(`the query for ${title}`, async () => (await e2e.api<{ status: string; proposal: { sql: string } | null }>("alex", `/v1/insights/cards/${asked.card.id}`)).proposal?.sql ?? null, (proposed) => !!proposed, 60_000);
	await e2e.api("alex", `/v1/insights/cards/${asked.card.id}/approve`, { json: {} });
	return until(`the result of ${title}`, async () => (await stats()).find((stat) => stat.id === asked.card.id)!, (stat) => stat?.status === "approved" && !!stat.latest?.result, 60_000);
}

beforeAll(async () => {
	e2e = await startE2E();
	ws = e2e.seeded.workspace!.id;
	if (PG) {
		const { SQL } = await import("bun");
		const db = new SQL(PG);
		await db.unsafe("create table if not exists insight_customers (id int primary key, email text, plan text, seats int)");
		await db.unsafe("delete from insight_customers");
		await db.unsafe("insert into insight_customers values (1, 'ada@example.com', 'team', 12), (2, 'ben@example.com', 'solo', 1), (3, 'cy@example.com', 'team', 30)");
		await db.close();
	}
}, 120_000);
afterAll(() => e2e?.stop());

describe("insights without a database", () => {
	test(
		"the page says there is no source, with one primary button; the chat is a fixed column at 1150px and wider, and a sheet from the chat button below that",
		journey("insights-empty", () => [alex], async () => {
			alex = await e2e.open("alex", "/:org/w/:workspace/insights", WIDE);
			const view = alex.locator("[data-view='insights']");
			await view.locator("[data-insights-empty='no-source']").waitFor(T);
			expect(await view.locator("[data-insights-stats]").count()).toBe(0);
			expect(await view.locator("[data-insights-sources]").count()).toBe(0);
			await view.locator("[data-insights-action='field-access']").waitFor();
			expect(await (await moreItem(alex, "insights")).getAttribute("data-current")).toBe("");
			await alex.keyboard.press("Escape");

			// The chat is part of the page: a column at the right that cannot be put away.
			const chat = chatColumn(alex);
			await chat.waitFor(T);
			// Insights asks the workspace's own room: its band says whose chat it is and what this page asks.
			expect(await chat.locator("[data-chat-band]").getAttribute("data-chat-band")).toBe("project");
			expect((await chat.locator("[data-chat-path]").innerText()).trim()).toBe("Ask about Insights");
			expect(await chat.getByRole("button", { name: "Minimise chat" }).count()).toBe(0);
			expect(await alex.locator("[data-canvas-dock] [data-chat-bar]").count()).toBe(0);
			await chat.getByRole("button", { name: "Ask", exact: true }).waitFor();
			expect(await chat.getByRole("button", { name: "Send", exact: true }).count()).toBe(0);
			// Its context line has the stats as a chip, and "Edit context".
			expect((await chat.locator("[data-chat-composer-area]").innerText()).replace(/\s+/g, " ")).toMatch(/Stats: Every canvas/);
			await chat.locator("[data-chat-edit-context]").waitFor();
			// The column and the page share the row: the page is left of it.
			const [pageBox, chatBox] = [(await view.boundingBox())!, (await chat.boundingBox())!];
			expect(pageBox.x + pageBox.width).toBeLessThanOrEqual(chatBox.x + 1);

			// At exactly 1150px it is still the column; one pixel narrower it is not.
			await alex.setViewportSize({ width: 1150, height: 900 });
			await chat.waitFor(T);
			await alex.setViewportSize({ width: 1149, height: 900 });
			await chat.waitFor({ state: "detached", ...T });
			// Below that the page arrives with the chat put away: the chat button in the bar under it opens it as a sheet, with the same head and button.
			const sheet = alex.locator("[data-chat-sheet]");
			expect(await sheet.count()).toBe(0);
			await view.locator("[data-insights-empty='no-source']").waitFor();
			await alex.locator("[data-canvas-dock] [data-chat-bar] button").click();
			await sheet.waitFor(T);
			expect((await sheet.locator("[data-chat-path]").innerText()).trim()).toBe("Ask about Insights");
			await sheet.getByRole("button", { name: "Ask", exact: true }).waitFor();
			await sheet.locator("[data-chat-edit-context]").waitFor();
			expect((await sheet.locator("[data-chat-composer-area]").innerText()).replace(/\s+/g, " ")).toMatch(/Stats: Every canvas/);
			// Closed, the page is all there is again; a reload at this width arrives the same way.
			await sheet.locator("[data-chat-header]").getByRole("button", { name: /^(Close|Minimise) chat/ }).click();
			await sheet.waitFor({ state: "detached", ...T });
			await alex.reload();
			await view.locator("[data-insights-empty='no-source']").waitFor(T);
			await alex.locator("[data-canvas-dock] [data-chat-bar] button").waitFor(T);
			expect(await sheet.count()).toBe(0);
			await alex.setViewportSize(WIDE);
			await chat.waitFor(T);

			// "Add source" opens the dialog that seals a database's address.
			await view.locator("[data-insights-action='add-source']").first().click();
			await alex.locator("[data-monitor-dialog='source']").waitFor(T);
			await alex.locator("[data-monitor-dialog='source']").getByRole("button", { name: "Cancel" }).click();
			await alex.locator("[data-monitor-dialog='source']").waitFor({ state: "detached", ...T });
		}),
		120_000,
	);
});

describe.skipIf(!PG)("insights with stats", () => {
	let customers: Stat;
	let plans: Stat;

	test(
		"the stats are cards with their source; a column detected as personal starts as Only people, with its lock in the table",
		journey("insights-stats", () => [alex], async () => {
			await alex.setViewportSize(WIDE);
			const source = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/insights/sources`, { json: { name: "shop-replica", url: PG, sslMode: "disable" } });
			sourceId = source.id;
			// Its tables are read on the runner: that is where a personal column is told from the others.
			await e2e.api("alex", `/v1/insights/sources/${sourceId}/introspect`, { json: {} });
			// A connected database and no stat yet.
			await alex.goto(insightsUrl());
			await alex.locator("[data-view='insights'] [data-insights-empty='no-stat']").waitFor(T);
			await alex.locator("[data-view='insights'] [data-insights-sources] [data-database-row]").waitFor(T);

			customers = await approvedStat("Who are the customers?", "select email, plan, seats from insight_customers order by id", "Customers");
			plans = await approvedStat("How many seats per plan?", "select plan, sum(seats)::int as seats from insight_customers group by plan order by plan", "Seats per plan");
			// Detected, not chosen: the address is "Only people" before anyone touched it.
			const email = customers.columns.find((column) => column.name === "email")!;
			expect(email.access).toBe("people");
			expect(email.detected).toBe("personal");
			expect(customers.columns.find((column) => column.name === "plan")!.access).toBe("ai");

			await alex.goto(insightsUrl());
			const view = alex.locator("[data-view='insights']");
			await view.locator("[data-insights-stats]").waitFor(T);
			await until("both stats are cards", () => view.locator("[data-insight-stat]").evaluateAll((els) => els.map((el) => el.getAttribute("data-insight-stat-title")!).sort()), (titles) => titles.join() === "Customers,Seats per plan", 20_000);
			const table = card(alex, "Customers");
			await table.locator("[data-insight-column='email']").waitFor(T);
			// The person sees the values; the lock says the AI does not.
			expect(await table.locator("[data-insight-column='email']").getAttribute("data-insight-locked")).toBe("");
			expect(await table.locator("[data-insight-column='plan']").getAttribute("data-insight-locked")).toBeNull();
			expect(await table.locator("[data-insight-column='seats']").getAttribute("data-insight-locked")).toBeNull();
			expect((await table.innerText()).replace(/\s+/g, " ")).toContain("ada@example.com");
			expect((await table.locator("[data-stat-lock-note]").innerText()).trim()).toContain("Columns with a lock are shown to you and never sent to the AI.");
			// Its foot says which table it reads and when it ran.
			expect((await table.locator("[data-stat-foot]").innerText()).replace(/\s+/g, " ")).toMatch(/^insight_customers, ran /);
			// The sources are listed under the stats, with "Add a stat".
			await view.locator("[data-insights-sources] [data-database-row]").waitFor();
			await view.locator("[data-insights-sources] [data-insights-action='add-stat']").waitFor();
		}),
		240_000,
	);

	test(
		"a stat's more menu lists its columns, the detected one noted; setting another to Only people shows the lock in the table at once",
		journey("insights-menu", () => [alex], async () => {
			const table = card(alex, "Customers");
			await table.locator("[data-insight-more] button").click();
			const menu = alex.locator("[data-stat-menu]");
			await menu.waitFor(T);
			await menu.locator("[data-stat-menu-item='edit']").waitFor();
			await menu.locator("[data-stat-menu-item='settings']").waitFor();
			expect(await menu.locator("[data-column]").evaluateAll((els) => els.map((el) => `${el.getAttribute("data-column")}:${el.getAttribute("data-column-value")}`))).toEqual(["email:people", "plan:ai", "seats:ai"]);
			expect((await menu.locator("[data-column='email'] [data-column-note]").innerText()).trim()).toBe("Detected as personal");
			// "Only people" for the plan.
			await menu.locator("[data-column='plan']").getByRole("combobox", { name: "Who reads plan" }).click();
			await alex.getByRole("option", { name: /Only people/ }).click();
			await until("the menu says so", () => alex.locator("[data-stat-menu] [data-column='plan']").getAttribute("data-column-value").catch(() => null), (value) => value === "people", 10_000);
			await until("the table shows the lock", () => table.locator("[data-insight-column='plan']").getAttribute("data-insight-locked"), (value) => value === "", 10_000);
			// It is this stat's own choice, kept by the API; the other stat's plan column follows its table still.
			const now = (await stats()).find((stat) => stat.id === customers.id)!;
			expect(now.columns.find((column) => column.name === "plan")!.access).toBe("people");
			expect((await stats()).find((stat) => stat.id === plans.id)!.columns.find((column) => column.name === "plan")!.access).toBe("ai");
			expect(await card(alex, "Seats per plan").locator("[data-insight-locked]").count()).toBe(0);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-stat-menu]").waitFor({ state: "detached", ...T });
			// After a reload too.
			await alex.reload();
			await card(alex, "Customers").locator("[data-insight-column='plan'][data-insight-locked]").waitFor(T);
		}),
		120_000,
	);

	test(
		"Field access opens that settings tab; a column set to Only people there is locked in a stat without a choice of its own, and stays as chosen in one that has it",
		journey("insights-field-access", () => [alex], async () => {
			await alex.locator("[data-view='insights'] [data-insights-action='field-access']").click();
			const panel = alex.locator("[data-settings-panel='field-access']");
			await panel.waitFor(T);
			const table = panel.locator("[data-field-access-source='shop-replica'] [data-field-access-table$='insight_customers']");
			await table.waitFor(T);
			expect(await table.getAttribute("data-table-visible")).toBe("true");
			// Its columns unfold; the address is "Only people" already.
			if (!(await table.locator("[data-column]").count())) await table.getByRole("button").first().click();
			await table.locator("[data-column='email']").waitFor(T);
			expect(await table.locator("[data-column='email']").getAttribute("data-column-value")).toBe("people");
			expect((await table.locator("[data-column='email'] [data-column-note]").innerText()).trim()).toBe("Detected as personal");
			expect(await table.locator("[data-column='seats']").getAttribute("data-column-value")).toBe("ai");
			// The table's "plan" is still for the AI: the stat's own choice did not change the table.
			expect(await table.locator("[data-column='plan']").getAttribute("data-column-value")).toBe("ai");
			await table.locator("[data-column='seats']").getByRole("combobox", { name: "Who reads seats" }).click();
			await alex.getByRole("option", { name: /Only people/ }).click();
			await until("the table's column is set", () => table.locator("[data-column='seats']").getAttribute("data-column-value"), (value) => value === "people", 10_000);
			await alex.keyboard.press("Escape");
			await panel.waitFor({ state: "detached", ...T });

			// Neither stat chose for "seats": both follow the table now.
			await until("the stats follow the table", async () => (await stats()).map((stat) => stat.columns.find((column) => column.name === "seats")?.access).join(), (all) => all === "people,people", 15_000);
			await alex.goto(insightsUrl());
			await card(alex, "Customers").locator("[data-insight-column='seats'][data-insight-locked]").waitFor(T);
			// "Seats per plan" is drawn from the column: it says so where it cannot show a lock in a header.
			const other = (await stats()).find((stat) => stat.id === plans.id)!;
			expect(other.columns.find((column) => column.name === "plan")!.access).toBe("ai");
			expect(other.columns.find((column) => column.name === "seats")!.access).toBe("people");
		}),
		120_000,
	);

	test(
		"an answer that was given the stats ends with what was read and what was not",
		journey("insights-read-line", () => [alex], async () => {
			const chat = chatColumn(alex);
			await chat.waitFor(T);
			const before = await alex.locator("[data-chat-window] [data-chat-message='agent']").count();
			await chat.locator("textarea").fill("Which plan has the most seats?");
			await chat.getByRole("button", { name: "Ask", exact: true }).click();
			await until("the agent answered", () => alex.locator("[data-chat-window] [data-chat-message='agent']").count(), (n) => n > before, 60_000);
			// The line is the API's, under the model's own words: what the turn was given, and the columns left out.
			const answer = await until("the answer ends with the line", async () => (await lastAnswer(alex).innerText()).replace(/\s+/g, " ").trim(), (text) => /Read: .+\.( Not read: .+)?$/.test(text), 60_000);
			expect(answer).toMatch(/Read: (Customers and Seats per plan|Seats per plan and Customers)\. Not read: [a-z, ]+(?: and [a-z]+)?, which (is|are) set to "Only people"\./);
			const notRead = /Not read: (.+), which/.exec(answer)![1]!.split(/, | and /).sort();
			expect(notRead).toEqual(["email", "plan", "seats"]);
			// No value of a column the AI may not read was in what the agent was given.
			await chat.locator("textarea").fill("What were you given?\n@@context");
			await chat.getByRole("button", { name: "Ask", exact: true }).click();
			const given = await until("the agent says what it was given", async () => (await lastAnswer(alex).innerText()).replace(/\s+/g, " ").trim(), (text) => text !== answer && /Read: /.test(text), 60_000);
			expect(given).not.toContain("ada@example.com");
			expect(given).not.toContain("ben@example.com");
		}),
		180_000,
	);

	test(
		"Edit context adds a repository and a block of a board to the question; removing the stats chip leaves them out",
		journey("insights-context", () => [alex], async () => {
			const chat = chatColumn(alex);
			await chat.locator("[data-chat-edit-context]").click();
			const picker = alex.locator("[data-dialog='context-picker']");
			await picker.waitFor(T);
			expect((await picker.innerText()).replace(/\s+/g, " ")).toContain("Context for this question");
			// A block of the first board, by a click on the small board.
			const brief = e2e.seeded.blocks!.brief;
			await picker.locator(`[data-pick-block='${brief}']`).click();
			await picker.locator(`[data-pick-block='${brief}'][data-picked]`).waitFor(T);
			// A repository, from "Whole things".
			await picker.locator("[data-picker-whole='repositories']").click();
			const rows = picker.locator("[data-picker-whole-list='repositories'] [data-pick-row]");
			await until("the repositories are listed", () => rows.count(), (n) => n > 0, 15_000);
			const repoTitle = (await rows.first().getByRole("checkbox").getAttribute("aria-label"))!;
			await rows.first().getByRole("checkbox").click();
			await until("two are chosen", () => picker.locator("[data-picker-chosen]").getAttribute("data-picker-chosen"), (n) => n === "2");
			expect((await picker.locator("[data-picker-confirm] button").innerText()).trim()).toBe("Use 2 blocks");
			await picker.locator("[data-picker-confirm] button").click();
			await picker.waitFor({ state: "detached", ...T });
			// The context line names them beside the stats.
			const line = () => chat.locator("[data-chat-composer-area]").innerText().then((text) => text.replace(/\s+/g, " "));
			await until("the chips", line, (text) => text.includes("Bulk select") && text.includes(repoTitle) && /Stats: /.test(text), 10_000);

			// The question takes them along: the agent says what it was given.
			const answers = alex.locator("[data-chat-window] [data-chat-message='agent']");
			const before = await answers.count();
			await chat.locator("textarea").fill("What is in the context?\n@@context");
			await chat.getByRole("button", { name: "Ask", exact: true }).click();
			await until("the agent answered", () => answers.count(), (n) => n > before, 60_000);
			const given = await until("the answer has the context", async () => (await lastAnswer(alex).innerText()).replace(/\s+/g, " "), (text) => text.includes("Bulk select"), 60_000);
			expect(given).toContain(repoTitle.split("/").pop()!);
			expect(given).toMatch(/Read: /);
		}),
		180_000,
	);
});

test("Insights logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
