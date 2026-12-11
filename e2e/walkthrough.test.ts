import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, moreItem, sidebarView } from "./helpers.ts";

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

			// The Projects heading goes to the Projects page, which holds the closed ones too.
			await sidebarView(p, "projects");
			await sidebar.locator("[data-nav-section-link='active']").click();
			await p.waitForURL(/\/projects$/, T);
			await notLost(p);

			// Everything holds every resource; New doc is in More in workspace.
			await (await sidebarView(p, "resources")).waitFor(T);
			await sidebar.locator("[data-sidebar-more]").click();
			await p.locator("[data-more-item='new-doc']").waitFor(T);
			await p.keyboard.press("Escape");

			// Every page under More opens, on a tab of its own.
			for (const [id, url] of [
				["repositories", /\/repos$/],
				["monitors", /\/monitors/],
				["insights", /\/insights/],
				["apps", /\/apps/],
				["pinned", /\/pinned$/],
				["calendar", /\/calendar/],
				["plan", /\/plan/],
			] as const) {
				await sidebar.locator("[data-sidebar-more]").click();
				await p.locator(`[data-more-item='${id}']`).click();
				await p.waitForURL(url, T);
				await notLost(p);
			}
			// Feedback has a row of its own in the sidebar, not one under More.
			await sidebar.locator("[data-sidebar-feedback]").click();
			await p.waitForURL(/\/feedback/, T);
			await notLost(p);
			// People and Settings are dialogs.
			await sidebar.locator("[data-sidebar-more]").click();
			expect(await p.locator("[data-more-item='feedback']").count()).toBe(0);
			await p.locator("[data-more-item='people']").click();
			await p.getByRole("dialog").first().waitFor(T);
			await p.keyboard.press("Escape");
			await sidebar.locator("[data-sidebar-more]").click();
			await p.locator("[data-more-item='settings']").click();
			await p.locator("[data-dialog='workspace-settings']").waitFor(T);
			await p.keyboard.press("Escape");

			// The rest of the addresses a link can name. Uploads is a folder of Everything now: its old address opens it
			// there, and so does the old Files address.
			for (const path of ["", "/projects", "/canvases/main", "/conflicts", "/uploads", "/files", "/everything", "/prototypes"]) {
				await p.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}${path}`, { waitUntil: "domcontentloaded" });
				await sidebar.waitFor(T);
				await notLost(p);
				if (path === "/uploads") {
					await p.waitForURL((url) => url.pathname.endsWith("/everything") && url.searchParams.get("dir") === "uploads", T);
					expect(await p.locator("[data-uploads-page]").count()).toBe(0);
				}
				if (path === "/files") await p.waitForURL((url) => url.pathname.endsWith("/everything"), T);
			}
		}),
		180_000,
	);

	test(
		"the table's other rows: bell, faces, pins, a project's tabs, chat switcher, fork, and the pages outside the workspace",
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

			// Pins: what is pinned to the account is counted on More's Pinned row, which opens the Pinned page that lists it.
			const container = e2e.seeded.container!;
			const ws = e2e.seeded.workspace!.id;
			await e2e.api("alex", "/v1/auth/me/preferences", { method: "PATCH", json: { pins: { [ws]: [{ kind: "project", id: container.id, label: "Bulk select for assets" }] } } });
			await go(base);
			const pinnedRow = await moreItem(p, "pinned");
			expect((await pinnedRow.innerText()).replace(/\D+/g, "")).toBe("1");
			await pinnedRow.click();
			await p.waitForURL(/\/pinned$/, T);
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
			// Chat, docked at the bottom of the project: the list of chats, new chat, fork from another's chat lives in
			// `chat-people`, and the menu that holds it.
			const chat = p.locator("[data-chat-side='right'][data-chat-docked]").first();
			await chat.locator("[aria-label='New chat']").waitFor(T);
			await chat.locator("[data-chat-more] button").click();
			await p.getByRole("menu").first().waitFor(T);
			await p.keyboard.press("Escape");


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

	test(
		"making a project from a Feedback entry updates the inbox in place: the page is not drawn again",
		journey("feedback-make-in-place", () => [page], async () => {
			await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/feedback`, { json: { kind: "bug", title: "Make me a project", body: "From the walkthrough." } });
			const p = (page = await e2e.open("alex", "/:org/w/:workspace/feedback?source=feedback&state=all"));
			const entry = p.locator("[data-feedback-entry-id]", { hasText: "Make me a project" });
			await entry.waitFor(T);
			// A mark on the page's own element: a page drawn again (as a reload would) loses it.
			await p.locator("[data-view='feedback']").evaluate((el) => el.setAttribute("data-kept", ""));
			await entry.locator("[data-feedback-make] button").click();
			await p.getByRole("menuitem", { name: "New project" }).click();
			const dialog = p.locator("[data-feedback-dialog='make']");
			await dialog.waitFor(T);
			// The dialog stays open while the session settles around it.
			await p.waitForTimeout(1_000);
			expect(await dialog.count()).toBe(1);
			await dialog.getByRole("button", { name: /^New project/ }).click();
			await dialog.waitFor({ state: "detached", ...T });
			// The entry lists the project it made, on the same page.
			await entry.getByText(/^Project: /).waitFor(T);
			expect(await p.locator("[data-view='feedback'][data-kept]").count()).toBe(1);
			expect(e2e.errors.filter((e) => e.includes("derived_inert"))).toEqual([]);
		}),
		120_000,
	);

	test(
		"a reference in a Messages conversation is a chip in its bubble, not its [[…]] markup",
		journey("inbox-reference-chips", () => [page], async () => {
			const workspaceId = e2e.seeded.workspace!.id;
			const { members } = await e2e.api<{ members: { userId: string; name: string; email: string }[] }>("alex", "/v1/orgs/:org/members");
			const sam = members.find((m) => /sam/i.test(`${m.name} ${m.email}`))!;
			const doc = (await e2e.api<{ docs: { id: string; title: string }[] }>("alex", `/v1/workspaces/${workspaceId}/library`)).docs[0]!;
			const dm = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${workspaceId}/conversations`, { json: { kind: "dm", members: [sam.userId] } });
			await e2e.api("alex", `/v1/conversations/${dm.id}/messages`, { json: { body: `Read [[doc:${doc.id}]](${doc.title}) before Friday` } });
			const p = (page = await e2e.open("sam", `/:org/w/:workspace/inbox?c=${dm.id}`, { width: 1440, height: 900 }));
			const body = p.locator("[data-message-body]", { hasText: "before Friday" });
			await body.waitFor(T);
			const chip = body.locator(`[data-mention-key='doc:${doc.id}']`);
			await chip.waitFor(T);
			expect(await chip.textContent()).toContain(doc.title);
			expect(await body.textContent()).not.toContain("[[doc:");
		}),
		120_000,
	);
});
