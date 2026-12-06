import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import { addOnCanvas, type E2E, startE2E, until } from "./harness.ts";
import { navSection, CANVAS_READY, journey, openDoc, openProjectsPage, showProjects, sidebarView, toast, viaPalette, openFilesPage } from "./helpers.ts";

/**
 * The workspace frame's quick ways around: the sidebar's switcher (organization, workspace) with the runner in it, the
 * tabs above the work, a project row's quick actions and its progress from the agent's task list, clearing notifications
 * at the sidebar's bell, the connection's ping times (and the canvas going read-only while it lags), the terminal's
 * clipboard, and a runner that is away.
 */
let e2e: E2E;
let alex: Page;
let org: string;
let slug: string;
let workspaceId: string;
/** A second workspace and a second organization of Alex's, to switch to. */
let otherWorkspace: { id: string; slug: string; name: string };
let otherOrg: { id: string; slug: string; name: string };

const T = { timeout: 20_000 };
/** The seeded organization. */
const ORG_NAME = "Northport";
const pages = () => [alex];


interface Ctr {
	id: string;
	slug: string;
	status: string;
	agentState: string;
	closedAt: string | null;
	plan: { status: string }[];
}
const containerOf = (id: string) => e2e.api<Ctr>("alex", `/v1/containers/${id}`);
const row = (page: Page, containerSlug: string) => page.locator(`[data-view='projects'] [data-container-row='${containerSlug}']`);
/** The row's open button: its name. */
const rowButton = (page: Page, containerSlug: string) => row(page, containerSlug).getByRole("button").first();
/** A command of a row's ⋯ menu on the Projects page: "Start work", "Stop the agent", "Close project". */
const rowCommand = async (page: Page, containerSlug: string, command: string) => {
	await rowButton(page, containerSlug).hover();
	await row(page, containerSlug).locator("[data-list-menu]").click();
	await page.getByRole("menu", { name: /^Actions for / }).getByRole("menuitem", { name: command, exact: true }).click();
};
/** The commands a row's ⋯ menu has now, then it closes again. */
const rowCommands = async (page: Page, containerSlug: string) => {
	await rowButton(page, containerSlug).hover();
	await row(page, containerSlug).locator("[data-list-menu]").click();
	const menu = page.getByRole("menu", { name: /^Actions for / });
	const labels = (await menu.getByRole("menuitem").allInnerTexts()).map((text) => text.trim());
	await page.keyboard.press("Escape");
	await menu.waitFor({ state: "detached", timeout: 10_000 });
	return labels;
};
const tools = (page: Page) => page.getByRole("toolbar", { name: "Canvas tools" });
/** The sidebar's one organisation / workspace switcher, and the panel it opens. */
const switcher = (page: Page) => page.locator("[data-sidebar='left'] [data-context-switcher]");
const panel = (page: Page) => page.locator("[data-nav-panel='context']");
/** A row of the sidebar's More menu. */
const more = async (page: Page, item: string) => {
	// Monitors is a row of Runs, not of More.
	if (item === "monitors") return page.locator("[data-sidebar='left'] [data-nav-kind-section='runs'] [data-nav-doc='monitors']").first().click();
	await page.locator("[data-sidebar='left'] [data-sidebar-more]").click();
	await page.locator(`[data-more-item='${item}']`).click();
};
const focusedText = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.innerText?.trim() ?? "");
const terminalText = (page: Page) => page.locator("[data-terminal='workspace'] .xterm-rows").innerText().catch(() => "");
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

async function openWorkspace(page: Page, workspaceSlug = slug) {
	await page.goto(`${e2e.baseUrl}/${org}/w/${workspaceSlug}`, { waitUntil: "domcontentloaded" });
	await page.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", T);
}

beforeAll(async () => {
	e2e = await startE2E();
	org = e2e.seeded.org.slug;
	slug = e2e.seeded.workspace!.slug;
	workspaceId = e2e.seeded.workspace!.id;
	const seededWorkspace = await e2e.api<{ runner: { id: string } }>("alex", `/v1/workspaces/${workspaceId}`);
	otherWorkspace = await e2e.api("alex", `/v1/orgs/${e2e.seeded.org.id}/workspaces`, { json: { name: "Billing portal", runnerId: seededWorkspace.runner.id } });
	await until("the second workspace is set up", () => e2e.api<{ status: string }>("alex", `/v1/workspaces/${otherWorkspace.id}`), (ws) => ws.status === "ready", 60_000);
	otherOrg = await e2e.api("alex", "/v1/orgs", { json: { name: "Harbor Labs" } });
}, 180_000);
afterAll(() => e2e?.stop());

describe("the switcher", () => {
	test(
		"there is no top bar; the switcher is a panel that switches workspace by pointer and by keyboard; All workspaces and the organization's logo go to the organization's workspaces",
		journey("frame-nav-workspace", pages, async () => {
			alex = await e2e.open("alex", "/:org/w/:workspace");
			await alex.waitForSelector(CANVAS_READY, T);
			expect(await alex.locator("[data-top-nav]").count()).toBe(0);

			const button = switcher(alex);
			expect(await button.innerText()).toContain("Asset library");
			expect(await button.getAttribute("aria-label")).toContain(ORG_NAME);
			expect(await button.getAttribute("aria-expanded")).toBe("false");
			await button.click();
			const menu = panel(alex);
			await menu.waitFor(T);
			const items = menu.locator("[data-nav-item]");
			await until("both workspaces are listed", () => items.allInnerTexts(), (names) => names.some((n) => n.includes("Asset library")) && names.some((n) => n.includes("Billing portal")));
			// The open one is marked and says so; the search field has the focus; the other says its runner is online.
			expect(await menu.locator("[data-nav-item][aria-current='page']").innerText()).toMatch(/Asset library[\s\S]*Open/);
			await until("the search field has the focus", () => alex.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type ?? ""), (type) => type === "search");
			await until("the other runner is online", () => items.filter({ hasText: "Ready" }).count(), (n) => n === 1);
			// Under the workspaces: New workspace and its settings; the seeded workspace has its Quick start guide put away, so it is offered again.
			expect(await menu.locator("[data-nav-action]:not([data-context-orgs] [data-nav-action])").allInnerTexts()).toEqual(["All workspaces", "New workspace", "Workspace settings", "Show the quick start"]);

			// Escape closes it and gives the focus back to the switcher.
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", ...T });
			expect(await button.evaluate((el) => el === document.activeElement)).toBe(true);

			// Enter opens it; arrow keys, End and Home move through it (the workspaces first, the organisations last); typing finds a workspace; Enter goes there.
			await alex.keyboard.press("Enter");
			await menu.waitFor(T);
			await until("the search field has the focus again", () => alex.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type ?? ""), (type) => type === "search");
			await alex.keyboard.press("ArrowDown");
			expect(await focusedText(alex)).toMatch(/Asset library|Billing portal/);
			await alex.keyboard.press("End");
			expect(await focusedText(alex)).toBe("New organisation");
			await alex.keyboard.press("Home");
			await until("Home goes back to the search field", () => alex.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type ?? ""), (type) => type === "search");
			await alex.keyboard.type("billing");
			await until("only Billing portal is left", () => items.allInnerTexts(), (names) => names.length === 1 && names[0]!.includes("Billing portal"));
			await alex.keyboard.press("ArrowDown");
			await until("Billing portal has the focus", () => focusedText(alex), (text) => text.includes("Billing portal"));
			await alex.keyboard.press("Enter");
			await alex.waitForURL(new RegExp(`/${org}/w/${otherWorkspace.slug}(/home)?$`), T);
			await alex.locator("[data-page='workspace'] [data-view]").first().waitFor(T);
			expect(await switcher(alex).innerText()).toContain("Billing portal");
			expect(await panel(alex).count()).toBe(0);

			// Back with the pointer.
			await switcher(alex).click();
			await panel(alex).locator("[data-nav-item]").filter({ hasText: "Asset library" }).click();
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}(/.*)?$`), T);
			await until("the switcher says so", () => switcher(alex).innerText(), (text) => text.includes("Asset library"));

			// "New workspace" opens the dialog right here; "All workspaces" goes to the list, whose top bar has the logo.
			await switcher(alex).click();
			await panel(alex).locator("[data-nav-action='new']").click();
			await alex.locator("[data-dialog='new-workspace']").waitFor(T);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='new-workspace']").waitFor({ state: "detached", ...T });
			await switcher(alex).click();
			await panel(alex).locator("[data-nav-action='all']").click();
			await alex.waitForURL(new RegExp(`/${org}$`), T);
			await alex.locator(`[data-workspace='${slug}']`).waitFor(T);
			const logo = alex.locator("[data-top-nav]").getByRole("link", { name: "Yard home" });
			expect(await logo.getAttribute("href")).toBe(`/${org}`);
		}),
		120_000,
	);

	test(
		"the switcher lists the organisations at its left and switches organisation, with the settings for an admin",
		journey("frame-nav-org", pages, async () => {
			await openWorkspace(alex);
			await switcher(alex).click();
			const menu = panel(alex);
			await menu.waitFor(T);
			// Every organization Alex belongs to: the seeded ones and the one made above.
			const orgs = menu.locator("[data-nav-org]");
			const names = await orgs.locator(".truncate.font-medium").allInnerTexts();
			expect(names).toContain(ORG_NAME);
			expect(names).toContain("Harbor Labs");
			expect(names.length).toBe((await e2e.api<{ orgs: unknown[] }>("alex", "/v1/auth/me")).orgs.length);
			expect(await menu.locator("[data-nav-org][aria-current='page']").innerText()).toContain(ORG_NAME);
			// The organization's settings open as a dialog over the page on screen.
			const settingsHref = new URL((await menu.locator("[data-nav-action='settings']").getAttribute("href"))!, e2e.baseUrl);
			expect(settingsHref.pathname).toBe(new URL(alex.url()).pathname);
			expect(settingsHref.searchParams.get("org-settings")).toBe("general");
			// Resting the pointer on another organisation shows its workspaces without going there; back on this one shows its own.
			const here = alex.url();
			const list = menu.locator("[data-context-workspaces]");
			await orgs.filter({ hasText: "Harbor Labs" }).hover();
			await until("Harbor Labs' workspaces are shown", () => list.getAttribute("data-context-workspaces"), (id) => id === otherOrg.id);
			expect(await list.locator("h3").innerText()).toBe("Workspaces in Harbor Labs");
			await list.locator("[data-nav-empty]").waitFor(T);
			expect(await list.locator("[data-nav-action='all']").getAttribute("href")).toBe(`/${otherOrg.slug}`);
			expect(await list.locator("[data-nav-action='new']").count()).toBe(0);
			expect(alex.url()).toBe(here);
			await orgs.filter({ hasText: ORG_NAME }).hover();
			await until("this organisation's workspaces are back", () => list.locator("[data-nav-item]").allInnerTexts(), (names) => names.some((n) => n.includes("Asset library")));
			await orgs.filter({ hasText: "Harbor Labs" }).click();
			await alex.waitForURL(new RegExp(`/${otherOrg.slug}$`), T);
			await alex.locator("[data-page='workspaces'] h1").waitFor(T);
		}),
		60_000,
	);

	test(
		"on a phone ☰ fits at the start of the tabs, and its drawer has the switcher, Search, the bell and the account; the switcher opens as a sheet",
		journey("frame-nav-phone", pages, async () => {
			const phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 });
			try {
				await phone.waitForSelector(CANVAS_READY, T);
				await phone.locator("[data-sidebar-open]").click();
				const drawer = phone.locator("[data-projects-drawer]");
				await drawer.waitFor(T);
				const fits = await drawer.evaluate((sheet) => {
					const out: string[] = [];
					if (sheet.scrollWidth > sheet.clientWidth) out.push(`the drawer is ${sheet.scrollWidth}px wide in ${sheet.clientWidth}px`);
					for (const el of sheet.querySelectorAll("[data-sidebar-head] :is(a, button), [data-sidebar-foot] :is(a, button)")) {
						if (el.getClientRects().length === 0) continue;
						const box = el.getBoundingClientRect();
						if (box.width === 0) out.push(`no width: ${el.getAttribute("aria-label") ?? el.textContent}`);
						else if (box.left < 0 || box.right > window.innerWidth) out.push(`off screen: ${el.getAttribute("aria-label") ?? el.textContent}`);
					}
					return out;
				});
				expect(fits).toEqual([]);
				expect(await drawer.locator("[data-context-switcher]").isVisible()).toBe(true);
				expect(await drawer.locator("[data-sidebar-search]").isVisible()).toBe(true);
				expect(await drawer.locator("[data-notifications] button").isVisible()).toBe(true);
				expect(await drawer.locator("[data-account-menu]").isVisible()).toBe(true);
				await drawer.locator("[data-context-switcher]").click();
				const box = (await panel(phone).boundingBox())!;
				expect(box).toEqual({ x: 0, y: 0, width: 390, height: 844 });
				await phone.keyboard.press("Escape");
				await panel(phone).waitFor({ state: "detached", ...T });
			} finally {
				await phone.context().close();
			}
		}),
		60_000,
	);
});

describe("the projects panel", () => {
	let slow: Ctr;
	/** Someone with the slow project open, so what is written into its spec.md reaches the document the agent is given. */
	let viewer: Page | undefined;
	afterAll(() => viewer?.context().close());


	test(
		"projects are rows of the sidebar's Projects, without a project's own controls, and of the Projects page (from the palette): each open one is a row there with its status",
		journey("frame-sidebar-count", pages, async () => {
			await openWorkspace(alex);
			const created = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Slow task", instructions: "A task that takes a while.", blockIds: [], repos: [] } });
			slow = await until("the spec draft", () => containerOf(created.id), (c) => c.status === "draft", 30_000);
			const open = (await e2e.api<{ containers: unknown[] }>("alex", `/v1/workspaces/${workspaceId}/containers`)).containers.length;
			expect(open).toBe(2);

			const list = await navSection(alex, "projects");
			await list.locator(`[data-nav-doc='${slow.id}'][data-nav-kind='project']`).waitFor(T);
			// The Projects page lists them, and says how many are open.
			await showProjects(alex);
			expect(await alex.locator("[data-sidebar='left'] [data-container-row]").count()).toBe(0);
			await until("one row per open project", () => alex.locator("[data-view='projects'] [data-container-row]").count(), (n) => n === open);
			expect((await alex.locator("[data-view='projects'] [data-projects-filter='open']").innerText()).trim()).toMatch(/^Open\s+2$/);
			expect(await row(alex, slow.slug).getAttribute("data-status")).toBe("draft");
			await rowButton(alex, slow.slug).waitFor(T);
		}),
		90_000,
	);

	test(
		"a row's quick Start sets the agent to work; its bar follows the agent's task list with the task it is on; quick Stop returns it to draft",
		journey("frame-sidebar-progress", pages, async () => {
			// What the scripted agent does once started: a list of four tasks, ticked one at a time, slowly. Each line is a paragraph of its own in the spec.
			viewer = await e2e.open("alex", `/:org/w/:workspace/c/${slow.slug}?open=spec`);
			await viewer.locator("[data-view='container'] [data-spec-editor] .paper-doc h1").first().waitFor(T);
			const spec = [...new Glob(`**/${slow.slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0]!;
			appendFileSync(join(dirname(spec), "spec.md"), ["", "@@todo Read the spec | Sketch the change | Write the code | Run the tests", "@@sleep 1500", "@@step 1", "@@run echo first-task", "@@sleep 1500", "@@step 2", "@@run echo second-task", "@@sleep 30000", ""].join("\n\n"));
			await viewer.locator("[data-spec-editor]").filter({ hasText: "@@sleep 30000" }).waitFor(T);

			// From the Projects page: the project itself is not open.
			const item = row(alex, slow.slug);
			expect(await item.getAttribute("data-status")).toBe("draft");
			expect(await item.getAttribute("data-progress")).toBeNull();
			// A draft's menu starts it and closes it; nothing stops it yet.
			const draftMenu = await rowCommands(alex, slow.slug);
			expect(draftMenu).toEqual(expect.arrayContaining(["Start work", "Close project"]));
			expect(draftMenu).not.toContain("Stop the agent");
			await rowCommand(alex, slow.slug, "Start work");
			await alex.waitForSelector(`[data-container-row='${slow.slug}'][data-status='ready'][data-agent='running']`, T);

			const seen: string[] = [];
			await until(
				"the bar reaches half of the plan",
				async () => {
					const at = await item.getAttribute("data-progress");
					if (at !== null && seen[seen.length - 1] !== at) seen.push(at);
					return at;
				},
				(at) => at === "50",
				30_000,
			);
			// It moved there step by step.
			expect(seen).toEqual(["0", "25", "50"]);
			expect(await item.getAttribute("data-progress-source")).toBe("plan");
			// What is done, then what is being worked on: 2 of 4 tasks, 1 in progress.
			expect(await item.getAttribute("data-progress-steps")).toBe("2/4, 1 active");
			expect(await item.locator("[data-progress-caption]").innerText()).toContain("Write the code");
			// The task is the one line beside the name: no list of the commands the agent ran.
			expect(await item.locator("[data-row-steps], [data-row-step], [data-row-step-live]").count()).toBe(0);
			// While it runs, its menu stops it and no longer starts it.
			const runningMenu = await rowCommands(alex, slow.slug);
			expect(runningMenu).toEqual(expect.arrayContaining(["Stop the agent", "Close project"]));
			expect(runningMenu).not.toContain("Start work");

			await rowCommand(alex, slow.slug, "Stop the agent");
			await alex.waitForSelector(`[data-container-row='${slow.slug}'][data-status='draft']`, T);
			await toast(alex, "Stopped the agent").waitFor(T);
			const stopped = await until("the agent stopped", () => containerOf(slow.id), (c) => c.agentState !== "running");
			expect(stopped.status).toBe("draft");
		}),
		120_000,
	);

	test(
		"quick Close while the agent runs asks once, stops the agent and files the project under Closed",
		journey("frame-sidebar-close", pages, async () => {
			const item = row(alex, slow.slug);
			await rowCommand(alex, slow.slug, "Start work");
			await alex.waitForSelector(`[data-container-row='${slow.slug}'][data-agent='running']`, T);

			expect(await item.getAttribute("data-status")).toBe("ready");

			await rowCommand(alex, slow.slug, "Close project");
			const confirm = alex.getByRole("dialog", { name: 'Close project "Slow task"?' });
			await confirm.waitFor(T);
			expect(await confirm.innerText()).toContain("closing stops the agent");
			await confirm.getByRole("button", { name: "Close project" }).click();
			await item.waitFor({ state: "detached", ...T });
			await alex.locator("[data-view='projects'] [data-closed-section][data-closed-count='1']").waitFor(T);
			const closed = await until("the project is closed with its agent stopped", () => containerOf(slow.id), (c) => !!c.closedAt && c.agentState !== "running", 20_000);
			expect(closed.closedAt).toBeTruthy();
			expect(e2e.errors.filter((line) => line.includes("agent_busy"))).toEqual([]);
		}),
		90_000,
	);
});

describe("notifications", () => {
	test(
		"Clear empties the list, here and on the server",
		journey("frame-notifications-clear", pages, async () => {
			const bell = alex.locator("[data-notifications]");
			// The seeded project, worked to the end by the scripted agent: that is worth a notification.
			await e2e.api("alex", `/v1/containers/${e2e.seeded.container!.id}/start`, { json: {} });
			await alex.waitForSelector("[data-notifications]:not([data-unread='0']) [data-unread-dot]", { timeout: 60_000 });
			await bell.locator("button").click();
			const list = alex.getByRole("dialog", { name: "Notifications" });
			await list.locator("[data-notification]").first().waitFor(T);
			await list.getByRole("button", { name: "Clear all", exact: true }).click();
			await list.locator("[data-notifications-empty]").waitFor(T);
			expect(await list.locator("[data-notification]").count()).toBe(0);
			expect(await list.getByRole("button", { name: "Clear all", exact: true }).count()).toBe(0);
			await alex.waitForSelector("[data-notifications][data-unread='0']", T);
			const left = await until("the server has none left", () => e2e.api<{ unread: number; notifications: unknown[] }>("alex", "/v1/notifications"), (n) => n.notifications.length === 0);
			expect(left.unread).toBe(0);
			await alex.keyboard.press("Escape");
		}),
		120_000,
	);
});

describe("the connection", () => {
	test(
		"the bar's status is the runner's health and its card the ping times, the Runners pill opens the panel on the home runner; when replies stop the card says how long ago the last one was, the status and its Runner tab say read-only, and the canvas goes read-only until they come back",
		journey("frame-lag", pages, async () => {
			const context = await e2e.context("alex");
			const page = await context.newPage();
			let dropPongs = false;
			// The hub socket goes through the test, which can hold back the server's replies to pings.
			await page.routeWebSocket(/\/ws$/, (ws) => {
				const server = ws.connectToServer();
				ws.onMessage((message) => server.send(message));
				server.onMessage((message) => {
					if (dropPongs && typeof message === "string" && message.includes('"type":"pong"')) return;
					ws.send(message);
				});
			});
			try {
				await page.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
				await page.waitForSelector(CANVAS_READY, T);
				// One status in the bottom bar: it opens the round trips. The runners are the pill at the end of the tab strip.
				const status = page.locator("[data-footer-status]");
				await until("the bar says the workspace is healthy", () => status.getAttribute("data-footer-status"), (t) => t === "ok", 20_000);
				expect(await status.innerText()).toBe("Connected");
				expect(await page.locator("[data-footer-runner]").count()).toBe(0);
				const pill = page.locator("[data-tabs-runners] [data-runners-pill]");
				expect(await pill.getAttribute("aria-label")).toMatch(/^Runners: \d+ online/);
				await pill.click();
				const runner = page.locator("[data-runners-panel] [data-runners-workspace] [data-runner='northport-gpu-01'][data-online='true']");
				await runner.waitFor({ timeout: 10_000 });
				expect(await runner.innerText()).toContain("home");
				await page.keyboard.press("Escape");
				await page.locator("[data-runners-panel]").waitFor({ state: "detached", ...T });
				// The switcher lists organisations and workspaces, at one width, with nothing of the runner in it.
				await switcher(page).click();
				const panel = page.locator("[data-nav-panel='context']");
				await panel.waitFor(T);
				expect(await panel.locator("[data-runner-card], [data-health-card]").count()).toBe(0);
				expect((await panel.boundingBox())!.width).toBe(760);
				await page.keyboard.press("Escape");
				await panel.waitFor({ state: "detached", ...T });
				await status.click();
				const card = page.locator("[data-health-card]");
				await page.waitForSelector("[data-health-card][data-api-ms][data-runner-ms]", T);
				expect(await card.getByRole("tab").allInnerTexts()).toEqual(["Connection", "Runner", "Storage"]);
				expect(await card.innerText()).toMatch(/This browser to the API\s+\d+ ms\s+API to the runner\s+\d+ ms/);
				expect(Number(await card.getAttribute("data-api-ms"))).toBeLessThan(2000);
				expect(await page.locator("[data-footer-stale]").count()).toBe(0);
				expect(await status.getAttribute("data-lagging")).toBeNull();
				// The card opens upwards and grows at the top: its tabs sit under the content and keep their place on every tab.
				const tabRow = card.locator("[data-health-tabs]");
				const tabsY = async () => (await tabRow.boundingBox())!.y;
				// The card rises 4px as it opens: measured once it has.
				await card.evaluate((el) => Promise.all(el.closest("[role='dialog']")!.getAnimations().map((animation) => animation.finished)));
				const firstY = await tabsY();
				const panelBox = (await card.getByRole("tabpanel").boundingBox())!;
				expect(firstY).toBeGreaterThanOrEqual(panelBox.y + panelBox.height - 1);
				await card.getByRole("tab", { name: "Runner" }).click();
				expect(await card.locator("[data-health-tab='runner']").innerText()).toMatch(/Runner\s+Online\s+Canvas and files\s+Editable/);
				expect(Math.abs((await tabsY()) - firstY)).toBeLessThanOrEqual(1);
				// The runner's machine says how busy it is with its next pong to the API.
				await page.waitForSelector("[data-health-host] [data-meter='RAM']", { timeout: 20_000 });
				expect(await card.locator("[data-health-host]").innerText()).toMatch(/RAM\s+[\d.]+ of [\d.]+ GB/);
				// The meters made the card taller; the tabs stayed.
				expect(Math.abs((await tabsY()) - firstY)).toBeLessThanOrEqual(1);
				await card.getByRole("tab", { name: "Storage" }).click();
				expect(await card.locator("[data-health-tab='storage']").innerText()).toMatch(/Storage\s+(Persisted|Not synced yet)\s+Last sync/);
				expect(Math.abs((await tabsY()) - firstY)).toBeLessThanOrEqual(1);
				await card.getByRole("tab", { name: "Connection" }).click();
				expect(Math.abs((await tabsY()) - firstY)).toBeLessThanOrEqual(1);
				expect(await tools(page).locator("[data-tool='add']").isDisabled()).toBe(false);

				dropPongs = true;
				// Over five seconds without a reply: the card says how long ago the last one was.
				const stale = page.locator("[data-health-card] [data-footer-stale]");
				await stale.waitFor({ timeout: 15_000 });
				expect(await stale.innerText()).toMatch(/Last reply \d+ s ago/);
				// Over twelve: lagging, the dot and the details say so, and the canvas is read-only.
				await page.waitForSelector("[data-footer-status][data-lagging]", { timeout: 20_000 });
				await until("the status warns", () => status.getAttribute("data-footer-status"), (t) => t === "warn");
				await until("the canvas is read-only", () => tools(page).locator("[data-tool='add']").isDisabled(), Boolean, 10_000);
				// The health card's Runner tab, the bar and the canvas say it too, in words: read-only because the connection lags, not because the runner is gone.
				expect(await page.locator("[data-canvas-offline-pill][data-lagging]").innerText()).toContain("Connection lagging, read-only");
				expect(await status.innerText()).toBe("Lagging, read-only");
				await card.getByRole("tab", { name: "Runner" }).click();
				expect(await card.locator("[data-health-tab='runner']").innerText()).toMatch(/Read-only[\s\S]*Lag\s+(No reply from the API|Reconnecting)/);
				await card.getByRole("tab", { name: "Connection" }).click();

				dropPongs = false;
				// The next answered ping clears it.
				await page.waitForSelector("[data-footer-status]:not([data-lagging])", { timeout: 20_000 });
				await until("the status is healthy again", () => status.getAttribute("data-footer-status"), (t) => t === "ok", 20_000);
				await until("the canvas is editable again", () => tools(page).locator("[data-tool='add']").isDisabled(), (disabled) => !disabled, 20_000);
				expect(await page.locator("[data-canvas-offline-pill]").count()).toBe(0);
				await until("the stale note is gone", () => page.locator("[data-footer-stale]").count(), (n) => n === 0);
				expect(await card.innerText()).toMatch(/This browser to the API\s+\d+ ms/);
			} finally {
				await context.close();
			}
		}),
		120_000,
	);
});

describe("the terminal", () => {
	test(
		"copies the selection with Ctrl+Shift+C and with Ctrl+C (which stays the interrupt without one), pastes with Ctrl+V, and has a right-click menu",
		journey("frame-terminal-clipboard", pages, async () => {
			const context = await e2e.context("alex");
			await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: e2e.baseUrl });
			const page = await context.newPage();
			const term = page.locator("[data-terminal='workspace']");
			const menu = page.getByRole("menu", { name: "Terminal" });
			const typeLine = async (line: string) => {
				await term.click();
				await page.keyboard.type(line);
				await page.keyboard.press("Enter");
			};
			try {
				await page.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
				await page.waitForSelector(CANVAS_READY, T);
				// The bar is slim, and the terminal it opens pushes the page up; its height and being open hold over a reload.
				expect((await page.locator("[data-footer-bar]").boundingBox())!.height).toBeLessThanOrEqual(37);
				const pageBefore = (await page.locator("[data-content-frame]").boundingBox())!;
				await page.locator("[data-footer-terminal]").click();
				await page.locator("[data-panel='terminal']").waitFor(T);
				await until("the page moved up", async () => (await page.locator("[data-content-frame]").boundingBox())!.height, (height) => height < pageBefore.height - 100);
				const handle = page.locator("[data-panel-handle] [role='separator']");
				const edge = (await handle.boundingBox())!;
				await page.mouse.move(edge.x + 200, edge.y + 2);
				await page.mouse.down();
				await page.mouse.move(edge.x + 200, edge.y - 60, { steps: 4 });
				await page.mouse.up();
				const taller = (await page.locator("[data-bottom-panel]").boundingBox())!.height;
				expect(taller).toBeGreaterThan(300);
				await page.reload({ waitUntil: "domcontentloaded" });
				await page.locator("[data-panel='terminal']").waitFor(T);
				expect((await page.locator("[data-bottom-panel]").boundingBox())!.height).toBe(taller);
				await until("a prompt", () => terminalText(page), (text) => /[$#]\s*$/.test(text.trim()), 30_000);

				// The marker is computed by the shell, so it is in the output and not in what was typed.
				await typeLine("echo copy-$((40+2))-me");
				await until("the output", () => terminalText(page), (text) => text.includes("copy-42-me"));

				// Right-click: Copy has nothing to copy yet; Select all selects.
				await term.click({ button: "right" });
				await menu.waitFor(T);
				expect(await menu.getByRole("menuitem").allInnerTexts().then((all) => all.map((text) => text.split("\n")[0]!.trim()))).toEqual(["Copy", "Paste", "Select all", "Clear"]);
				expect(await menu.getByRole("menuitem", { name: /^Copy/ }).isDisabled()).toBe(true);
				await menu.getByRole("menuitem", { name: /^Select all/ }).click();
				await menu.waitFor({ state: "detached", ...T });

				// Ctrl+Shift+C copies and says so.
				await page.keyboard.press("Control+Shift+C");
				await page.locator("[data-terminal-notice]").filter({ hasText: "Copied" }).waitFor(T);
				expect(await clipboard(page)).toContain("copy-42-me");

				// Ctrl+C with a selection copies instead of interrupting, and lets the selection go …
				await page.evaluate(() => navigator.clipboard.writeText(""));
				await page.keyboard.press("Control+c");
				await until("the clipboard has the selection", () => clipboard(page), (text) => text.includes("copy-42-me"));
				expect(await terminalText(page)).not.toContain("^C");
				// … so the next one is the interrupt again.
				await page.keyboard.press("Control+c");
				await until("the shell saw the interrupt", () => terminalText(page), (text) => text.includes("^C"));

				// Ctrl+V pastes the clipboard into the shell.
				await page.evaluate(() => navigator.clipboard.writeText("echo pasted-$((1+1))-ok"));
				await term.click();
				await page.keyboard.press("Control+v");
				await until("the pasted text is on the line", () => terminalText(page), (text) => text.includes("echo pasted-$((1+1))-ok"));
				await page.keyboard.press("Enter");
				await until("the pasted command ran", () => terminalText(page), (text) => text.includes("pasted-2-ok"));

				// So do Ctrl+Shift+V and the menu's Paste.
				await page.evaluate(() => navigator.clipboard.writeText("echo shifted-$((2+3))-ok"));
				await page.keyboard.press("Control+Shift+V");
				await until("Ctrl+Shift+V pasted", () => terminalText(page), (text) => text.includes("echo shifted-$((2+3))-ok"));
				await page.keyboard.press("Enter");
				await until("and it ran", () => terminalText(page), (text) => text.includes("shifted-5-ok"));
				await page.evaluate(() => navigator.clipboard.writeText("echo menu-$((3+4))-ok"));
				await term.click({ button: "right" });
				await menu.getByRole("menuitem", { name: /^Paste/ }).click();
				await until("the menu pasted", () => terminalText(page), (text) => text.includes("echo menu-$((3+4))-ok"));
				await page.keyboard.press("Enter");
				await until("and it ran", () => terminalText(page), (text) => text.includes("menu-7-ok"));

				// Clear empties the screen and the scrollback.
				await term.click({ button: "right" });
				await menu.getByRole("menuitem", { name: /^Clear/ }).click();
				await until("the screen is cleared", () => terminalText(page), (text) => !text.includes("copy-42-me") && !text.includes("pasted-2-ok"));
			} finally {
				await context.close();
			}
		}),
		120_000,
	);
});

describe("a steady frame", () => {
	const WIDE = { width: 1440, height: 900 };
	const box = async (page: Page, selector: string) => {
		const found = await page.locator(selector).first().boundingBox();
		if (!found) throw new Error(`${selector} is not on screen`);
		return found;
	};
	/** Where the parts of the frame are: the sidebar, the tabs, the toolbar row of the page. */
	const frameOf = async (page: Page) => {
		const [sidebar, strip, row] = [await box(page, "[data-sidebar='left']"), await box(page, "[data-tab-strip]"), await box(page, "[data-content] [data-view-row]")];
		return { sidebar: { x: sidebar.x, width: sidebar.width }, strip: { x: strip.x, y: strip.y, height: strip.height }, rowX: row.x, rowY: row.y };
	};
	const project = () => e2e.seeded.container!.slug;

	test(
		"the sidebar and the tabs stay where they are from a board to Home, the Projects page, a project, the monitors, the files and back; the chat column is where it was on a project; the board's row is where it was",
		journey("frame-steady", pages, async () => {
			const page = await e2e.open("alex", "/:org/w/:workspace", WIDE);
			/** What every page of the workspace has beside it. */
			const sidesOf = async () => {
				const [sidebar, strip] = [await box(page, "[data-sidebar='left']"), await box(page, "[data-tab-strip]")];
				return { sidebar: { x: sidebar.x, width: sidebar.width }, strip: { x: strip.x, y: strip.y, height: strip.height } };
			};
			try {
				await page.waitForSelector(CANVAS_READY, T);
				// Pressed while on screen, the board's tab stays: the journey comes back to it by that tab.
				await page.locator("[data-tab-strip] [data-tab='canvas:main'][data-tab-active] a").click();
				await page.locator("[data-tab-strip] [data-tab='canvas:main']:not([data-tab-preview])").waitFor(T);
				const board = await frameOf(page);
				const sides = { sidebar: board.sidebar, strip: board.strip };
				// Nothing lies over the board: the canvas starts right of the sidebar. The workspace's own canvas has no chat beside it: it runs to the window's edge.
				expect(await page.locator("[data-chat-window]").count()).toBe(0);
				const canvas = await box(page, "[data-view='canvas'] [data-canvas-area]");
				expect(canvas.x).toBeGreaterThanOrEqual(board.sidebar.x + board.sidebar.width - 1);
				expect(Math.round(canvas.x + canvas.width)).toBe(WIDE.width);
				expect(await page.locator("[data-floating]").count()).toBe(0);
				// The board's tabs are on a strip of their own along the bottom, as sheets; the top row keeps the tools.
				expect(await page.locator("[data-board-dock] [data-dock-boards] [data-sheet-tabs] [data-sheet-tab]").evaluateAll((els) => els.map((el) => el.textContent?.trim().replace(/\s*\d+$/, "")))).toEqual(["Main"]);
				expect(await page.locator("[data-view-row] [data-sheet-tab]").count()).toBe(0);
				const tabsBox = await box(page, "[data-board-dock] [data-sheet-tabs]");
				expect(Math.round(tabsBox.x - board.rowX)).toBeLessThanOrEqual(12);
				expect(tabsBox.y).toBeGreaterThan(canvas.y + canvas.height - 2);
				expect(Math.round((await box(page, "[data-board-dock]")).height)).toBe(40);

				// Home and the Projects page: pages without a board's row or tabs.
				await viaPalette(page, "Go to Home");
				await page.locator("[data-view='home']").waitFor(T);
				expect(await sidesOf()).toEqual(sides);
				expect(await page.locator("[data-sheet-tabs]").count()).toBe(0);
				await openProjectsPage(page);
				await page.locator("[data-view='projects'] [data-projects-list]").waitFor(T);
				expect(await sidesOf()).toEqual(sides);
				// A project, from its row there: it has no canvas tabs, its chat is the column beside its work, and its row is the place in the sidebar.
				await page.locator(`[data-view='projects'] [data-container-row='${project()}']`).getByRole("button").first().click();
				await page.locator("[data-view='container']").waitFor(T);
				expect(await sidesOf()).toEqual(sides);
				// Its chat is the column at the left, right of the sidebar, and its work runs from there to the window's edge.
				const projectChat = await box(page, "[data-chat-window='open'][data-chat-docked]");
				const work = await box(page, "[data-project-work]");
				expect(projectChat.x).toBeGreaterThanOrEqual(board.sidebar.x + board.sidebar.width - 1);
				expect(Math.round(projectChat.x + projectChat.width)).toBe(Math.round(work.x));
				expect(Math.round(work.x + work.width)).toBe(WIDE.width);
				expect(await page.locator("[data-sheet-tabs]").count()).toBe(0);
				await page.locator(`[data-tab-strip] [data-tab='project:${project()}'][data-tab-active]`).waitFor(T);
				const projects = await sidebarView(page, "projects");
				await projects.locator(`[data-nav-doc='${e2e.seeded.container!.id}'][data-nav-kind='project'] [aria-current='page']`).waitFor(T);

				// The monitors and the files, from More and from the command palette; then the board's tab again.
				await more(page, "monitors");
				await page.locator("[data-view='monitors']").waitFor(T);
				expect(await sidesOf()).toEqual(sides);
				await viaPalette(page, "Go to files");
				await page.locator("[data-view='files']").waitFor(T);
				expect(await sidesOf()).toEqual(sides);
				await page.locator("[data-tab-strip] [data-tab='canvas:main'] a").click();
				await page.waitForSelector(CANVAS_READY, T);
				expect(await frameOf(page)).toEqual(board);
			} finally {
				await page.context().close();
			}
		}),
		90_000,
	);

	test(
		"the board's work composer is centred in the room left of a canvas's floating chat box, in the whole canvas with the chat minimised, and on a narrower window",
		journey("frame-selection-bar", pages, async () => {
			const centreOfBar = async (page: Page) => {
				const bar = await box(page, "[data-canvas-selection-bar] > div");
				return Math.round(bar.x + bar.width / 2);
			};
			const select = async (page: Page, n: number) => {
				const target = await page.locator("[data-view='canvas'] [data-canvas-layer] > [data-bid]:not([data-frame-member])").nth(n).boundingBox();
				await page.mouse.click(target!.x + target!.width - 30, target!.y + 14);
				await until("one block selected", () => page.locator("[data-canvas-selection-bar] [data-selection-count]").innerText().catch(() => ""), (t) => t.trim() === "1 selected");
			};
			const middleOf = async (page: Page) => {
				const area = await box(page, "[data-view='canvas'] [data-canvas-area]");
				return Math.round(area.x + area.width / 2);
			};

			// The workspace's own canvas has no chat: the bar is in the middle of the whole canvas.
			const main = await e2e.open("alex", "/:org/w/:workspace", WIDE);
			try {
				await main.waitForSelector(CANVAS_READY, T);
				expect(await main.locator("[data-chat-window]").count()).toBe(0);
				await select(main, 0);
				expect(Math.abs((await centreOfBar(main)) - (await middleOf(main)))).toBeLessThanOrEqual(2);
			} finally {
				await main.context().close();
			}

			// A canvas tab has its chat as a box floating over the canvas: the canvas keeps its width, and the bar is in the middle of the room left of the open box, of the whole canvas once it is closed.
			const made = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${workspaceId}/sheets`, { json: { name: "Bar sheet", kind: "canvas" } });
			const page = await e2e.open("alex", `/:org/w/:workspace/canvases/${made.id}`, WIDE);
			try {
				await page.locator("[data-view='canvas'] [data-canvas]").first().waitFor(T);
				const chat = page.locator("[data-chat-window='open'][data-chat-floating]");
				await chat.waitFor(T);
				expect(await page.locator("[data-chat-docked]").count()).toBe(0);
				await addOnCanvas(tools(page), "Note");
				await page.locator("[data-view='canvas'] [data-canvas-layer] > [data-bid]").first().waitFor(T);
				await page.keyboard.press("Escape");
				await page.locator("[data-canvas]").first().click({ position: { x: 5, y: 5 } });
				// A box has nothing to expand into: the head offers no Expand.
				expect(await page.locator("[data-chat-header]").getByRole("button", { name: "Expand chat" }).count()).toBe(0);
				await select(page, 0);
				const withChat = await box(page, "[data-view='canvas'] [data-canvas-area]");
				const open = await box(page, "[data-chat-floating]");
				const room = { left: withChat.x + 14, right: open.x - 14 };
				expect(Math.abs((await centreOfBar(page)) - Math.round((room.left + room.right) / 2))).toBeLessThanOrEqual(2);
				// The bar never runs under the box, and neither do the zoom and the canvas's tools.
				const bar = await box(page, "[data-canvas-selection-bar] > div");
				expect(bar.x + bar.width).toBeLessThanOrEqual(open.x);
				const zoom = await box(page, "[data-canvas-zoom]");
				expect(zoom.y + zoom.height).toBeLessThanOrEqual(open.y);
				await page.locator("[data-chat-header]").getByRole("button", { name: "Minimise chat" }).click();
				await page.locator("[data-canvas-dock][data-chat-window='minimised']").waitFor(T);
				const without = await box(page, "[data-view='canvas'] [data-canvas-area]");
				expect(Math.round(without.width)).toBe(Math.round(withChat.width));
				await select(page, 0);
				expect(Math.abs((await centreOfBar(page)) - (await middleOf(page)))).toBeLessThanOrEqual(2);
				await page.locator("[data-canvas-dock] [data-chat-bar] button").click();
				await chat.waitFor(T);
			} finally {
				await page.context().close();
			}

			// Under 1150px it is the same: put away, the chat is a button on the page, and the bar is in the middle of the canvas.
			const narrow = await e2e.open("alex", `/:org/w/:workspace/canvases/${made.id}`, { width: 1100, height: 900 });
			try {
				await narrow.locator("[data-view='canvas'] [data-canvas-layer] > [data-bid]").first().waitFor(T);
				expect(await narrow.locator("[data-chat-docked]").count()).toBe(0);
				if (await narrow.locator("[data-chat-floating]").count()) await narrow.locator("[data-chat-floating] [data-chat-header]").getByRole("button", { name: "Minimise chat" }).click();
				await narrow.locator("[data-chat-window='minimised']").waitFor(T);
				await select(narrow, 0);
				expect(Math.abs((await centreOfBar(narrow)) - (await middleOf(narrow)))).toBeLessThanOrEqual(2);
			} finally {
				await narrow.context().close();
			}
		}),
		120_000,
	);

	test(
		"one sidebar lists Projects with their rows and Resources with their kinds; a canvas's sheets are tabs on the strip along its bottom, which switch and add them",
		journey("frame-board-tabs", pages, async () => {
			const page = await e2e.open("alex", "/:org/w/:workspace", WIDE);
			try {
				await page.waitForSelector(CANVAS_READY, T);
				await showProjects(page, "sidebar");
				const sidebar = page.locator("[data-sidebar='left']");
				expect(await sidebar.locator("[data-rail-place]").count()).toBe(0);
				expect(await sidebar.getByText("Dashboards").count()).toBe(0);
				// Projects: the list has the seeded project, not the page's rows.
				expect(await sidebar.locator("[data-container-row]").count()).toBe(0);
				const tree = await navSection(page, "projects");
				await tree.locator(`[data-nav-doc='${e2e.seeded.container!.id}'][data-nav-kind='project']`).waitFor(T);
				// The status and the runner are in the bottom bar.
				expect(await page.locator("[data-footer-status]").getAttribute("data-footer-status")).toBe("ok");
				// Its right edge resizes it: dragged wider, kept for the next visit, and Home gives the default back.
				const widthOf = async () => Math.round((await box(page, "[data-sidebar='left']")).width);
				const startWidth = await widthOf();
				const edge = await box(page, "[data-sidebar-resize]");
				await page.mouse.move(edge.x + edge.width / 2, edge.y + 200);
				await page.mouse.down();
				await page.mouse.move(edge.x + edge.width / 2 + 80, edge.y + 200, { steps: 4 });
				await page.mouse.up();
				await until("the sidebar is wider", widthOf, (width) => width === startWidth + 80);
				expect(JSON.parse((await page.evaluate(() => localStorage.getItem("yard:frame")))!).sidebarWidth).toBe(startWidth + 80);
				await page.locator("[data-sidebar-resize]").press("Home");
				await until("the default width is back", widthOf, (width) => width === startWidth);
				// More: Repositories is a page, Settings the dialog, People the share dialog.
				await more(page, "repositories");
				await page.waitForURL(/\/repos$/, T);
				await page.goBack();
				await page.waitForSelector(CANVAS_READY, T);
				await more(page, "settings");
				await page.locator("[data-dialog='workspace-settings']").waitFor(T);
				expect(new URL(page.url()).searchParams.get("settings")).toBe("general");
				await page.keyboard.press("Escape");
				await page.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });

				// The canvases are tabs on the strip along the bottom of a canvas.
				const tabs = page.locator("[data-board-dock] [data-sheet-tabs]");
				await tabs.getByRole("button", { name: "New canvas" }).click();
				const added = await until("a new tab, opened", () => page.locator("[data-view='canvas']").getAttribute("data-sheet"), (sheet) => !!sheet && sheet !== "first");
				await until("its tab is the open one", () => tabs.locator("[data-sheet-tab][data-active]").getAttribute("data-sheet-tab"), (id) => id === added);
				// The address follows the open tab, and the open tabs above the work have it.
				await until("the tab is in the address", () => new URL(page.url()).pathname, (path) => path.endsWith(`/canvases/${added}`));
				await page.locator(`[data-tab-strip] [data-tab='canvas:${added}'][data-tab-active]`).waitFor(T);
				// A tab's menu opens upward, over the strip; the open tab has its line on top.
				await tabs.locator(`[data-sheet-tab='${added}']`).hover();
				await tabs.locator(`[data-sheet-tab='${added}'] [data-sheet-menu-button]`).click();
				const menuItem = page.locator("[data-sheet-command='rename']");
				await menuItem.waitFor(T);
				expect((await menuItem.boundingBox())!.y).toBeLessThan((await box(page, "[data-board-dock]")).y);
				await page.keyboard.press("Escape");
				await menuItem.waitFor({ state: "detached", ...T });
				// Long enough for the page to let the first canvas go: coming back at once is `workspace-history`'s subject.
				await page.waitForTimeout(2500);
				await tabs.locator("[data-sheet-tab='first'] [role='tab']").click();
				await until("back on the first tab", () => page.locator("[data-view='canvas']").getAttribute("data-sheet"), (sheet) => sheet === "first");
				await page.waitForSelector(CANVAS_READY, T);
				// Its row in the Files list opens it from anywhere.
				await openProjectsPage(page);
				await page.locator("[data-view='projects'] [data-projects-list]").waitFor(T);
				await (await navSection(page, "canvases")).locator(`[data-file-list-row='sheet:${added}'] a`).first().click();
				await until("the canvas's row opens it", () => page.locator("[data-view='canvas']").getAttribute("data-sheet").catch(() => null), (sheet) => sheet === added);
				const logged = e2e.errors.length;
				await e2e.api("alex", `/v1/sheets/${added}`, { method: "DELETE" });
				await until("back on the first tab once it is gone", () => page.locator("[data-view='canvas']").getAttribute("data-sheet").catch(() => null), (sheet) => sheet === "first", 20_000);
				// The open canvas was deleted under the page, which asked for it once more: that 404 is what sends it back.
				e2e.errors.splice(logged, e2e.errors.length - logged, ...e2e.errors.slice(logged).filter((line) => !/status of 404/.test(line)));
			} finally {
				await page.context().close();
			}
		}),
		90_000,
	);

	test(
		"the workspace has no view tabs and no top bar: its places are in the sidebar, the keys 1 to 3 go to Home, Projects and Monitors, People opens the share dialog and Files is a row of Resources",
		journey("frame-view-tabs", pages, async () => {
			const page = await e2e.open("alex", "/:org/w/:workspace", WIDE);
			try {
				await page.waitForSelector(CANVAS_READY, T);
				const viewTabs = () => page.locator("[data-content] [data-view-row] [data-view-tab]").evaluateAll((els) => els.map((el) => el.getAttribute("data-view-tab")));
				const frame = async () => {
					expect(await page.locator("[data-top-nav]").count()).toBe(0);
					expect(await page.locator("[data-sidebar='left'] [data-context-switcher]").isVisible()).toBe(true);
					expect(await page.locator("[data-nav-menu]").count()).toBe(0);
					expect(await page.locator("[data-settings-menu]").count()).toBe(0);
				};
				expect(await viewTabs()).toEqual([]);
				await frame();
				// The board's row has the Canvas/List switch.
				expect(await page.locator("[data-view-row] [data-board-view-switch] [role='radio']").evaluateAll((els) => els.map((el) => `${el.getAttribute("data-board-view")}:${el.getAttribute("aria-checked")}`))).toEqual(["canvas:true", "list:false"]);
				// The keys 1 to 3 go to Home, Projects and Monitors.
				await page.locator("[data-canvas]").first().focus();
				for (const [key, view] of [["1", "home"], ["2", "projects"], ["3", "monitors"], ["1", "home"]] as const) {
					await page.keyboard.press(key);
					await page.locator(`[data-view='${view}']`).waitFor(T);
					// A page takes the focus off the board: the next key is pressed with nothing in a field.
					await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
				}
				// Insights and Apps open from More, each marked as the place; Monitors is a row of Runs and Feedback a row of the foot.
				for (const place of ["insights", "apps"] as const) {
					await more(page, place);
					await page.locator(`[data-view='${place}']`).waitFor(T);
					await page.locator(`[data-tab-strip] [data-tab='page:${place}'][data-tab-active]`).waitFor(T);
					await page.locator("[data-sidebar='left'] [data-sidebar-more]").click();
					expect({ place, current: await page.locator(`[data-more-item='${place}']`).getAttribute("data-current") }).toEqual({ place, current: "" });
					await page.keyboard.press("Escape");
					expect(await viewTabs()).toEqual([]);
					await frame();
				}
				await page.locator("[data-nav-kind-section='runs'] [data-nav-doc='monitors']").click();
				await page.locator("[data-view='monitors']").waitFor(T);
				await page.locator("[data-sidebar-foot='feedback']").click();
				await page.locator("[data-view='feedback']").waitFor(T);
				expect(await viewTabs()).toEqual([]);
				// Files opens from the palette (its uploads/ folder is the overview's Files card).
				await openFilesPage(page);
				expect(await viewTabs()).toEqual([]);
				// "People" opens the share dialog.
				await more(page, "people");
				const share = page.getByRole("dialog", { name: /share|invite/i });
				await share.waitFor(T);
				await page.keyboard.press("Escape");
				await share.waitFor({ state: "detached", ...T });
			} finally {
				await page.context().close();
			}
		}),
		90_000,
	);
});

describe("the open tabs", () => {
	test(
		"reloading restores the tabs with their place, selection and unsent text; tabs close and reorder",
		journey("frame-tabs", () => [alex], async () => {
			const page = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
			await page.locator("[data-view='home']").waitFor(T);
			const strip = page.locator("[data-tab-strip]");
			const tabKeys = () => strip.locator("[data-tab]:not([data-tab='home'])").evaluateAll((els) => els.map((el) => el.getAttribute("data-tab")!));
			// A long doc, a project: each opens a tab.
			await openDoc(page);
			const docKey = (await tabKeys()).find((key) => key.startsWith("doc:"))!;
			expect(docKey).toBeTruthy();
			// Pressed while on screen it stays when the project opens; the project stays because it is written in.
			await strip.locator(`[data-tab='${docKey}'][data-tab-active] a`).click();
			await strip.locator(`[data-tab='${docKey}']:not([data-tab-preview])`).waitFor(T);
			const project = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Tab project", instructions: "Say hello", blocks: [] } });
			const list = await navSection(page, "projects");
			await list.locator(`[data-nav-doc='${project.id}'] a`).click();
			await strip.locator(`[data-tab='project:${project.slug}'][data-tab-active]`).waitFor(T);
			// Unsent text in the project's composer.
			const field = page.locator("[data-chat-window] [data-composer-text]").first();
			await field.waitFor(T);
			await field.fill("Not sent yet");
			// Back on the doc: scroll it and select some text.
			await strip.locator(`[data-tab='${docKey}'] a`).click();
			const body = page.locator("[data-doc-page] [data-doc-body] .paper-doc");
			await body.waitFor(T);
			// The editor may redraw as the doc comes in, which drops a selection made before it: select until one holds.
			const selected = await until("some text is selected", async () => {
				await body.evaluate((el) => {
					const range = document.createRange();
					// The first text with something in it that can be selected: the doc's blocks start with control labels and white space.
					const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (node) => (node.textContent!.trim().length > 3 && getComputedStyle(node.parentElement!).userSelect !== "none" && !node.parentElement!.closest("[contenteditable='false']") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
					const text = walker.nextNode()!;
					range.setStart(text, 0);
					range.setEnd(text, Math.min(4, text.textContent!.length));
					const selection = document.getSelection()!;
					selection.removeAllRanges();
					selection.addRange(range);
				});
				await page.waitForTimeout(200);
				return page.evaluate(() => document.getSelection()!.toString());
			}, (now) => now.length > 0, 15_000);
			expect(selected.length).toBeGreaterThan(0);
			await until("it is kept", () => page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("yard:tabs:")).map(([, value]) => value).join()), (now) => now.includes('"selection"') && now.includes("Not sent yet"));

			await page.reload({ waitUntil: "domcontentloaded" });
			await strip.locator(`[data-tab='${docKey}'][data-tab-active]`).waitFor(T);
			await strip.locator(`[data-tab='project:${project.slug}']`).waitFor(T);
			await until("the selection is back", () => page.evaluate(() => document.getSelection()?.toString()), (now) => now === selected, 15_000);
			await strip.locator(`[data-tab='project:${project.slug}'] a`).click();
			await until("the unsent text is back", () => field.inputValue(), (now) => now === "Not sent yet", 15_000);

			// Reorder by dragging, then close: the neighbour comes forward.
			const before = await tabKeys();
			await strip.locator(`[data-tab='${before[1]}']`).dragTo(strip.locator(`[data-tab='${before[0]}']`));
			await until("the order changes", tabKeys, (now) => now[0] === before[1]);
			await strip.locator(`[data-tab='project:${project.slug}']`).hover();
			await strip.locator(`[data-tab='project:${project.slug}'] button[aria-label^='Close']`).click();
			await strip.locator(`[data-tab='project:${project.slug}']`).waitFor({ state: "detached", ...T });
			await strip.locator(`[data-tab='${docKey}'][data-tab-active]`).waitFor(T);
			await page.reload({ waitUntil: "domcontentloaded" });
			await strip.locator(`[data-tab='${docKey}'][data-tab-active]`).waitFor(T);
			expect(await strip.locator(`[data-tab='project:${project.slug}']`).count()).toBe(0);
			await page.close();
		}),
		120_000,
	);
});

describe("a runner that is away", () => {
	test(
		"with the runner offline a project shows its saved state and the offline banner",
		journey("frame-offline-project", pages, async () => {
			const project = e2e.seeded.container!;
			const { title } = await containerOf(project.id) as unknown as { title: string };
			const logged = e2e.errors.length;
			await e2e.stack.runner.stop();
			const page = await e2e.open("alex", `/:org/w/:workspace/c/${project.slug}`, { width: 1440, height: 900 }, { docs: true });
			try {
				await page.locator("[data-offline-banner]").waitFor(T);
				expect(await page.locator("[data-offline-banner]").innerText()).toContain("offline, so this workspace is read-only");
				await page.locator("[data-view='container']").waitFor(T);
				await page.locator("[data-project-header] [data-project-title]").filter({ hasText: title }).first().waitFor(T);
				await page.locator(`[data-tab-strip] [data-tab='project:${project.slug}'][data-tab-active]`).waitFor(T);
				const list = await sidebarView(page, "projects");
				await list.locator(`[data-nav-doc='${project.id}'] [aria-current='page']`).waitFor(T);
				await until("the bar says the runner is away", () => page.locator("[data-footer-status]").getAttribute("data-footer-status"), (dot) => dot === "danger");
			} finally {
				await e2e.stack.runner.start();
			}
			await page.locator("[data-offline-banner]").waitFor({ state: "detached", timeout: 30_000 });
			await page.close();
			// What the runner's absence made the browser log (failed resources) belongs to this journey, not to the rest.
			e2e.errors.splice(logged, e2e.errors.length - logged, ...e2e.errors.slice(logged).filter((line) => !/Failed to load resource/.test(line)));
		}),
		120_000,
	);
});

test("the frame's quick ways logged no errors", () => {
	// A terminal first asks for a direct address of the runner; this one has none, and the 409 that says so sends it through the relay. The browser logs that answer as a failed resource.
	expect(e2e.errors.filter((e) => !/Failed to load resource: the server responded with a status of 409/.test(e))).toEqual([]);
});
