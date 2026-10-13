import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import type { Page, Route } from "@playwright/test";
import { DEMO_BILLING_GRANDFATHERED, DEMO_BILLING_NO_PAYMENTS, DEMO_BILLING_PENDING, DEMO_BILLING_TEAM5 } from "../apps/web/src/lib/catalog/billing-demo.ts";
import { type E2E, startE2E } from "./harness.ts";
import { journey } from "./helpers.ts";

/**
 * Plans as data (docs/public/features/billing.md): an admin gives Team 5 a new version in Admin → Plans, and the
 * pricing page and the docs show it without a redeploy; Settings → Billing shows a scheduled downgrade with "Keep",
 * earlier terms with "Switch to current terms", and "Payments are not set up yet" on an instance without Stripe.
 * The demo stack bills nothing (BILLING=0), so the org's own billing answers are stubbed where the screen needs them.
 */
let e2e: E2E;
let page: Page | undefined;

beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 15_000 };

/** Makes Alex the instance admin: the code is printed to the server's console. */
async function claimAdmin(): Promise<void> {
	const log = spyOn(console, "log").mockImplementation(() => {});
	try {
		await e2e.api("alex", "/v1/admin/claim/request", { json: {} });
		const code = log.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith("admin claim code for"))!.match(/(\d{4}-\d{4})/)![1]!;
		await e2e.api("alex", "/v1/admin/claim", { json: { code } });
	} finally {
		log.mockRestore();
	}
}

/** Settings → Billing as Alex, with the org's billing answered by `billing` (and what a button sends recorded). */
async function billingPage(billing: unknown, after: unknown = billing): Promise<{ page: Page; sent: string[] }> {
	const context = await e2e.context("alex");
	const p = await context.newPage();
	const sent: string[] = [];
	await p.route(/\/v1\/orgs\/[^/]+\/billing(\/.*)?$/, (route: Route) => {
		const req = route.request();
		if (req.method() !== "GET") sent.push(`${req.method()} ${new URL(req.url()).pathname.replace(/^\/v1\/orgs\/[^/]+/, "")}`);
		return route.fulfill({ json: req.method() === "GET" ? billing : after });
	});
	await p.goto(`${e2e.baseUrl}${e2e.path("/:org/settings/billing")}`, { waitUntil: "domcontentloaded" });
	await p.locator("[data-billing-summary]").waitFor({ timeout: 20_000 });
	return { page: p, sent };
}

describe("plans from the database", () => {
	test(
		"an admin saves a new version of Team 5, and the pricing page and the docs show it without a redeploy",
		journey("billing-admin-plans", () => [page], async () => {
			await claimAdmin();
			page = await e2e.open("alex", "/admin/plans");
			const team5 = page.locator("[data-admin-plan='team5']");
			await team5.waitFor(T);
			await team5.getByRole("button", { name: "Edit" }).click();
			const editor = team5.locator("[data-admin-plan-editor]");
			await editor.getByLabel("People who can edit").fill("6");
			await editor.getByRole("button", { name: "Preview" }).click();
			await expect(editor.locator("[data-admin-plan-preview]").textContent(T)).resolves.toContain("No organization is on this plan yet");
			await editor.getByRole("button", { name: "Save version 2" }).click();
			await team5.getByText("version 2", { exact: false }).first().waitFor(T);

			const plans = await e2e.api<{ plans: { id: string; limits: { editorSeats: number } }[] }>("alex", "/v1/plans");
			expect(plans.plans.find((p) => p.id === "team5")!.limits.editorSeats).toBe(6);

			await page.goto(`${e2e.baseUrl}/pricing`, { waitUntil: "domcontentloaded" });
			await page.locator("[data-plan='team5']", { hasText: "Up to 6 people" }).waitFor(T);
			await page.locator("[data-plan-table-updated]").waitFor(T);

			await page.goto(`${e2e.baseUrl}/docs/features/billing`, { waitUntil: "domcontentloaded" });
			await page.locator("[data-docs-plans] [data-plan='team5']", { hasText: "Up to 6 people" }).waitFor(T);
			await page.context().close();
		}),
		120_000,
	);
});

describe("Settings → Billing", () => {
	test(
		"a scheduled downgrade reads 'Changes to Team 2 on …' and Keep cancels it",
		journey("billing-pending", () => [page], async () => {
			const { page: p, sent } = await billingPage(DEMO_BILLING_PENDING, DEMO_BILLING_TEAM5);
			page = p;
			await expect(p.locator("[data-billing-pending]").textContent(T)).resolves.toContain("Changes to Team 2 on");
			await p.getByRole("button", { name: "Keep Team 5" }).click();
			await p.locator("[data-billing-pending]").waitFor({ state: "detached", ...T });
			expect(sent).toEqual(["DELETE /billing/pending"]);
			await p.context().close();
		}),
		60_000,
	);

	test(
		"earlier terms are shown side by side with the current ones, and Switch to current terms asks for them",
		journey("billing-grandfathered", () => [page], async () => {
			const { page: p, sent } = await billingPage(DEMO_BILLING_GRANDFATHERED, DEMO_BILLING_TEAM5);
			page = p;
			const card = p.locator("[data-billing-grandfathered]");
			await expect(card.textContent(T)).resolves.toContain("earlier terms of Team 5");
			await expect(card.textContent()).resolves.toContain("€24.99/month");
			await card.getByRole("button", { name: "Switch to current terms" }).click();
			await card.waitFor({ state: "detached", ...T });
			expect(sent).toEqual(["POST /billing/current-terms"]);
			await p.context().close();
		}),
		60_000,
	);

	test(
		"without Stripe, paid plans read 'Payments are not set up yet' instead of a buy button",
		journey("billing-no-payments", () => [page], async () => {
			const { page: p } = await billingPage(DEMO_BILLING_NO_PAYMENTS);
			page = p;
			await p.locator("[data-billing-payments-off]").waitFor(T);
			await p.locator("[data-plan-choice='team5'] [data-plan-unavailable]", { hasText: "Payments are not set up yet" }).waitFor(T);
			await p.context().close();
		}),
		60_000,
	);
});
