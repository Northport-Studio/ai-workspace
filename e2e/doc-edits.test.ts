import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, openDoc, sidebarView } from "./helpers.ts";

/**
 * A doc in a tab: Share and Invite in its header, a chat beside it while the context holds something, and an edit an
 * agent proposes arriving as a card: nothing changes until Accept, Undo takes it back, Add to context keeps it for later.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const BODY = "[data-doc-page] [data-doc-body] .paper-doc";

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
}, 240_000);
afterAll(() => e2e?.stop());

describe("a doc", () => {
	test(
		"Share and Invite are in its header; an edit arrives with Accept, Undo and Add to context, and the chat stays beside it with the context filled",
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

			// The agent proposes; the doc does not change.
			const composer = alex.locator("[data-doc-chats] [data-composer-text]").first();
			await composer.waitFor(T);
			await composer.fill("@@run printf 'A line the agent proposes.' > after.md\n@@yard doc edit Main --after after.md");
			await alex.locator("[data-doc-chats] [data-composer-send]").first().click();
			const card = alex.locator("[data-doc-chats] [data-edit-proposal]").first();
			await card.waitFor({ timeout: 60_000 });
			expect(await card.getAttribute("data-edit-proposal")).toBe("proposed");
			expect(await alex.locator(BODY).innerText()).not.toContain("A line the agent proposes.");

			// Add to context puts it in the context box and keeps the chat beside the doc.
			const context = alex.locator("[data-sidebar='left'] [data-context-box]");
			expect((await card.locator("[data-edit-draft]").innerText()).trim()).toBe("Add to context");
			await card.locator("[data-edit-draft] button").click();
			await context.locator("[data-context-chip]").first().waitFor(T);
			await alex.locator("[data-doc-chats]").waitFor(T);
			await keepShot(alex, "draft-bar-edit");

			// Accept writes it, Undo takes it back.
			await card.locator("[data-edit-accept] button").click();
			await until("it is in the doc", () => alex.locator(BODY).innerText(), (text) => text.includes("A line the agent proposes."), 30_000);
			await until("it says so", () => card.getAttribute("data-edit-proposal"), (state) => state === "accepted");
			await card.locator("[data-edit-undo] button").click();
			await until("it is out again", () => alex.locator(BODY).innerText(), (text) => !text.includes("A line the agent proposes."), 30_000);
			await context.locator("[data-context-head]").click();
			await alex.locator("[data-context-action='clear']").click();
			await context.waitFor({ state: "detached", ...T });
		}),
	);
});
