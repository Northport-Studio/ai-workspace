import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey } from "./helpers.ts";

/**
 * A project's Apps tab (docs/hosting.md) without a runner that hosts: the
 * empty state and why nothing can start, an app added to the workspace from
 * elsewhere showing up live in two open tabs, a project-only app and its
 * promotion, the team-app sign-in page refusing a host that is not an app of
 * yours, and a runner's Hosting settings with the DNS records of its domain.
 * "Set up apps" (a project's empty Apps view) and "Set up with the agent" (the workspace's Apps page, e2e/apps-page.test.ts
 * has the page itself) each start a workspace chat of their own: the scripted agent proposes two
 * apps, which the chat shows as one card; "Configure apps" opens the dialog where one is edited and
 * saved to the workspace, the other to the project, which then says it has an app of its own until
 * it is promoted.
 * Starting apps needs Docker on a runner; that is covered by
 * apps/runner/src/apps.test.ts and apps/runner/src/hosting-edge.test.ts.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let project: { id: string; slug: string };
let workspaceId: string;

const T = { timeout: 15_000 };
const appsUrl = () => e2e.path(`/:org/w/:workspace/c/${project.slug}?tab=apps`);
const row = (page: Page, ref: string) => page.locator(`[data-app-row="${ref}"]`);

beforeAll(async () => {
	e2e = await startE2E();
	project = e2e.seeded.container!;
	workspaceId = e2e.seeded.workspace!.id;
	alex = await e2e.open("alex", appsUrl());
	hannah = await e2e.open("hannah", appsUrl());
	// The chat floats over the page's right side, where each app row has its buttons: minimised to its bar, it leaves them free.
	for (const page of [alex, hannah]) {
		await page.locator("[data-chat-window='open'] [data-chat-header]").getByRole("button", { name: "Minimise chat" }).click();
		await page.locator("[data-chat-window='minimised']").waitFor({ timeout: 20_000 });
	}
}, 120_000);
afterAll(() => e2e?.stop());

const web = { kind: "service", workdir: "apps/web", start: "bun run preview", ports: [{ port: 3000 }] };
/** The one card the chat has for a setup's apps (the latest setup's), and the dialog it opens. */
const SIDEBAR = "[data-sidebar='right'], [data-chat]";
const appsCard = (page: Page) => page.locator("[data-chat-action-kind='app']:not(.hidden)").last();
const dialog = (page: Page) => page.locator("[data-app-proposals-dialog]");
const item = (page: Page, name: string) => dialog(page).locator(`[data-app-proposals-item='${name}']`);
const itemIs = (page: Page, name: string, state: string, timeout = 15_000) => dialog(page).locator(`[data-app-proposals-item='${name}'][data-app-proposals-item-state='${state}']`).waitFor({ timeout });
/** The app shown in the dialog. */
const shown = (page: Page, ref: string) => dialog(page).locator(`[data-app-proposals-detail] [data-app-proposal='${ref}']`);
async function configure(page: Page, timeout = 60_000): Promise<void> {
	await appsCard(page).locator("[data-chat-action='review']").click({ timeout });
	await dialog(page).waitFor(T);
}
const configs = async () => (await e2e.api<{ configs: { name: string; spec: { ports: { port: number }[] } }[] }>("alex", `/v1/workspaces/${workspaceId}/apps`)).configs;
const projectCount = async () => (await e2e.api<{ containers: unknown[] }>("alex", `/v1/workspaces/${workspaceId}/containers`)).containers.length;
/** The chat window back to its bar, so it leaves the app rows' buttons free. */
async function minimiseChat(page: Page): Promise<void> {
	const open = page.locator("[data-chat-window='open'] [data-chat-header]");
	if (await open.count()) await open.getByRole("button", { name: "Minimise chat" }).click();
	await page.locator("[data-chat-window='minimised']").waitFor({ timeout: 20_000 });
}

describe("apps", () => {
	test(
		"Set up apps from a project asks in a workspace chat; the apps are one card, edited and confirmed in a dialog, to the workspace and the project",
		journey("apps-setup-project", () => [alex, hannah], async () => {
			await alex.locator("[data-apps-empty]").waitFor(T);
			const before = await projectCount();
			await alex.locator("[data-apps-empty]").getByRole("button", { name: "Set up apps" }).click();
			// The workspace's chat, on the workspace canvas: the project's chat gets nothing.
			await alex.waitForURL((url) => !url.pathname.includes("/c/"), T);
			// However many apps are proposed, the chat has one card for them; they are configured in a dialog.
			await appsCard(alex).getByText("2 apps proposed").waitFor({ timeout: 60_000 });
			expect(await alex.locator("[data-app-proposal]").count()).toBe(0);
			await configure(alex);
			expect(await dialog(alex).locator("[data-app-proposals-item]").count()).toBe(2);
			// It opens at the first app that waits.
			const web = shown(alex, "atlas/web");
			await web.waitFor(T);
			expect(await projectCount()).toBe(before);
			expect(await web.innerText()).toContain("This project");
			// Nothing is saved before Confirm.
			expect((await configs()).map((c) => c.name)).toEqual([]);

			// A bad name is refused on the card, and nothing is sent.
			const detail = dialog(alex).locator("[data-app-proposals-detail]");
			const name = detail.getByLabel("Name", { exact: true }).first();
			await name.fill("Bad Name");
			await detail.getByRole("button", { name: "Confirm", exact: true }).click();
			await detail.locator("[data-app-proposal-error]").waitFor(T);
			expect((await configs()).length).toBe(0);
			await name.fill("web");

			// Edit the port, save to the whole workspace: the edit is what is saved, and the dialog moves on to the next app.
			await detail.locator("[data-app-proposal-port='0']").getByLabel("Port", { exact: true }).fill("3100");
			await detail.getByRole("tab", { name: "Whole workspace" }).click();
			await detail.getByRole("button", { name: "Confirm", exact: true }).click();
			await itemIs(alex, "web", "saved");
			const saved = (await configs()).find((c) => c.name === "web");
			expect(saved?.spec.ports[0]?.port).toBe(3100);

			// The database to this project only.
			await shown(alex, "atlas/db").waitFor(T);
			await detail.getByRole("button", { name: "Confirm", exact: true }).click();
			await itemIs(alex, "db", "saved");
			expect(await detail.innerText()).toContain("Saved to project");
			await dialog(alex).getByRole("button", { name: "Done", exact: true }).click();
			await appsCard(alex).getByText("2 apps saved.").waitFor(T);

			// After a reload, the card and the dialog still say what was saved.
			await alex.reload({ waitUntil: "domcontentloaded" });
			await appsCard(alex).getByText("2 apps saved.").waitFor({ timeout: 30_000 });
			await configure(alex);
			await itemIs(alex, "db", "saved");
			await itemIs(alex, "web", "saved");
			await alex.keyboard.press("Escape");
			await dialog(alex).waitFor({ state: "detached", ...T });
			await minimiseChat(alex);
		}),
		120_000,
	);

	test(
		"a project with apps of its own says so on the Apps link of its header, until they are promoted",
		journey("apps-only-here", () => [alex, hannah], async () => {
			await alex.goto(`${e2e.baseUrl}${appsUrl()}`, { waitUntil: "domcontentloaded" });
			await minimiseChat(alex);
			const banner = alex.locator("[data-apps-project-only]");
			await banner.waitFor(T);
			expect(await banner.innerText()).toContain("1 app only in this project");
			await alex.locator("[data-project-header] [data-view-tab='apps']", { hasText: "Only here" }).waitFor(T);
			expect(await alex.locator("[data-project-header] [data-view-tab='apps']").getAttribute("aria-current")).toBe("page");
			expect(await row(alex, "atlas/db").innerText()).toContain("Only in this project");
			await banner.getByRole("button", { name: "Promote to workspace" }).click();
			await banner.waitFor({ state: "detached", ...T });
			await alex.locator("[data-project-header] [data-view-tab='apps']", { hasText: "Only here" }).waitFor({ state: "detached", ...T });
			// Promoted: every project of the workspace sees it.
			expect((await configs()).map((c) => c.name).sort()).toEqual(["db", "web"]);
			// Back to an empty Apps tab for the journeys below.
			for (const name of ["web", "db"]) await e2e.api("alex", `/v1/workspaces/${workspaceId}/apps/atlas/${name}`, { method: "DELETE" });
			await alex.locator("[data-apps-empty]").waitFor(T);
		}),
		60_000,
	);

	test(
		"the Apps tab: empty, then a workspace app arrives live in every open tab, and nothing can start without a runner that hosts",
		journey("apps-live", () => [alex, hannah], async () => {
			for (const page of [alex, hannah]) {
				await page.locator("[data-apps-view][data-apps-loaded='true']").waitFor(T);
				await page.locator("[data-apps-empty]").waitFor(T);
			}
			await alex.locator("[data-apps-blocked] >> text=Turn on hosting on one of your runners").waitFor(T);
			// Added from elsewhere (another project, the settings, an agent): no reload needed.
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/apps/atlas/web`, { method: "PUT", json: { spec: web } });
			for (const page of [alex, hannah]) await row(page, "atlas/web").waitFor(T);
			expect(await row(alex, "atlas/web").getAttribute("data-app-source")).toBe("workspace");
			const start = row(alex, "atlas/web").getByRole("button", { name: "Start", exact: true });
			expect(await start.isDisabled()).toBe(true);
		}),
		60_000,
	);

	test(
		"a project app stays in its project until promoted",
		journey("apps-promote", () => [alex], async () => {
			await e2e.api("alex", `/v1/containers/${project.id}/apps/config/atlas/worker`, { method: "PUT", json: { spec: { kind: "service", start: "bun run worker", ports: [{ port: 4000 }] } } });
			await row(alex, "atlas/worker").waitFor(T);
			expect(await row(alex, "atlas/worker").getAttribute("data-app-source")).toBe("project");
			await row(alex, "atlas/worker").getByRole("button", { name: "Promote to workspace" }).click();
			await alex.locator('[data-app-row="atlas/worker"][data-app-source="workspace"]').waitFor(T);
			const configs = await e2e.api<{ configs: { name: string }[] }>("alex", `/v1/workspaces/${workspaceId}/apps`);
			expect(configs.configs.map((c) => c.name).sort()).toEqual(["web", "worker"]);
		}),
		60_000,
	);

	test(
		"a runner's Hosting settings: on with a domain, they show its TXT and A records, and it stays pending until Verify sees the record",
		journey("apps-hosting-settings", () => [alex], async () => {
			await e2e.api("alex", "/v1/orgs/:org/runners", { json: { name: "hosting-box" } });
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/runners")}`, { waitUntil: "domcontentloaded" });
			await alex.click("[data-runner='hosting-box'] >> text=Settings", T);
			// It has never connected: the settings open on its setup steps, and "Settings" leads to the tabs.
			await alex.click("[role='dialog']:has([data-runner-setup]) button:has-text('Settings')", T);
			await alex.click("#runner-settings-tab-hosting", T);
			const section = alex.locator("[data-runner-hosting-settings]");
			await section.waitFor(T);
			await section.getByRole("switch", { name: "Turn hosting on" }).click();
			await section.locator("[data-hosting-domain] input").fill("apps.northport.example");
			await section.getByRole("button", { name: "Save hosting" }).click();
			await section.locator("[data-domain-status='pending']").waitFor(T);
			await section.locator("[data-dns-record='TXT'] >> text=_yard-verify.apps.northport.example").waitFor(T);
			expect(await section.locator("[data-dns-record='A']").count()).toBe(2);
			const txt = await section.locator("[data-dns-record='TXT'] code").innerText();
			expect(txt).toMatch(/^yard-verify=[0-9a-f]{32}$/);
			// No such record in DNS: still pending, and it says what it found.
			await section.getByRole("button", { name: "Verify" }).click();
			await section.locator("[data-domain-error]").waitFor(T);
			expect(await section.locator("[data-domain-status]").getAttribute("data-domain-status")).toBe("pending");
			await alex.keyboard.press("Escape");
			await alex.locator("[data-runner='hosting-box'] [data-runner-hosting]").waitFor(T);
		}),
		60_000,
	);

	test(
		"the team-app sign-in page refuses an address that is not one of your apps",
		journey("apps-open", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}/open-app?url=${encodeURIComponent("https://web-nope-atlas.preview.example.net/")}`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-page='open-app'][data-open-app-state='error']").waitFor(T);
		}),
		30_000,
	);

	test(
		"Set up with the agent on the Apps page (a repository's menu) asks in a chat of its own; a skipped app says so after a reload",
		journey("apps-setup-settings", () => [alex], async () => {
			const before = await projectCount();
			// The workspace settings have no Apps tab any more: the workspace's apps are a page of their own.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/apps")}`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-view='apps'][data-apps-loaded='true'] [data-apps-repo='atlas']").waitFor(T);
			await alex.locator("[data-apps-repo='atlas']").getByRole("button", { name: "More for atlas" }).click();
			await alex.locator("[data-repo-command='agent']").click();
			// It stays on the Apps page: the chat opens beside it.
			expect(new URL(alex.url()).pathname.endsWith("/apps")).toBe(true);
			// A chat of its own: the first setup's chat keeps its card, and this one starts in a new tab.
			await alex.waitForFunction((sidebar) => document.querySelectorAll(`:is(${sidebar}) [data-chat-tab][data-chat-tab-mine]`).length === 2, SIDEBAR, { timeout: 30_000 });
			await appsCard(alex).getByText("2 apps proposed").waitFor({ timeout: 60_000 });
			expect(await alex.locator("[data-chat-action-kind='app']:not(.hidden)").count()).toBe(1);
			await configure(alex);
			await item(alex, "db").click();
			const db = shown(alex, "atlas/db");
			// No project named: only the whole workspace is offered.
			expect(await db.innerText()).toContain("Saves to the whole workspace");
			expect(await projectCount()).toBe(before);
			await db.getByRole("button", { name: "Skip", exact: true }).click();
			await itemIs(alex, "db", "skipped");
			await alex.reload({ waitUntil: "domcontentloaded" });
			await configure(alex);
			await itemIs(alex, "db", "skipped", 30_000);
			// Skipped is not saved (web and worker are the journeys' above).
			expect((await configs()).map((c) => c.name)).not.toContain("db");
		}),
		120_000,
	);
});
