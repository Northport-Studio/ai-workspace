import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, sidebarView } from "./helpers.ts";

/**
 * The spec's table of where every existing feature went, walked as a person would: everything from the sidebar, its
 * menus and the tab strip, and each page reached must not be the not-found page.
 */
let e2e: E2E;
let page: Page | undefined;
const T = { timeout: 20_000 };

beforeAll(async () => {
	e2e = await startE2E();
}, 240_000);
afterAll(async () => {
	await e2e?.stop();
});

async function notLost(p: Page): Promise<void> {
	expect(await p.getByRole("heading", { name: /not found|404/i }).count()).toBe(0);
	expect(await p.locator("[data-error-page]").count()).toBe(0);
}

describe("every feature has a place in the new frame", () => {
	test(
		"the switcher, search, More, the account row, Projects' filter, Resources and each page under More",
		journey("walkthrough", () => [page], async () => {
			page = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 });
			const p = page;
			const sidebar = p.locator("[data-sidebar='left']").first();
			await sidebar.waitFor(T);

			// One sidebar and a tab strip: none of the old chrome.
			await p.locator("[data-tab-strip]").waitFor(T);
			for (const gone of ["[data-top-nav]", "[data-workspace-footer]", "[data-canvas-dock]", "[data-work-dock]", "[data-bottom-area]", "[data-rail]"]) expect({ gone, count: await p.locator(gone).count() }).toEqual({ gone, count: 0 });

			// Org and workspace switcher, new workspace, quick start, the runner, its connection.
			await sidebar.locator("[data-context-switcher]").click();
			const panel = p.locator("[data-nav-panel='context']");
			await panel.waitFor(T);
			await panel.locator("[data-nav-action='new']").waitFor(T);
			await panel.locator("[data-nav-action='quick-start']").waitFor(T);
			// The runner's health is in the bottom bar and the runners in the tab strip's pill, not here.
			expect(await panel.locator("[data-runner-card], [data-health-card]").count()).toBe(0);
			await p.keyboard.press("Escape");
			await p.locator("[data-footer-status]").click();
			await p.getByRole("dialog", { name: "Workspace health" }).waitFor(T);
			await p.keyboard.press("Escape");
			await p.locator("[data-tabs-runners] [data-runners-pill]").click();
			await p.locator("[data-runners-panel] [data-runners-workspace] [data-runner='northport-gpu-01']").waitFor(T);
			await p.keyboard.press("Escape");
			await p.locator("[data-runners-panel]").waitFor({ state: "detached", ...T });

			// Search and the palette.
			await sidebar.locator("[data-sidebar-search], button[data-sidebar-search]").first().click();
			await p.locator("[data-palette-item]").first().waitFor(T);
			await p.keyboard.press("Escape");

			// Account row: bell, account panel with theme and sign out.
			await sidebar.locator("[data-sidebar-account] [data-notifications]").first().waitFor(T);
			await sidebar.locator("[data-sidebar-account] [data-account-menu]").click();
			const account = p.locator("[data-account-panel]");
			await account.waitFor(T);
			await account.locator("[data-account-theme]").first().waitFor(T);
			await account.getByRole("menuitem", { name: /sign out/i }).or(account.getByRole("button", { name: /sign out/i })).first().waitFor(T);
			await p.keyboard.press("Escape");

			// The Projects place goes to the Projects page, which holds the closed ones too.
			await sidebarView(p, "projects");
			await sidebar.locator("[data-sidebar-places] [data-sidebar-nav='projects']").click();
			await p.waitForURL(/\/projects$/, T);
			await notLost(p);

			// Files holds every resource; New doc and New sheet are in More in workspace.
			await (await sidebarView(p, "resources")).waitFor(T);
			await sidebar.locator("[data-sidebar-more]").click();
			await p.locator("[data-more-item='new-doc']").waitFor(T);
			await p.locator("[data-more-item='new-canvas']").waitFor(T);
			await p.keyboard.press("Escape");

			// Every page under More opens, on a tab of its own.
			for (const [id, url] of [
				["repositories", /\/repos$/],
				["monitors", /\/monitors/],
				["insights", /\/insights/],
				["apps", /\/apps/],
				["feedback", /\/feedback/],
			] as const) {
				await sidebar.locator("[data-sidebar-more]").click();
				await p.locator(`[data-more-item='${id}']`).click();
				await p.waitForURL(url, T);
				await notLost(p);
			}
			// People and Settings are dialogs.
			await sidebar.locator("[data-sidebar-more]").click();
			await p.locator("[data-more-item='people']").click();
			await p.getByRole("dialog").first().waitFor(T);
			await p.keyboard.press("Escape");
			await sidebar.locator("[data-sidebar-more]").click();
			await p.locator("[data-more-item='settings']").click();
			await p.locator("[data-dialog='workspace-settings']").waitFor(T);
			await p.keyboard.press("Escape");

			// The rest of the addresses a link can name. Uploads is a folder of Files now: its old address opens it there.
			for (const path of ["", "/projects", "/canvases/main", "/conflicts", "/uploads", "/files", "/prototypes"]) {
				await p.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}${path}`, { waitUntil: "domcontentloaded" });
				await sidebar.waitFor(T);
				await notLost(p);
				if (path === "/uploads") {
					await p.waitForURL((url) => url.pathname.endsWith("/files") && url.searchParams.get("dir") === "uploads", T);
					expect(await p.locator("[data-uploads-page]").count()).toBe(0);
				}
			}
		}),
		180_000,
	);

	test(
		"the table's other rows: bell, faces, pins, a project's tabs, chat switcher, fork, goals, and the pages outside the workspace",
		journey("walkthrough-rows", () => [page], async () => {
			page = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 });
			const p = page;
			const base = e2e.path("/:org/w/:workspace");
			const sidebar = p.locator("[data-sidebar='left']").first();
			await sidebar.waitFor(T);
			const go = async (path: string) => {
				await p.goto(`${e2e.baseUrl}${path}`, { waitUntil: "domcontentloaded" });
				await notLost(p);
			};

			// Notifications: the bell, and its panel.
			await sidebar.locator("[data-notifications] button").first().click();
			await p.getByRole("dialog", { name: "Notifications" }).waitFor(T);
			await p.keyboard.press("Escape");

			// Pins: what is pinned to the account is listed under Pinned, in the sidebar and on the Pinned page.
			const container = e2e.seeded.container!;
			const ws = e2e.seeded.workspace!.id;
			await e2e.api("alex", "/v1/auth/me/preferences", { method: "PATCH", json: { pins: { [ws]: [{ kind: "project", id: container.id, label: "Bulk select for assets" }] } } });
			await go(base);
			// Pinned in the sidebar: its count, its rows once unfolded, and All pinned for the Pinned page.
			const pinned = sidebar.locator("[data-nav-kind-section='pinned']");
			if ((await pinned.locator("[data-nav-section-fold='pinned']").getAttribute("aria-expanded")) === "false") await pinned.locator("[data-nav-section-fold='pinned']").click();
			await pinned.locator(`[data-nav-doc='${container.id}']`).waitFor(T);
			await pinned.locator("[data-nav-section-more='pinned']").click();
			await p.locator(`[data-overview-section='pinned'] [data-pinned-card*='${container.id}']`).waitFor(T);

			// A project: faces in the header, each work tab, the chat switcher, plan changes and Context.
			await go(`${base}/c/${container.slug}`);
			await p.locator("[data-project-header]").waitFor(T);
			for (const tab of ["changes", "context", "plan", "files", "apps", "crew"]) {
				await go(`${base}/c/${container.slug}?tab=${tab}`);
				await p.locator(`[data-project-work='${tab}']`).waitFor(T);
			}
			// Monaco in the Files tab.
			await go(`${base}/c/${container.slug}?tab=files`);
			await p.locator("[data-code-editor], [data-workbench-md-preview]").first().waitFor(T);
			// Chat: the list of chats, new chat, fork from another's chat lives in `chat-people`, and the menu that holds it.
			const chat = p.locator("[data-sidebar='right']");
			await chat.locator("[aria-label='New chat']").waitFor(T);
			await chat.locator("[data-chat-more] button").click();
			await p.getByRole("menu").first().waitFor(T);
			await p.keyboard.press("Escape");

			// Goals: the list's address, and a goal's board.
			const goal = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/goals`, { json: { title: "Walk the table", statement: "A goal for the walkthrough." } });
			await go(`${base}/g/${goal.id}`);
			await p.locator(`[data-goal-page='${goal.id}']`).waitFor(T);

			// Library, canvases and the rest of the sidebar's places have their addresses in the test above; the pages outside the workspace stay.
			for (const path of [e2e.path("/:org"), e2e.path("/:org?runners"), "/account", "/docs", "/admin"]) await go(path);
			// The old Runners page opens the panel.
			await go(e2e.path("/:org/runners"));
			await p.locator("[data-runners-panel]").waitFor(T);
			await p.goto(`${e2e.baseUrl}/`, { waitUntil: "domcontentloaded" });
			expect(await p.locator("[data-error-page]").count()).toBe(0);
		}),
		180_000,
	);
});
