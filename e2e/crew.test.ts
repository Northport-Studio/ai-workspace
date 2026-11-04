import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot } from "./helpers.ts";

/**
 * The workspace's agents and rules, and what a project does with them: the Agents tab of the settings, the one prompt
 * to bind an account, and a project's Crew tab with its draggable lists, Changed for this project and Reset.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const pages = () => [alex];

const crew = () => e2e.api<{ rules: { id: string; name: string; agentIds: string[]; changed?: boolean; mode: string }[] }>("alex", `/v1/containers/${e2e.seeded.container!.id}/crew`);
const agents = () => e2e.api<{ agents: { id: string; name: string; instructions: string | null; model: string | null }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/agents`);

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	// A second agent, so a rule's list has an order to change.
	await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/agents`, { json: { provider: "fake", name: "Second" } });
}, 180_000);
afterAll(() => e2e?.stop());

describe("agents and rules", () => {
	test(
		"the Agents tab edits an agent's instructions and the limits; defaults and your account here have moved to it",
		journey("crew-settings", pages, async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}?settings=agents`, { waitUntil: "domcontentloaded" });
			const list = alex.locator("[data-workspace-agents]");
			await list.waitFor(T);
			await alex.locator("[data-default-agent]").getByRole("combobox").first().waitFor(T);
			const first = list.locator("[data-workspace-agent]").first();
			const instructions = first.locator("[data-agent-instructions] textarea");
			await instructions.fill("Run the tests before saying it is done.");
			await instructions.blur();
			await until("the instructions are saved", agents, (r) => r.agents.some((agent) => agent.instructions === "Run the tests before saying it is done."));
			const limit = alex.locator("[data-limit='children'] input");
			expect(await limit.inputValue()).toBe("5");
			expect(await alex.locator("[data-limit='depth'] input").inputValue()).toBe("1");
			await limit.fill("3");
			await limit.blur();
			await until("the limit is saved", () => e2e.api<{ settings: { delegateMaxChildren: number } }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/crew`), (r) => r.settings.delegateMaxChildren === 3);
			await keepShot(alex, "crew-settings");
			await alex.keyboard.press("Escape");
		}),
	);

	test(
		"a project's Crew tab orders a rule's list, says Changed for this project, resets, and adds a rule",
		journey("crew-project", pages, async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${e2e.seeded.container!.slug}?tab=crew`, { waitUntil: "domcontentloaded" });
			const panel = alex.locator("[data-project-crew]");
			await panel.waitFor(T);
			const rule = panel.locator("[data-crew-rule]").first();
			await rule.waitFor(T);
			const ruleId = (await crew()).rules[0]!.id;
			const started = (await crew()).rules[0]!.agentIds;
			// Add: a second agent on the list, then the keyboard moves it to the front.
			await rule.locator("[data-rule-add-agent]").click();
			await alex.locator("[data-rule-addable]").first().click();
			await until("the project changed its rule", crew, (r) => r.rules.find((one) => one.id === ruleId)?.changed === true);
			await rule.locator("[data-crew-changed]").filter({ hasText: "Changed for this project" }).waitFor(T);
			const before = (await crew()).rules.find((one) => one.id === ruleId)!.agentIds;
			await rule.locator("[data-crew-agent]").last().focus();
			await alex.keyboard.press("ArrowLeft");
			await until("the order changed", crew, (r) => r.rules.find((one) => one.id === ruleId)!.agentIds.at(-2) === before.at(-1));
			await keepShot(alex, "crew-project");
			// The workspace's own rule did not move.
			const workspace = await e2e.api<{ rules: { id: string; agentIds: string[] }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/crew`);
			expect(workspace.rules.find((one) => one.id === ruleId)!.agentIds).toEqual(started);
			// Reset goes back to the workspace's.
			await rule.locator("[data-rule-reset]").click();
			await until("reset", crew, (r) => !r.rules.find((one) => one.id === ruleId)?.changed);
			await rule.locator("[data-crew-changed]").waitFor({ state: "detached", ...T });
			// Add a rule, for the workspace.
			await panel.locator("[data-crew-add-rule]").click();
			// Add says why it cannot be pressed until the rule has a name.
			const add = panel.locator("[data-crew-add-submit] button");
			expect(await add.isDisabled()).toBe(true);
			expect(await panel.locator("[data-crew-add-reason]").innerText()).toBe("Name the rule to add it.");
			await panel.locator("[data-crew-new-rule]").fill("Research");
			await panel.locator("[data-crew-add-reason]").waitFor({ state: "detached", ...T });
			// A name and an agent, then the button itself adds it.
			await panel.locator("[data-crew-new-agent]").getByRole("combobox").click();
			await alex.getByRole("option", { name: /^Second/ }).click();
			await add.click();
			await panel.locator("[data-crew-rule='Research']").waitFor(T);
			const second = (await agents()).agents.find((agent) => agent.name === "Second")!;
			expect((await crew()).rules.find((one) => one.name === "Research")!.agentIds).toEqual([second.id]);
			// Enter in the name does the same.
			await panel.locator("[data-crew-add-rule]").click();
			await panel.locator("[data-crew-new-rule]").fill("Review");
			await panel.locator("[data-crew-new-rule]").press("Enter");
			await panel.locator("[data-crew-rule='Review']").waitFor(T);
			// Edit for the workspace opens the settings.
			await panel.locator("[data-crew-edit-workspace]").click();
			await alex.locator("[data-workspace-agents]").waitFor(T);
			await alex.keyboard.press("Escape");
		}),
	);

	test(
		"a rule's ⋯ menu renames it for this project, edits it for the workspace, duplicates it, and deletes it here or everywhere",
		journey("crew-rule-menu", pages, async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${e2e.seeded.container!.slug}?tab=crew`, { waitUntil: "domcontentloaded" });
			const panel = alex.locator("[data-project-crew]");
			const rule = (name: string) => panel.locator(`[data-crew-rule='${name}']`);
			const menuOf = async (name: string) => {
				await rule(name).getByRole("button", { name: `Rule actions for ${name}` }).click();
				return alex.getByRole("menu", { name: `Rule actions for ${name}` });
			};
			await rule("Research").waitFor(T);
			const research = (await crew()).rules.find((one) => one.name === "Research")!.id;
			const workspaceRules = () => e2e.api<{ rules: { id: string; name: string; instructions: string | null }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/crew`);

			// The menu: Rename, Edit rule, Duplicate, Delete rule…; Escape closes it back to the button.
			const menu = await menuOf("Research");
			expect((await menu.locator("[data-rule-action]").evaluateAll((els) => els.map((el) => el.getAttribute("data-rule-action"))))).toEqual(["rename", "edit", "duplicate", "delete"]);
			await keepShot(alex, "crew-rule-menu");
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", ...T });

			// Rename, for this project: the workspace keeps its name, the rule says Changed for this project.
			await (await menuOf("Research")).getByRole("menuitem", { name: "Rename" }).click();
			const editor = panel.locator("[data-rule-editor]");
			await editor.waitFor(T);
			expect(await editor.locator("[data-rule-scope]").getAttribute("data-rule-scope")).toBe("project");
			await editor.getByLabel("Name", { exact: true }).fill("Research here");
			await keepShot(alex, "crew-rule-edit");
			await editor.locator("[data-rule-save] button").click();
			await rule("Research here").locator("[data-crew-changed]").waitFor(T);
			expect((await workspaceRules()).rules.find((one) => one.id === research)!.name).toBe("Research");

			// Edit rule, for the workspace: what it is for changes everywhere.
			await (await menuOf("Research here")).getByRole("menuitem", { name: "Edit rule" }).click();
			await editor.getByRole("radio", { name: "The workspace" }).click();
			// Saved for the workspace, the whole rule as the editor holds it goes there: its name too.
			await editor.getByLabel("Name", { exact: true }).fill("Research");
			await editor.getByLabel("What it is for", { exact: true }).fill("Reading around before a change.");
			await editor.locator("[data-rule-save] button").click();
			await until("the workspace's rule changed", workspaceRules, (r) => r.rules.find((one) => one.id === research)?.instructions === "Reading around before a change.");

			// Saved for the workspace, this project's own change to it is gone: it reads as the workspace has it.
			await rule("Research").locator("[data-crew-changed]").waitFor({ state: "detached", ...T });
			// Duplicate: a copy in the workspace, opened for its name.
			await rule("Research").waitFor(T);
			await (await menuOf("Research")).getByRole("menuitem", { name: "Duplicate" }).click();
			await until("the copy is there", workspaceRules, (r) => r.rules.some((one) => one.name === "Research copy" && one.instructions === "Reading around before a change."));
			await panel.locator("[data-rule-editor]").waitFor(T);
			await editor.getByRole("button", { name: "Cancel" }).click();

			// Delete only in this project: gone from the list, kept by the workspace, back with Reset.
			await (await menuOf("Research copy")).getByRole("menuitem", { name: "Delete rule…" }).click();
			const dialog = alex.getByRole("dialog");
			await dialog.getByText("Delete the rule “Research copy”?").waitFor(T);
			expect(await dialog.getByRole("radio", { name: /Only in this project/ }).isChecked()).toBe(true);
			await keepShot(alex, "crew-rule-delete");
			await dialog.getByRole("button", { name: "Delete rule" }).click();
			await rule("Research copy").waitFor({ state: "detached", ...T });
			expect((await workspaceRules()).rules.some((one) => one.name === "Research copy")).toBe(true);
			await panel.locator("[data-crew-reset]").click();
			await rule("Research copy").waitFor(T);

			// Delete in the whole workspace.
			await (await menuOf("Research copy")).getByRole("menuitem", { name: "Delete rule…" }).click();
			await dialog.getByRole("radio", { name: /In the whole workspace/ }).click();
			await dialog.getByRole("button", { name: "Delete rule" }).click();
			await until("the workspace deleted it", workspaceRules, (r) => !r.rules.some((one) => one.name === "Research copy"));

			// The default rule cannot be deleted.
			const fallback = (await crew()).rules.find((one) => (one as { isDefault?: boolean }).isDefault)!;
			const fallbackMenu = await menuOf(fallback.name);
			expect(await fallbackMenu.getByRole("menuitem", { name: /Delete rule…/ }).isDisabled()).toBe(true);
			await alex.keyboard.press("Escape");
		}),
	);

	test(
		"a member with no account bound sees one prompt to bind one, and it goes once bound",
		journey("crew-bind", pages, async () => {
			await alex.goto(e2e.baseUrl + e2e.path("/:org/w/:workspace"), { waitUntil: "domcontentloaded" });
			const prompt = alex.locator("[data-bind-prompt]");
			await prompt.waitFor(T);
			await prompt.getByRole("combobox").click();
			await alex.getByRole("option").first().click();
			await prompt.locator("[data-bind-prompt-bind]").click();
			await prompt.waitFor({ state: "detached", ...T });
			const { accounts } = await e2e.api<{ accounts: unknown[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/agent-accounts`);
			expect(accounts).toHaveLength(1);
		}),
	);
});

describe("agents working together", () => {
	const PANEL = "[data-sidebar='right']";
	const say = async (text: string) => {
		await alex.locator(`${PANEL} [data-composer-text]`).fill(text);
		await alex.locator(`${PANEL} [data-composer-text]`).press("Enter");
	};
	const idle = () => until("the turn is done", () => alex.locator(PANEL).getAttribute("data-chat-status"), (status) => status === "idle", 30_000);
	const openProject = async () => {
		await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${e2e.seeded.container!.slug}`, { waitUntil: "domcontentloaded" });
		await alex.locator(`${PANEL}[data-chat-id]`).waitFor(T);
		await idle();
	};

	test(
		"proposed steps are editable and run as child threads on the Crew tab, with Pause; findings say who found what",
		journey("crew-steps", pages, async () => {
			await openProject();
			const steps = [{ id: "a", title: "Check the routes", task: "@@say Routes checked." }, { id: "b", title: "Check the client", task: "@@sleep 20000" }];
			const findings = [{ finding: "A crash re-sends a chunk", by: "Second", verdict: "confirmed", path: "src/uploads.ts", line: 41, note: "Reproduced" }, { finding: "Retry loops", verdict: "rejected", path: "src/retry.ts", line: 22 }];
			const fence = "```";
			await say(`@@reply\nHere is how.\n\n${fence}json chat-steps\n${JSON.stringify(steps)}\n${fence}\n\n${fence}json chat-findings\n${JSON.stringify(findings)}\n${fence}\n@@end`);
			const card = alex.locator(`${PANEL} [data-steps-card]`).last();
			await card.waitFor(T);
			// The fences are drawn, not read out.
			expect(await alex.locator(`${PANEL} [data-chat-message='agent']`).last().innerText()).not.toContain("chat-steps");
			const table = alex.locator(`${PANEL} [data-findings-table]`).last();
			await table.waitFor(T);
			expect(await table.locator("[data-finding='confirmed']").innerText()).toContain("uploads.ts:41");
			await table.locator("[data-findings-fix]").filter({ hasText: "Fix 1 confirmed" }).waitFor(T);
			await keepShot(alex, "crew-steps-proposed");
			// Change the words, add one, take it away again, then start them.
			const title = card.locator("[data-step='a'] [data-step-title]");
			await title.fill("Check the upload routes");
			expect(await card.locator("[data-steps-start]").innerText()).toBe("Start 2 steps");
			await card.locator("[data-step-add]").click();
			expect(await card.locator("[data-steps-start]").innerText()).toBe("Start 3 steps");
			await card.locator("[data-step]").last().getByRole("button", { name: /^Remove/ }).click();
			await card.locator("[data-steps-start]").click();
			await until("both are started", () => card.locator("[data-step-state='proposed']").count(), (n) => n === 0, 20_000);
			// A step's thread is on the project's Crew tab, with Pause while it runs.
			await alex.goto(`${alex.url().split("?")[0]}?tab=crew`, { waitUntil: "domcontentloaded" });
			const row = alex.locator("[data-crew-running-row]").filter({ hasText: "Check the client" });
			await row.waitFor(T);
			await keepShot(alex, "crew-steps-running");
			await row.getByRole("button", { name: "Pause" }).click();
			await row.waitFor({ state: "detached", timeout: 30_000 });
		}),
		120_000,
	);

	test(
		"Ask another agent: the answer stays hidden from the first agent until Send to it",
		journey("crew-second-opinion", pages, async () => {
			await openProject();
			await say("@@say The API is done.");
			await alex.locator(`${PANEL} [data-chat-message='agent']`).filter({ hasText: "The API is done." }).last().waitFor(T);
			await idle();
			await alex.locator(`${PANEL} [data-ask-another]`).click();
			await alex.locator("[data-ask-agent]").last().click();
			const ask = alex.locator(`${PANEL} [data-chat-ask-another] textarea`);
			await ask.fill("@@say Only for you: the offset is safe.");
			await ask.press("Enter");
			const card = alex.locator(`${PANEL} [data-second-opinion]`).last();
			await card.waitFor(T);
			await card.filter({ hasText: "the offset is safe" }).waitFor({ timeout: 30_000 });
			expect(await card.locator("[data-second-opinion-seen]").innerText()).toContain("has not seen this");
			await keepShot(alex, "crew-second-opinion");
			// Not in the chat's own conversation until it is sent.
			const id = await alex.locator(`${PANEL}[data-chat-id]`).getAttribute("data-chat-id");
			const read = () => e2e.api<{ messages: { role: string; text: string }[] }>("alex", `/v1/chats/${id}`);
			expect((await read()).messages.some((m) => m.role !== "system" && m.text.includes("the offset is safe"))).toBe(false);
			await card.locator("[data-second-opinion-send]").click();
			await card.locator("[data-second-opinion-seen]").filter({ hasText: "Sent to" }).waitFor(T);
			await until("the first agent is told", read, (chat) => chat.messages.some((m) => m.role !== "system" && m.text.includes("the offset is safe")), 20_000);
		}),
		120_000,
	);
});

test("the crew journeys logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
