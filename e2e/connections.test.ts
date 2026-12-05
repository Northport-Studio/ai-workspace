import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type E2E, snapshotFailure, startE2E, until } from "./harness.ts";
import { keepShot } from "./helpers.ts";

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
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings']) [data-login-phase='awaiting_code']", T);
			await page.fill("input[name='agent-login-code']", "nope");
			await page.click("[role='dialog']:not([aria-label='Account settings']) >> text=Submit");
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings']) [data-login-phase='verifying']", T);
			expect(await page.locator("input[name='agent-login-code']").isDisabled()).toBe(false);
			await page.fill("input[name='agent-login-code']", "letmein");
			await page.click("[role='dialog']:not([aria-label='Account settings']) >> text=Submit");
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings']) [data-login-phase='authorized']", T);
			await page.click("[role='dialog']:not([aria-label='Account settings']) >> text=Done");
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings'])", { state: "detached", ...T });
			await page.waitForSelector("[data-agent-list] >> text=Signed in", T);
			await page.waitForSelector("[data-agent-list] >> text=In use", T);
			// It says which provider account it is signed in as, and takes a name of its own.
			await page.waitForSelector("[data-agent-list] [data-agent-email] >> text=fake@example.com", T);
			await page.locator("[data-agent-list] li").last().getByRole("button", { name: "Rename" }).click();
			const rename = page.locator("[role='dialog'] [data-agent-rename] input");
			await rename.fill("Work account");
			await page.keyboard.press("Enter");
			await page.waitForSelector("[data-agent-list] >> text=Work account", T);
			await keepShot(page, "agent-account-email");
		} catch (err) {
			await snapshotFailure("agent-login", [page]);
			throw err;
		}
	}, 60_000);

	test("Grok offers a sign-in and a key, Gemini CLI a key alone, and a key is ready at once", async () => {
		const page = await e2e.open("alex", "/account#agents");
		const dialog = "[role='dialog']:not([aria-label='Account settings'])";
		try {
			await page.waitForSelector("[data-agent-list]", T);
			await page.click("text=Add agent");
			await page.click("[role='menu'] >> text=Grok");
			await page.waitForSelector(`${dialog} [data-agent-add-way='login']`, T);
			await page.waitForSelector(`${dialog} [data-agent-add-way='key']`, T);
			await keepShot(page, "agent-add-grok");
			await page.fill("input[name='agent-api-key']", "xai-e2e-key-0000000000000000");
			await page.click(`${dialog} >> text=Add key`);
			await page.waitForSelector(dialog, { state: "detached", ...T });
			await page.waitForSelector("[data-agent-list] >> text=Grok API key", T);

			await page.click("text=Add agent");
			await page.click("[role='menu'] >> text=Gemini CLI");
			await page.waitForSelector(`${dialog} [data-agent-add-way='key']`, T);
			expect(await page.locator(`${dialog} [data-agent-add-way='login']`).count()).toBe(0);
			await keepShot(page, "agent-add-gemini");
			await page.fill("input[name='agent-api-key']", "gemini-e2e-key-000000000000000");
			await page.click(`${dialog} >> text=Add key`);
			await page.waitForSelector(dialog, { state: "detached", ...T });
			await page.waitForSelector("[data-agent-list] >> text=Gemini CLI API key", T);
			await page.waitForSelector("[data-agent-list] >> text=API key", T);
		} catch (err) {
			await snapshotFailure("agent-add-key", [page]);
			throw err;
		}
	}, 60_000);

	test("a sign-in can be abandoned and picked up again; removing asks first", async () => {
		const page = await e2e.open("hannah", "/account/agents");
		try {
			await page.waitForSelector("[data-agent-list]", T);
			await page.click("text=Add agent");
			await page.click("[role='menu'] >> text=Scripted agent");
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings']) [data-login-phase='awaiting_code']", T);
			await page.keyboard.press("Escape");
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings'])", { state: "detached", ...T });
			await page.waitForSelector("[data-agent-list] >> text=Not signed in", T);
			expect(await page.locator("[data-agent-list] li").count()).toBe(1);
			await page.click("[data-agent-list] >> text=Sign in");
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings']) [data-login-phase='awaiting_code']", T);
			await page.click("[role='dialog']:not([aria-label='Account settings']) >> text=Cancel");
			await page.click("[data-agent-list] >> text=Remove");
			await page.click("[role='dialog']:not([aria-label='Account settings']) button:has-text('Remove')");
			await page.waitForSelector("text=No agents connected", T);
		} catch (err) {
			await snapshotFailure("agent-cancel", [page]);
			throw err;
		}
	}, 60_000);

	test("an API key: added without a sign-in, marked as a key, replaced, and never shown again", async () => {
		const KEY = "sk-ant-e2e-0123456789abcdefghijKLMNOP";
		const NEXT = "sk-ant-e2e-zyxwvutsrqponmlkjihgfedcba9876";
		const page = await e2e.open("hannah", "/account#agents");
		/** Everything a key could have leaked into: the page's text and markup, every field, the address, both storages. */
		const everywhere = () =>
			page.evaluate(() =>
				[
					document.documentElement.outerHTML,
					...[...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].map((el) => el.value),
					location.href,
					JSON.stringify({ ...localStorage }),
					JSON.stringify({ ...sessionStorage }),
				].join("\n"),
			);
		const requests: string[] = [];
		page.on("request", (req) => requests.push(req.url()));
		try {
			await page.waitForSelector("[data-agent-list]", T);
			await page.click("text=Add agent");
			// The scripted test agent takes no key; the real ones offer both ways side by side.
			await page.click("[role='menu'] >> text=Claude Code");
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings']) [data-agent-add-way='login'] >> text=Sign in with Claude Code", T);
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings']) [data-agent-add-way='key'] >> text=Use an API key", T);
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings']) >> text=/Anthropic API key \\(sk-ant-…\\)/", T);
			const field = page.locator("input[name='agent-api-key']");
			expect(await field.getAttribute("type")).toBe("password");

			// Not a key: said under the field, and nothing was sent.
			await field.fill("too short");
			await page.click("[role='dialog']:not([aria-label='Account settings']) button:has-text('Add key')");
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings']) >> text=A key has no spaces or line breaks. Paste it again.", T);
			expect((await e2e.api<{ accounts: unknown[] }>("hannah", "/v1/agent-accounts")).accounts).toEqual([]);

			await field.fill(KEY);
			await page.click("[role='dialog']:not([aria-label='Account settings']) button:has-text('Add key')");
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings'])", { state: "detached", ...T });
			// Ready at once: no sign-in, in use, and marked as a key.
			const row = page.locator("[data-agent-list] li [data-agent-auth='api_key']");
			await row.waitFor(T);
			const text = await row.innerText();
			for (const part of ["Claude Code", "In use", "API key", "Replace key", "Remove"]) expect(text).toContain(part);
			expect(text).not.toMatch(/Sign in|Signed in/);
			const [account] = (await e2e.api<{ accounts: { id: string; auth: string; status: string; isActive: boolean }[] }>("hannah", "/v1/agent-accounts")).accounts;
			expect(account).toMatchObject({ auth: "api_key", status: "active", isActive: true });
			expect(JSON.stringify(account)).not.toContain(KEY);
			// The toast names the agent; the key is nowhere on the page or in what the browser keeps.
			await page.waitForSelector("text=Claude Code now has an API key", T);
			expect(await everywhere()).not.toContain(KEY);
			expect(await everywhere()).not.toContain("sk-ant-e2e");

			// Replace key: a new account takes the old one's place and stays the one in use.
			await page.click("[data-agent-list] >> text=Replace key");
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings']) [data-agent-add-way='key']", T);
			expect(await page.locator("[role='dialog']:not([aria-label='Account settings']) [data-agent-add-way='login']").count()).toBe(0);
			expect(await field.inputValue()).toBe("");
			await field.fill(NEXT);
			await page.click("[role='dialog']:not([aria-label='Account settings']) button:has-text('Replace key')");
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings'])", { state: "detached", ...T });
			const after = (await e2e.api<{ accounts: { id: string; auth: string; status: string; isActive: boolean }[] }>("hannah", "/v1/agent-accounts")).accounts;
			expect(after.length).toBe(1);
			expect(after[0]!.id).not.toBe(account!.id);
			expect(after[0]).toMatchObject({ auth: "api_key", status: "active", isActive: true });
			await page.waitForFunction(() => document.querySelectorAll("[data-agent-list] li").length === 1, null, T);
			const leaked = await everywhere();
			expect(leaked).not.toContain(KEY);
			expect(leaked).not.toContain(NEXT);
			expect(requests.filter((url) => url.includes("sk-ant"))).toEqual([]);

			// Removing asks first, and says it is a key that goes.
			await page.click("[data-agent-list] >> text=Remove");
			await page.waitForSelector("[role='dialog']:not([aria-label='Account settings']) >> text=/deletes the stored key/", T);
			await page.click("[role='dialog']:not([aria-label='Account settings']) button:has-text('Remove')");
			await page.waitForSelector("text=No agents connected", T);
		} catch (err) {
			await snapshotFailure("agent-api-key", [page]);
			throw err;
		}
	}, 60_000);
});

describe("GitHub and repositories", () => {
	test("connect a GitHub account, connect a repository, and be told why one in use cannot be disconnected", async () => {
		// Sam has a GitHub account of his own: one GitHub account links to one Yard account, and Alex's is taken.
		const github = e2e.stack.github;
		github.addUser("samortiz", { name: "Sam Ortiz", repos: ["northport/atlas", "northport/design-system", "northport/billing-api"] });
		github.actingAs("samortiz");
		const page = await e2e.open("sam", `/${org}/settings/repositories`);
		try {
			await page.waitForSelector("text=Connect your GitHub account", T);
			await page.getByRole("button", { name: "Connect GitHub" }).click();
			// Back from GitHub on the page the dialog was open over, on the same section, with the result taken off the address.
			await page.waitForURL((u) => u.pathname === `/${org}` && u.searchParams.get("org-settings") === "repositories" && !u.searchParams.has("github"), T);
			await page.waitForSelector("text=GitHub account connected", T);
			await page.waitForSelector("[data-repo-add] li", T);
			await page.fill("input[name='repo-search']", "billing");
			await page.waitForFunction(() => document.querySelectorAll("[data-repo-add] li").length === 1, null, T);
			await page.click("[data-repo-add] li >> text=Connect");
			await page.waitForSelector("[data-repo-list] >> text=northport/billing-api", T);
			await page.click("[data-repo-list] li:has-text('billing-api') >> text=Disconnect");
			// The question is a dialog of its own, over the settings dialog.
			await page.click("[role='dialog']:not([aria-label='Organization settings']) button:has-text('Disconnect')");
			await page.waitForFunction(() => !document.querySelector("[data-repo-list]")?.textContent?.includes("billing-api"), null, T);
			// atlas is in a doc or canvas, or a project works in it: the API refuses and the page says where.
			await page.fill("input[name='repo-search']", "");
			await page.click("[data-repo-list] li:has-text('northport/atlas') >> text=Disconnect");
			await page.click("[role='dialog']:not([aria-label='Organization settings']) button:has-text('Disconnect')");
			await page.waitForSelector("text=/(Remove it there|Close or delete that project) first\\./", T);
		} catch (err) {
			await snapshotFailure("repositories", [page]);
			throw err;
		} finally {
			github.actingAs("alexkim");
		}
	}, 60_000);

	test("disconnecting GitHub asks first; a token GitHub rejects says so", async () => {
		const page = await e2e.open("sam", "/account#github");
		try {
			await page.waitForSelector("text=@samortiz", T);
			await page.click("text=Disconnect");
			await page.click("[role='dialog']:not([aria-label='Account settings']) button:has-text('Continue')");
			// A second step lists the repositories only this token could read, when there are any.
			const removeRepos = page.locator("[role='dialog']:not([aria-label='Account settings']) button:has-text('Disconnect')");
			const gone = page.locator("text=GitHub is not connected");
			await Promise.race([removeRepos.waitFor(T), gone.waitFor(T)]);
			if (await removeRepos.isVisible()) await removeRepos.click();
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
		await page.waitForSelector("[data-repo-list] >> text=northport/atlas", T);
		const text = await page.locator("[data-page='settings-repositories']").evaluate((el) => (el.parentElement as HTMLElement).innerText);
		expect(text).not.toMatch(/Install on another account|\bRemove\b/);
		expect(await page.locator("[data-repo-list] >> text=Disconnect").count()).toBe(0);
	}, 60_000);

	test("a workspace made after its organization connected a repository adds that repository from Repositories", async () => {
		const fresh = await e2e.api<{ id: string; slug: string }>("alex", `/v1/orgs/${e2e.seeded.org.id}/workspaces`, { json: { name: "Late start", runnerId: e2e.seeded.runners.online.id } });
		await until("the new workspace is ready", async () => (await e2e.api<{ status: string }>("alex", `/v1/workspaces/${fresh.id}`)).status, (status) => status === "ready", 60_000);
		const page = await e2e.open("alex", `/${org}/w/${fresh.slug}/repos`);
		try {
			await page.waitForSelector("[data-repos-empty]", T);
			await page.getByRole("button", { name: "Add repository" }).click();
			const dialog = page.locator("[role='dialog'][aria-label='Connect a repository']");
			// atlas is connected to the organization already: it is added to this workspace, not shown as "Connected" with nothing to do.
			const atlas = dialog.locator("[data-repo-add] li:has-text('northport/atlas')");
			await atlas.getByRole("button", { name: "Add" }).click();
			await atlas.locator("text=Added").waitFor(T);
			await dialog.locator("text=1 in this workspace").waitFor(T);
			await keepShot(page, "repo-add-dialog-new-workspace");
			await dialog.getByRole("button", { name: "Done" }).click();
			await page.waitForSelector("[data-repos-list] >> text=northport/atlas", T);
		} catch (err) {
			await snapshotFailure("repos-new-workspace", [page]);
			throw err;
		}
	}, 90_000);

	test("the setup wizard's App install leaves for GitHub and comes back to the same step", async () => {
		const page = await e2e.open("alex", "/setup");
		try {
			await page.fill("input[name='organization']", "Roundtrip");
			await page.click("form[data-setup-step='1'] button[type='submit']");
			// Where the agents run: skipped here (the seeded runner belongs to Northport, not to this new org).
			await page.waitForSelector("form[data-setup-step='2'] [data-setup-runner]", T);
			await page.click("form[data-setup-step='2'] button[type='submit']");
			await page.waitForSelector("form[data-setup-step='3'] [data-setup-github]", T);
			await page.click("text=Install GitHub App");
			await page.waitForURL((u) => u.pathname === "/setup" && !u.search, T);
			await page.waitForSelector("form[data-setup-step='3'] [data-setup-github]", T);
			// The stand-in GitHub hands back the installation Northport already owns, so this org is told it is taken.
			await page.waitForSelector("text=/GitHub App installed|already linked to another organization/", T);
			expect(await page.evaluate(() => sessionStorage.getItem("yard.setup.step"))).toBeNull();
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
