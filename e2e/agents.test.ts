import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, WIDE } from "./helpers.ts";

/**
 * The org's Agents page (O14): the default agent, which an owner may change and a member may only read, and the
 * roster of everyone's agent accounts (the seeded Alex is signed in to the scripted agent).
 */
let e2e: E2E;
let alex: Page | undefined;
let hannah: Page | undefined;

const T = { timeout: 20_000 };

beforeAll(async () => {
	e2e = await startE2E();
}, 180_000);
afterAll(() => e2e?.stop());

const agents = (page: Page) => page.locator("[data-page='agents'] [data-org-section='agents']");

describe("agents", () => {
	test(
		"the default agent and the roster; only an owner may change the default",
		journey("agents", () => [alex, hannah], async () => {
			alex = await e2e.open("alex", "/:org/agents", WIDE);
			const mine = agents(alex);
			await mine.locator("[data-default-agent]").waitFor(T);
			await mine.locator("[data-agent-roster]").waitFor(T);
			expect(await mine.locator("[data-default-agent]").innerText()).toContain("What new chats and runs start with");
			expect(await mine.locator("[data-default-agent].is-disabled").count()).toBe(0);

			hannah = await e2e.open("hannah", "/:org/agents", WIDE);
			const hers = agents(hannah);
			await hers.locator("[data-default-agent]").waitFor(T);
			expect(await hers.locator("[data-default-agent]").innerText()).toContain("Only admins change the default");
			expect(await hers.locator("[data-default-agent].is-disabled").count()).toBe(1);
		}),
		90_000,
	);

	test("Agents logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
