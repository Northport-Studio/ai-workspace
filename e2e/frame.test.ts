import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { CANVAS_READY, journey, showProjects, toast } from "./helpers.ts";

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
const row = (page: Page, containerSlug: string) => page.locator(`[data-sidebar='left'] [data-container-row='${containerSlug}']`);
/** The row itself: its wrapper has no box of its own. */
const rowButton = (page: Page, containerSlug: string) => row(page, containerSlug).getByRole("button").first();
const tools = (page: Page) => page.getByRole("toolbar", { name: "Canvas tools" });
/** The top bar's organization or workspace switcher, and the menu it opens. */
const switcher = (page: Page, which: "org" | "workspace") => page.locator(`[data-top-nav] [data-nav-menu='${which}']`);
const panel = (page: Page, which: "org" | "workspace") => page.locator(`[data-nav-panel='${which}']`);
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
		"the logo goes to the organization's workspaces; the workspace switcher is a menu that switches workspace by pointer and by keyboard",
		journey("frame-nav-workspace", pages, async () => {
			alex = await e2e.open("alex", "/:org/w/:workspace");
			await alex.waitForSelector(CANVAS_READY, T);

			const logo = alex.locator("[data-top-nav]").getByRole("link", { name: "Yard home" });
			expect(await logo.getAttribute("href")).toBe(`/${org}`);

			const button = switcher(alex, "workspace");
			expect((await button.innerText()).trim()).toBe("Asset library");
			expect(await button.getAttribute("aria-expanded")).toBe("false");
			await button.click();
			const menu = panel(alex, "workspace");
			await menu.waitFor(T);
			const items = menu.locator("[data-nav-item]");
			await until("both workspaces are listed", () => items.allInnerTexts(), (names) => names.some((n) => n.includes("Asset library")) && names.some((n) => n.includes("Billing portal")));
			// The open one is marked and says so; the search field has the focus; each says whether its runner is online.
			expect(await menu.locator("[data-nav-item][aria-current='page']").innerText()).toMatch(/Asset library[\s\S]*Open/);
			await until("the search field has the focus", () => alex.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type ?? ""), (type) => type === "search");
			await until("each runner is online", () => items.filter({ hasText: "Ready" }).count(), (n) => n === 2);
			// The seeded workspace has its Quick start guide put away: the menu offers it again.
			expect(await menu.locator("[data-nav-action]").allInnerTexts()).toEqual(["Show the quick start", "Create workspace", "All workspaces"]);

			// Escape closes it and gives the focus back to the switcher.
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", ...T });
			expect(await button.evaluate((el) => el === document.activeElement)).toBe(true);

			// Enter opens it; arrow keys, End and Home move through it; typing finds a workspace; Enter goes there.
			await alex.keyboard.press("Enter");
			await menu.waitFor(T);
			await until("the search field has the focus again", () => alex.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type ?? ""), (type) => type === "search");
			await alex.keyboard.press("ArrowDown");
			expect(await focusedText(alex)).toMatch(/Asset library|Billing portal/);
			await alex.keyboard.press("End");
			expect(await focusedText(alex)).toBe("All workspaces");
			await alex.keyboard.press("Home");
			await until("Home goes back to the search field", () => alex.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type ?? ""), (type) => type === "search");
			await alex.keyboard.type("billing");
			await until("only Billing portal is left", () => items.allInnerTexts(), (names) => names.length === 1 && names[0]!.includes("Billing portal"));
			await alex.keyboard.press("ArrowDown");
			await until("Billing portal has the focus", () => focusedText(alex), (text) => text.includes("Billing portal"));
			await alex.keyboard.press("Enter");
			// A workspace nobody has opened yet opens on its Quick start.
			await alex.waitForURL(new RegExp(`/${org}/w/${otherWorkspace.slug}/start$`), T);
			await until("the guide's five rows", () => alex.locator("[data-view='start'] [data-quick-start-row]").count(), (n) => n === 5, 20_000);
			expect((await switcher(alex, "workspace").innerText()).trim()).toBe("Billing portal");
			expect(await panel(alex, "workspace").count()).toBe(0);

			// Back with the pointer.
			await switcher(alex, "workspace").click();
			await panel(alex, "workspace").locator("[data-nav-item]").filter({ hasText: "Asset library" }).click();
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}$`), T);
			await alex.waitForSelector(CANVAS_READY, T);

			// "Create workspace" opens the dialog right here; "All workspaces" and the logo go to the list.
			await switcher(alex, "workspace").click();
			await panel(alex, "workspace").locator("[data-nav-action='new']").click();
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
		"the organization switcher is a menu that switches organization, with the settings for an admin",
		journey("frame-nav-org", pages, async () => {
			await openWorkspace(alex);
			const button = switcher(alex, "org");
			expect((await button.innerText()).trim()).toBe(ORG_NAME);
			await button.click();
			const menu = panel(alex, "org");
			await menu.waitFor(T);
			// Every organization Alex belongs to: the seeded ones and the one made above.
			const names = await menu.locator("[data-nav-item] .truncate.font-medium").allInnerTexts();
			expect(names).toContain(ORG_NAME);
			expect(names).toContain("Harbor Labs");
			expect(names.length).toBe((await e2e.api<{ orgs: unknown[] }>("alex", "/v1/auth/me")).orgs.length);
			expect(await menu.locator("[data-nav-item][aria-current='page']").innerText()).toContain(ORG_NAME);
			expect(await menu.locator("[data-nav-action='settings']").getAttribute("href")).toBe(`/${org}/settings`);
			await menu.locator("[data-nav-item]").filter({ hasText: "Harbor Labs" }).click();
			await alex.waitForURL(new RegExp(`/${otherOrg.slug}$`), T);
			await alex.locator("[data-page='workspaces'] h1").waitFor(T);
		}),
		60_000,
	);

	test(
		"on a phone the logo, the workspace switcher and the bar's buttons fit, and the menu stays on screen",
		journey("frame-nav-phone", pages, async () => {
			const phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 });
			try {
				await phone.waitForSelector(CANVAS_READY, T);
				const fits = await phone.locator("[data-top-nav]").evaluate((header) => {
					const out: string[] = [];
					if (header.scrollWidth > header.clientWidth) out.push(`the bar is ${header.scrollWidth}px wide in ${header.clientWidth}px`);
					for (const el of header.querySelectorAll("a, button")) {
						// What the phone layout leaves out (the organization, Search, Share) is not drawn at all; what is drawn must be on screen.
						if (el.getClientRects().length === 0) continue;
						const box = el.getBoundingClientRect();
						if (box.width === 0) out.push(`no width: ${el.getAttribute("aria-label") ?? el.textContent}`);
						else if (box.left < 0 || box.right > window.innerWidth) out.push(`off screen: ${el.getAttribute("aria-label") ?? el.textContent}`);
					}
					return out;
				});
				expect(fits).toEqual([]);
				expect(await phone.locator("[data-top-nav]").getByRole("link", { name: "Yard home" }).isVisible()).toBe(true);
				expect(await switcher(phone, "workspace").isVisible()).toBe(true);
				expect(await phone.locator("[data-top-nav-menu]").isVisible()).toBe(true);
				await switcher(phone, "workspace").click();
				const box = (await panel(phone, "workspace").boundingBox())!;
				expect(box.x).toBeGreaterThanOrEqual(0);
				expect(box.x + box.width).toBeLessThanOrEqual(390);
				await phone.keyboard.press("Escape");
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
		"collapsed to its rail, the panel shows each open project with its status",
		journey("frame-sidebar-count", pages, async () => {
			await openWorkspace(alex);
			const created = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Slow task", instructions: "A task that takes a while.", blockIds: [], repos: [] } });
			slow = await until("the spec draft", () => containerOf(created.id), (c) => c.status === "draft", 30_000);
			const open = (await e2e.api<{ containers: unknown[] }>("alex", `/v1/workspaces/${workspaceId}/containers`)).containers.length;
			expect(open).toBe(2);

			// On the board the panel starts as a rail: one status icon per open project, named with its status.
			if (await alex.locator("[data-projects-panel='open']").count()) await alex.locator("[data-projects-panel='open']").getByRole("button", { name: "Collapse" }).click();
			const rail = alex.locator("[data-projects-panel='rail']");
			await rail.waitFor(T);
			const icons = rail.locator("[data-rail-project]");
			await until("one icon per open project", () => icons.count(), (n) => n === open);
			expect(await rail.locator(`[data-rail-project='${slow.slug}']`).getAttribute("aria-label")).toBe("Slow task: Draft");
			// Nobody's agent is at work.
			expect(await rail.locator("[data-rail-project][aria-label$=': Working']").count()).toBe(0);
			await showProjects(alex);
			await rowButton(alex, slow.slug).waitFor(T);
		}),
		90_000,
	);

	test(
		"a row's quick Start sets the agent to work; its bar follows the agent's task list with the task it is on; quick Stop returns it to draft",
		journey("frame-sidebar-progress", pages, async () => {
			// What the scripted agent does once started: a list of four tasks, ticked one at a time, slowly. Each line is a paragraph of its own in the spec.
			viewer = await e2e.open("alex", `/:org/w/:workspace/c/${slow.slug}?open=spec`);
			await viewer.locator("[data-spec-opened] [data-spec-editor] .paper-doc h1").waitFor(T);
			const spec = [...new Glob(`**/${slow.slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0]!;
			appendFileSync(join(dirname(spec), "spec.md"), ["", "@@todo Read the spec | Sketch the change | Write the code | Run the tests", "@@sleep 1500", "@@step 1", "@@run echo first-task", "@@sleep 1500", "@@step 2", "@@run echo second-task", "@@sleep 30000", ""].join("\n\n"));
			await viewer.locator("[data-spec-editor]").filter({ hasText: "@@sleep 30000" }).waitFor(T);

			// From the workspace canvas: the project itself is not open.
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
			expect(await item.locator("[data-progress-text]").innerText()).toBe("2/4 tasks, 50%");
			expect(await item.locator("[data-progress-caption]").innerText()).toContain("Write the code");
			// The task is the one line under the bar: no list of the commands the agent ran.
			expect(await item.locator("[data-row-steps], [data-row-step], [data-row-step-live]").count()).toBe(0);
			expect(await item.locator("[data-progress-bar] > span").evaluate((el) => (el as HTMLElement).style.width)).toBe("50%");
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

			// Collapsed, the rail says the agent is at work.
			await alex.locator("[data-projects-panel='open']").getByRole("button", { name: "Collapse" }).click();
			await alex.locator(`[data-projects-panel='rail'] [data-rail-project='${slow.slug}'][aria-label='Slow task: Working']`).waitFor(T);
			await showProjects(alex);

			await rowButton(alex, slow.slug).hover();
			await item.getByRole("button", { name: "Close project (archive): Slow task" }).click();
			const confirm = alex.getByRole("dialog", { name: 'Close project "Slow task"?' });
			await confirm.waitFor(T);
			expect(await confirm.innerText()).toContain("closing stops the agent");
			await confirm.getByRole("button", { name: "Close project" }).click();
			await item.waitFor({ state: "detached", ...T });
			await alex.locator("[data-sidebar='left'] [data-closed-section][data-closed-count='1']").waitFor(T);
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
			await list.getByRole("button", { name: "Clear", exact: true }).click();
			await list.locator("[data-notifications-empty]").waitFor(T);
			expect(await list.locator("[data-notification]").count()).toBe(0);
			expect(await list.getByRole("button", { name: "Clear", exact: true }).count()).toBe(0);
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
		"the footer shows one health status and its card the ping times; when replies stop the card says how long ago the last one was, the status reads Lagging and the canvas goes read-only until they come back",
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
				await card.getByRole("tab", { name: "Runner" }).click();
				expect(await card.locator("[data-health-tab='runner']").innerText()).toMatch(/Read-only[\s\S]*Lag\s+(No reply from the API|Reconnecting)/);
				await card.getByRole("tab", { name: "Connection" }).click();

				dropPongs = false;
				// The next answered ping clears it.
				await page.waitForSelector("[data-footer-status]:not([data-lagging])", { timeout: 20_000 });
				await until("the status is healthy again", () => status.innerText(), (t) => t.includes("Connected"), 20_000);
				await until("the canvas is editable again", () => tools(page).locator("[data-tool='add']").isDisabled(), (disabled) => !disabled, 20_000);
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
		"the sidebar, the toolbar row and the chat column stay where they are from a board to a project (its page has a header and no row; its Files view has the row), Pinned, the files, the monitors and back",
		journey("frame-steady", pages, async () => {
			const page = await e2e.open("alex", "/:org/w/:workspace", WIDE);
			try {
				await page.waitForSelector(CANVAS_READY, T);
				const board = await frameOf(page);
				// Nothing lies over the board: the canvas starts right of the sidebar and ends where the chat column starts.
				const canvas = await box(page, "[data-view='canvas'] [data-canvas-area]");
				expect(canvas.x).toBeGreaterThanOrEqual(board.sidebar.x + board.sidebar.width - 1);
				expect(canvas.x + canvas.width).toBeLessThanOrEqual(board.chat.x + 1);
				expect(await page.locator("[data-floating]").count()).toBe(0);
				// The board's tabs are in the bottom bar, under the canvas.
				expect(await page.locator("[data-canvas-dock] [data-sheet-tab]").evaluateAll((els) => els.map((el) => el.textContent?.trim().replace(/\s*\d+$/, "")))).toEqual(["Main"]);

				// A project, from its row in the rail: it has no board tabs.
				await page.locator(`[data-rail-project='${project()}']`).click();
				await page.locator("[data-view='container'] [data-project-page]").waitFor(T);
				// Its page is a header over sections, with no toolbar row: the header starts where the board's row did.
				expect(await page.locator("[data-content] [data-view-row]").count()).toBe(0);
				const [sidebarBox, headerBox, chatBox] = [await box(page, "[data-sidebar='left']"), await box(page, "[data-content] [data-project-header]"), await box(page, "[data-chat-window='open'][data-chat-docked]")];
				expect({ x: sidebarBox.x, width: sidebarBox.width }).toEqual(board.sidebar);
				expect(headerBox.x).toBe(board.rowX);
				expect(headerBox.y).toBe(board.rowY);
				expect({ x: chatBox.x, width: chatBox.width }).toEqual(board.chat);
				expect(await page.locator("[data-canvas-dock] [data-sheet-tab]").count()).toBe(0);
				// One of its views (Files): the row is back, under the header, at the same place across.
				await page.locator("[data-project-header] [data-view-tab='files']").click();
				await page.locator("[data-view='container'] [data-file-workbench]").waitFor(T);
				const onProject = await frameOf(page);
				expect(onProject.sidebar).toEqual(board.sidebar);
				expect(onProject.rowX).toBe(board.rowX);
				expect(onProject.chat).toEqual(board.chat);

				// Pinned, the files and the monitors, from the rail; then the board again.
				await page.locator("[data-sidebar='left'] [data-sidebar-nav='pinned']").click();
				await page.locator("[data-view='pinned']").waitFor(T);
				expect((await box(page, "[data-sidebar='left']")).width).toBe(board.sidebar.width);
				expect((await box(page, "[data-chat-window='open'][data-chat-docked]")).x).toBe(board.chat.x);
				await page.locator("[data-sidebar='left'] [data-sidebar-nav='files']").click();
				await page.locator("[data-view='files']").waitFor(T);
				expect(await frameOf(page)).toEqual(board);
				await page.locator("[data-sidebar='left'] [data-sidebar-nav='monitors']").click();
				await page.locator("[data-view='monitors']").waitFor(T);
				expect(await frameOf(page)).toEqual(board);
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
		"the selection bar is centred in the canvas beside a docked chat, and in the room left of a floating chat panel on a narrower window",
		journey("frame-selection-bar", pages, async () => {
			const centreOfBar = async (page: Page) => {
				const bar = await box(page, "[data-canvas-selection-bar] > div");
				return Math.round(bar.x + bar.width / 2);
			};
			const select = async (page: Page, n: number) => {
				const target = await page.locator("[data-view='canvas'] [data-canvas-layer] > [data-bid]:not([data-frame-member])").nth(n).boundingBox();
				await page.mouse.click(target!.x + target!.width - 30, target!.y + 14);
				await until("one block selected", () => page.locator("[data-canvas-selection-bar]").innerText(), (t) => t.includes("1 block selected"));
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
		"one sidebar lists the places, the boards and the projects; a board's tabs are in the bottom bar, which switch and add them",
		journey("frame-board-tabs", pages, async () => {
			const page = await e2e.open("alex", "/:org/w/:workspace", WIDE);
			try {
				await page.waitForSelector(CANVAS_READY, T);
				await showProjects(page);
				const sidebar = page.locator("[data-sidebar='left']");
				expect(await sidebar.locator("[data-sidebar-section='nav'] [data-sidebar-nav]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-nav")))).toEqual(["pinned", "monitors", "files"]);
				expect(await sidebar.locator("[data-sidebar-section]").evaluateAll((els) => els.map((el) => el.getAttribute("data-sidebar-section")).filter((id) => id !== "closed"))).toEqual(["nav", "boards", "projects", "outline"]);
				expect(await sidebar.getByText("Dashboards").count()).toBe(0);
				// The open board is marked, and every open project has its row with its status word.
				expect(await sidebar.locator("[data-nav-board][data-current] [data-sidebar-nav='board']").getAttribute("aria-current")).toBe("page");
				await sidebar.locator(`[data-container-row='${project()}']`).waitFor(T);
				// "On this tab": the open tab's blocks; a click selects one on the canvas.
				const row = sidebar.locator("[data-tab-outline] [data-list-row]").first();
				const target = (await row.getAttribute("data-list-row"))!;
				await row.click();
				await until("the outline's pick is selected", () => page.locator(`[data-canvas-layer] [data-bid='${target}']`).getAttribute("data-selected"), (v) => v !== null);
				await page.keyboard.press("Escape");

				// The bottom bar: the board's tabs on its left and, while the chat is minimised, the one chat button on its right.
				const dock = page.locator("[data-canvas-dock]");
				await page.locator("[data-chat-window='open']").waitFor(T);
				expect(await dock.locator("[data-chat-bar]").count()).toBe(0);
				expect(await dock.getByRole("button", { name: /chat/i }).count()).toBe(0);
				await page.locator("[data-chat-header]").getByRole("button", { name: "Minimise chat" }).click();
				const [boards, chats] = [await box(page, "[data-canvas-dock] [data-dock-boards]"), await box(page, "[data-canvas-dock] [data-chat-bar]")];
				expect(boards.x).toBeLessThan(chats.x);
				expect(await dock.locator("[data-chat-bar]").count()).toBe(1);
				await dock.getByRole("button", { name: "Open chat" }).click();
				await page.locator("[data-chat-window='open']").waitFor(T);
				expect(Math.round((await box(page, "[data-canvas-dock]")).height)).toBe(40);
				await dock.getByRole("button", { name: "New tab" }).click();
				const added = await until("a new tab, opened", () => page.locator("[data-view='canvas']").getAttribute("data-sheet"), (sheet) => !!sheet && sheet !== "first");
				await until("its tab is the open one", () => dock.locator("[data-sheet-tab][data-active]").getAttribute("data-sheet-tab"), (id) => id === added);
				// The address follows the open tab (it is written once the tab is shown).
				await until("the tab is in the address", () => new URL(page.url()).searchParams.get("sheet"), (sheet) => sheet === added);
				// The board in the sidebar counts its tabs.
				await until("the board has two tabs", () => sidebar.locator("[data-nav-board][data-current] [data-nav-board-tabs]").innerText().catch(() => ""), (t) => t === "2");
				await dock.locator("[data-sheet-tab='first'] [role='tab']").click();
				await until("back on the first tab", () => page.locator("[data-view='canvas']").getAttribute("data-sheet"), (sheet) => sheet === "first");
				await page.waitForSelector(CANVAS_READY, T);
				// Remembered: the board's row opens the tab that was open last.
				await dock.locator(`[data-sheet-tab='${added}'] [role='tab']`).click();
				await until("on the new tab", () => page.locator("[data-view='canvas']").getAttribute("data-sheet"), (sheet) => sheet === added);
				await sidebar.locator(`[data-container-row='${project()}'] button`).first().click();
				await page.locator("[data-view='container']").waitFor(T);
				await sidebar.locator("[data-nav-board] [data-sidebar-nav='board']").first().click();
				await until("the board's row went back to it", () => page.locator("[data-view='canvas']").getAttribute("data-sheet").catch(() => null), (sheet) => sheet === added);
				// And so does the workspace's bare address: it opens on the place visited last.
				await page.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
				await until("the bare address opened the last place", () => page.locator("[data-view='canvas']").getAttribute("data-sheet").catch(() => null), (sheet) => sheet === added, 20_000);
				await e2e.api("alex", `/v1/sheets/${added}`, { method: "DELETE" });
				await until("back on the first tab once it is gone", () => page.locator("[data-view='canvas']").getAttribute("data-sheet").catch(() => null), (sheet) => sheet === "first", 20_000);
			} finally {
				await page.context().close();
			}
		}),
		90_000,
	);

	test(
		"the workspace has no view tabs and no Projects menu: its places are in the sidebar; a project links to its views from its header and has no tab bar; the top bar keeps its switchers",
		journey("frame-view-tabs", pages, async () => {
			const page = await e2e.open("alex", "/:org/w/:workspace", WIDE);
			try {
				await page.waitForSelector(CANVAS_READY, T);
				const viewTabs = () => page.locator("[data-content] [data-view-row] [data-view-tab]").evaluateAll((els) => els.map((el) => el.getAttribute("data-view-tab")));
				const topBar = async () => {
					const nav = page.locator("[data-top-nav]");
					expect(await nav.locator("[data-nav-menu='org']").isVisible()).toBe(true);
					expect(await nav.locator("[data-nav-menu='workspace']").isVisible()).toBe(true);
					expect(await nav.locator("[data-nav-menu='projects'], [data-nav-menu='files']").count()).toBe(0);
					expect(await nav.getByRole("link", { name: "Files", exact: true }).count()).toBe(0);
				};
				expect(await viewTabs()).toEqual([]);
				await topBar();
				// The board's bar has the Canvas/List switch instead.
				expect(await page.locator("[data-view-row] [data-board-view-switch] [role='radio']").evaluateAll((els) => els.map((el) => `${el.getAttribute("data-board-view")}:${el.getAttribute("aria-checked")}`))).toEqual(["canvas:true", "list:false"]);
				// The keys 1 to 4 go to Pinned, the board, Files and Monitors.
				await page.locator("[data-canvas]").first().focus();
				for (const [key, view] of [["1", "pinned"], ["3", "files"], ["4", "monitors"], ["2", "canvas"]] as const) {
					await page.keyboard.press(key);
					await page.locator(`[data-view='${view}']`).waitFor(T);
				}
				await page.waitForSelector(CANVAS_READY, T);
				// Files and Monitors open from the sidebar, under a row without view tabs.
				await page.locator("[data-sidebar='left'] [data-sidebar-nav='files']").click();
				await page.locator("[data-view='files']").waitFor(T);
				expect(await viewTabs()).toEqual([]);
				expect(await page.locator("[data-sidebar='left'] [data-sidebar-nav='files']").getAttribute("aria-current")).toBe("page");
				await topBar();
				await page.locator("[data-sidebar='left'] [data-sidebar-nav='monitors']").click();
				await page.locator("[data-view='monitors']").waitFor(T);
				expect(await viewTabs()).toEqual([]);
				// A project: one page with no row and no tab bar; its header links to Files, Git, the terminal and Apps.
				await page.goto(`${e2e.baseUrl}/${org}/w/${slug}/c/${project()}`, { waitUntil: "domcontentloaded" });
				await page.locator("[data-project-header]").waitFor(T);
				await page.locator("[data-view='container'] [data-project-page]").waitFor(T);
				expect(await viewTabs()).toEqual([]);
				expect(await page.locator("[data-view-tabs]").count()).toBe(0);
				expect(await page.locator("[data-project-header] [data-project-links] [data-view-tab]").evaluateAll((els) => els.map((el) => el.getAttribute("data-view-tab")))).toEqual(["files", "git", "terminal", "apps"]);
				await topBar();
				// The keys 1 to 4 go to the page, Files, Git and Apps; under each view a row with the way back to the page.
				for (const [key, view] of [["2", "files"], ["3", "git"], ["4", "apps"]] as const) {
					await page.locator("[data-project-header] [data-project-title]").click();
					await page.keyboard.press(key);
					await page.locator(`[data-view='container'][data-project-view='${view}']`).waitFor(T);
					expect(await viewTabs()).toEqual(["page"]);
					expect(await page.locator(`[data-project-header] [data-view-tab='${view}']`).getAttribute("aria-current")).toBe("page");
				}
				await page.locator("[data-project-header] [data-project-title]").click();
				await page.keyboard.press("1");
				await page.locator("[data-view='container'][data-project-view='page'] [data-project-page]").waitFor(T);
				expect(await viewTabs()).toEqual([]);
				await topBar();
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
