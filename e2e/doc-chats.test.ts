import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey } from "./helpers.ts";

/**
 * Chats belong to the doc they were started on: a question from a doc's composer makes a chat stored with that doc,
 * listed under it in "All chats by doc" and under the doc's row in the side nav. Its tab says which doc when another
 * doc is open, with a banner that leads to the open doc's chats. A turn that fails offers Retry; one that is stopped
 * says what it did and offers Continue.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
type Chat = { id: string; docId: string | null; messages: number; blockId: string | null; title: string | null };
const chats = () => e2e.api<{ chats: Chat[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/chats`).then((r) => r.chats.filter((c) => !c.blockId && c.messages > 0));

async function ask(text: string): Promise<void> {
	await alex.locator("[data-composer-text]").click();
	await alex.locator("[data-composer-text]").fill(text);
	await alex.locator("[data-composer-send]").click();
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	await alex.waitForSelector(DOC_READY, T);
}, 180_000);
afterAll(() => e2e?.stop());

describe("chats per doc", () => {
	test(
		"a chat started from a doc's composer is stored with the doc and listed under it, in the history and in the side nav",
		journey("doc-chats-stored", () => [alex], async () => {
			await ask("@@say Hello from Main.");
			await until("a chat on the doc", chats, (list) => list.some((c) => !!c.docId), 30_000);
			const [chat] = await chats();
			const docId = await alex.locator("[data-doc-page]").getAttribute("data-doc-page");
			expect(chat!.docId).toBe(docId);
			// Listed by doc in the history.
			await alex.locator("[aria-label='All chats by doc']").click();
			await alex.locator(`[data-chat-history] [data-history-doc='${docId}']`).waitFor(T);
			expect(await alex.locator(`[data-chat-history] [data-history-chat='${chat!.id}']`).count()).toBe(1);
			expect(await alex.locator("[data-chat-history]").innerText()).toContain("A chat belongs to the doc it was started on, and opens with it.");
			await alex.keyboard.press("Escape");
			await alex.locator("[aria-label='All chats by doc']").click();
			// Under the doc's row in the side nav.
			await alex.locator(`[data-board-doc='${docId}'] [data-doc-chats]`).click();
			await alex.locator(`[data-doc-chat-list='${docId}'] [data-doc-chat='${chat!.id}']`).waitFor(T);
		}),
	);

	test(
		"on another doc, the tab of the first doc's chat says which doc, and its banner leads to the open doc's chats",
		journey("doc-chats-elsewhere", () => [alex], async () => {
			await alex.locator("[aria-label='New doc']").click();
			await until("the new doc is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Untitled");
			// The new doc has no chats: a new one is offered.
			await alex.locator("[data-chat-empty]").waitFor(T);
			const [chat] = await chats();
			await alex.locator(`[data-side-tab='chat:${chat!.id}'] button[role='tab']`).click();
			expect(await alex.locator(`[data-side-tab='chat:${chat!.id}'] [data-tab-doc-badge]`).innerText()).toBe("Main");
			expect(await alex.locator("[data-chat-elsewhere]").innerText()).toContain("This chat is on Main. You have Untitled open.");
			await alex.locator("[data-open-doc-chats]").click();
			await alex.locator("[data-chat-empty]").waitFor(T);
		}),
	);

	test(
		"a failed turn says it could not finish and offers Retry; a stopped one says what it did and offers Continue",
		journey("doc-chats-states", () => [alex], async () => {
			await ask("@@fail");
			await alex.locator("[data-doc-chats] [data-chat-error]").waitFor({ timeout: 30_000 });
			expect(await alex.locator("[data-doc-chats] [data-chat-error]").innerText()).toContain("Couldn't finish");
			expect(await alex.locator("[data-doc-chats] [data-chat-retry]").count()).toBe(1);
			await ask("@@sleep 20000");
			await alex.locator("[data-composer-stop]").click();
			await alex.locator("[data-doc-chats] [data-chat-stopped='board']").waitFor({ timeout: 30_000 });
			expect(await alex.locator("[data-doc-chats] [data-chat-stopped='board']").innerText()).toMatch(/You stopped it after \d+ steps?\. Nothing was changed\./);
			expect(await alex.locator("[data-doc-chats] [data-chat-stopped='board'] button:has-text('Continue')").count()).toBe(1);
		}),
	);
});
