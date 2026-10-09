import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey } from "./helpers.ts";

/**
 * A project's Apps tab (docs/hoster.md) without a hoster: the empty state, an
 * app added to the workspace from elsewhere showing up live in two open tabs,
 * a project-only app and its promotion, and the team-app sign-in page
 * refusing a host that is not an app of yours. Starting apps needs a hoster;
 * that is covered by apps/runner/src/apps.test.ts.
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
		"the Apps tab: empty, then a workspace app arrives live in every open tab, and nothing can start without a hoster",
		journey("apps-live", () => [alex, hannah], async () => {
			for (const page of [alex, hannah]) {
				await page.locator("[data-apps-view][data-apps-loaded='true']").waitFor(T);
				await page.locator("[data-apps-empty]").waitFor(T);
			}
			await alex.locator("[data-apps-blocked]").waitFor(T);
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
		"the team-app sign-in page refuses an address that is not one of your apps",
		journey("apps-open", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}/open-app?url=${encodeURIComponent("https://web-nope-atlas.preview.example.net/")}`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-page='open-app'][data-open-app-state='error']").waitFor(T);
		}),
		30_000,
	);
});
