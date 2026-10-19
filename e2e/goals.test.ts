import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, startFrom, WIDE } from "./helpers.ts";

/**
 * A goal, from a sentence on Home to its page: Goal mode in the work composer ("Always asks", Ask me before deciding,
 * "Set the goal") opens the goal's page, with the goal agent as the chat beside it and the goal under Goals in the
 * sidebar. The scripted agent writes its first decisions into goal.md (shown in the Decisions tab as Decisions blocks)
 * and asks one question with a recommendation and "Decide for me". Asked for a section in the chat, the section is
 * marked in goal.md with an Undo that takes it out; a note about threads shows a Plan change under its reply. Pause
 * shows Paused on the page and in the sidebar; Resume takes it back.
 */
let e2e: E2E;
let alex: Page;
let goalId = "";
const T = { timeout: 20_000 };
const SIDEBAR = "[data-sidebar='right']";
const SENTENCE = "Build my own Discord: servers, text channels and voice rooms for my gaming group.";

type Goal = { id: string; state: string; changes: { kind: string; undoneAt: string | null }[]; stages: { criteria: { text: string }[] }[] };
const goal = () => e2e.api<Goal>("alex", `/v1/goals/${goalId}`);

/** Writes in the goal agent's chat composer (not the question card's note) and sends. */
async function say(text: string) {
	const box = `${SIDEBAR} [data-chat-composer-area] textarea`;
	await alex.fill(box, text);
	await alex.press(box, "Enter");
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace/home", WIDE);
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
}, 120_000);
afterAll(() => e2e?.stop());

describe("goals", () => {
	test(
		"Goal mode on Home sets a goal: its page opens with goal.md's first decisions, its agent's question and the goal in the sidebar",
		journey("goal-set", () => [alex], async () => {
			const composer = alex.locator("[data-view='home'] [data-composer='work']").first();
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
	);
});
