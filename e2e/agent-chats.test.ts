import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoScope, journey, keepShot, makeItem, seededProject } from "./helpers.ts";

/**
 * Agent runs are chats: an automation asked for on its page is on the list at once with its agent's chat beside it; a
 * chat can be made a task and shows as that task's chat; Runs › Chats lists them all; an item has its Details, and a
 * message to the team names people with @.
 */
let e2e: E2E;
let alex: Page;
let project: { id: string; key: string; name: string };
const T = { timeout: 20_000 };
const pages = () => [alex];

interface Chats {
	chats: { id: string; title: string; working: boolean; attached: { kind: string; key: string | null; title: string }[] }[];
}
const chatsOf = (query: string) => e2e.api<Chats>("alex", `/v1/orgs/${e2e.seeded.org.id}/agent-chats?${query}`);

/** At both sizes a page is looked at; `wide` for what a change of size closes (a menu, the panel). */
async function shots(name: string, wide = false): Promise<void> {
	await keepShot(alex, name);
	if (wide) return;
	if (!process.env.YARD_E2E_SHOTS) return;
	await alex.setViewportSize({ width: 390, height: 844 });
	await keepShot(alex, `${name}-phone`);
	await alex.setViewportSize({ width: 1440, height: 900 });
}

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	const context = await e2e.context("alex");
	alex = await context.newPage();
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("agent chats", () => {
	test(
		"an automation asked for is a draft at once, with its agent's chat beside it",
		journey("agent-chats-automation", pages, async () => {
			await gotoScope(e2e, alex, project.key, "/automations");
			const box = alex.locator("[data-automation-draft]");
			await box.waitFor(T);
			await box.locator("[data-composer-field]").fill("Every evening post tomorrow's weather to the team");
			await box.locator("[data-composer-send]").click();
			const inspector = alex.locator("[data-automation-inspector]");
			await inspector.locator("[data-automation-chat] [data-agent-dm]").waitFor(T);
			await inspector.getByText("Every evening post tomorrow's weather to the team").first().waitFor(T);
			await shots("agent-chats-automation", true);

			await inspector.getByRole("tab", { name: "Overview" }).click();
			await inspector.locator("[data-automation-turn-on]").waitFor(T);
			await expect(inspector.locator("[data-automation-turn-on]").isDisabled()).resolves.toBe(true);
			await shots("agent-chats-automation-overview");
		}),
		90_000,
	);

	test(
		"a chat made a task is that task's chat, and is listed in Runs",
		journey("agent-chats-task", pages, async () => {
			const made = await e2e.api<{ id: string }>("alex", `/v1/projects/${project.id}/chats`, { method: "POST", json: { title: "Shelf labels" } });
			await alex.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/chat/agent/${made.id}`, { waitUntil: "domcontentloaded" });
			const dm = alex.locator("[data-agent-dm]");
			await dm.waitFor(T);
			await dm.locator("[data-composer-field]").fill("Which labels does the new shelf need?");
			await dm.locator("[data-composer-send]").click();
			await until("the agent answered", () => e2e.api<{ messages: { role: string }[] }>("alex", `/v1/chats/${made.id}`), (c) => c.messages.some((m) => m.role === "agent"), 40_000);

			await dm.getByRole("button", { name: /^More/ }).first().click();
			await alex.getByRole("menuitem", { name: "Make a task from this chat" }).click();
			await dm.locator("[data-chat-attached]").waitFor(T);
			await dm.locator("[data-attached-card='item']").waitFor(T);
			await shots("agent-chats-dm");
			const { chats } = await chatsOf(`project=${project.id}`);
			const key = chats.find((c) => c.id === made.id)!.attached[0]!.key!;

			await gotoScope(e2e, alex, project.key, `/items/${key}`);
			await alex.locator("[data-item-conversation]").getByText("Which labels does the new shelf need?").first().waitFor(T);
			await shots("agent-chats-item");
			await gotoScope(e2e, alex, project.key, `/items/${key}?tab=details`);
			await alex.locator(`[data-item-chat='${made.id}']`).waitFor(T);
			await shots("agent-chats-details");

			await gotoScope(e2e, alex, project.key, "/runs/chats");
			await alex.locator(`[data-agent-chat='${made.id}']`).getByText(key).waitFor(T);
			await shots("agent-chats-runs");
			await alex.locator(`[data-agent-chat='${made.id}']`).getByRole("link", { name: "Shelf labels" }).click();
			await alex.waitForURL((url) => url.pathname.endsWith(`/chat/agent/${made.id}`), T);
		}),
		120_000,
	);

	test(
		"a message to the team in an item names a person with @",
		journey("agent-chats-mention", pages, async () => {
			const item = await makeItem(e2e, project.id, "Mention: who counts the boxes");
			await gotoScope(e2e, alex, project.key, `/items/${item.key}`);
			const conv = alex.locator("[data-item-conversation='ready']");
			await conv.waitFor(T);
			const team = conv.locator("[data-conv-audience]");
			if ((await team.getAttribute("data-conv-audience")) !== "team") await team.getByRole("radio", { name: "To the team" }).click();
			await conv.locator("[data-composer-field]").click();
			await alex.keyboard.type("Ask @Han");
			await alex.getByRole("option", { name: /Hannah/ }).waitFor(T);
			await shots("agent-chats-mention", true);
			await alex.keyboard.press("Enter");
			await until("the name is in the text", () => conv.locator("[data-composer-field]").inputValue(), (v) => /@Hannah\w* /.test(v));
			await gotoScope(e2e, alex, project.key, `/items/${item.key}?tab=plan`);
			await alex.locator("[data-item-plan]").waitFor(T);
			await shots("agent-chats-plan");
		}),
		90_000,
	);
});
