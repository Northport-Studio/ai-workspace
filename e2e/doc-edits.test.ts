import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, openDoc, sidebarView } from "./helpers.ts";

/**
 * A doc in a tab: Share and Invite in its header, and a chat beside it. Asked in the doc's own chat, an agent's edit is
 * in the doc at once, with Undo, its card under the reply that made it and one line long. With "ask me first" on the
 * doc, the edit is a proposal: nothing changes until Accept, Add to context keeps it for later. Several edits of one
 * request share a card with Accept all, and land in the order they were made. Other cards of a reply (feedback) show
 * in a doc's chat too, and "Changes by agents" lists what agents changed.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const BODY = "[data-doc-page] [data-doc-body] .paper-doc";
const CHATS = "[data-doc-chats]";

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
}, 240_000);
afterAll(() => e2e?.stop());

async function send(text: string): Promise<void> {
	const composer = alex.locator(`${CHATS} [data-composer-text]`).first();
	await composer.waitFor(T);
	await composer.fill(text);
	await alex.locator(`${CHATS} [data-composer-send]`).first().click();
}

/** The doc's ⋯ menu, and one of its entries. */
async function docMenu(entry: string): Promise<void> {
	await alex.locator("[data-doc-page]").getByRole("button", { name: "More" }).first().click();
	await alex.getByRole("menuitemradio", { name: entry }).or(alex.getByRole("menuitem", { name: entry })).first().click();
}

describe("a doc", () => {
	test(
		"asked in its chat, an agent's edit is in the doc at once with Undo; asking first, it waits for Accept",
		journey("doc-edits", () => [alex], async () => {
			await sidebarView(alex, "projects");
			await openDoc(alex, "Main");
			await alex.locator(BODY).waitFor(T);
			await alex.locator("[data-doc-share] button").waitFor(T);

			// Invite (in the doc's More menu) is the workspace's share dialog.
			await alex.locator("[data-doc-page] [aria-label='More doc actions']").click();
			await alex.locator("[role='menuitem']:has([data-doc-invite])").click();
			await alex.getByRole("dialog").first().waitFor(T);
			await alex.keyboard.press("Escape");

			// Direct: in the doc at once; the card is one line under the reply, with Undo.
			await send("@@run printf 'A line the agent wrote.' > after.md\n@@yard doc edit Main --after after.md\n@@say Done.");
			const applied = alex.locator(`${CHATS} [data-edit-proposal='applied']`).first();
			await applied.waitFor({ timeout: 60_000 });
			await until("it is in the doc", () => alex.locator(BODY).innerText(), (text) => text.includes("A line the agent wrote."), 30_000);
			expect((await applied.locator("[data-edit-title]").innerText()).trim()).toBe("Edited this doc");
			expect(await applied.locator("[data-edit-diff]").count()).toBe(0);
			const firstBatch = await alex.locator(`${CHATS} [data-doc-edit-batch]`).first().getAttribute("data-doc-edit-batch");
			await keepShot(alex, "doc-edit-applied");
			await applied.locator("[data-edit-undo] button").click();
			await until("it is out again", () => alex.locator(BODY).innerText(), (text) => !text.includes("A line the agent wrote."), 30_000);
			await until("the card says so", () => applied.getAttribute("data-edit-proposal").catch(() => "undone"), (state) => state === "undone");

			// Ask me first: a proposal; nothing changes until Accept.
			await docMenu("Agent edits: ask me first");
			await send("@@run printf 'A line the agent proposes.' > after.md\n@@yard doc edit Main --after after.md");
			const card = alex.locator(`${CHATS} [data-edit-proposal='proposed']`).first();
			await card.waitFor({ timeout: 60_000 });
			expect(await alex.locator(BODY).innerText()).not.toContain("A line the agent proposes.");

			// Add to context puts it in the context box and keeps the chat beside the doc.
			const context = alex.locator("[data-sidebar='left'] [data-context-box]");
			expect((await card.locator("[data-edit-draft]").innerText()).trim()).toBe("Add to context");
			await card.locator("[data-edit-draft] button").click();
			await context.locator("[data-context-chip]").first().waitFor(T);
			await alex.locator(CHATS).waitFor(T);
			await keepShot(alex, "draft-bar-edit");

			// Accept writes it and the card folds to a line; Undo takes it back.
			const batch = card.locator("xpath=..");
			const batchId = await batch.getAttribute("data-doc-edit-batch");
			await card.locator("[data-edit-accept] button").click();
			await until("it is in the doc", () => alex.locator(BODY).innerText(), (text) => text.includes("A line the agent proposes."), 30_000);
			const decided = alex.locator(`[data-doc-edit-batch='${batchId}'] [data-edit-proposal]`);
			await until("it says so", () => decided.getAttribute("data-edit-proposal"), (state) => state === "accepted");
			await decided.locator("[data-edit-undo] button").click();
			await until("it is out again", () => alex.locator(BODY).innerText(), (text) => !text.includes("A line the agent proposes."), 30_000);
			await context.locator("[data-context-head]").click();
			await alex.locator("[data-context-action='clear']").click();
			await context.waitFor({ state: "detached", ...T });

			// Three sections of one request: one card, Accept all, in the order they were made.
			await send(["@@run printf '## Research' > a.md", "@@run printf '## Repo audit' > b.md", "@@run printf '## Concepts and sources' > c.md", "@@yard doc edit Main --after a.md", "@@yard doc edit Main --after b.md", "@@yard doc edit Main --after c.md", "@@say Three sections."].join("\n"));
			const three = alex.locator(`${CHATS} [data-edit-proposal='proposed'][data-edit-count='3']`).first();
			await three.waitFor({ timeout: 60_000 });
			await three.locator("[data-edit-accept-all] button").click();
			await until("all three, in order", () => alex.locator(BODY).innerText(), (text) => text.includes("Research") && text.indexOf("Research") < text.indexOf("Repo audit") && text.indexOf("Repo audit") < text.indexOf("Concepts and sources"), 30_000);
			// The first card stayed under its own reply: the newest reply is below it, not covered by it.
			const later = alex.locator(`${CHATS} [data-chat-message='agent']`).filter({ hasText: "Three sections." }).last();
			await later.waitFor(T);
			expect(await alex.locator(`[data-doc-edit-batch='${firstBatch}']`).evaluate((card, reply) => !!(card.compareDocumentPosition(reply as Node) & Node.DOCUMENT_POSITION_FOLLOWING), await later.elementHandle())).toBe(true);
			await docMenu("Agent edits: as the workspace");

			// Changes by agents lists them, with the chat they came from.
			await docMenu("Changes by agents…");
			const changes = alex.locator("[data-dialog='doc-agent-changes']");
			await changes.waitFor(T);
			await until("they are listed", () => changes.locator("[data-agent-change]").count(), (n) => n >= 5, 20_000);
			await keepShot(alex, "doc-agent-changes");
			await alex.keyboard.press("Escape");

			// A feedback card in a reply shows in the doc's chat.
			const fence = JSON.stringify([{ kind: "feedback", title: "Doc history", summary: "A full history of a doc." }]);
			await send(["@@say Yard cannot do that yet.", "@@say ```json chat-actions", `@@say ${fence}`, "@@say ```"].join("\n"));
			await alex.locator(`${CHATS} [data-chat-action-kind='feedback']`).last().waitFor({ timeout: 60_000 });
		}),
	);
});
