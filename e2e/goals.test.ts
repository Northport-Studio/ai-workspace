import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, startFrom, toast, WIDE, workMode } from "./helpers.ts";

/**
 * A goal, from a sentence on Home to its board: Goal mode in the work composer sets the goal and opens its page, with the
 * goal picker, Agents work on this, Board, Doc and Settings. The scripted agent writes its first decisions into goal.md and
 * asks one question, which waits as a card. Its plans arrive as cards: Approve plan starts one, Later puts it back in Next
 * up, dragging it does the same as the buttons, and a card opens beside the board. Settings holds the review cap, how many
 * run at once, the repositories, what it was given and its apps. A section the agent adds to goal.md can be undone there.
 * On Autopilot the driver carries a goal from its sentence to its first project at work; paused, it starts no iteration.
 * goal.md is on its goal's page only, and a goal closes and deletes from its menu and its sidebar row.
 */
let e2e: E2E;
let alex: Page;
let goalId = "";
/** Home of the workspace, as the browser opened it. */
let home = "";
const T = { timeout: 20_000 };
const SENTENCE = "Build my own Discord: servers, text channels and voice rooms for my gaming group.";

type Goal = { id: string; state: string; docId: string | null; chatId: string | null; reviewCap: number; concurrency: number; projects: { total: number; running: number }; changes: { kind: string; undoneAt: string | null }[]; iterations: { index: number; reason: string }[] };
type Card = { kind: string; id: string; title?: string; reason?: string | null; deferred?: boolean };
type Board = { columns: Record<"forYou" | "nextUp" | "working" | "done", Card[]>; reviewCap: number; reviewCount: number };
const goal = (id = goalId) => e2e.api<Goal>("alex", `/v1/goals/${id}`);
const board = (id = goalId) => e2e.api<Board>("alex", `/v1/goals/${id}/board`);
const column = (name: string) => alex.locator(`[data-board-column='${name}']`);

/** Tells the goal's agent through the steer box. */
async function steer(text: string) {
	await alex.fill("[data-goal-steer] [data-composer-text]", text);
	await alex.press("[data-goal-steer] [data-composer-text]", "Enter");
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace?home", WIDE);
	home = alex.url();
}, 120_000);
afterAll(() => e2e?.stop());

describe("goals", () => {
	test(
		"Goal mode on Home sets a goal: its board opens, with its question as a card and the goal in the sidebar",
		journey("goal-set", () => [alex], async () => {
			const composer = alex.locator("[data-view='home'] [data-composer='start']").first();
			await composer.waitFor(T);
			await workMode(composer, "goal");
			expect((await composer.innerText()).replace(/\s+/g, " ")).toContain("Always asks, also on autopilot");
			await alex.locator("[data-goal-steps]").waitFor(T);
			await startFrom(composer, "goal", SENTENCE);
			await alex.waitForURL(/\/g\/gol_/, { timeout: 30_000 });
			goalId = new URL(alex.url()).pathname.split("/g/")[1]!;
			await alex.locator(`[data-goal-page='${goalId}']`).waitFor(T);
			expect(await alex.locator("[data-goal-title]").innerText()).toBe("Build my own Discord");
			await alex.locator("[data-goals-row]").waitFor(T);
			await until("running in the sidebar", () => alex.locator("[data-goals-row]").innerText(), (text) => text.includes("1 running"), 30_000);

			// The four columns, with the cap on the first.
			for (const name of ["forYou", "nextUp", "working", "done"]) await column(name).waitFor(T);
			expect(await column("forYou").locator("[data-board-column-note]").innerText()).toContain("of 8, then work pauses");

			// The agent's question waits as a card; Answer opens its chat beside the page.
			const question = column("forYou").locator("[data-board-card-kind='Question']").first();
			await question.waitFor({ timeout: 60_000 });
			await question.locator("[data-board-action='answer'] button").click();
			await alex.locator("[data-option-recommended]").first().waitFor(T);
			await alex.locator("[data-goal-chat-toggle] button").click();
		}),
		120_000,
	);

	test(
		"Doc shows goal.md's decisions; a section asked for through the steer box is marked, and Undo takes it out",
		journey("goal-doc", () => [alex], async () => {
			await alex.locator("[data-goal-page] [data-tab='doc'] [role='tab']").click();
			await until("the decisions in goal.md", () => alex.locator("[data-goal-doc]").innerText(), (text) => text.includes("Assumed") && text.includes("Limit"), 30_000);
			expect(await alex.locator("[data-goal-readiness]").count()).toBe(1);
			await alex.locator("[data-goal-page] [data-tab='board'] [role='tab']").click();
			await steer("Add a section for moderation: roles, bans, reports.");
			await toast(alex, "Told the goal's agent").waitFor(T);
			await alex.locator("[data-goal-page] [data-tab='doc'] [role='tab']").click();
			await alex.locator("[data-goal-added='Moderation']").waitFor({ timeout: 60_000 });
			await alex.locator("[data-goal-added-undo]").click();
			await until("the section undone", goal, (g) => g.changes.some((c) => c.kind === "section" && c.undoneAt), 30_000);
			await until("the section gone from goal.md", () => alex.locator("[data-goal-doc] h2").allInnerTexts(), (headings) => !headings.includes("Moderation"), 30_000);
			await alex.locator("[data-goal-page] [data-tab='board'] [role='tab']").click();
		}),
		120_000,
	);

	test(
		"plans arrive as cards: Later puts one in Next up, Bring back returns it, a drag does the same, Approve plan starts it, and it opens beside the board",
		journey("goal-board", () => [alex], async () => {
			const projects = await until("plans to approve", board, (b) => b.columns.forYou.filter((c) => c.kind === "project" && c.reason === "plan").length >= 2, 90_000);
			const [first, second] = projects.columns.forYou.filter((c) => c.kind === "project" && c.reason === "plan");
			const card = (id: string) => alex.locator(`[data-board-card='${id}']`);
			await card(first!.id).locator("[data-board-action='approve-plan']").waitFor(T);
			await card(first!.id).locator("[data-board-action='edit-plan']").waitFor(T);

			await card(first!.id).locator("[data-board-action='not-now'] button").click();
			await column("nextUp").locator(`[data-board-card='${first!.id}']`).waitFor(T);
			expect((await board()).columns.nextUp.some((c) => c.id === first!.id && c.deferred)).toBe(true);
			await column("nextUp").locator(`[data-board-card='${first!.id}'] [data-board-action='bring-back'] button`).click();
			await column("forYou").locator(`[data-board-card='${first!.id}']`).waitFor(T);

			// A drag is the same as the button.
			await card(second!.id).dragTo(column("nextUp"));
			await column("nextUp").locator(`[data-board-card='${second!.id}']`).waitFor(T);
			await card(second!.id).locator("[data-board-action='bring-back'] button").click();
			await column("forYou").locator(`[data-board-card='${second!.id}']`).waitFor(T);

			await card(first!.id).locator("[data-board-action='approve-plan'] button").click();
			await until("it left review", board, (b) => !b.columns.forYou.some((c) => c.id === first!.id), 30_000);

			// It opens beside the board, during the work too.
			await card(first!.id).locator("[data-board-card-open]").click();
			const panel = alex.locator("[data-report-panel]");
			await panel.waitFor(T);
			expect(await panel.locator("[data-report-title]").innerText()).toBe(first!.title!);
			await panel.locator("[data-tab='changes'] [role='tab']").click();
			await alex.locator("[data-report-changes]").waitFor(T);
			await panel.locator("[data-tab='chat'] [role='tab']").click();
			await alex.locator("[data-report-chat]").waitFor(T);
			await panel.getByRole("button", { name: "Close" }).click();
			await panel.waitFor({ state: "detached", ...T });
		}),
		180_000,
	);

	test(
		"Settings changes the review cap and how many run at once; the switch pauses and resumes it",
		journey("goal-settings", () => [alex], async () => {
			await alex.locator("[data-goal-page] [data-tab='settings'] [role='tab']").click();
			await alex.locator("[data-goal-settings]").waitFor(T);
			await alex.locator("[data-goal-review-cap] button").click();
			await alex.getByRole("option", { name: "3", exact: true }).click();
			await until("the cap saved", goal, (g) => g.reviewCap === 3, 15_000);
			await alex.locator("[data-goal-concurrency] button").click();
			await alex.getByRole("option", { name: "1", exact: true }).click();
			await until("the concurrency saved", goal, (g) => g.concurrency === 1, 15_000);
			await alex.locator("[data-goal-always-ask]").waitFor(T);
			await alex.locator("[data-goal-apps]").waitFor(T);
			await alex.locator("[data-goal-autonomy]").waitFor(T);
			await alex.locator("[data-goal-switch] button, [data-goal-switch] input").first().click();
			await until("paused", goal, (g) => g.state === "paused", 15_000);
			await alex.locator("[data-goal-switch='off'] button, [data-goal-switch='off'] input").first().click();
			await until("running again", goal, (g) => g.state !== "paused", 15_000);
			await alex.locator("[data-goal-page] [data-tab='board'] [role='tab']").click();
		}),
		60_000,
	);

	test(
		"Budget in the goal's header sets what it may spend, reads Spent $X of $Y, and No limit clears it",
		journey("goal-budget", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/g/${goalId}`, { waitUntil: "domcontentloaded" });
			await alex.locator(`[data-goal-page='${goalId}']`).waitFor(T);
			const spent = alex.locator("[data-goal-fact='spent']");
			expect(await spent.innerText()).not.toContain(" of ");
			await alex.locator("[data-goal-budget-button] button").click();
			const form = alex.locator("[data-goal-budget-form]");
			await form.waitFor(T);
			// Not an amount: Save stays off and says why.
			await form.locator("[data-goal-budget-input]").fill("ten");
			await form.getByRole("alert").waitFor(T);
			await form.locator("[data-goal-budget-input]").fill("50");
			await form.getByRole("button", { name: "Set budget" }).click();
			await toast(alex, "Budget set to $50").waitFor(T);
			await until("the budget saved", () => e2e.api<{ budgetCents: number | null }>("alex", `/v1/goals/${goalId}`), (g) => g.budgetCents === 5_000, 15_000);
			await until("Spent … of $50 in the header", () => spent.innerText(), (text) => text.includes("of $50"), 15_000);

			await alex.locator("[data-goal-budget-button] button").click();
			await form.getByRole("button", { name: "No limit" }).click();
			await toast(alex, "The goal has no budget now").waitFor(T);
			await until("the budget cleared", () => e2e.api<{ budgetCents: number | null }>("alex", `/v1/goals/${goalId}`), (g) => g.budgetCents === null, 15_000);
			expect(await spent.innerText()).not.toContain(" of ");
		}),
		60_000,
	);

	test(
		"goal.md is not listed as a doc: not under Resources",
		journey("goal-doc-hidden", () => [alex], async () => {
			const { docId } = await goal();
			expect(docId).toBeTruthy();
			expect(await alex.locator(`[data-sidebar] a[href*='${docId}']`).count()).toBe(0);
		}),
	);

	test(
		"on Autopilot the goal driver carries a goal from its sentence to a project at work, with nobody writing in its chat",
		journey("goal-autopilot", () => [alex], async () => {
			await alex.goto(home, { waitUntil: "domcontentloaded" });
			const composer = alex.locator("[data-view='home'] [data-composer='start']").first();
			await composer.waitFor(T);
			await workMode(composer, "goal");
			await composer.locator("[data-goal-autonomy]").click();
			await alex.locator("[data-goal-autonomy-option='autopilot']").click();
			await composer.locator("[data-goal-autonomy='autopilot']").waitFor(T);
			await startFrom(composer, "goal", "Build a status page for our three services.");
			await alex.waitForURL(/\/g\/gol_/, { timeout: 30_000 });
			const autoId = new URL(alex.url()).pathname.split("/g/")[1]!;
			await until("a project at work", () => goal(autoId), (g) => g.projects.running > 0, 120_000);
			const g = await goal(autoId);
			expect(g.iterations.map((i) => i.reason)).toEqual(expect.arrayContaining(["first"]));
			const chat = await e2e.api<{ messages: { role: string; text: string }[] }>("alex", `/v1/chats/${g.chatId}`);
			expect(chat.messages.filter((m) => m.role === "user")).toHaveLength(1);
			await column("working").locator("[data-board-card]").first().waitFor(T);

			// Paused, it starts no iteration; resumed, it runs again.
			await alex.locator("[data-goal-switch='on'] button, [data-goal-switch='on'] input").first().click();
			await until("paused", () => goal(autoId), (x) => x.state === "paused", 15_000);
			const paused = (await goal(autoId)).iterations.length;
			await Bun.sleep(3_000);
			expect((await goal(autoId)).iterations.length).toBe(paused);
			await alex.locator("[data-goal-switch='off'] button, [data-goal-switch='off'] input").first().click();
			await until("running again", () => goal(autoId), (x) => x.state !== "paused", 15_000);
		}),
		180_000,
	);

	test(
		"a goal's page closes and deletes it from its ⋯ menu after the sidebar's confirm, and goes Home",
		journey("goal-page-menu", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const open = (id: string) => e2e.api<{ goals: { id: string }[] }>("alex", `/v1/workspaces/${ws}/goals`).then(({ goals }) => goals.some((g) => g.id === id));
			for (const [verb, title] of [["Close", "Page close goal"], ["Delete", "Page delete goal"]] as const) {
				const made = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/goals`, { method: "POST", json: { statement: `${title}: a small test goal.`, title } });
				await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/g/${made.id}`);
				await alex.locator(`[data-goal-page='${made.id}']`).waitFor(T);
				await alex.locator("[data-goal-header]").getByRole("button", { name: "More" }).click();
				await alex.getByRole("menuitem", { name: verb === "Close" ? "Close goal" : "Delete…" }).click();
				const dialog = alex.getByRole("dialog");
				expect(await dialog.innerText()).toContain(`${verb} “${title}”?`);
				await dialog.getByRole("button", { name: `${verb} goal` }).click();
				await toast(alex, `${verb === "Close" ? "Closed" : "Deleted"} 1 goal`).waitFor(T);
				await alex.waitForURL((url) => !url.pathname.includes("/g/"), T);
				await until(`${title} off the open goals`, () => open(made.id), (still) => !still, 15_000);
			}
		}),
		90_000,
	);
});
