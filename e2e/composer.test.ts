import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoScope, journey, keepShot, makeItem, seededProject, toast } from "./helpers.ts";

/**
 * The one composer (`lib/composer/Composer.svelte`): a group named by its label, a text field and a send button. Enter
 * sends, Shift+Enter is a new line, and the field empties once it is sent. Driven here in a project channel
 * (`/<org>/chat/<id>`), in an item's conversation (to the team: Post) and as the items list's "Plan it", which makes an
 * item from the first line, gives it the rest as its brief and starts it with Plan first.
 */
let e2e: E2E;
let alex: Page;
let project: { id: string; key: string; name: string };
const T = { timeout: 20_000 };
const pages = () => [alex];

interface Messages {
	messages: { id: string; body: string }[];
}
interface Items {
	items: { id: string; key: string; title: string }[];
}

const composer = (page: Page, label: string) => page.getByRole("group", { name: label, exact: true }).and(page.locator("[data-composer]"));
const field = (c: Locator) => c.locator("[data-composer-field]");

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	const context = await e2e.context("alex", undefined, { docs: true });
	alex = await context.newPage();
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("the composer", () => {
	test(
		"in a channel: Enter sends, Shift+Enter is a new line, the button sends too",
		journey("composer-chat", pages, async () => {
			const name = "shelf-ops";
			const channel = await e2e.api<{ id: string; name: string }>("alex", `/v1/orgs/${e2e.seeded.org.id}/conversations`, { method: "POST", json: { kind: "channel", name, projectId: project.id } });
			await alex.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/chat/${channel.id}`, { waitUntil: "domcontentloaded" });
			const stream = alex.locator(`[data-chat-stream='${channel.id}']`);
			await stream.waitFor(T);
			const box = composer(alex, `Message #${name}`);
			await box.waitFor(T);
			const text = field(box);

			// Enter: sent, shown in the log, kept by the API, and the field is empty again.
			const first = "Labels for the new shelf are printed.";
			await text.click();
			await text.fill(first);
			await alex.keyboard.press("Enter");
			await stream.getByRole("log", { name: "Messages" }).locator("[data-message]", { hasText: first }).waitFor(T);
			await until("the field is empty", () => text.inputValue(), (v) => v === "");
			await until("the channel has it", () => e2e.api<Messages>("alex", `/v1/conversations/${channel.id}/messages`), (r) => r.messages.some((m) => m.body.includes(first)));

			// Shift+Enter: a new line, not a send; then the button sends both lines as one message.
			await text.fill("Two to check:");
			await alex.keyboard.press("Shift+Enter");
			await alex.keyboard.type("the A to F row");
			await expect(text.inputValue()).resolves.toBe("Two to check:\nthe A to F row");
			const before = (await e2e.api<Messages>("alex", `/v1/conversations/${channel.id}/messages`)).messages.length;
			await box.locator("[data-composer-send]").click();
			const sent = await until("the two lines are one message", () => e2e.api<Messages>("alex", `/v1/conversations/${channel.id}/messages`), (r) => r.messages.length === before + 1);
			expect(sent.messages.at(-1)!.body).toContain("Two to check:\nthe A to F row");
			await stream.locator("[data-message]", { hasText: "the A to F row" }).waitFor(T);
			await until("the field is empty", () => text.inputValue(), (v) => v === "");
			await keepShot(alex, "composer-chat");
		}),
		90_000,
	);

	test(
		"in an item's conversation: To the team posts a message, with no turn",
		journey("composer-item", pages, async () => {
			const item = await makeItem(e2e, project.id, "Composer: bulk move keeps the order");
			await gotoScope(e2e, alex, project.key, `/items/${item.key}`);
			await alex.locator(`[data-item-page='${item.key}']`).waitFor(T);
			const tabs = alex.locator("[data-item-tabs]");
			if (!(await alex.locator("[data-item-tab='conversation']").count())) await tabs.getByRole("tab", { name: /^Conversation/ }).click();
			const conv = alex.locator("[data-item-conversation]");
			await until("the conversation has loaded", () => conv.getAttribute("data-item-conversation"), (s) => s === "ready", 20_000);

			const audience = conv.locator("[data-conv-audience]");
			if ((await audience.getAttribute("data-conv-audience")) !== "team") await audience.getByRole("radio", { name: "To the team" }).click();
			await conv.locator("[data-conv-audience='team']").waitFor(T);
			const box = composer(alex, "Message to the team");
			await expect(box.locator("[data-composer-send]").innerText()).resolves.toBe("Post");

			const text = "Order matters for the print run: keep it as picked.";
			await field(box).fill(text);
			await box.locator("[data-composer-send]").click();
			await conv.locator("[data-conv-entry='message']", { hasText: text }).waitFor(T);
			await until("the field is empty", () => field(box).inputValue(), (v) => v === "");
			// To the team is people only: no agent turn is queued for it.
			await expect(conv.locator("[data-conv-entry='turn']", { hasText: text }).count()).resolves.toBe(0);
		}),
		90_000,
	);

	test(
		"Plan it: the first line is a new item, the rest its brief, and it starts with Plan first",
		journey("composer-plan-it", pages, async () => {
			await gotoScope(e2e, alex, project.key, "/items");
			const box = composer(alex, "Plan it");
			await box.waitFor(T);
			await expect(field(box).getAttribute("placeholder")).resolves.toBe("Describe the work, and an agent plans it for you to approve…");
			await expect(box.locator("[data-composer-send]").innerText()).resolves.toBe("Plan it");

			const title = "Archive assets nobody opened this year";
			const brief = "Move them to the cold shelf and keep a list of what moved.";
			await field(box).fill(`${title}\n${brief}`);
			await box.locator("[data-composer-send]").click();

			const made = await until("the item is made", () => e2e.api<Items>("alex", `/v1/projects/${project.id}/items`), (r) => r.items.some((i) => i.title === title), 20_000);
			const item = made.items.find((i) => i.title === title)!;
			await toast(alex, new RegExp(`^(${item.key} is queued to plan|The agent is planning ${item.key})`)).waitFor(T);
			await expect(alex.getByText("Could not plan it", { exact: false }).count()).resolves.toBe(0);
			await until("the field is empty", () => field(box).inputValue(), (v) => v === "");
			await alex.locator(`[data-items-list] [data-item-row='${item.key}']`).waitFor(T);
			await keepShot(alex, "composer-plan-it");

			// The brief is the first message of the item's conversation.
			await gotoScope(e2e, alex, project.key, `/items/${item.key}`);
			await alex.locator(`[data-item-page='${item.key}']`).waitFor(T);
			if (!(await alex.locator("[data-item-tab='conversation']").count())) await alex.locator("[data-item-tabs]").getByRole("tab", { name: /^Conversation/ }).click();
			await alex.locator("[data-item-conversation] [data-conv-entry='message']", { hasText: brief }).waitFor(T);
		}),
		90_000,
	);
});
