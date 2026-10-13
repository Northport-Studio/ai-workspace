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
		"a turn that filed things shows the board's rules it followed, and Link it in <doc> places the write-up in the doc, marked New",
		journey("doc-chats-filed", () => [alex], async () => {
			await alex.locator("[data-sidebar='left'] [data-board-doc] button").nth(1).click();
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
			await ask(
				[
					"@@write research/editors-compared/editors-compared.md",
					"# Editors compared",
					"@@end",
					"@@write .yard/run/canvas/filed-e2e.json",
					'{"op":"file","target":"research/editors-compared/editors-compared.md","folder":"Research/editors-compared"}',
					"@@end",
					"@@run until [ -f .yard/run/canvas/filed-e2e.result.json ]; do sleep 0.2; done",
					"@@say Everything is in one new folder, Research › editors-compared.",
				].join("\n"),
			);
			const card = alex.locator("[data-doc-chats] [data-filed-card]");
			await card.waitFor({ timeout: 60_000 });
			expect(await card.innerText()).toContain("Filed by this board's rules");
			expect(await card.innerText()).toContain("Research: one folder per topic");
			await card.locator("[data-filed-link]").click();
			const embed = alex.locator(`${DOC_READY} [data-doc-embed]`, { hasText: "editors-compared" }).first();
			await embed.waitFor(T);
			expect(await embed.innerText()).toContain("New");
			// Filed under Research in the side nav, as a folder of its own.
			await alex.locator("[data-file-group='research'] [data-file-group-count]:not(:text-is('0'))").waitFor(T);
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

	test(
		"a chat tab closed with × stays closed after a reload and a trip to another doc, and opens again from All chats by doc",
		journey("doc-chats-closed", () => [alex], async () => {
			const main = alex.locator("[data-sidebar='left'] [data-board-doc] button").nth(1);
			const other = alex.locator("[data-sidebar='left'] [data-board-doc] button").nth(0);
			await alex.locator("[aria-label='New chat on this doc']").click();
			await ask("@@say Put this one away.");
			const chat = await until("the chat", () => chats().then((list) => list.find((c) => !!c.title?.includes("Put this one away"))), (c) => !!c, 30_000);
			const tab = alex.locator(`[data-side-tab='chat:${chat!.id}']`);
			await tab.waitFor(T);
			await tab.hover();
			await tab.locator("button[aria-label^='Close tab']").click();
			await tab.waitFor({ state: "detached", ...T });

			await alex.reload();
			await alex.waitForSelector(DOC_READY, T);
			await alex.waitForTimeout(500);
			expect(await tab.count()).toBe(0);
			await other.click();
			await alex.waitForTimeout(300);
			await main.click();
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
			await alex.waitForTimeout(500);
			expect(await tab.count()).toBe(0);

			// Still in the history, and it opens from there.
			await alex.locator("[aria-label='All chats by doc']").click();
			await alex.locator(`[data-chat-history] [data-history-chat='${chat!.id}']`).click();
			await tab.waitFor(T);
		}),
	);
});
