import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, skipOnboarding, snapshotFailure, startE2E } from "./harness.ts";

let e2e: E2E;
beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(() => e2e?.stop());

const PASSWORD = "a long enough password";

/** The newest email "sent" to an address (emails are not delivered; the API keeps them for tests). */
async function lastEmail(to: string): Promise<string> {
	const res = await fetch(`${e2e.apiUrl}/v1/test/outbox?to=${encodeURIComponent(to)}`, { headers: { origin: e2e.baseUrl } });
	const { messages } = (await res.json()) as { messages: { text: string }[] };
	return messages.at(-1)?.text ?? "";
}

async function signUp(page: Page, name: string, email: string) {
	await page.fill("form[data-page='signup'] input[name='name']", name);
	await page.fill("form[data-page='signup'] input[name='email']", email);
	await page.fill("form[data-page='signup'] input[name='password']", PASSWORD);
	await page.click("form[data-page='signup'] button[type='submit']");
}

describe("accounts", () => {
	test("sign up, verify with the emailed code, set up an organization, sign out and back in", async () => {
		const page = await e2e.open(null, "/signup");
		try {
			await signUp(page, "Priya Shah", "priya@lumen.dev");
			await page.waitForURL(/\/verify/);
			const code = (await lastEmail("priya@lumen.dev")).match(/\b(\d{6})\b/)?.[1];
			expect(code).toBeDefined();

			// A wrong code is refused; the right one moves on to setting up an organization.
			await page.locator("form[data-page='verify'] input").first().click();
			await page.keyboard.type(code === "000000" ? "111111" : "000000");
			await page.waitForSelector("form[data-page='verify'] [role='alert']");
			for (let i = 0; i < 6; i++) await page.keyboard.press("Backspace");
			await page.keyboard.type(code!);
			// A new account is shown its first steps once (`onboarding.test.ts` walks through them), then goes on.
			await skipOnboarding(page);
			await page.waitForURL(/\/setup/);

			await page.fill("input[name='organization']", "Lumen Labs");
			// Every step after the first can be skipped; the last one opens the organization.
			for (let i = 0; i < 6 && !/\/lumen-labs(\/|$)/.test(page.url()); i++) {
				await page.locator("form button[type='submit']").last().click();
				await page.waitForTimeout(400);
			}
			await page.waitForURL(/\/lumen-labs(\/|$)/, { timeout: 15_000 });

			await page.goto(`${e2e.baseUrl}/account`);
			await page.getByRole("button", { name: "Sign out" }).click();
			await page.waitForURL((url) => url.pathname === "/" || url.pathname === "/signin");

			// The wrong password says so without saying which part was wrong; the right one gets in.
			await page.goto(`${e2e.baseUrl}/signin`);
			await page.fill("form[data-page='signin'] input[name='email']", "priya@lumen.dev");
			await page.fill("form[data-page='signin'] input[name='password']", "not the password");
			await page.click("form[data-page='signin'] button[type='submit']");
			await page.waitForSelector("form[data-page='signin'] [role='alert']");
			await page.fill("form[data-page='signin'] input[name='password']", PASSWORD);
			await page.click("form[data-page='signin'] button[type='submit']");
			await page.waitForURL(/\/lumen-labs(\/|$)/);
		} catch (err) {
			await snapshotFailure("auth-signup", [page]);
			throw err;
		}
	}, 120_000);

	test("an invite link lets a new person sign up, verify and join the organization with the offered role", async () => {
		const created = await e2e.api<{ url: string }>("alex", "/v1/orgs/:org/invites", { json: { email: "noor@northport.dev", role: "member" } });
		expect(created.url).not.toContain("//invite");
		expect(await lastEmail("noor@northport.dev")).toContain(created.url);
		const page = await e2e.open(null, new URL(created.url).pathname);
		// Every page the new person passes through, to prove they never land on setting up an organization of their own.
		const visited: string[] = [];
		page.on("framenavigated", (frame) => {
			if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname);
		});
		try {
			await page.waitForSelector("[data-page='invite']");
			expect(await page.locator("[data-page='invite'] h1").innerText()).toBe("Alex Kim invited you to Northport");
			await page.getByRole("link", { name: "Create an account" }).click();

			// The signup form names and prefills the address the invite was sent to.
			await page.waitForSelector("form[data-page='signup']");
			expect(await page.locator("[data-invited-email]").innerText()).toContain("noor@northport.dev");
			expect(await page.inputValue("form[data-page='signup'] input[name='email']")).toBe("noor@northport.dev");
			await signUp(page, "Noor Haddad", "noor@northport.dev");

			// Verification comes first, then the invite is joined on the way back without another click.
			await page.waitForURL(/\/verify/);
			const code = (await lastEmail("noor@northport.dev")).match(/\b(\d{6})\b/)?.[1];
			expect(code).toBeDefined();
			await page.locator("form[data-page='verify'] input").first().click();
			await page.keyboard.type(code!);
			// The first steps of a new account come before the organization, and lead on to it.
			await skipOnboarding(page);
			await page.waitForURL(/\/northport(\/|$)/, { timeout: 15_000 });
			expect(visited.some((path) => path.startsWith("/setup"))).toBe(false);

			const members = await e2e.api<{ members: { email: string; role: string }[] }>("alex", "/v1/orgs/:org/members");
			expect(members.members.find((m) => m.email === "noor@northport.dev")?.role).toBe("member");
			// The link worked once.
			const again = await e2e.open(null, new URL(created.url).pathname);
			await again.waitForSelector("[data-page='invite-invalid']");
		} catch (err) {
			await snapshotFailure("auth-invite", [page]);
			throw err;
		}
	}, 120_000);
});
