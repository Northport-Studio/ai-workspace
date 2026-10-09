import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey } from "./helpers.ts";

/**
 * The runner's load gate as people see it. The runner is told its machine is at 95% CPU: new turns then wait for
 * load. The chat says so, Start now warns before it starts one, and turns start by themselves once the load is down.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 30_000 };
const SIDEBAR = "[data-sidebar='right']";
const pages = () => [alex];

const machine = (cpuPercent: number) => e2e.stack.runner.forceLoad({ cpuPercent, memPercent: 40 });

async function send(text: string) {
	await alex.fill(`${SIDEBAR} textarea`, text);
	await alex.click(`${SIDEBAR} [aria-label='Message composer'] button:text-is('Send')`);
}
/** The last agent reply as read: without what its turn used, which shows only while the pointer rests on it. */
const lastAgent = () =>
	alex.evaluate(() => {
		const last = [...document.querySelectorAll("[data-chat-message='agent']")].pop()?.cloneNode(true) as HTMLElement | undefined;
		last?.querySelectorAll("[data-chat-turn-usage]").forEach((el) => el.remove());
		return last?.textContent?.trim() ?? "";
	});

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace");
	await alex.waitForSelector(`${SIDEBAR} textarea`, T);
}, 120_000);
afterAll(async () => {
	e2e?.stack.runner.forceLoad(null);
	await e2e?.stop();
});

describe("the runner's load gate", () => {
	test(
		"a turn waiting for load says so, Start now warns first, and turns start by themselves once load is back",
		journey("runner-load", pages, async () => {
			machine(95);

			await send("@@say started anyway");
			await alex.waitForSelector(`${SIDEBAR} [data-chat-waiting='load']`, T);
			await alex.waitForSelector(`${SIDEBAR} [data-composer-busy]`, T);
			await alex.waitForSelector(`${SIDEBAR} [data-chat-load='queued']`, T);
			expect(await alex.locator(`${SIDEBAR} [data-chat-load='queued']`).innerText()).toContain("The runner is under heavy load");

			// The first press only warns; the turn still waits.
			await alex.click(`${SIDEBAR} [data-chat-start-now]`);
			await alex.waitForSelector(`${SIDEBAR} [data-chat-start-warning]`, T);
			expect(await alex.locator(`${SIDEBAR} [data-chat-start-warning]`).innerText()).toContain("Starting now may slow down other workspaces");
			await alex.waitForTimeout(500);
			expect(await alex.locator(`${SIDEBAR} [data-chat-waiting='load']`).count()).toBe(1);
			await alex.click(`${SIDEBAR} [data-chat-start-confirm] button`);
			await until("the reply", lastAgent, (text) => text === "started anyway", 30_000);
			expect(await alex.locator(`${SIDEBAR} [data-chat-load='started']`).count()).toBe(1);

			// Waiting again; the load comes down and it starts without anyone pressing anything.
			await send("@@say started by itself");
			await alex.waitForSelector(`${SIDEBAR} [data-chat-waiting='load']`, T);
			machine(20);
			await until("the reply", lastAgent, (text) => text === "started by itself", 40_000);
			expect(await alex.locator(`${SIDEBAR} [data-chat-load='started']`).count()).toBe(2);
			expect(await alex.locator(`${SIDEBAR} [data-composer-busy]`).count()).toBe(0);
		}),
		180_000,
	);
});
