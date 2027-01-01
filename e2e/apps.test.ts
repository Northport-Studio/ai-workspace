import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, keepShot, WIDE } from "./helpers.ts";

/**
 * Apps (A71, A73): a hosted app made through the API shows on the Apps page; its name opens the app's own page,
 * whose tabs (Overview, Logs, Config, Ports, Data) are kept in `?tab=`. On a phone the list is one column, picking a
 * row opens its panel in a bottom sheet, and the sheet's "Open page" goes to the same page.
 */
let e2e: E2E;
let desk: Page | undefined;
let phone: Page | undefined;
let appId = "";

const T = { timeout: 20_000 };
const apps = () => e2e.path("/:org/all/apps");

beforeAll(async () => {
	e2e = await startE2E();
	const ws = e2e.seeded.workspace?.id;
	if (!ws) throw new Error("The seed made no workspace.");
	const made = await e2e.api<{ app: { id: string } }>("alex", `/v1/projects/${ws}/apps`, {
		method: "POST",
		json: { runsOn: e2e.seeded.runners.online.id, subdomain: "tide-e2e", title: "Tide", access: "link", persistence: "keep" },
	});
	appId = made.app.id;
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("apps", () => {
	test(
		"a row opens the app's page and its tabs follow ?tab=",
		journey("apps-desk", () => [desk], async () => {
			desk = await e2e.open("alex", apps(), WIDE);
			const open = desk.locator(`[data-app-open][href$="/apps/${appId}"]`).first();
			await open.waitFor(T);
			await open.click();
			await desk.waitForURL(new RegExp(`/apps/${appId}$`), T);
			await desk.locator("[data-app-page][data-app-tab='overview']").waitFor(T);
			await keepShot(desk, "apps-page-overview");

			await desk.locator("[data-app-tabs] [role='tab']", { hasText: "Ports" }).click();
			await desk.waitForURL(/[?&]tab=ports/, T);
			await desk.locator("[data-app-page][data-app-tab='ports']").waitFor(T);

			for (const tab of ["logs", "config", "data"] as const) {
				await desk.goto(`${e2e.baseUrl}${apps()}/${appId}?tab=${tab}`);
				await desk.locator(`[data-app-page][data-app-tab='${tab}']`).waitFor(T);
			}
			await keepShot(desk, "apps-page-data");

			// The way back opens the list with this app picked.
			await desk.locator("[data-app-back]").click();
			await desk.waitForURL(/\/apps(\?|$)/, T);
			await desk.locator("[data-app-open]").first().waitFor(T);
		}),
		90_000,
	);

	test(
		"on a phone a row opens a bottom sheet with the way to the page",
		journey("apps-phone", () => [phone], async () => {
			phone = await e2e.open("alex", apps(), { width: 390, height: 844 }, { touch: true });
			const row = phone.locator("[data-app-row]").first();
			await row.waitFor(T);
			await row.locator("button").first().click();
			const sheet = phone.locator("[role='dialog']").filter({ has: phone.locator("[data-app-open-page]") }).first();
			await sheet.waitFor(T);
			await keepShot(phone, "apps-phone-sheet");
			await sheet.locator("[data-app-open-page]").click();
			await phone.waitForURL(new RegExp(`/apps/${appId}`), T);
			await phone.locator("[data-app-page]").waitFor(T);
			// The page fits the phone: nothing runs off to the side.
			const wide = await phone.evaluate(() => document.documentElement.scrollWidth);
			expect(wide).toBeLessThanOrEqual(390);
		}),
		90_000,
	);
});
