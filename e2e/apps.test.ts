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

describe("apps", () => {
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
});
