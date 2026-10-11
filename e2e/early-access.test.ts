import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { type E2E, skipOnboarding, snapshotFailure, startE2E } from "./harness.ts";

let e2e: E2E;
beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(() => e2e?.stop());

const PASSWORD = "a long enough password";

async function lastEmail(to: string): Promise<{ subject: string; text: string } | undefined> {
	const res = await fetch(`${e2e.apiUrl}/v1/test/outbox?to=${encodeURIComponent(to)}`, { headers: { origin: e2e.baseUrl } });
	const { messages } = (await res.json()) as { messages: { subject: string; text: string }[] };
	return messages.at(-1);
}

/** Alex claims the instance with the code the API prints to its console (it runs in this process). */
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

describe("early access", () => {
	test("sign up → waiting screen → an admin approves → the app opens", async () => {
		await claimAdmin();
		await e2e.api("alex", "/v1/admin/settings/signup", { method: "PUT", json: { requiresApproval: true } });

		const page = await e2e.open(null, "/signup");
		const admin = await e2e.open("alex", "/admin/users");
		try {
			// The form says what signing up means while early access is on.
			await page.waitForSelector("[data-early-access]");
			expect(await page.locator("h1").innerText()).toBe("Join early access");
			await page.fill("form[data-page='signup'] input[name='name']", "Riley Chen");
			await page.fill("form[data-page='signup'] input[name='email']", "riley@early.dev");
			await page.fill("form[data-page='signup'] input[name='password']", PASSWORD);
			await page.click("form[data-page='signup'] button[type='submit']");
			await page.waitForURL(/\/verify/);
			const code = (await lastEmail("riley@early.dev"))?.text.match(/\b(\d{6})\b/)?.[1];
			await page.locator("form[data-page='verify'] input").first().click();
			await page.keyboard.type(code!);

			// Verified, but waiting: the app sends them to the early access screen, and the API refuses everything else.
			await page.waitForURL(/\/early-access/);
			await page.waitForSelector("[data-page='early-access']");
			expect(await page.locator("h1").innerText()).toBe("You're on the early access list");
			await page.goto(`${e2e.baseUrl}/setup`);
			await page.waitForURL(/\/early-access/);
			const refused = await page.context().request.get(`${e2e.apiUrl}/v1/me/api-keys`, { headers: { origin: e2e.baseUrl } });
			expect(refused.status()).toBe(403);
			expect(((await refused.json()) as { code: string }).code).toBe("pending_approval");

			// The admin finds them under Waiting and approves.
			await admin.getByRole("tab", { name: "Waiting" }).click();
			const row = admin.locator("[data-admin-user='riley@early.dev']");
			await row.getByRole("button", { name: "Approve" }).click();
			await row.waitFor({ state: "detached" });
			expect((await lastEmail("riley@early.dev"))?.subject).toContain("You're in");

			// Same session: checking again opens the app.
			await page.getByRole("button", { name: "Check again" }).click();
			// Let in: the first steps of a new account come up once, then the app.
			await skipOnboarding(page);
			await page.waitForURL(/\/setup/);
		} catch (err) {
			await snapshotFailure("early-access", [page, admin]);
			throw err;
		}
	}, 120_000);
});
