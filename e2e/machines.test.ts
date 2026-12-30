import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, WIDE } from "./helpers.ts";

/**
 * The org's machines (Settings → Machines, O-plan): the seeded runners, the one online and the one that never
 * connected, a machine's detail by its address, and the old Runners address landing there.
 */
let e2e: E2E;
let alex: Page | undefined;

const T = { timeout: 20_000 };

beforeAll(async () => {
	e2e = await startE2E();
}, 180_000);
afterAll(() => e2e?.stop());

const machines = (page: Page) => page.locator("[data-page='settings'] [data-org-section='machines']");

describe("machines", () => {
	test(
		"the runners are listed, online and off; a machine opens its detail; /runners lands here",
		journey("machines", () => [alex], async () => {
			alex = await e2e.open("alex", "/:org/settings/machines", WIDE);
			const table = machines(alex).locator("[data-machines-table]");
			await table.locator("[data-machine='northport-gpu-01']").waitFor(T);
			await table.locator("[data-machine='yard-server-01']").waitFor(T);
			expect(await table.locator("[data-machine='yard-server-01'].is-off").count()).toBe(1);
			expect(await table.locator("[data-machine='northport-gpu-01'].is-off").count()).toBe(0);

			await table.locator("[data-machine='northport-gpu-01'] a").first().click();
			await alex.locator("[data-machine-detail='northport-gpu-01']").waitFor(T);
			expect(new URL(alex.url()).searchParams.get("machine")).toBe(e2e.seeded.runners.online.id);

			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/runners")}`, { waitUntil: "domcontentloaded" });
			await alex.waitForURL((url) => url.pathname.endsWith("/settings/machines"), T);
			await machines(alex).locator("[data-machines-table]").waitFor(T);
		}),
		90_000,
	);

	test("Machines logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
