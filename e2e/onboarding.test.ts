import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, snapshotFailure, startE2E, until } from "./harness.ts";

let e2e: E2E;
beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(() => e2e?.stop());

const PASSWORD = "a long enough password";
const T = { timeout: 15_000 };
const STEPS = "form[data-page='onboarding']";

/** Signs up in the browser and confirms the email with the code from the test outbox: what comes next is the account's first page. */
async function signUp(page: Page, name: string, email: string): Promise<void> {
	await page.fill("form[data-page='signup'] input[name='name']", name);
	await page.fill("form[data-page='signup'] input[name='email']", email);
	await page.fill("form[data-page='signup'] input[name='password']", PASSWORD);
	await page.click("form[data-page='signup'] button[type='submit']");
	await page.waitForURL(/\/verify/, T);
	const res = await fetch(`${e2e.apiUrl}/v1/test/outbox?to=${encodeURIComponent(email)}`, { headers: { origin: e2e.baseUrl } });
	const { messages } = (await res.json()) as { messages: { text: string }[] };
	const code = messages.at(-1)?.text.match(/\b(\d{6})\b/)?.[1];
	expect(code).toBeDefined();
	await page.locator("form[data-page='verify'] input").first().click();
	await page.keyboard.type(code!);
}

/** What the API has for the person signed in on this page. */
async function account(page: Page): Promise<{ onboarded: boolean; context: { workspace?: string; project?: string } | undefined }> {
	const get = async (path: string) => (await page.context().request.get(`${e2e.apiUrl}${path}`, { headers: { origin: e2e.baseUrl } })).json();
	const me = (await get("/v1/auth/me")) as { user: { onboarded: boolean } };
	const { preferences } = (await get("/v1/auth/me/preferences")) as { preferences: { context?: { workspace?: string; project?: string } } };
	return { onboarded: me.user.onboarded, context: preferences.context };
}

describe("the first steps of a new account", () => {
	test("sign up → how Yard looks → what the agent reads when nothing is selected → Finish setup → the app, with the choice kept on the account", async () => {
		const page = await e2e.open(null, "/signup");
		try {
			await signUp(page, "Mika Lund", "mika@fjord.dev");

			// Step 1 comes before the app, and says who is signed in.
			await page.waitForSelector(`${STEPS}[data-onboarding-step='1']`, T);
			expect(new URL(page.url()).pathname).toBe("/onboarding");
			expect(await page.locator(`${STEPS} h1`).innerText()).toBe("Choose how Yard looks");
			expect(await page.locator(STEPS).innerText()).toContain("Step 1 of 2");
			expect(await page.getByText("Signed in as mika@fjord.dev").count()).toBe(1);
			expect((await account(page)).onboarded).toBe(false);
			// A theme applies as it is chosen, and is kept in this browser.
			expect(await page.getByRole("radio", { name: /^System/ }).isChecked()).toBe(true);
			await page.getByRole("radio", { name: /^Dark/ }).check();
			await until("the page is dark", () => page.evaluate(() => document.documentElement.dataset.theme ?? null), (theme) => theme === "dark");
			expect(await page.evaluate(() => localStorage.getItem("yard:theme"))).toBe("dark");
			await page.getByRole("radio", { name: /^Large/ }).check();
			await until("the text is large", () => page.evaluate(() => document.documentElement.dataset.textSize ?? null), (size) => size === "large");
			await page.getByRole("button", { name: "Continue" }).click();

			// Step 2 starts from what Yard reads without a choice: only what is selected on a board, the whole project in one.
			await page.waitForSelector(`${STEPS}[data-onboarding-step='2']`, T);
			expect(await page.locator(`${STEPS} h1`).innerText()).toBe("Choose what the agent reads when nothing is selected");
			const board = page.locator("[data-default-context='workspace']");
			const project = page.locator("[data-default-context='project']");
			expect(await board.getByRole("radio", { name: /^Only what I select/ }).isChecked()).toBe(true);
			expect(await project.getByRole("radio", { name: /^The whole project/ }).isChecked()).toBe(true);
			await board.getByRole("radio", { name: /^The whole workspace/ }).check();

			// Back shows the first step with what was chosen there; the second keeps its choice too. Nothing is saved yet.
			await page.getByRole("button", { name: "Back" }).click();
			await page.waitForSelector(`${STEPS}[data-onboarding-step='1']`, T);
			expect(await page.getByRole("radio", { name: /^Dark/ }).isChecked()).toBe(true);
			await page.getByRole("button", { name: "Continue" }).click();
			await page.waitForSelector(`${STEPS}[data-onboarding-step='2']`, T);
			expect(await board.getByRole("radio", { name: /^The whole workspace/ }).isChecked()).toBe(true);
			expect(await account(page)).toEqual({ onboarded: false, context: undefined });

			// Finish setup saves the choice on the account and goes on to where a new account goes: setting up an organization.
			await page.getByRole("button", { name: "Finish setup" }).click();
			await page.waitForURL(/\/setup/, T);
			expect(await account(page)).toEqual({ onboarded: true, context: { workspace: "workspace", project: "project" } });

			// Once per account: the steps' own address leads on, and a reload stays in the app.
			await page.goto(`${e2e.baseUrl}/onboarding`, { waitUntil: "domcontentloaded" });
			await page.waitForURL(/\/setup/, T);
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForSelector("input[name='organization']", T);
			expect(new URL(page.url()).pathname).toBe("/setup");

			// The same choice is under Account settings → Agent context, and changing it there is saved to the account.
			await page.goto(`${e2e.baseUrl}/account/context`, { waitUntil: "domcontentloaded" });
			const dialog = page.locator("[data-dialog='account-settings'][data-account-tab='context']");
			await dialog.waitFor(T);
			const inSettings = dialog.locator("[data-default-context='workspace']").getByRole("radio", { name: /^The whole workspace/ });
			await until("the tab shows the account's choice", () => inSettings.isChecked(), (checked) => checked);
			await dialog.locator("[data-default-context='project']").getByRole("radio", { name: /^Only the spec and what I select/ }).check();
			await until("the change is on the account", () => account(page), (now) => now.context?.project === "selected");
			expect((await account(page)).context).toEqual({ workspace: "workspace", project: "selected" });
		} catch (err) {
			await snapshotFailure("onboarding-finish", [page]);
			throw err;
		}
	}, 120_000);

	test("Skip setup leaves the steps for good without saving a choice, and goes on to the page that was asked for", async () => {
		const page = await e2e.open(null, "/signup");
		try {
			await signUp(page, "Tove Berg", "tove@fjord.dev");
			await page.waitForSelector(`${STEPS}[data-onboarding-step='1']`, T);

			// Any page of the app leads to the steps first, and they remember it.
			await page.goto(`${e2e.baseUrl}/setup?from=journey`, { waitUntil: "domcontentloaded" });
			await page.waitForSelector(`${STEPS}[data-onboarding-step='1']`, T);
			expect(new URL(page.url()).searchParams.get("next")).toBe("/setup?from=journey");
			await page.getByRole("button", { name: "Continue" }).click();
			await page.waitForSelector(`${STEPS}[data-onboarding-step='2']`, T);
			await page.locator("[data-default-context='workspace']").getByRole("radio", { name: /^The whole workspace/ }).check();
			await page.getByRole("button", { name: "Skip setup" }).click();
			await page.waitForURL((url) => url.pathname === "/setup" && url.searchParams.get("from") === "journey", T);
			// Skipped: done for the account, and what was ticked on the second step was not saved.
			expect(await account(page)).toEqual({ onboarded: true, context: undefined });

			// Another browser, signing in to the same account: the steps do not come up again.
			const other = await e2e.open(null, "/signin");
			try {
				await other.fill("form[data-page='signin'] input[name='email']", "tove@fjord.dev");
				await other.fill("form[data-page='signin'] input[name='password']", PASSWORD);
				await other.click("form[data-page='signin'] button[type='submit']");
				await other.waitForURL(/\/setup/, T);
				await other.waitForSelector("input[name='organization']", T);
				expect(await other.locator(STEPS).count()).toBe(0);
			} catch (err) {
				await snapshotFailure("onboarding-skip-other", [other]);
				throw err;
			}
		} catch (err) {
			await snapshotFailure("onboarding-skip", [page]);
			throw err;
		}
	}, 120_000);

	test("the first steps logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
