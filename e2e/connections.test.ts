import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type E2E, snapshotFailure, startE2E } from "./harness.ts";

let e2e: E2E;
let org: string;
beforeAll(async () => {
	e2e = await startE2E();
	org = e2e.seeded.org.slug;
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 10_000 };

describe("agent accounts", () => {
	test("signing in: a wrong code can be retried, the right one signs the account in", async () => {
		const page = await e2e.open("sam", "/account#agents");
		try {
			await page.waitForSelector("[data-agent-list]", T);
			await page.click("text=Add agent");
			await page.click("[role='menu'] >> text=Scripted agent");
			await page.waitForSelector("[role='dialog'] [data-login-phase='awaiting_code']", T);
			await page.fill("input[name='agent-login-code']", "nope");
			await page.click("[role='dialog'] >> text=Submit");
			await page.waitForSelector("[role='dialog'] [data-login-phase='verifying']", T);
			expect(await page.locator("input[name='agent-login-code']").isDisabled()).toBe(false);
			await page.fill("input[name='agent-login-code']", "letmein");
			await page.click("[role='dialog'] >> text=Submit");
			await page.waitForSelector("[role='dialog'] [data-login-phase='authorized']", T);
			await page.click("[role='dialog'] >> text=Done");
			await page.waitForSelector("[role='dialog']", { state: "detached", ...T });
			await page.waitForSelector("[data-agent-list] >> text=Signed in", T);
			await page.waitForSelector("[data-agent-list] >> text=ACTIVE", T);
		} catch (err) {
			await snapshotFailure("agent-login", [page]);
			throw err;
		}
	}, 60_000);

	test("a sign-in can be abandoned and picked up again; removing asks first", async () => {
		const page = await e2e.open("hannah", "/account");
		try {
			await page.waitForSelector("[data-agent-list]", T);
			await page.click("text=Add agent");
			await page.click("[role='menu'] >> text=Scripted agent");
			await page.waitForSelector("[role='dialog'] [data-login-phase='awaiting_code']", T);
			await page.keyboard.press("Escape");
			await page.waitForSelector("[role='dialog']", { state: "detached", ...T });
			await page.waitForSelector("[data-agent-list] >> text=Not signed in", T);
			expect(await page.locator("[data-agent-list] li").count()).toBe(1);
			await page.click("[data-agent-list] >> text=Sign in");
			await page.waitForSelector("[role='dialog'] [data-login-phase='awaiting_code']", T);
			await page.click("[role='dialog'] >> text=Cancel");
			await page.click("[data-agent-list] >> text=Remove");
			await page.click("[role='dialog'] button:has-text('Remove')");
			await page.waitForSelector("text=No agents connected", T);
		} catch (err) {
			await snapshotFailure("agent-cancel", [page]);
			throw err;
		}
	}, 60_000);
});

describe("GitHub and repositories", () => {
	test("connect a GitHub account, connect a repository, and be told why one in use cannot be disconnected", async () => {
		const page = await e2e.open("sam", `/${org}/settings/repositories`);
		try {
			await page.waitForSelector("text=Connect your GitHub account", T);
			await page.click("text=Connect GitHub");
			await page.waitForURL((u) => u.pathname === `/${org}/settings/repositories` && !u.search, T);
			await page.waitForSelector("text=GitHub account connected", T);
			await page.waitForSelector("[data-repo-add] li", T);
			await page.fill("input[name='repo-search']", "billing");
			await page.waitForFunction(() => document.querySelectorAll("[data-repo-add] li").length === 1, null, T);
			await page.click("[data-repo-add] li >> text=Connect");
			await page.waitForSelector("[data-repo-list] >> text=northport/billing-api", T);
			await page.click("[data-repo-list] li:has-text('billing-api') >> text=Disconnect");
			await page.click("[role='dialog'] button:has-text('Disconnect')");
			await page.waitForFunction(() => !document.querySelector("[data-repo-list]")?.textContent?.includes("billing-api"), null, T);
			// atlas is mounted in a workspace: the API refuses and the page says why.
			await page.fill("input[name='repo-search']", "");
			await page.click("[data-repo-list] li:has-text('northport/atlas') >> text=Disconnect");
			await page.click("[role='dialog'] button:has-text('Disconnect')");
			await page.waitForSelector("text=Remove this repository from its workspaces first.", T);
		} catch (err) {
			await snapshotFailure("repositories", [page]);
			throw err;
		}
	}, 60_000);

	test("disconnecting GitHub asks first; a token GitHub rejects says so", async () => {
		const page = await e2e.open("sam", "/account#github");
		try {
			await page.waitForSelector("text=@alexkim", T);
			await page.click("text=Disconnect");
			await page.click("[role='dialog'] button:has-text('Disconnect')");
			await page.waitForSelector("text=GitHub is not connected", T);
			await page.click("text=Use a token instead");
			await page.fill("input[name='github-token']", "ghp_thisisnotarealtokenatall123456");
			await page.click("text=Save token");
			await page.waitForSelector("text=GitHub did not accept that token.", T);
		} catch (err) {
			await snapshotFailure("github-account", [page]);
			throw err;
		}
	}, 60_000);

	test("a member sees repositories but none of the admin actions", async () => {
		const page = await e2e.open("hannah", `/${org}/settings/repositories`);
		await page.waitForSelector("[data-repo-add] li", T);
		const text = await page.locator("[data-page='settings-repositories']").evaluate((el) => (el.parentElement as HTMLElement).innerText);
		expect(text).not.toMatch(/Install on another account|\bRemove\b/);
		expect(await page.locator("[data-repo-list] >> text=Disconnect").count()).toBe(0);
	}, 60_000);

	test("the setup wizard's App install leaves for GitHub and comes back to the same step", async () => {
		const page = await e2e.open("alex", "/setup");
		try {
			await page.fill("input[name='organization']", "Roundtrip");
			await page.click("form[data-setup-step='1'] button[type='submit']");
			await page.waitForSelector("form[data-setup-step='2'] [data-setup-github]", T);
			await page.click("text=Install GitHub App");
			await page.waitForURL((u) => u.pathname === "/setup" && !u.search, T);
			await page.waitForSelector("form[data-setup-step='2'] [data-setup-github]", T);
			// The stand-in GitHub hands back the installation Northport already owns, so this org is told it is taken.
			await page.waitForSelector("text=/GitHub App installed|already linked to another organization/", T);
			expect(await page.evaluate(() => sessionStorage.getItem("horus.setup.step"))).toBeNull();
		} catch (err) {
			await snapshotFailure("setup-github", [page]);
			throw err;
		}
	}, 60_000);
});

test("none of these pages logged an error", () => {
	// 4xx answers the pages handle on purpose (a rejected token, a repo in use) are logged by the browser as failed resources.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
