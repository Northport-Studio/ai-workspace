import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { boardGroup, CANVAS_READY, journey, openProjectsPage, showProjects, toast, viaPalette } from "./helpers.ts";

/**
 * The workspace frame's quick ways around: the top bar's logo and its two
 * switchers (organization, workspace), the projects panel's rail,
 * a project row's quick actions and its progress from the agent's task list,
 * clearing notifications, the connection's ping times in the footer (and the
 * canvas going read-only while it lags), and the terminal's clipboard.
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
/** The row itself: its wrapper has no box of its own. */
const rowButton = (page: Page, containerSlug: string) => row(page, containerSlug).getByRole("button").first();
const tools = (page: Page) => page.getByRole("toolbar", { name: "Canvas tools" });
/** The top bar's one organisation / workspace switcher, and the panel it opens. */
const switcher = (page: Page) => page.locator("[data-top-nav] [data-context-switcher]");
const panel = (page: Page) => page.locator("[data-nav-panel='context']");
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

describe("the top bar", () => {
	test(
		"the logo goes to the organization's workspaces; the switcher is a panel that switches workspace by pointer and by keyboard",
		journey("frame-nav-workspace", pages, async () => {
			alex = await e2e.open("alex", "/:org/w/:workspace");
			await alex.waitForSelector(CANVAS_READY, T);

			const logo = alex.locator("[data-top-nav]").getByRole("link", { name: "Yard home" });
			expect(await logo.getAttribute("href")).toBe(`/${org}`);

			const button = switcher(alex);
			expect(await button.innerText()).toContain("Asset library");
			expect(await button.innerText()).toContain(ORG_NAME);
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
			// Under the workspaces: New workspace, its settings and repositories; the seeded workspace has its Quick start guide put away, so it is offered again.
			expect(await menu.locator("[data-nav-action]:not([data-context-orgs] [data-nav-action])").allInnerTexts()).toEqual(["All workspaces", "New workspace", "Workspace settings", "Repositories", "Show the quick start"]);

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
			// It opens (on its board for the journeys' browsers; a browser that has not been here gets Home: `home.test.ts`).
			await alex.waitForURL(new RegExp(`/${org}/w/${otherWorkspace.slug}(/home)?$`), T);
			await alex.locator("[data-page='workspace'] [data-view]").first().waitFor(T);
			expect(await switcher(alex).innerText()).toContain("Billing portal");
			expect(await panel(alex).count()).toBe(0);

			// Back with the pointer.
			await switcher(alex).click();
			await panel(alex).locator("[data-nav-item]").filter({ hasText: "Asset library" }).click();
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}$`), T);
			await alex.waitForSelector(CANVAS_READY, T);

			// "New workspace" opens the dialog right here; "All workspaces" and the logo go to the list.
			await switcher(alex).click();
			await panel(alex).locator("[data-nav-action='new']").click();
			await alex.locator("[data-dialog='new-workspace']").waitFor(T);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='new-workspace']").waitFor({ state: "detached", ...T });
			await logo.click();
			await alex.waitForURL(new RegExp(`/${org}$`), T);
			await alex.locator(`[data-workspace='${slug}']`).waitFor(T);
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
		"on a phone the switcher, the faces, Search, the bell and the account fit, and the switcher opens as a sheet",
		journey("frame-nav-phone", pages, async () => {
			const phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 });
			try {
				await phone.waitForSelector(CANVAS_READY, T);
				const fits = await phone.locator("[data-top-nav]").evaluate((header) => {
					const out: string[] = [];
					if (header.scrollWidth > header.clientWidth) out.push(`the bar is ${header.scrollWidth}px wide in ${header.clientWidth}px`);
					for (const el of header.querySelectorAll("a, button")) {
						// What the phone layout leaves out (the logo, Invite) is not drawn at all; what is drawn must be on screen.
						if (el.getClientRects().length === 0) continue;
						const box = el.getBoundingClientRect();
						if (box.width === 0) out.push(`no width: ${el.getAttribute("aria-label") ?? el.textContent}`);
						else if (box.left < 0 || box.right > window.innerWidth) out.push(`off screen: ${el.getAttribute("aria-label") ?? el.textContent}`);
					}
					return out;
				});
				expect(fits).toEqual([]);
				expect(await switcher(phone).isVisible()).toBe(true);
				expect(await phone.locator("[data-top-nav] button[data-presence]").isVisible()).toBe(true);
				expect(await phone.locator("[data-top-nav] [data-top-search]").isVisible()).toBe(true);
				expect(await phone.locator("[data-top-nav] [data-notifications] button").isVisible()).toBe(true);
				expect(await phone.locator("[data-top-nav] [data-account-menu]").isVisible()).toBe(true);
				// No Menu: what it held is in the switcher's sheet and the account's.
				expect(await phone.locator("[data-top-nav-menu]").count()).toBe(0);
				await switcher(phone).click();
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
		"projects are on the Projects page (reached from the palette), not rows of the sidebar's places or icons of its rail: each open one is a row there with its status",
		journey("frame-sidebar-count", pages, async () => {
			await openWorkspace(alex);
			const created = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Slow task", instructions: "A task that takes a while.", blockIds: [], repos: [] } });
			slow = await until("the spec draft", () => containerOf(created.id), (c) => c.status === "draft", 30_000);
			const open = (await e2e.api<{ containers: unknown[] }>("alex", `/v1/workspaces/${workspaceId}/containers`)).containers.length;
			expect(open).toBe(2);

			// On the board the sidebar starts as a rail: the places, no icon per project.
			if (await alex.locator("[data-projects-panel='open']").count()) await alex.locator("[data-projects-panel='open']").getByRole("button", { name: "Collapse" }).click();
			const rail = alex.locator("[data-projects-panel='rail']");
			await rail.waitFor(T);
			expect(await rail.locator("[data-rail-project], [data-container-row]").count()).toBe(0);
			// The rail has Home and Files on top and the lower places; Projects is not one of them.
			await rail.locator("[data-sidebar-nav='home']").waitFor(T);
			expect(await rail.locator("[data-sidebar-nav='projects']").count()).toBe(0);
			// The Projects page lists them, and says how many are open.
			await showProjects(alex);
			expect(await alex.locator("[data-sidebar='left'] [data-container-row]").count()).toBe(0);
			await until("one row per open project", () => alex.locator("[data-view='projects'] [data-container-row]").count(), (n) => n === open);
			expect((await alex.locator("[data-view='projects'] [data-projects-lead]").innerText()).trim()).toMatch(/^2 open/);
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
			await rowButton(alex, slow.slug).hover();
			expect(await item.locator("[data-row-action]").evaluateAll((els) => els.map((el) => el.getAttribute("data-row-action")))).toEqual(["start", "close", "menu"]);
			await item.getByRole("button", { name: "Start work: Slow task" }).click();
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
			expect(await item.locator("[data-progress-text]").innerText()).toBe("2/4 tasks done, 1 in progress");
			expect(await item.locator("[data-progress-caption]").innerText()).toContain("Write the code");
			// The task is the one line under the bar: no list of the commands the agent ran.
			expect(await item.locator("[data-row-steps], [data-row-step], [data-row-step-live]").count()).toBe(0);
			// One bar in two parts: what is done, then what is being worked on.
			expect(await item.locator("[data-progress-bar] > [data-progress-part='done']").evaluate((el) => (el as HTMLElement).style.width)).toBe("50%");
			expect(await item.locator("[data-progress-bar] > [data-progress-part='active']").evaluate((el) => (el as HTMLElement).style.width)).toBe("25%");
			// While it runs the quick action is Stop.
			await rowButton(alex, slow.slug).hover();
			expect(await item.locator("[data-row-action]").evaluateAll((els) => els.map((el) => el.getAttribute("data-row-action")))).toEqual(["stop", "close", "menu"]);

			await item.getByRole("button", { name: "Stop agent: Slow task" }).click();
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
			await rowButton(alex, slow.slug).hover();
			await item.getByRole("button", { name: "Start work: Slow task" }).click();
			await alex.waitForSelector(`[data-container-row='${slow.slug}'][data-agent='running']`, T);

			expect(await item.getAttribute("data-status")).toBe("ready");

			await rowButton(alex, slow.slug).hover();
			await item.getByRole("button", { name: "Close project (archive): Slow task" }).click();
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
		"the footer shows one health status and its card the ping times; when replies stop the card says how long ago the last one was, the status reads Lagging, the top bar and the canvas say read-only, and the canvas goes read-only until they come back",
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
				// One status in the footer; the card it opens has the round trips.
				const status = page.locator("[data-footer-status]");
				await until("the footer says the workspace is healthy", () => status.innerText(), (t) => t.includes("Connected"), 20_000);
				expect(await page.locator("[data-footer-ping]").count()).toBe(0);
				await status.getByRole("button").click();
				const card = page.locator("[data-health-card]");
				await page.waitForSelector("[data-health-card][data-api-ms][data-runner-ms]", T);
				expect(await card.getByRole("tab").allInnerTexts()).toEqual(["Connection", "Runner", "Storage"]);
				expect(await card.innerText()).toMatch(/This browser to the API\s+\d+ ms\s+API to the runner\s+\d+ ms/);
				expect(Number(await card.getAttribute("data-api-ms"))).toBeLessThan(2000);
				expect(await page.locator("[data-footer-stale]").count()).toBe(0);
				expect(await status.getAttribute("data-lagging")).toBeNull();
				await card.getByRole("tab", { name: "Runner" }).click();
				expect(await card.locator("[data-health-tab='runner']").innerText()).toMatch(/Runner\s+Online\s+Canvas and files\s+Editable/);
				// The runner's machine says how busy it is with its next pong to the API.
				await page.waitForSelector("[data-health-host] [data-meter='RAM']", { timeout: 20_000 });
				expect(await card.locator("[data-health-host]").innerText()).toMatch(/RAM\s+[\d.]+ of [\d.]+ GB/);
				await card.getByRole("tab", { name: "Storage" }).click();
				expect(await card.locator("[data-health-tab='storage']").innerText()).toMatch(/Storage\s+(Persisted|Not synced yet)\s+Last sync/);
				await card.getByRole("tab", { name: "Connection" }).click();
				expect(await tools(page).locator("[data-tool='add']").isDisabled()).toBe(false);

				dropPongs = true;
				// Over five seconds without a reply: the card says how long ago the last one was.
				const stale = page.locator("[data-health-card] [data-footer-stale]");
				await stale.waitFor({ timeout: 15_000 });
				expect(await stale.innerText()).toMatch(/Last reply \d+ s ago/);
				// Over twelve: lagging, the status and its dot say so, and the canvas is read-only.
				await page.waitForSelector("[data-footer-status][data-lagging]", { timeout: 20_000 });
				expect(await status.innerText()).toContain("Lagging");
				await until("the canvas is read-only", () => tools(page).locator("[data-tool='add']").isDisabled(), Boolean, 10_000);
				// The top bar and the canvas say it too, in words: read-only because the connection lags, not because the runner is gone.
				const chip = page.locator("[data-runner-chip='lagging']");
				await chip.waitFor({ timeout: 10_000 });
				expect(await chip.innerText()).toMatch(/Connection lagging[\s\S]*Read-only/);
				expect(await page.locator("[data-canvas-offline-pill][data-lagging]").innerText()).toContain("Connection lagging, read-only");
				await card.getByRole("tab", { name: "Runner" }).click();
				expect(await card.locator("[data-health-tab='runner']").innerText()).toMatch(/Read-only[\s\S]*Lag\s+(No reply from the API|Reconnecting)/);
				await card.getByRole("tab", { name: "Connection" }).click();

				dropPongs = false;
				// The next answered ping clears it.
				await page.waitForSelector("[data-footer-status]:not([data-lagging])", { timeout: 20_000 });
				await until("the status is healthy again", () => status.innerText(), (t) => t.includes("Connected"), 20_000);
				await until("the canvas is editable again", () => tools(page).locator("[data-tool='add']").isDisabled(), (disabled) => !disabled, 20_000);
				await until("the top bar's chip is gone", () => page.locator("[data-runner-chip]").count(), (n) => n === 0, 10_000);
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
				await page.locator("footer").getByRole("button", { name: "Terminal" }).click();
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
	/** Where the parts of the frame are: the sidebar, the toolbar row of the page, the chat column. */
	const frameOf = async (page: Page) => {
		const [sidebar, row, chat] = [await box(page, "[data-sidebar='left']"), await box(page, "[data-content] [data-view-row]"), await box(page, "[data-chat-window='open'][data-chat-docked]")];
		return { sidebar: { x: sidebar.x, width: sidebar.width }, rowX: row.x, rowY: row.y, chat: { x: chat.x, width: chat.width } };
	};
	const project = () => e2e.seeded.container!.slug;

	test(
		"the sidebar and the chat column stay where they are from a board to Home, the Projects page, a project, the monitors, Pinned, the files and back; the board's row is where it was",
		journey("frame-steady", pages, async () => {
			const page = await e2e.open("alex", "/:org/w/:workspace", WIDE);
			/** The sidebar and the chat column: what every page of the workspace has beside it. */
			const sidesOf = async () => {
				const [sidebar, chat] = [await box(page, "[data-sidebar='left']"), await box(page, "[data-chat-window='open'][data-chat-docked]")];
				return { sidebar: { x: sidebar.x, width: sidebar.width }, chat: { x: chat.x, width: chat.width } };
			};
			try {
				await page.waitForSelector(CANVAS_READY, T);
				const board = await frameOf(page);
				const sides = { sidebar: board.sidebar, chat: board.chat };
				// Nothing lies over the board: the canvas starts right of the sidebar and ends where the chat column starts.
				const canvas = await box(page, "[data-view='canvas'] [data-canvas-area]");
				expect(canvas.x).toBeGreaterThanOrEqual(board.sidebar.x + board.sidebar.width - 1);
				expect(canvas.x + canvas.width).toBeLessThanOrEqual(board.chat.x + 1);
				expect(await page.locator("[data-floating]").count()).toBe(0);
				// The board's tabs are on a strip of their own along the bottom, as sheets; the top row keeps the tools.
				expect(await page.locator("[data-board-dock] [data-dock-boards] [data-sheet-tabs] [data-sheet-tab]").evaluateAll((els) => els.map((el) => el.textContent?.trim().replace(/\s*\d+$/, "")))).toEqual(["Main"]);
				expect(await page.locator("[data-view-row] [data-sheet-tab]").count()).toBe(0);
				const tabsBox = await box(page, "[data-board-dock] [data-sheet-tabs]");
				expect(Math.round(tabsBox.x - board.rowX)).toBeLessThanOrEqual(12);
				expect(tabsBox.y).toBeGreaterThan(canvas.y + canvas.height - 2);
				expect(Math.round((await box(page, "[data-board-dock]")).height)).toBe(40);

				// Home and the Projects page, from the rail: pages without a board's row or tabs.
				await page.locator("[data-sidebar='left'] [data-sidebar-nav='home']").click();
				await page.locator("[data-view='home']").waitFor(T);
				expect(await sidesOf()).toEqual(sides);
				expect(await page.locator("[data-sheet-tabs]").count()).toBe(0);
				await openProjectsPage(page);
				await page.locator("[data-view='projects'] [data-projects-list]").waitFor(T);
				expect(await sidesOf()).toEqual(sides);
				// A project, from its row there: it has no board tabs, and its row under its board's Projects is the place in the sidebar.
				await page.locator(`[data-view='projects'] [data-container-row='${project()}']`).getByRole("button").first().click();
				await page.locator("[data-view='container']").waitFor(T);
				const onProject = await box(page, "[data-sidebar='left']");
				expect({ x: onProject.x, width: onProject.width }).toEqual(board.sidebar);
				expect(await page.locator("[data-sheet-tabs]").count()).toBe(0);
				expect(await page.locator("[data-sidebar='left'] [data-sidebar-nav='projects']").count()).toBe(0);
				await page.locator(`[data-sidebar='left'] [data-nav-board-docs] [data-nav-doc='${e2e.seeded.container!.id}'][data-nav-kind='project'] [aria-current='page']`).waitFor(T);

				// The monitors from the rail, Pinned and the files from the command palette; then the board again.
				await page.locator("[data-sidebar='left'] [data-sidebar-nav='monitors']").click();
				await page.locator("[data-view='monitors']").waitFor(T);
				expect(await sidesOf()).toEqual(sides);
				await viaPalette(page, "Go to Pinned");
				await page.locator("[data-view='pinned']").waitFor(T);
				expect(await sidesOf()).toEqual(sides);
				// The files: the bare address is Home with the Files panel beside the sidebar; the sidebar's Files puts it away.
				await viaPalette(page, "Go to files");
				await page.locator("[data-view='home']").waitFor(T);
				await page.locator("[data-files-panel-body]").waitFor(T);
				expect(await sidesOf()).toEqual(sides);
				await page.locator("[data-sidebar='left'] [data-sidebar-nav='files']").click();
				await page.locator("[data-files-panel-body]").waitFor({ state: "detached", ...T });
				await page.locator("[data-sidebar='left'] [data-sidebar-nav='board']").first().click();
				await page.waitForSelector(CANVAS_READY, T);
				expect(await frameOf(page)).toEqual(board);
			} finally {
				await page.context().close();
			}
		}),
		90_000,
	);

	test(
		"the board's work composer is centred in the canvas beside a docked chat, and in the room left of a floating chat panel on a narrower window",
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
			const place = async (page: Page, mode: "minimised" | "open" | "expanded") => {
				const header = page.locator("[data-chat-header]");
				if (mode === "minimised") {
					if (await header.count()) await header.getByRole("button", { name: "Minimise chat" }).click();
					await page.locator("[data-canvas-dock] [data-chat-window='minimised']").waitFor(T);
				} else {
					if (!(await header.count())) await page.keyboard.press("Control+Shift+J");
					await page.locator("[data-chat-window='open'], [data-chat-window='expanded']").waitFor(T);
					const expanded = (await page.locator("[data-chat-window='expanded']").count()) > 0;
					if (expanded !== (mode === "expanded")) await header.getByRole("button", { name: expanded ? "Shrink chat" : "Expand chat" }).click();
					await page.locator(`[data-chat-window='${mode}']`).waitFor(T);
				}
				await page.locator("[data-canvas]").first().focus();
			};
			const middleOf = async (page: Page) => {
				const area = await box(page, "[data-view='canvas'] [data-canvas-area]");
				return Math.round(area.x + area.width / 2);
			};

			// A wide window: the chat is a column, so the bar is in the middle of the canvas whether the chat is there or not.
			const page = await e2e.open("alex", "/:org/w/:workspace", WIDE);
			try {
				await page.waitForSelector(CANVAS_READY, T);
				await page.locator("[data-chat-window='open'][data-chat-docked]").waitFor(T);
				// A column has nothing to expand into: the head offers no Expand.
				expect(await page.locator("[data-chat-header]").getByRole("button", { name: "Expand chat" }).count()).toBe(0);
				await select(page, 0);
				expect(Math.abs((await centreOfBar(page)) - (await middleOf(page)))).toBeLessThanOrEqual(2);
				const withChat = await box(page, "[data-view='canvas'] [data-canvas-area]");
				await place(page, "minimised");
				const without = await box(page, "[data-view='canvas'] [data-canvas-area]");
				expect(without.width).toBeGreaterThan(withChat.width + 300);
				await select(page, 0);
				expect(Math.abs((await centreOfBar(page)) - (await middleOf(page)))).toBeLessThanOrEqual(2);
				await place(page, "open");
			} finally {
				await page.context().close();
			}

			// Under 1150px the chat floats over the page: the bar is in the room left of the panel, and only the chat's mode moves it.
			const narrow = await e2e.open("alex", "/:org/w/:workspace", { width: 1100, height: 900 });
			try {
				await narrow.waitForSelector(CANVAS_READY, T);
				expect(await narrow.locator("[data-chat-docked]").count()).toBe(0);
				await select(narrow, 0);
				const area = await box(narrow, "[data-view='canvas'] [data-canvas-area]");
				await place(narrow, "minimised");
				const middle = await centreOfBar(narrow);
				expect(Math.abs(middle - Math.round(area.x + area.width / 2))).toBeLessThanOrEqual(2);
				const at: Record<"minimised" | "open" | "expanded", number> = { minimised: middle, open: 0, expanded: 0 };
				for (const mode of ["open", "expanded"] as const) {
					await place(narrow, mode);
					const chat = await box(narrow, `[data-chat-window='${mode}']`);
					at[mode] = await centreOfBar(narrow);
					expect(Math.abs(at[mode] - Math.round((area.x + chat.x - 8) / 2))).toBeLessThanOrEqual(2);
				}
				// Each mode puts it back where that mode had it.
				for (const mode of ["open", "minimised", "expanded", "open"] as const) {
					await place(narrow, mode);
					expect(await centreOfBar(narrow)).toBe(at[mode]);
				}
			} finally {
				await narrow.context().close();
			}
		}),
		120_000,
	);

	test(
		"one sidebar lists Home and Files, the boards with their groups, the lower places and the foot rows; a board's tabs are first in its top row, which switch and add them",
		journey("frame-board-tabs", pages, async () => {
			const page = await e2e.open("alex", "/:org/w/:workspace", WIDE);
			try {
				await page.waitForSelector(CANVAS_READY, T);
				await showProjects(page, "boards");
				const sidebar = page.locator("[data-sidebar='left']");
				expect(await sidebar.locator("[data-sidebar-section='nav'] [data-sidebar-nav]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-nav")))).toEqual(["home", "files"]);
				expect(await sidebar.locator("[data-sidebar-section]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-section")))).toEqual(["nav", "boards", "lower", "outline", "foot"]);
				// Below the boards: Monitors, Insights, Apps and Feedback, with no "Work" header. Projects and Pinned are not rows (the palette goes there).
				expect(await sidebar.locator("[data-sidebar-section='lower'] [data-sidebar-nav]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-nav")))).toEqual(["monitors", "insights", "apps", "feedback"]);
				expect(await sidebar.getByText("Work", { exact: true }).count()).toBe(0);
				expect(await sidebar.locator("[data-sidebar-section='foot'] [data-sidebar-foot]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-foot")))).toEqual(["repositories", "people", "settings"]);
				expect(await sidebar.locator("[data-sidebar-section='foot'] [data-nav-runner]").getAttribute("data-nav-runner")).toBe("ok");
				expect(await sidebar.getByText("Dashboards").count()).toBe(0);
				// The open board is marked; projects are not rows here.
				expect(await sidebar.locator("[data-nav-board][data-current] [data-sidebar-nav='board']").getAttribute("aria-current")).toBe("page");
				expect(await sidebar.locator("[data-container-row]").count()).toBe(0);
				// The board unfolds into its groups, Docs, Prototypes, Projects and Research, in the same tree, without leaving
				// the board; the seeded project (it has no tab, so it is the first board's) is under Projects. Its header folds it.
				const tree = await boardGroup(page, "projects");
				expect(await page.locator("[data-view='canvas']").count()).toBe(1);
				expect(await tree.locator("[data-nav-group]").evaluateAll((els) => els.map((el) => el.getAttribute("data-nav-group")))).toEqual(["docs", "prototypes", "projects", "research"]);
				await tree.locator(`[data-nav-doc='${e2e.seeded.container!.id}'][data-nav-kind='project']`).waitFor(T);
				expect(await sidebar.locator("[data-sidebar-section]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-section")))).toEqual(["nav", "boards", "lower", "outline", "foot"]);
				await tree.locator("[data-nav-group='projects']").press("Enter");
				await until("the projects are folded", () => tree.locator("[data-nav-doc][data-nav-kind='project']").count(), (n) => n === 0);
				expect(await tree.locator("[data-nav-group='projects']").getAttribute("aria-expanded")).toBe("false");
				await tree.locator("[data-nav-group='projects']").click();
				await tree.locator(`[data-nav-doc='${e2e.seeded.container!.id}'][data-nav-kind='project']`).waitFor(T);
				// Boards folds from its header, and stays folded after a reload.
				await sidebar.locator("[data-nav-section-fold='boards']").click();
				await until("Boards is folded", () => sidebar.locator("[data-sidebar-section='boards'][data-folded]").count(), (n) => n === 1);
				expect(await sidebar.locator("[data-sidebar-section='boards'] [data-nav-board]").count()).toBe(0);
				await page.reload();
				await page.waitForSelector(CANVAS_READY, T);
				await sidebar.locator("[data-sidebar-section='boards'][data-folded]").waitFor(T);
				await sidebar.locator("[data-nav-section-fold='boards']").click();
				await sidebar.locator("[data-sidebar-section='boards'] [data-nav-board] [data-sidebar-nav='board']").first().waitFor(T);
				// Its right edge resizes it: dragged wider, kept for the next visit, and Home gives the default back.
				const widthOf = async () => Math.round((await box(page, "[data-sidebar='left']")).width);
				const startWidth = await widthOf();
				const edge = await box(page, "[data-sidebar-resize]");
				await page.mouse.move(edge.x + edge.width / 2, edge.y + 200);
				await page.mouse.down();
				await page.mouse.move(edge.x + edge.width / 2 + 80, edge.y + 200, { steps: 4 });
				await page.mouse.up();
				await until("the sidebar is wider", widthOf, (width) => width === startWidth + 80);
				expect(JSON.parse((await page.evaluate(() => localStorage.getItem("yard:workspace-frame")))!).sidebarWidth).toBe(startWidth + 80);
				await page.locator("[data-sidebar-resize]").press("Home");
				await until("the default width is back", widthOf, (width) => width === startWidth);
				// "On this tab": the open tab's blocks; a click selects one on the canvas.
				const row = sidebar.locator("[data-tab-outline] [data-list-row]").first();
				const target = (await row.getAttribute("data-list-row"))!;
				await row.click();
				await until("the outline's pick is selected", () => page.locator(`[data-canvas-layer] [data-bid='${target}']`).getAttribute("data-selected"), (v) => v !== null);
				await page.keyboard.press("Escape");
				// The foot rows: Settings and Repositories open the settings dialog on their tab, People the share dialog.
				await sidebar.locator("[data-sidebar-foot='repositories']").click();
				await page.locator("[data-dialog='workspace-settings'] [data-settings-panel='repositories']").waitFor(T);
				await page.keyboard.press("Escape");
				await page.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });
				await sidebar.locator("[data-sidebar-foot='settings']").click();
				await page.locator("[data-dialog='workspace-settings']").waitFor(T);
				expect(new URL(page.url()).searchParams.get("settings")).toBe("general");
				await page.keyboard.press("Escape");
				await page.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });

				// The tabs are on the strip along the bottom of the board, and stop short of the chat column.
				const tabs = page.locator("[data-board-dock] [data-sheet-tabs]");
				await page.locator("[data-chat-window='open']").waitFor(T);
				const strip = await box(page, "[data-board-dock]");
				expect(strip.x + strip.width).toBeLessThanOrEqual((await box(page, "[data-chat-window='open'][data-chat-docked]")).x + 1);
				await tabs.getByRole("button", { name: "New tab" }).click();
				const added = await until("a new tab, opened", () => page.locator("[data-view='canvas']").getAttribute("data-sheet"), (sheet) => !!sheet && sheet !== "first");
				await until("its tab is the open one", () => tabs.locator("[data-sheet-tab][data-active]").getAttribute("data-sheet-tab"), (id) => id === added);
				// The address follows the open tab (it is written once the tab is shown).
				await until("the tab is in the address", () => new URL(page.url()).searchParams.get("sheet"), (sheet) => sheet === added);
				// A tab's menu opens upward, over the strip; the open tab has its line on top.
				await tabs.locator(`[data-sheet-tab='${added}']`).hover();
				await tabs.locator(`[data-sheet-tab='${added}'] [data-sheet-menu-button]`).click();
				const menuItem = page.locator("[data-sheet-command='rename']");
				await menuItem.waitFor(T);
				expect((await menuItem.boundingBox())!.y).toBeLessThan((await box(page, "[data-board-dock]")).y);
				await page.keyboard.press("Escape");
				await menuItem.waitFor({ state: "detached", ...T });
				// The board in the sidebar counts its tabs.
				await until("the board has two tabs", () => sidebar.locator("[data-nav-board][data-current] [data-nav-board-tabs]").innerText().catch(() => ""), (t) => t === "2 tabs");
				await tabs.locator("[data-sheet-tab='first'] [role='tab']").click();
				await until("back on the first tab", () => page.locator("[data-view='canvas']").getAttribute("data-sheet"), (sheet) => sheet === "first");
				await page.waitForSelector(CANVAS_READY, T);
				// Remembered: the board's row opens the tab that was open last.
				await tabs.locator(`[data-sheet-tab='${added}'] [role='tab']`).click();
				await until("on the new tab", () => page.locator("[data-view='canvas']").getAttribute("data-sheet"), (sheet) => sheet === added);
				await openProjectsPage(page);
				await page.locator("[data-view='projects'] [data-projects-list]").waitFor(T);
				await sidebar.locator("[data-nav-board] [data-sidebar-nav='board']").first().click();
				await until("the board's row went back to it", () => page.locator("[data-view='canvas']").getAttribute("data-sheet").catch(() => null), (sheet) => sheet === added);
				await e2e.api("alex", `/v1/sheets/${added}`, { method: "DELETE" });
				await until("back on the first tab once it is gone", () => page.locator("[data-view='canvas']").getAttribute("data-sheet").catch(() => null), (sheet) => sheet === "first", 20_000);
			} finally {
				await page.context().close();
			}
		}),
		90_000,
	);

	test(
		"the workspace has no view tabs, no Projects menu and no links in the top bar: its places are in the sidebar, the keys 1 to 4 go to Home, the board, Projects and Monitors, Invite opens the share dialog and Files is in the footer",
		journey("frame-view-tabs", pages, async () => {
			const page = await e2e.open("alex", "/:org/w/:workspace", WIDE);
			try {
				await page.waitForSelector(CANVAS_READY, T);
				const viewTabs = () => page.locator("[data-content] [data-view-row] [data-view-tab]").evaluateAll((els) => els.map((el) => el.getAttribute("data-view-tab")));
				const topBar = async () => {
					const nav = page.locator("[data-top-nav]");
					expect(await nav.locator("[data-context-switcher]").isVisible()).toBe(true);
					expect(await nav.locator("[data-nav-menu]").count()).toBe(0);
					// No gear and no links to places: the sidebar has those.
					for (const name of ["Files", "Pinned", "Monitors"]) expect({ name, links: await nav.getByRole("link", { name, exact: true }).count() }).toEqual({ name, links: 0 });
					expect(await nav.getByRole("button", { name: "Workspace settings" }).count()).toBe(0);
					expect(await nav.getByRole("button", { name: "Share" }).count()).toBe(0);
					expect((await nav.locator("[data-invite] button").innerText()).trim()).toBe("Invite");
				};
				expect(await viewTabs()).toEqual([]);
				await topBar();
				// The board's row has the Canvas/List switch.
				expect(await page.locator("[data-view-row] [data-board-view-switch] [role='radio']").evaluateAll((els) => els.map((el) => `${el.getAttribute("data-board-view")}:${el.getAttribute("aria-checked")}`))).toEqual(["canvas:true", "list:false"]);
				// The keys 1 to 4 go to Home, the board, Projects and Monitors.
				await page.locator("[data-canvas]").first().focus();
				for (const [key, view] of [["1", "home"], ["2", "canvas"], ["3", "projects"], ["4", "monitors"], ["2", "canvas"]] as const) {
					await page.keyboard.press(key);
					await page.locator(`[data-view='${view}']`).waitFor(T);
					// A page takes the focus off the board: the next key is pressed with nothing in a field.
					await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
				}
				await page.waitForSelector(CANVAS_READY, T);
				// Monitors, Insights, Apps and Feedback open from the sidebar, each marked as the place.
				for (const place of ["monitors", "insights", "apps", "feedback", "home"] as const) {
					await page.locator(`[data-sidebar='left'] [data-sidebar-nav='${place}']`).click();
					await page.locator(`[data-view='${place}']`).waitFor(T);
					expect({ place, current: await page.locator(`[data-sidebar='left'] [data-sidebar-nav='${place}']`).getAttribute("aria-current") }).toEqual({ place, current: "page" });
					expect(await viewTabs()).toEqual([]);
					await topBar();
				}
				// Files is in the footer too: Home, with the Files panel beside the sidebar.
				await page.locator("[data-footer-files]").click();
				await page.locator("[data-files-panel-body]").waitFor(T);
				await page.locator("[data-view='home']").waitFor(T);
				expect(await viewTabs()).toEqual([]);
				// "Invite" opens the share dialog.
				await page.locator("[data-top-nav] [data-invite] button").click();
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

test("the frame's quick ways logged no errors", () => {
	// A terminal first asks for a direct address of the runner; this one has none, and the 409 that says so sends it through the relay. The browser logs that answer as a failed resource.
	expect(e2e.errors.filter((e) => !/Failed to load resource: the server responded with a status of 409/.test(e))).toEqual([]);
});
