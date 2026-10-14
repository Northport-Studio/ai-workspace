import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import type { Page, Route } from "@playwright/test";
import { DEMO_BILLING, DEMO_BILLING_ENTERPRISE, DEMO_BILLING_GRANDFATHERED, DEMO_BILLING_NO_PAYMENTS, DEMO_BILLING_PENDING, DEMO_BILLING_READ_ONLY, DEMO_MY_LICENSE } from "../apps/web/src/lib/catalog/billing-demo.ts";
import { type E2E, startE2E } from "./harness.ts";
import { journey } from "./helpers.ts";

/**
 * Licenses (docs/public/features/billing.md): an admin gives Enterprise a new version in Admin → Plans, and the
 * pricing page and the docs show it without a redeploy; Settings → Billing shows who can edit, the licenses the org
 * pays for (Stop paying), Enterprise ending (Keep Enterprise), earlier terms (Switch to current terms) and "Payments
 * are not set up yet"; Account → License shows your own; someone without one gets the read-only strip.
 * The demo stack bills nothing (BILLING=0), so the billing answers are stubbed where the screen needs them.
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
	await p.locator("[data-billing-people]").waitFor({ timeout: 20_000 });
	return { page: p, sent };
}

describe("plans from the database", () => {
	test(
		"an admin lowers Enterprise's minimum to 5 seats, and the pricing page and the docs show it without a redeploy",
		journey("billing-admin-plans", () => [page], async () => {
			await claimAdmin();
			page = await e2e.open("alex", "/admin/plans");
			const ent = page.locator("[data-admin-plan='enterprise']");
			await ent.waitFor(T);
			await ent.getByRole("button", { name: "Edit" }).click();
			const editor = ent.locator("[data-admin-plan-editor]");
			await editor.getByLabel("Minimum seats").fill("5");
			await editor.getByRole("button", { name: "Preview" }).click();
			await expect(editor.locator("[data-admin-plan-preview]").textContent(T)).resolves.toContain("No organization is on this plan yet");
			await editor.getByRole("button", { name: "Save version 2" }).click();
			await ent.getByText("version 2", { exact: false }).first().waitFor(T);

			const plans = await e2e.api<{ plans: { id: string; limits: { minSeats: number } }[] }>("alex", "/v1/plans");
			expect(plans.plans.find((p) => p.id === "enterprise")!.limits.minSeats).toBe(5);

			await page.goto(`${e2e.baseUrl}/pricing`, { waitUntil: "domcontentloaded" });
			await page.locator("[data-plan='enterprise']", { hasText: "from 5 seats" }).waitFor(T);
			await page.locator("[data-plan='license']", { hasText: "$19.99" }).waitFor(T);
			await page.locator("[data-plan-table-updated]").waitFor(T);

			await page.goto(`${e2e.baseUrl}/docs/features/billing`, { waitUntil: "domcontentloaded" });
			await page.locator("[data-docs-plans] [data-plan='enterprise']", { hasText: "from 5 seats" }).waitFor(T);
			await page.context().close();
		}),
		120_000,
	);
});

describe("Settings → Billing", () => {
	test(
		"who can edit and how; Stop paying for a member's license sends the cancel and offers Keep paying",
		journey("billing-licenses", () => [page], async () => {
			const after = { ...DEMO_BILLING, licenses: DEMO_BILLING.licenses.map((l) => ({ ...l, cancelAtPeriodEnd: true })) };
			const { page: p, sent } = await billingPage(DEMO_BILLING, after);
			page = p;
			await expect(p.locator("[data-billing-person='usr_demo_sam']").textContent(T)).resolves.toContain("Read-only: needs a license");
			await p.locator("[data-billing-person='usr_demo_sam']").getByRole("button", { name: /Pay for license/ }).waitFor(T);
			await expect(p.locator("[data-billing-person='usr_demo_alex']").textContent()).resolves.toContain("Owner, edits for free");
			await p.locator("[data-billing-enterprise-offer]").waitFor(T);
			const hannah = p.locator("[data-billing-license='lic_demo_hannah']");
			await hannah.getByRole("button", { name: "Stop paying" }).click();
			await hannah.getByRole("button", { name: "Keep paying" }).waitFor(T);
			expect(sent).toEqual(["POST /billing/licenses/lic_demo_hannah/cancel"]);
			await p.context().close();
		}),
		60_000,
	);

	test(
		"Enterprise ending reads 'Enterprise ends on …' and Keep Enterprise undoes it",
		journey("billing-pending", () => [page], async () => {
			const { page: p, sent } = await billingPage(DEMO_BILLING_PENDING, DEMO_BILLING_ENTERPRISE);
			page = p;
			await expect(p.locator("[data-billing-pending]").textContent(T)).resolves.toContain("Enterprise ends on");
			await p.getByRole("button", { name: "Keep Enterprise" }).click();
			await p.locator("[data-billing-pending]").waitFor({ state: "detached", ...T });
			expect(sent).toEqual(["DELETE /billing/pending"]);
			await p.context().close();
		}),
		60_000,
	);

	test(
		"earlier Enterprise terms say what the current ones cost, and Switch to current terms asks for them",
		journey("billing-grandfathered", () => [page], async () => {
			const { page: p, sent } = await billingPage(DEMO_BILLING_GRANDFATHERED, DEMO_BILLING_ENTERPRISE);
			page = p;
			const card = p.locator("[data-billing-grandfathered]");
			await expect(card.textContent(T)).resolves.toContain("earlier terms of Enterprise");
			await expect(card.textContent()).resolves.toContain("$17.99/month");
			await card.getByRole("button", { name: "Switch to current terms" }).click();
			await card.waitFor({ state: "detached", ...T });
			expect(sent).toEqual(["POST /billing/current-terms"]);
			await p.context().close();
		}),
		60_000,
	);

	test(
		"without Stripe, Enterprise and licenses read 'Payments are not set up yet'",
		journey("billing-no-payments", () => [page], async () => {
			const { page: p } = await billingPage(DEMO_BILLING_NO_PAYMENTS);
			page = p;
			await p.locator("[data-billing-payments-off]").waitFor(T);
			await p.locator("[data-billing-enterprise-offer]").getByRole("button", { name: "Payments are not set up yet" }).waitFor(T);
			await p.context().close();
		}),
		60_000,
	);
});

describe("your license", () => {
	test(
		"Account → License shows your license; without one an organization shows the read-only strip with Get a license",
		journey("billing-account-license", () => [page], async () => {
			const context = await e2e.context("alex");
			const p = await context.newPage();
			page = p;
			await p.route(/\/v1\/me\/license$/, (route: Route) => route.fulfill({ json: DEMO_MY_LICENSE }));
			await p.route(/\/v1\/orgs\/[^/]+\/billing$/, (route: Route) => route.fulfill({ json: DEMO_BILLING_READ_ONLY }));
			await p.goto(`${e2e.baseUrl}${e2e.path("/:org")}?account=license`, { waitUntil: "domcontentloaded" });
			await expect(p.locator("[data-page='account-license'] [data-license-status='licensed']").textContent({ timeout: 20_000 })).resolves.toContain("You have a license");
			await p.goto(`${e2e.baseUrl}${e2e.path("/:org")}`, { waitUntil: "domcontentloaded" });
			const strip = p.locator("[data-over-seats]");
			await expect(strip.textContent({ timeout: 20_000 })).resolves.toContain("but not change it");
			await strip.getByRole("link", { name: "Get a license" }).waitFor(T);
			await context.close();
		}),
		60_000,
	);
});
