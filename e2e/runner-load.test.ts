import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey } from "./helpers.ts";

/**
 * The runner's load gate as people see it. The runner's thresholds are set so low that the machine the tests run on
 * is over them: new turns then wait for load. The chat says so, Start now warns before it starts one, and turns
 * start by themselves once the thresholds are back up.
 */
let e2e: E2E;
let alex: Page;
let runnerId: string;
let orgId: string;

const T = { timeout: 30_000 };
const SIDEBAR = "[data-sidebar='right']";
const pages = () => [alex];

const setLoad = (load: Record<string, number>) => e2e.api("alex", `/v1/orgs/${orgId}/runners/${runnerId}`, { method: "PATCH", json: { load } });
const runnerState = async () => (await e2e.api<{ host: { state: string } | null }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/runner-queue`)).host?.state ?? "unknown";

async function send(text: string) {
	await alex.fill(`${SIDEBAR} textarea`, text);
	await alex.click(`${SIDEBAR} button:text-is('Send')`);
}
const lastAgent = () => alex.evaluate(() => [...document.querySelectorAll("[data-chat-message='agent']")].pop()?.textContent?.trim() ?? "");

beforeAll(async () => {
	e2e = await startE2E();
	runnerId = e2e.seeded.runners.online.id;
	orgId = e2e.seeded.org.id;
	alex = await e2e.open("alex", "/:org/w/:workspace");
	await alex.waitForSelector(`${SIDEBAR} textarea`, T);
}, 120_000);
afterAll(async () => {
	await setLoad({ cpuThreshold: 90, memoryThreshold: 90, hysteresis: 10 }).catch(() => {});
	await e2e?.stop();
});

describe("the runner's load gate", () => {
	test(
		"a turn waiting for load says so, Start now warns first, and turns start by themselves once load is back",
		journey("runner-load", pages, async () => {
			// Any machine uses more than 10% of its memory: the runner counts as overloaded once the reading has held.
			await setLoad({ cpuThreshold: 10, memoryThreshold: 10, hysteresis: 0 });
			await until("the runner to hold turns", runnerState, (state) => state === "pressured" || state === "critical", 60_000);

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

			// Waiting again; the thresholds go back up and it starts without anyone pressing anything.
			await send("@@say started by itself");
			await alex.waitForSelector(`${SIDEBAR} [data-chat-waiting='load']`, T);
			await setLoad({ cpuThreshold: 90, memoryThreshold: 90, hysteresis: 10 });
			await until("the reply", lastAgent, (text) => text === "started by itself", 40_000);
			expect(await alex.locator(`${SIDEBAR} [data-chat-load='started']`).count()).toBe(2);
			expect(await alex.locator(`${SIDEBAR} [data-composer-busy]`).count()).toBe(0);
		}),
		180_000,
	);
});
