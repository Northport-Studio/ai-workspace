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
			await panel.locator("[data-crew-new-rule]").fill("Research");
			await panel.locator("[data-crew-new-rule]").press("Enter");
			await panel.locator("[data-crew-rule='Research']").waitFor(T);
			// Edit for the workspace opens the settings.
			await panel.locator("[data-crew-edit-workspace]").click();
			await alex.locator("[data-workspace-agents]").waitFor(T);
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

test("the crew journeys logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
