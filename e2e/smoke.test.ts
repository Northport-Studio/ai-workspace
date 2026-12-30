import { afterAll, beforeAll, expect, test } from "bun:test";
import { type E2E, startE2E } from "./harness.ts";
import { openCanvas } from "./helpers.ts";

let e2e: E2E;
beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(() => e2e?.stop());

test("the stack boots: the seeded workspace opens for a signed-in person and the home page for a visitor", async () => {
	const home = await e2e.open(null, "/");
	await home.waitForSelector("[data-bid='scene-container']");
	expect(await home.title()).toContain("Yard");

	// The old canvas address redirects to the project's Canvas app (A77), which draws the seeded blocks.
	const page = await openCanvas(e2e, "alex");
	expect(await page.locator("[data-bid]").count()).toBeGreaterThan(3);

	// Someone signed out is sent to sign in, not shown an empty shell.
	const anon = await e2e.open(null, "/:org/all");
	await anon.waitForURL(/\/signin/);
	// The signed-out org page asks for the org and the session before it sends the visitor on: those answers are 401/404.
	expect(e2e.errors.filter((e) => !e.includes("401") && !/Failed to load resource/.test(e))).toEqual([]);
}, 120_000);
