import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, startFrom, toast, WIDE } from "./helpers.ts";

/**
 * A goal, from a sentence on Home to its page: Goal mode in the work composer ("Always asks", Ask me before deciding,
 * "Set the goal") opens the goal's page, with the goal agent as the chat beside it and the goal under Goals in the
 * sidebar. The scripted agent writes its first decisions into goal.md (shown in the Decisions tab as Decisions blocks)
 * and asks one question with a recommendation and "Decide for me". Asked for a section in the chat, the section is
 * marked in goal.md with an Undo that takes it out; a note about threads shows a Plan change under its reply. Pause
 * shows Paused on the page and in the sidebar; Resume takes it back. On Autopilot, the goal driver carries a goal from
 * its sentence to its first stage being built, iteration by iteration, with nobody writing in its chat; paused, it
 * starts no iteration. goal.md is on its goal's page only: neither Docs in the sidebar nor the Docs page lists it.
 * A goal's sidebar row shows a card on hover and has a ⋯ menu that pauses it and, after a confirm, deletes it. The goal's
 * own page closes and deletes it from its ⋯ menu with the same confirm, and goes Home.
 */
let e2e: E2E;
let alex: Page;
let goalId = "";
/** Home of the workspace, as the browser opened it. */
let home = "";
const T = { timeout: 20_000 };
const SIDEBAR = "[data-sidebar='right']";
const SENTENCE = "Build my own Discord: servers, text channels and voice rooms for my gaming group.";

type Goal = { id: string; state: string; changes: { kind: string; undoneAt: string | null }[]; stages: { state: string; criteria: { text: string }[] }[]; iterations: { index: number; reason: string }[] };
const goal = (id = goalId) => e2e.api<Goal>("alex", `/v1/goals/${id}`);

/** Writes in the goal agent's chat composer (not the question card's note) and sends. */
async function say(text: string) {
	const box = `${SIDEBAR} [data-chat-composer-area] textarea`;
	await alex.fill(box, text);
	await alex.press(box, "Enter");
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace?home", WIDE);
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	home = alex.url();
}, 120_000);
afterAll(() => e2e?.stop());

describe("goals", () => {
	test(
		"Goal mode on Home sets a goal: its page opens with goal.md's first decisions, its agent's question and the goal in the sidebar",
		journey("goal-set", () => [alex], async () => {
			const composer = alex.locator("[data-view='home'] [data-composer='start']").first();
			await composer.waitFor(T);
			await composer.locator("[data-composer-mode='goal']").click();
			// Goal mode: what it always asks, how much it decides, and what happens next.
			expect((await composer.innerText()).replace(/\s+/g, " ")).toContain("Always asks, also on autopilot");
			await composer.locator("[data-goal-autonomy]").waitFor(T);
			await alex.locator("[data-goal-steps]").waitFor(T);
			await startFrom(composer, "goal", SENTENCE);
			await alex.waitForURL(/\/g\/gol_/, { timeout: 30_000 });
			goalId = new URL(alex.url()).pathname.split("/g/")[1]!;
			await alex.locator(`[data-goal-page='${goalId}']`).waitFor(T);
			expect(await alex.locator("[data-goal-title]").innerText()).toBe("Build my own Discord");
			await alex.locator("[data-nav-kind-section='goals']").waitFor(T);

			// The scripted agent writes the first decisions and plans two stages.
			await until("the plan", goal, (g) => g.stages.length === 2, 60_000);
			await alex.locator("[data-goal-tab='decisions']").click();
			// The cells are fields: the states say the rows are there.
			await until("the decisions in goal.md", () => alex.locator("[data-goal-doc]").innerText(), (text) => text.includes("Assumed") && text.includes("Limit"), 30_000);
			expect(await alex.locator("[data-goal-readiness]").count()).toBe(1);
			// Its question comes with the recommended option selected, its reason and "Decide for me".
			await alex.locator(`${SIDEBAR} [data-option-recommended]`).waitFor(T);
			await alex.locator(`${SIDEBAR} [data-questions-decide]`).waitFor(T);
		}),
		120_000,
	);

	test(
		"a section asked for in the chat is marked in goal.md, and Undo takes it out",
		journey("goal-section", () => [alex], async () => {
			await say("Add a section for moderation: roles, bans, reports.");
			await alex.locator("[data-goal-added='Moderation']").waitFor({ timeout: 60_000 });
			await alex.locator("[data-goal-added-undo]").click();
			await until("the section undone", goal, (g) => g.changes.some((c) => c.kind === "section" && c.undoneAt), 30_000);
			await until("the section gone from goal.md", () => alex.locator("[data-goal-doc] h2").allInnerTexts(), (headings) => !headings.includes("Moderation"), 30_000);
		}),
		120_000,
	);

	test(
		"a note in the chat changes the plan, shown as a Plan change under the reply; Pause and Resume",
		journey("goal-plan-pause", () => [alex], async () => {
			await say("Threads like Slack's are a must.");
			const change = alex.locator(`${SIDEBAR} [data-plan-change='applied']`, { hasText: "Threads beside a channel" });
			await change.waitFor({ timeout: 60_000 });
			expect(await change.innerText()).toContain("Plan change");
			await alex.locator("[data-goal-pause] button").click();
			await alex.locator("[data-goal-resume]").waitFor(T);
			await until("Paused in the sidebar", () => alex.locator("[data-nav-kind-section='goals'] [data-nav-note]").first().innerText(), (text) => text === "Paused", 15_000);
			await alex.locator("[data-goal-resume] button").click();
			await until("running again", goal, (g) => g.state !== "paused", 15_000);
		}),
		120_000,
	);

	test(
		"goal.md is not listed as a doc: neither under Docs in the sidebar nor on the Docs page",
		journey("goal-doc-hidden", () => [alex], async () => {
			const { docId } = await e2e.api<{ docId: string | null }>("alex", `/v1/goals/${goalId}`);
			expect(docId).toBeTruthy();
			// The goal's page shows it.
			expect(await alex.locator(`[data-goal-doc='${docId}']`).count()).toBe(1);
			await alex.locator("[data-nav-kind-section='docs']").waitFor(T);
			expect(await alex.locator(`[data-nav-kind-section='docs'] a[href*='${docId}']`).count()).toBe(0);
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/docs`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-section-overview='docs']").waitFor(T);
			await until("the docs listed", () => alex.locator("[data-overview-loading]").count(), (n) => n === 0, 15_000);
			expect(await alex.locator(`[data-overview-card='${docId}']`).count()).toBe(0);
		}),
	);

	test(
		"on Autopilot the goal driver carries a goal from its sentence to building stage 1, with nobody writing in its chat",
		journey("goal-autopilot", () => [alex], async () => {
			await alex.goto(home, { waitUntil: "domcontentloaded" });
			const composer = alex.locator("[data-view='home'] [data-composer='start']").first();
			await composer.waitFor(T);
			await composer.locator("[data-composer-mode='goal']").click();
			await composer.locator("[data-goal-autonomy]").click();
			await alex.locator("[data-goal-autonomy-option='autopilot']").click();
			await composer.locator("[data-goal-autonomy='autopilot']").waitFor(T);
			await startFrom(composer, "goal", "Build a status page for our three services.");
			await alex.waitForURL(/\/g\/gol_/, { timeout: 30_000 });
			const autoId = new URL(alex.url()).pathname.split("/g/")[1]!;
			// The first turn decides and plans; the driver has the agent record the repository, then starts stage 1.
			await until("stage 1 building", () => goal(autoId), (g) => g.stages[0]?.state === "building", 120_000);
			const g = await goal(autoId);
			expect(g.iterations.map((i) => i.reason).reverse()).toEqual(expect.arrayContaining(["first", "continue", "stage-start"]));
			const chat = await e2e.api<{ messages: { role: string; text: string }[] }>("alex", `/v1/chats/${(await e2e.api<{ chatId: string }>("alex", `/v1/goals/${autoId}`)).chatId}`);
			expect(chat.messages.filter((m) => m.role === "user")).toHaveLength(1);
			expect(chat.messages.some((m) => m.role === "system" && /^Goal driver · iteration \d+: Ask which repository it builds in$/.test(m.text))).toBe(true);

			// The page names the iteration and the stage; Overview lists the iterations.
			await alex.locator("[data-goal-tab='overview']").click();
			await until("the head line", () => alex.locator("[data-goal-line]").innerText(), (text) => /Iteration \d+ ·/.test(text) && text.includes("Building stage 1"), 30_000);
			await until("the iterations listed", () => alex.locator("[data-goal-iteration-row]").count(), (n) => n >= 3, 30_000);

			// Paused, it starts no iteration; resumed, it runs again.
			await alex.locator("[data-goal-pause] button").click();
			await alex.locator("[data-goal-resume]").waitFor(T);
			const paused = (await goal(autoId)).iterations.length;
			await Bun.sleep(3_000);
			expect((await goal(autoId)).iterations.length).toBe(paused);
			await alex.locator("[data-goal-resume] button").click();
			await until("running again", () => goal(autoId), (x) => x.state !== "paused", 15_000);
		}),
		180_000,
	);

	test(
		"a goal's row in the sidebar previews it on hover, and its ⋯ menu pauses it and deletes it after a confirm",
		journey("goal-row-menu", () => [alex], async () => {
			const row = alex.locator(`[data-sidebar='left'] [data-nav-kind-section='goals'] [data-nav-doc='${goalId}']`).first();
			await row.waitFor(T);
			await row.hover();
			const card = alex.locator(`[data-nav-card='${goalId}']`);
			await card.waitFor(T);
			expect(await card.innerText()).toContain("Goal");
			expect(await card.innerText()).toContain("Now");
			await alex.screenshot({ path: "test-results/screenshots/goal-row-card.png" });

			await row.locator(`[data-doc-menu='${goalId}']`).click();
			const menu = alex.locator("[data-nav-item-menu='goal']");
			await menu.waitFor(T);
			await alex.screenshot({ path: "test-results/screenshots/goal-row-menu.png" });
			await menu.locator("[data-doc-command='pause']").click();
			await until("paused from the menu", goal, (g) => g.state === "paused", 15_000);

			await row.hover();
			await row.locator(`[data-doc-menu='${goalId}']`).click();
			await menu.locator("[data-doc-command='delete']").click();
			const dialog = alex.getByRole("dialog");
			await dialog.getByRole("button", { name: "Delete goal" }).click();
			await toast(alex, "Deleted 1 goal").waitFor(T);
			await row.waitFor({ state: "detached", ...T });
			const { goals } = await e2e.api<{ goals: { id: string }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/goals`);
			expect(goals.some((g) => g.id === goalId)).toBe(false);
		}),
		60_000,
	);

	test(
		"a goal's page closes and deletes it from its ⋯ menu after the sidebar's confirm, and goes Home",
		journey("goal-page-menu", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const open = (id: string) => e2e.api<{ goals: { id: string }[] }>("alex", `/v1/workspaces/${ws}/goals`).then(({ goals }) => goals.some((g) => g.id === id));
			for (const [verb, title] of [["Close", "Page close goal"], ["Delete", "Page delete goal"]] as const) {
				const made = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/goals`, { method: "POST", json: { statement: `${title}: a small test goal.`, title } });
				await alex.goto(`${home.replace(/\/home$/, "")}/g/${made.id}`);
				await alex.locator(`[data-goal-page='${made.id}']`).waitFor(T);
				await alex.locator("[data-goal-header]").getByRole("button", { name: "More" }).click();
				if (verb === "Delete") await alex.screenshot({ path: "test-results/screenshots/goal-page-menu.png" });
				await alex.getByRole("menuitem", { name: verb === "Close" ? "Close goal" : "Delete…" }).click();
				const dialog = alex.getByRole("dialog");
				expect(await dialog.innerText()).toContain(`${verb} “${title}”?`);
				if (verb === "Delete") await alex.screenshot({ path: "test-results/screenshots/goal-page-delete.png" });
				await dialog.getByRole("button", { name: `${verb} goal` }).click();
				await toast(alex, `${verb === "Close" ? "Closed" : "Deleted"} 1 goal`).waitFor(T);
				await alex.waitForURL((url) => !url.pathname.includes("/g/"), T);
				await until(`${title} off the open goals`, () => open(made.id), (still) => !still, 15_000);
			}
		}),
		90_000,
	);
});
