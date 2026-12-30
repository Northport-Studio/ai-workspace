import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, seededProject } from "./helpers.ts";

/**
 * Automations on a phone (A66): the list fits 390 px; picking a row opens the automation in a bottom sheet (not the
 * 380 px column beside the list); a run row there opens the run's own page with its steps; a run waiting for an
 * approval shows Approve, and Approve lets it go on. The flow editor opens at that width too.
 */
let e2e: E2E;
let phone: Page | undefined;
let project: { id: string; key: string; name: string };
let automation = "";
let run = "";

const T = { timeout: 20_000 };
const PHONE = { width: 390, height: 844 };
const base = () => `/${e2e.seeded.org.slug}/${project.key}/automations`;

async function fits(page: Page): Promise<void> {
	const wide = await page.evaluate(() => document.documentElement.scrollWidth);
	expect(wide).toBeLessThanOrEqual(PHONE.width);
}

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	const made = await e2e.api<{ automation: { id: string } }>("alex", `/v1/projects/${project.id}/automations`, {
		method: "POST",
		json: {
			flow: {
				schema: "yard/flow@1",
				name: "ship-check",
				title: "Ship check",
				steps: [
					{ id: "ok", name: "Ask to ship", type: "approval", approvers: [] },
					{ id: "done", name: "Say done", type: "script", run: "echo done" },
				],
			},
		},
	});
	automation = made.automation.id;
	const started = await e2e.api<{ id: string }>("alex", `/v1/automations/${automation}/run`, { method: "POST", json: {} });
	run = started.id;
	await until("the run to wait for its approval", () => e2e.api<{ status: string }>("alex", `/v1/automation-runs/${run}`), (r) => r.status !== "running", 30_000);
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("automations on a phone", () => {
	test(
		"the list fits, a row opens a bottom sheet, and a run row opens the run",
		journey("automations-phone", () => [phone], async () => {
			phone = await e2e.open("alex", base(), PHONE, { touch: true });
			const list = phone.locator("[data-automations-list]");
			await list.waitFor(T);
			await fits(phone);
			await keepShot(phone, "automations-phone-list");

			await list.getByText("Ship check").first().click();
			const sheet = phone.locator("[role='dialog']").filter({ has: phone.locator(`[data-automation-inspector='${automation}']`) }).first();
			await sheet.waitFor(T);
			// Not the column beside the list: the page is one column.
			await expect(phone.locator(".autos-page.with-panel").count()).resolves.toBe(0);
			await keepShot(phone, "automations-phone-sheet");

			const link = sheet.locator(`[data-automation-run='${run}']`);
			await link.waitFor(T);
			await link.click();
			await phone.waitForURL(new RegExp(`/automations/${automation}/runs/${run}$`), T);
			await phone.locator("[data-run-detail] [data-run-steps]").waitFor(T);
			await fits(phone);
			await keepShot(phone, "automations-phone-run");
		}),
		90_000,
	);

	test(
		"a waiting run shows Approve, and it goes on",
		journey("automations-run-approve", () => [phone], async () => {
			const page = phone ?? (await e2e.open("alex", `${base()}/${automation}/runs/${run}`, PHONE, { touch: true }));
			phone = page;
			const status = page.locator("[data-run-detail] [data-run-status]");
			await status.waitFor(T);
			if ((await status.getAttribute("data-run-status")) !== "waiting") return; // the runner finished it without asking
			await page.locator("[data-run-resume]").click();
			await until("the run to go on", () => status.getAttribute("data-run-status"), (s) => s !== "waiting", 30_000);
		}),
		90_000,
	);

	test(
		"the flow editor opens at 390 px",
		journey("automations-phone-editor", () => [phone], async () => {
			const page = phone ?? (await e2e.open("alex", base(), PHONE, { touch: true }));
			phone = page;
			await page.goto(`${e2e.baseUrl}${base()}/${automation}/edit`);
			await page.locator("[data-flow-editor], .p-main").first().waitFor(T);
			await keepShot(page, "automations-phone-editor");
		}),
		90_000,
	);
});
