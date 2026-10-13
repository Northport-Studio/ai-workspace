import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey } from "./helpers.ts";

/**
 * The chat column beside the page: the list button shows every chat as a list with what its agent is doing, and the
 * collapse button folds the column to a rail of its chats, as the left sidebar folds; the choice is kept.
 */
let e2e: E2E;
let page: Page | undefined;

const T = { timeout: 20_000 };
const SIDEBAR = "[data-sidebar='right']";
/** Where screenshots go when asked for (`CHAT_SHOTS=<dir>`), for review; the test does not need them. */
const SHOTS = process.env.CHAT_SHOTS;
const shot = async (name: string) => void (SHOTS && (await page!.screenshot({ path: `${SHOTS}/${name}.png` })));

beforeAll(async () => {
	e2e = await startE2E();
}, 180_000);
afterAll(() => e2e?.stop());

describe("the chat column", () => {
	test(
		"the list button lists every chat with a status while its agent works; collapse folds the column to a rail and stays so",
		journey("chat-list", () => [page], async () => {
			page = await e2e.open("alex", "/:org/w/:workspace");
			await page.waitForSelector(`${SIDEBAR} textarea`, T);
			const shown = () => page!.getAttribute(`${SIDEBAR}[data-chat-id]`, "data-chat-id");
			const first = await until("the first chat", shown, (id) => !!id, 20_000);
			await page.fill(`${SIDEBAR} textarea`, "@@say Summarise the board.");
			await page.click(`${SIDEBAR} [aria-label='Message composer'] button:text-is('Send')`);
			await page.waitForSelector(`${SIDEBAR}[data-chat-status='idle'] [data-chat-message='agent']`, T);

			// A second chat whose agent is still at work.
			await page.click(`${SIDEBAR} [data-chat-new-tab]`);
			const second = await until("the new chat", shown, (id) => !!id && id !== first, 20_000);
			await page.fill(`${SIDEBAR} textarea`, "@@say Looking into it.\n@@sleep 15000\n@@say Done.");
			await page.click(`${SIDEBAR} [aria-label='Message composer'] button:text-is('Send')`);
			await page.waitForSelector(`${SIDEBAR}[data-chat-status='running']`, T);

			// The list: one row per chat, the working one says so, and a row opens its chat.
			await page.click(`${SIDEBAR} [data-chat-list-toggle] button`);
			await page.waitForSelector(`${SIDEBAR} [data-chat-list]`, T);
			expect(await page.locator(`${SIDEBAR} [data-chat-list-row]`).count()).toBe(2);
			await page.waitForSelector(`${SIDEBAR} [data-chat-list-row='${second}'][data-chat-list-state='info']`, T);
			expect(await page.locator(`${SIDEBAR} [data-chat-list-row='${first}']`).getAttribute("data-chat-list-state")).toBeNull();
			expect(await page.locator(`${SIDEBAR} textarea`).count()).toBe(0);
			await shot("chat-list");
			await page.click(`${SIDEBAR} [data-chat-list-row='${first}']`);
			await until("the first chat again", shown, (id) => id === first, 20_000);
			expect(await page.locator(`${SIDEBAR} [data-chat-list]`).count()).toBe(0);
			await shot("chat-tabs");

			// Collapsed: a rail with a dot on the working chat. It is kept over a reload; a chat on it opens the column on that chat.
			await page.click(`${SIDEBAR} [data-chat-collapse] button`);
			await page.waitForSelector(`[data-chat-window='collapsed'] [data-chat-rail]`, T);
			await page.waitForSelector(`[data-chat-rail-tab='${second}'][data-chat-rail-state='info']`, T);
			await shot("chat-rail");
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForSelector(`[data-chat-window='collapsed'] [data-chat-rail]`, T);
			await page.click(`[data-chat-rail-tab='${second}']`);
			await page.waitForSelector(`[data-chat-window='open'] ${SIDEBAR} textarea`, T);
			await until("the second chat", shown, (id) => id === second, 20_000);
		}),
		120_000,
	);
});
