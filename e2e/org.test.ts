import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, snapshotFailure, startE2E, until, verifyEmail } from "./harness.ts";
import { keepShot, toast } from "./helpers.ts";

/**
 * Organization settings and pages around them: a workspace's own history remote, who may join (email domains),
 * retention, the Usage tab, archived workspaces viewed read-only and recovered, the Runners panel following a runner
 * live, and the account pages in the settings layout. The runner tests go last: they take the runner away and give it a
 * new token.
 */
let e2e: E2E;
let org: string;
const pages: Page[] = [];
beforeAll(async () => {
	e2e = await startE2E();
	org = e2e.seeded.org.slug;
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 15_000 };
const PASSWORD = "a long enough password";

async function open(who: "alex" | "hannah" | "sam" | null, path: string, viewport?: { width: number; height: number }): Promise<Page> {
	const page = await e2e.open(who, path, viewport);
	pages.push(page);
	return page;
}

interface Ws {
	id: string;
	slug: string;
	name: string;
	status: string;
	historyRemote: string | null;
}

/** A workspace on the live runner, set up, then archived. */
async function archivedWorkspace(name: string): Promise<Ws> {
	const created = await e2e.api<Ws>("alex", "/v1/orgs/:org/workspaces", { json: { name, runnerId: e2e.seeded.runners.online.id } });
	await until(`${name} to be set up`, () => e2e.api<Ws>("alex", `/v1/workspaces/${created.id}`), (w) => w.status === "ready", 60_000);
	return e2e.api<Ws>("alex", `/v1/workspaces/${created.id}/archive`, { method: "POST" });
}

/** A new person, signed up through the API; the cookie for a browser context. */
async function signUp(email: string, name: string): Promise<string> {
	const res = await fetch(`${e2e.apiUrl}/v1/auth/signup`, { method: "POST", headers: { origin: e2e.baseUrl, "content-type": "application/json" }, body: JSON.stringify({ email, name, password: PASSWORD }) });
	if (!res.ok) throw new Error(`signup ${res.status} ${await res.text()}`);
	const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
	await verifyEmail(e2e, email, cookie);
	return cookie;
}

describe("organization", () => {
	test("a workspace pushes its history to a remote of its own, set in its General settings", async () => {
		const ws = e2e.seeded.workspace!;
		const page = await open("alex", `/:org/w/:workspace?settings=general`);
		try {
			const dialog = page.locator("[data-dialog='workspace-settings']");
			// There is nothing to type an address into: the remote is picked from the organization's GitHub repositories.
			await dialog.locator("[data-history-remote='none']").waitFor(T);
			expect(await dialog.locator("[data-history-remote] input").count()).toBe(0);
			await dialog.locator("[data-history-remote] button:has-text('Choose repository')").click();
			const search = page.getByRole("combobox", { name: "Search repositories" });
			await search.waitFor(T);
			await page.waitForSelector("[data-repo-option='northport/atlas']", T);
			await search.fill("billing");
			await page.waitForSelector("[data-repo-option='northport/atlas']", { state: "detached", ...T });
			await page.click("[data-repo-option='northport/billing-api']");
			await dialog.locator("[data-history-remote='github'] [data-history-remote-name]:text-is('northport/billing-api')").waitFor(T);
			await dialog.locator("button:has-text('Save')").click();
			// Saved as the repository's https address on the (stand-in) GitHub, which is what the history mirror pushes to.
			const saved = await until("the remote to be saved", () => e2e.api<Ws>("alex", `/v1/workspaces/${ws.id}`), (w) => !!w.historyRemote);
			expect(saved.historyRemote).toMatch(/^https:\/\/[^/]+\/northport\/billing-api\.git$/);

			// A remote from before the picker (any https address) is shown as it is, and can only be removed.
			await e2e.api("alex", `/v1/workspaces/${ws.id}`, { method: "PATCH", json: { historyRemote: "https://git.example.com/northport/asset-history.git" } });
			await page.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/w/${ws.slug}?settings=general`);
			const custom = dialog.locator("[data-history-remote='custom']");
			await custom.waitFor(T);
			expect(await custom.innerText()).toContain("Custom remote");
			expect(await custom.innerText()).toContain("https://git.example.com/northport/asset-history.git");
			await custom.locator("button:has-text('Remove')").click();
			await dialog.locator("[data-history-remote='none']").waitFor(T);
			await dialog.locator("button:has-text('Save')").click();
			await until("the remote to be removed", () => e2e.api<Ws>("alex", `/v1/workspaces/${ws.id}`), (w) => w.historyRemote === null);
			// It belongs to this workspace only: the organization's storage settings no longer have one.
			const storage = await open("alex", "/:org/settings/storage");
			await storage.waitForSelector("[data-history-remote-note]", T);
			expect(await storage.locator("input[placeholder*='yard-history']").count()).toBe(0);
			await e2e.api("alex", `/v1/workspaces/${ws.id}`, { method: "PATCH", json: { historyRemote: null } });
		} catch (err) {
			await snapshotFailure("org-history-remote", [page]);
			throw err;
		}
	}, 90_000);

	test("allowed email domains: an invite outside them is refused inline, and so is accepting one", async () => {
		const page = await open("alex", "/:org/settings/members");
		try {
			await page.waitForSelector("[data-allowed-domains]", T);
			await page.fill("input[name='allowed-domains-input']", "@Northport.dev");
			await page.click("[data-allowed-domains] button:has-text('Add domain')");
			await page.waitForSelector("[data-allowed-domains] [data-chip='northport.dev']", T);
			await until("the domain to be saved", () => e2e.api<{ allowedEmailDomains: string[] }>("alex", "/v1/orgs/:org"), (o) => o.allowedEmailDomains.join() === "northport.dev");

			// Inviting someone else: said before sending, and the API's refusal under the field.
			await page.fill("input[name='invite-email']", "jo@gmail.com");
			await page.waitForSelector("text=@gmail.com is not an allowed domain", T);
			await page.click("form:has(input[name='invite-email']) button[type='submit']");
			await page.waitForSelector("form:has(input[name='invite-email']) >> text=only accepts addresses at @northport.dev", T);

			// A link made before still opens, but someone at another domain cannot use it.
			const link = await e2e.api<{ url: string }>("alex", "/v1/orgs/:org/invites", { json: { role: "member" } });
			const cookie = await signUp("lee@elsewhere.dev", "Lee Park");
			const context = await e2e.browser.newContext({ viewport: { width: 1440, height: 900 } });
			const [name, value] = cookie.split("=");
			await context.addCookies([{ name: name!, value: value!, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
			// Public pages ask for the session only in a browser that has signed in before.
			await context.addInitScript(() => localStorage.setItem("yard:session", "1"));
			const lee = await context.newPage();
			pages.push(lee);
			await lee.goto(`${e2e.baseUrl}${new URL(link.url).pathname}`);
			await lee.getByRole("button", { name: "Join Northport" }).click();
			await lee.waitForSelector("[data-invite-refused='domain'] >> text=lee@elsewhere.dev cannot join Northport", T);

			// Taking the domain off lets anyone invited join again.
			await page.click("[data-chip='northport.dev'] button[aria-label='Remove @northport.dev']");
			await page.waitForSelector("[data-allowed-domains] >> text=Anyone you invite can join", T);
			expect((await e2e.api<{ allowedEmailDomains: string[] }>("alex", "/v1/orgs/:org")).allowedEmailDomains).toEqual([]);
		} catch (err) {
			await snapshotFailure("org-domains", pages.slice(-2));
			throw err;
		} finally {
			await e2e.api("alex", "/v1/orgs/:org", { method: "PATCH", json: { allowedEmailDomains: [] } }).catch(() => {});
		}
	}, 90_000);

	test("retention can be set to 7 days", async () => {
		const page = await open("alex", "/:org/settings/storage");
		try {
			await page.getByRole("combobox", { name: "Retention" }).click();
			const labels = await page.getByRole("option").allInnerTexts();
			expect(labels.map((l) => l.replace("✓", "").trim())).toEqual(["3 days", "7 days", "14 days", "30 days", "90 days", "1 year", "Forever"]);
			await page.getByRole("option", { name: "7 days" }).click();
			await toast(page, "Retention updated").waitFor(T);
			expect((await e2e.api<{ retentionDays: number }>("alex", "/v1/orgs/:org")).retentionDays).toBe(7);
		} catch (err) {
			await snapshotFailure("org-retention", [page]);
			throw err;
		}
	}, 60_000);

	test("the Usage tab lists every container, with what the test runner can measure", async () => {
		const page = await open("alex", "/:org/settings/usage");
		try {
			await page.waitForSelector("[data-page='settings-usage'] [data-usage-totals] [data-stat='Runners online']", T);
			await page.waitForSelector(`[data-usage-table] tr[data-usage-container^='${e2e.seeded.workspace!.id}:']`, T);
			// The test stack's runner works without containers: disk only, and the page says why.
			await page.waitForSelector("[data-usage-unsupported]", T);
			const href = await page.locator("[data-usage-table] a", { hasText: "Asset library" }).first().getAttribute("href");
			expect(href).toBe(`/${org}/w/${e2e.seeded.workspace!.slug}?settings=resources`);
			// Members do not see it.
			const hannah = await open("hannah", "/:org/settings/usage");
			await hannah.waitForSelector("text=Only admins can see what the organization's workspaces use", T);
			expect(await hannah.locator("[data-dialog='org-settings'] [data-tab='usage']").count()).toBe(1);
			const members = await open("hannah", "/:org/settings/members");
			await members.waitForSelector("[data-page='settings-members']", T);
			expect(await members.locator("[data-dialog='org-settings'] [data-tab='members']").count()).toBe(1);
			expect(await members.locator("[data-dialog='org-settings'] [data-tab='usage']").count()).toBe(0);
		} catch (err) {
			await snapshotFailure("org-usage", pages.slice(-3));
			throw err;
		}
	}, 60_000);

	test("an archived workspace opens read-only from its stored copy, and Recover brings it back", async () => {
		const ws = await archivedWorkspace("Old notes");
		const page = await open("alex", `/:org`);
		try {
			await page.click("details[data-archived] > summary");
			const row = page.locator(`[data-archived='${ws.slug}']`);
			await row.waitFor(T);

			// The test stack has no bucket: without a stored copy the page says so and offers Recover only.
			await row.getByRole("link", { name: "View" }).click();
			await page.waitForSelector("[data-archived-view='empty'] >> text=Nothing to view", T);
			expect(await page.locator("[data-panel='terminal'], [data-chat-window], [aria-label='Workspace settings']").count()).toBe(0);

			// With a stored copy (served here in place of the bucket), the canvas shows, read-only.
			const snapshot = {
				version: 1,
				docId: `ws:${ws.id}`,
				updatedAt: new Date().toISOString(),
				blocks: [{ id: "kept-link", type: "link", x: 200, y: 160, w: 280, title: "Kept from before", url: "https://example.com/kept" }],
				notes: {},
				spec: null,
			};
			await page.route(`**/v1/workspaces/${ws.id}/snapshot**`, (route) => route.fulfill({ json: { url: `${e2e.baseUrl}/__archived-snapshot.json`, lastSyncedAt: snapshot.updatedAt } }));
			await page.route("**/__archived-snapshot.json", (route) => route.fulfill({ json: snapshot }));
			await page.reload();
			await page.waitForSelector("[data-archived-view='canvas'] [data-bid='kept-link']", T);
			await page.waitForSelector("[data-archived-banner] >> text=Archived, read-only", T);
			expect(await page.locator("[data-tool='add']").isDisabled()).toBe(true);
			await page.unroute(`**/v1/workspaces/${ws.id}/snapshot**`);

			// One runner is online, so Recover goes straight to it; the page follows the workspace to ready.
			await page.click("[data-archived-banner] button:has-text('Recover')");
			await page.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 60_000 });
			// The canvas can sync a moment before the row says ready.
			await until("the recovered workspace to be ready", () => e2e.api<Ws>("alex", `/v1/workspaces/${ws.id}`), (w) => w.status === "ready", 30_000);
		} catch (err) {
			await snapshotFailure("org-archived-view", [page]);
			throw err;
		}
	}, 150_000);

	test("Recover on the workspaces list: the card follows the workspace back to ready", async () => {
		const ws = await archivedWorkspace("Launch plan");
		const page = await open("alex", `/:org`);
		try {
			await page.click("details[data-archived] > summary");
			await page.locator(`[data-archived='${ws.slug}']`).getByRole("button", { name: "Recover" }).click();
			await page.waitForSelector(`[data-workspace='${ws.slug}']`, T);
			await page.waitForSelector(`[data-workspace='${ws.slug}'][data-status='ready']`, { timeout: 60_000 });
			expect(await page.locator(`[data-archived='${ws.slug}']`).count()).toBe(0);
		} catch (err) {
			await snapshotFailure("org-archived-recover", [page]);
			throw err;
		}
	}, 150_000);

	test("the home lists workspaces as rows, and a project ready for review shows under Needs you with its icon and a verb", async () => {
		const page = await open("alex", `/${org}`);
		try {
			const row = page.locator(`[data-workspace-grid] [data-workspace='${e2e.seeded.workspace!.slug}']`);
			await row.waitFor(T);
			expect(await row.locator("a > span").count()).toBeGreaterThanOrEqual(4);
			// Each row says how many repositories the workspace has.
			expect(await row.locator("[data-workspace-repos]").innerText()).toMatch(/^(No repositories|\d+ repositor(y|ies))$/);
			// The seeded project is a draft whose spec waits for review: Needs you lists it, as the workspace's Home does.
			const project = e2e.seeded.container!;
			const draft = page.locator(`[data-needs-you-row='${project.slug}']`);
			await draft.waitFor(T);
			expect(await draft.innerText()).toContain("Spec waits for review");

			// The project's work finishes: it is ready for review.
			await e2e.api("alex", `/v1/containers/${project.id}/start`, { json: {} });
			await until("the work is done", () => e2e.api<{ status: string }>("alex", `/v1/containers/${project.id}`).then((c) => c.status), (s) => s === "done", 120_000);
			await page.reload({ waitUntil: "domcontentloaded" });
			const needs = page.locator(`[data-needs-you-row='${project.slug}']`);
			await needs.waitFor(T);
			const text = await needs.innerText();
			expect(text).toContain("Ready to review");
			expect(await needs.locator("svg").count()).toBeGreaterThanOrEqual(2);
			await needs.getByRole("link", { name: "Review", exact: true }).waitFor(T);
		} catch (err) {
			await snapshotFailure("org-home-needs-you", [page]);
			throw err;
		}
	}, 180_000);

	test("Account settings are a dialog with a tab per section; old account links land on their tab", async () => {
		const page = await open("alex", "/account");
		try {
			// `/account` opens the dialog over the dashboard.
			await page.waitForSelector("[data-dialog='account-settings'] [data-account-section='profile'] input[name='name']", T);
			await page.waitForURL(/\/northport\?account=profile$/, T);
			for (const name of ["Profile", "Appearance", "Security", "Email", "Agents", "GitHub", "Integrations", "API keys"]) expect(await page.locator("[data-dialog='account-settings']").getByRole("tab", { name, exact: true }).count()).toBe(1);
			await page.locator("[data-dialog='account-settings']").getByRole("tab", { name: "Security" }).click();
			await page.waitForURL(/account=security$/, T);
			await page.waitForSelector("[data-account-section='security'] [data-totp]", T);
			await page.goto(`${e2e.baseUrl}/account#agents`);
			await page.waitForURL(/account=agents$/, T);
			await page.waitForSelector("[data-account-section='agents'] [data-agent-list]", T);
			await page.goto(`${e2e.baseUrl}/account/github`);
			await page.waitForURL(/account=github$/, T);
			await page.waitForSelector("[data-account-section='github'] >> text=@alexkim", T);
			// From the account menu of any page: the dialog opens over it.
			await page.goto(`${e2e.baseUrl}/northport`);
			await page.locator("[data-page='workspaces']").waitFor(T);
			await page.locator("[data-account-menu]").first().click();
			await page.locator("[data-account-item='profile']").click();
			await page.waitForURL(/\/northport\?account=profile$/, T);
			await page.locator("[data-dialog='account-settings']").getByRole("button", { name: "Close account settings" }).click();
			await page.waitForURL(/\/northport$/, T);
		} catch (err) {
			await snapshotFailure("org-account-layout", [page]);
			throw err;
		}
	}, 60_000);

	test("the Runners panel follows a runner going offline and coming back, without a reload", async () => {
		// The old Runners page opens the panel over the organization's home.
		const page = await open("alex", "/:org/runners");
		await page.waitForURL(new RegExp(`/${org}\\?runners$`), T);
		const row = page.locator("[data-runners-panel] [data-runner-list] [data-runner='northport-gpu-01']");
		const state = (online: boolean) => page.locator(`[data-runners-panel] [data-runner-list] [data-runner='northport-gpu-01'][data-online='${online}']`);
		try {
			await state(true).waitFor(T);
			await page.evaluate(() => ((window as unknown as { __kept: boolean }).__kept = true));
			const started = Date.now();
			await e2e.stack.runner.stop();
			await state(false).waitFor(T);
			// The event, not the five-second poll.
			expect(Date.now() - started).toBeLessThan(4500);
			await until("the row says when it was seen", () => row.innerText(), (text) => /Seen (just now|\d+m ago)/.test(text));
			await e2e.stack.runner.start();
			await state(true).waitFor({ timeout: 30_000 });
			expect(await page.evaluate(() => (window as unknown as { __kept?: boolean }).__kept)).toBe(true);
		} catch (err) {
			await snapshotFailure("org-runners-live", [page]);
			throw err;
		} finally {
			await e2e.stack.runner.start().catch(() => {});
		}
	}, 90_000);

	test("updating a busy runner from the Runners panel lists what runs, with links to its chats, and offers Update when idle (cancelled again) or Stop and update; an older runner says it cannot list it; the admin page opens the same dialog", async () => {
		const runner = { id: e2e.seeded.runners.online.id, name: "northport-gpu-01" };
		const ws = { id: "ws_busy", name: "Asset library", slug: "asset-library" };
		const minutes = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
		const work = [
			{ kind: "turn", workspace: { id: ws.id, name: ws.name, slug: ws.slug }, project: { id: "ctr_1", slug: "fix-login", title: "Fix the login" }, chatId: "cht_1", since: minutes(4) },
			{ kind: "cli", workspace: { id: ws.id, name: ws.name, slug: ws.slug }, project: null, chatId: null, since: minutes(0) },
		];
		const busy = (extra: object) => ({ work, hidden: 1, listed: true, whenIdle: true, version: "0.30.0", ...extra });
		let pending = false;
		let listed: { id: string }[] = [];
		let old = false;
		const bodies: Record<string, unknown>[] = [];
		const page = await open("alex", "/:org?runners");
		try {
			// A newer build than the runner's, so it has an Update button; the list says whether it waits to update.
			await page.route("**/v1/runner/releases", async (route) => {
				const json = await (await route.fetch()).json();
				await route.fulfill({ json: { ...json, latest: { ...(json.latest ?? {}), version: "9.0.0" } } });
			});
			await page.route(/\/v1\/orgs\/[^/]+\/runners(\?.*)?$/, async (route) => {
				const json = await (await route.fetch()).json();
				listed = json.runners;
				await route.fulfill({ json: { runners: json.runners.map((r: { id: string }) => (r.id === runner.id ? { ...r, updatePending: pending } : r)) } });
			});
			await page.route(`**/v1/orgs/*/runners/${runner.id}/busy`, (route) => route.fulfill({ json: old ? { work: [], hidden: 0, listed: false, whenIdle: false, version: "0.26.0" } : busy({}) }));
			await page.route(`**/v1/orgs/*/runners/${runner.id}/update`, async (route) => {
				const body = route.request().postDataJSON() as { force?: boolean; whenIdle?: boolean };
				bodies.push(body);
				if (body.whenIdle) return void (pending = true), route.fulfill({ json: { pending: true } });
				if (body.force) return route.fulfill({ json: { from: "0.26.0", to: "9.0.0", restart: "service" } });
				return route.fulfill({ status: 409, json: { error: "A command or an agent turn is running on this runner. Try again when it is idle.", code: "runner_busy", ...(old ? { work: [], hidden: 0, listed: false, whenIdle: false, version: "0.26.0" } : busy({})) } });
			});
			await page.route(`**/v1/orgs/*/runners/${runner.id}/cancel-update`, async (route) => {
				pending = false;
				await route.fulfill({ json: { ...listed.find((r) => r.id === runner.id), updatePending: false } });
			});
			await page.reload();
			const row = page.locator(`[data-runners-panel] [data-runner='${runner.name}']`);
			await row.getByRole("button", { name: "Update", exact: true }).waitFor(T);

			// What runs, each with what it is and for how long; the project's chat is a link.
			await row.getByRole("button", { name: "Update", exact: true }).click();
			const dialog = page.locator("[data-runner-update-dialog]");
			await dialog.waitFor(T);
			expect(await dialog.locator("[data-runner-busy-row]").count()).toBe(2);
			expect(await dialog.locator("[data-runner-busy-row='Agent turn']").innerText()).toContain("Fix the login");
			expect(await dialog.locator("[data-runner-busy-row='Agent turn']").innerText()).toContain("for 4 min");
			expect(await dialog.locator("[data-runner-busy-link]").getAttribute("href")).toBe(`/${org}/w/${ws.slug}/c/fix-login`);
			expect(await dialog.locator("[data-runner-busy-row='Terminal']").innerText()).toContain(ws.name);
			await dialog.locator("[data-runner-busy-hidden]").waitFor(T);
			expect(await dialog.innerText()).not.toContain("Try again when it is idle");
			await keepShot(page, "runner-update-dialog");
			await page.setViewportSize({ width: 390, height: 844 });
			await keepShot(page, "runner-update-dialog-phone");
			await page.setViewportSize({ width: 1440, height: 900 });

			// Update when idle answers at once; the runner waits, and the wait can be cancelled.
			await dialog.locator("button:has-text('Update when idle')").click();
			await dialog.waitFor({ state: "detached", ...T });
			expect(bodies.at(-1)).toEqual({ force: false, whenIdle: true });
			await row.locator("text=Updates to 9.0.0 when idle").waitFor(T);
			await row.locator("button:has-text('Cancel update')").click();
			await row.getByRole("button", { name: "Update", exact: true }).waitFor(T);

			// A runner too old to say what runs: no empty list, only Stop and update.
			old = true;
			await row.getByRole("button", { name: "Update", exact: true }).click();
			await dialog.waitFor(T);
			expect(await dialog.locator("[data-confirm-body]").innerText()).toContain("This runner (v0.26.0) can't say what is running");
			expect(await dialog.locator("[data-runner-busy-list]").count()).toBe(0);
			expect(await dialog.locator("button:has-text('Update when idle')").count()).toBe(0);
			await keepShot(page, "runner-update-dialog-old");
			await dialog.locator("button:has-text('Stop and update')").click();
			await dialog.waitFor({ state: "detached", ...T });
			expect(bodies.at(-1)).toEqual({ force: true, whenIdle: false });
			old = false;

			// The instance admin page: a busy runner opens the same dialog, from the 409's list, not the raw message.
			await page.route(`**/v1/admin/runners/${runner.id}/update`, (route) => {
				const body = route.request().postDataJSON() as { force?: boolean; whenIdle?: boolean };
				bodies.push(body);
				if (body.whenIdle) return route.fulfill({ json: { pending: true } });
				return route.fulfill({ status: 409, json: { error: "A command or an agent turn is running on this runner. Try again when it is idle.", code: "runner_busy", ...busy({}) } });
			});
			// Alex becomes the instance's admin with the code the API prints (it runs in this process).
			const log = spyOn(console, "log").mockImplementation(() => {});
			try {
				await e2e.api("alex", "/v1/admin/claim/request", { json: {} });
				const code = log.mock.calls.map((call) => String(call[0])).find((line) => line.startsWith("admin claim code for"))!.match(/(\d{4}-\d{4})/)![1]!;
				await e2e.api("alex", "/v1/admin/claim", { json: { code } });
			} finally {
				log.mockRestore();
			}
			await page.goto(`${e2e.baseUrl}/admin/runners`);
			const adminRow = page.locator("[data-admin-runners] [data-runner]", { hasText: runner.name }).first();
			await adminRow.getByRole("button", { name: "Update", exact: true }).click();
			await dialog.waitFor(T);
			expect(await dialog.locator("[data-runner-busy-row]").count()).toBe(2);
			expect(await page.locator("text=Try again when it is idle").count()).toBe(0);
			await dialog.locator("button:has-text('Update when idle')").click();
			await dialog.waitFor({ state: "detached", ...T });
			expect(bodies.at(-1)).toEqual({ force: false, whenIdle: true });
		} catch (err) {
			await snapshotFailure("org-runner-update-dialog", [page]);
			throw err;
		}
	}, 90_000);

	test("a runner registered with a setup token opens on its setup steps until a machine connects, and its settings rotate its token: offline it shows the command, online the runner takes it", async () => {
		// Registered with a setup token, as the API still allows (an official runner, an older client): no machine yet.
		await e2e.api("alex", "/v1/orgs/:org/runners", { json: { name: "build-box-02" } });
		const page = await open("alex", "/:org?runners");
		const rowLink = (runner: string) => page.locator(`[data-runners-panel] [data-runner='${runner}'] a`).first();
		try {
			await page.waitForSelector("[data-runners-panel] [data-runner-list] [data-runner='build-box-02']", T);
			// Until a machine has connected, its settings open on the setup steps, setup token included.
			await rowLink("build-box-02").click();
			await page.waitForURL(/[?&]runner=/, T);
			await page.waitForSelector("[role='dialog']:has([data-runner-setup]) >> text=Set up build-box-02", T);
			await page.waitForSelector("[data-runner-command]", T);
			// The steps of the platform, and the waiting step that has seen nothing from the machine yet.
			const steps = () => page.locator("[data-runner-step]").evaluateAll((els) => els.map((el) => el.getAttribute("data-runner-step")));
			// Single runner machine first: install a runner. Nothing about add-org there.
			await page.waitForSelector("[data-runner-machine='single'] >> text=This machine has no Yard runner yet", T);
			if ((await steps()).includes("command")) await page.click('[data-runner-command] >> text="Terminal"');
			expect(await steps()).toEqual(["needs", "docker", "install", "second-runner", "wait"]);
			await page.waitForSelector("[data-runner-wait='waiting'] >> text=Waiting for the installer to check the token", T);
			for (const label of ["Terminal", "PowerShell", "CLI", "Docker Compose"]) await page.waitForSelector(`[data-runner-command] >> text="${label}"`, T);
			await keepShot(page, "runner-register-single");
			// Compose: leave RUNNER_DATA_DIR unset, and what a further runner on the server needs, in one step.
			await page.click('[data-runner-command] >> text="Docker Compose"');
			await page.waitForSelector("[data-runner-step='compose-env'] >> text=Leave RUNNER_DATA_DIR unset", T);
			await page.waitForSelector("[data-runner-step='second-runner'] >> text=Advanced: a second runner on this server", T);
			// Multi runner machine: the runner that is there serves this org too, with the org's real id.
			await page.click('[data-runner-command] >> text="Multi runner machine"');
			expect(await steps()).toEqual(["add-org", "add-org-again", "check", "wait"]);
			expect(await page.locator("[data-runner-step='add-org'] code").innerText()).toMatch(/^docker compose -f runner-compose\.yml run --rm yard-runner add-org org_\S+ yrs_\S+$/);
			await page.click('[data-runner-command] >> text="CLI"');
			expect(await page.locator("[data-runner-step='add-org'] code").innerText()).toMatch(/^yard runner add-org org_\S+ yrs_\S+$/);
			expect(await page.locator('[data-runner-command] >> text="PowerShell"').count()).toBe(0);
			await keepShot(page, "runner-register-multi");
			await page.click('[data-runner-command] >> text="Single runner machine"');
			// The installer asks for nothing; the setup token is in the command that starts the runner.
			await page.click('[data-runner-command] >> text="Terminal"');
			expect(await page.locator("[data-runner-setup] [data-runner-step='install'] code").first().innerText()).not.toContain("yrs_");
			await page.click('[data-runner-command] >> text="CLI"');
			expect(await page.locator("[data-runner-setup] [data-runner-step='command'] code").first().innerText()).toMatch(/^yard runner up --api \S+ --token yrs_\S+$/);
			await page.click('[data-runner-command] >> text="Terminal"');
			await page.click("[role='dialog'] button:has-text('Done')");
			// Done closes the settings; the panel stays.
			await page.waitForURL((url) => !url.searchParams.has("runner") && url.searchParams.has("runners"), T);

			const rotate = async (runner: string, setUp = false) => {
				await rowLink(runner).click();
				if (setUp) await page.click("[role='dialog']:has([data-runner-setup]) button:has-text('Settings')");
				await page.click("#runner-settings-tab-security");
				await page.click("[data-runner-settings-tab='security'] button:has-text('Rotate token')");
				const confirm = page.locator("[role='dialog']:has-text('Rotate the token of')");
				await confirm.waitFor(T);
				const text = await confirm.innerText();
				await confirm.locator("button:has-text('Rotate token')").click();
				return text;
			};

			// Offline: the old token stops working, and the dialog sets the machine up again with a new setup token.
			expect(await rotate("yard-server-01", true)).toContain("is offline");
			await page.waitForSelector("[role='dialog']:has([data-runner-setup]) >> text=Reconnect yard-server-01", T);
			const command = await page.locator("[data-runner-setup] [data-runner-step='command'] code").first().innerText();
			expect(command).toMatch(/^yard runner up --api \S+ --token yrs_\S+$/);
			// The same two tabs: on a multi runner machine, add-org with the new setup token replaces the old one.
			await page.click('[data-runner-setup] >> text="Multi runner machine"');
			expect(await page.locator("[data-runner-setup] [data-runner-step='add-org'] code").innerText()).toMatch(/^yard runner add-org org_\S+ yrs_\S+$/);
			await keepShot(page, "runner-reconnect-multi");
			await page.click('[data-runner-setup] >> text="Single runner machine"');
			await page.click("[role='dialog'] button:has-text('Done')");

			// Online: the runner saves the new token over its link and stays connected. The new token shows in place, on the tab.
			expect(await rotate("northport-gpu-01")).toContain("is online");
			await page.waitForSelector("[data-runner-settings-tab='security'] [data-runner-rotated='delivered'] >> text=northport-gpu-01 saved the new token", T);
			await page.waitForSelector("[data-runner-settings-footer] >> text=The old token no longer works", T);
			await page.click("[role='dialog'] button:has-text('Done')");
			await page.waitForSelector("[data-runner='northport-gpu-01'][data-online='true']", T);
			const info = await e2e.api<{ runners: { name: string; online: boolean }[] }>("alex", "/v1/orgs/:org/runners");
			expect(info.runners.find((r) => r.name === "northport-gpu-01")?.online).toBe(true);
		} catch (err) {
			await snapshotFailure("org-runners-rotate", [page]);
			throw err;
		}
	}, 90_000);
});

test("none of these pages logged an error", () => {
	// 4xx answers the pages handle on purpose (a refused invite) are logged by the browser as failed resources.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
