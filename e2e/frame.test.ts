import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { CANVAS_READY, journey, toast } from "./helpers.ts";

/**
 * The workspace frame's quick ways around: the header's logo and its two
 * switchers (organization, workspace), the count on the collapsed sidebar,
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
const switcher = (page: Page, which: "org" | "workspace") => page.locator(`header [data-nav-switcher='${which}'] button`);
const panel = (page: Page) => page.locator("[data-nav-switcher-panel]");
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

describe("the header", () => {
	test(
		"the logo goes to the organization's workspaces; the workspace crumb is a menu that switches workspace by pointer and by keyboard",
		journey("frame-nav-workspace", pages, async () => {
			alex = await e2e.open("alex", "/:org/w/:workspace");
			await alex.waitForSelector(CANVAS_READY, T);

			const logo = alex.locator("header").getByRole("link", { name: "Yard home" });
			expect(await logo.getAttribute("href")).toBe(`/${org}`);

			const button = switcher(alex, "workspace");
			expect(await button.getAttribute("aria-label")).toBe("Switch workspace: Asset library");
			expect(await button.getAttribute("aria-expanded")).toBe("false");
			await button.click();
			const menu = alex.getByRole("menu", { name: "Switch workspace" });
			await menu.waitFor(T);
			const items = menu.getByRole("menuitemradio");
			await until("both workspaces are listed", () => items.allInnerTexts(), (names) => names.some((n) => n.includes("Asset library")) && names.some((n) => n.includes("Billing portal")));
			// The open one is checked and has the focus; each says whether its runner is online.
			expect(await menu.getByRole("menuitemradio", { checked: true }).innerText()).toContain("Asset library");
			await until("the current row has the focus", () => focusedText(alex), (text) => text.includes("Asset library"));
			expect(await menu.getByRole("img", { name: "runner online" }).count()).toBe(2);
			expect(await menu.getByRole("menuitem").allInnerTexts()).toEqual(["New workspace…", "All workspaces"]);

			// Escape closes it and gives the focus back to the crumb.
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", ...T });
			expect(await button.evaluate((el) => el === document.activeElement)).toBe(true);

			// Arrow down opens it; typing a letter jumps to the name that starts with it; Enter goes there.
			await alex.keyboard.press("ArrowDown");
			await menu.waitFor(T);
			await until("the current row has the focus again", () => focusedText(alex), (text) => text.includes("Asset library"));
			await alex.keyboard.press("End");
			expect(await focusedText(alex)).toBe("All workspaces");
			await alex.keyboard.press("Home");
			await alex.keyboard.press("b");
			await until("type-ahead reaches Billing portal", () => focusedText(alex), (text) => text.includes("Billing portal"));
			await alex.keyboard.press("Enter");
			await alex.waitForURL(new RegExp(`/${org}/w/${otherWorkspace.slug}$`), T);
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", T);
			expect(await switcher(alex, "workspace").getAttribute("aria-label")).toBe("Switch workspace: Billing portal");
			expect(await panel(alex).count()).toBe(0);

			// Back with the pointer.
			await switcher(alex, "workspace").click();
			await alex.getByRole("menu", { name: "Switch workspace" }).getByRole("menuitemradio", { name: /Asset library/ }).click();
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}$`), T);
			await alex.waitForSelector(CANVAS_READY, T);

			// "New workspace…" opens the dialog right here; "All workspaces" and the logo go to the list.
			await switcher(alex, "workspace").click();
			await alex.getByRole("menuitem", { name: "New workspace…" }).click();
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
		"the organization crumb is a menu that switches organization, with the settings for an admin",
		journey("frame-nav-org", pages, async () => {
			await openWorkspace(alex);
			const button = switcher(alex, "org");
			expect(await button.getAttribute("aria-label")).toBe(`Switch organization: ${ORG_NAME}`);
			await button.click();
			const menu = alex.getByRole("menu", { name: "Switch organization" });
			await menu.waitFor(T);
			// Every organization Alex belongs to: the seeded ones and the one made above.
			const names = (await menu.getByRole("menuitemradio").allInnerTexts()).map((text) => text.trim().split("\n").pop());
			expect(names).toContain(ORG_NAME);
			expect(names).toContain("Harbor Labs");
			expect(names.length).toBe((await e2e.api<{ orgs: unknown[] }>("alex", "/v1/auth/me")).orgs.length);
			expect(await menu.getByRole("menuitemradio", { checked: true }).innerText()).toContain(ORG_NAME);
			expect(await menu.getByRole("menuitem", { name: "Organization settings" }).getAttribute("href")).toBe(`/${org}/settings`);
			await menu.getByRole("menuitemradio", { name: /Harbor Labs/ }).click();
			await alex.waitForURL(new RegExp(`/${otherOrg.slug}$`), T);
			await alex.locator("[data-page='workspaces'] h1").waitFor(T);
		}),
		60_000,
	);

	test(
		"on a phone the logo, both crumbs and the header's buttons fit, and the menu stays on screen",
		journey("frame-nav-phone", pages, async () => {
			const phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 });
			try {
				await phone.waitForSelector(CANVAS_READY, T);
				const fits = await phone.locator("header").evaluate((header) => {
					const out: string[] = [];
					if (header.scrollWidth > header.clientWidth) out.push(`the header is ${header.scrollWidth}px wide in ${header.clientWidth}px`);
					for (const el of header.querySelectorAll("a, button")) {
						const box = el.getBoundingClientRect();
						if (box.width === 0) out.push(`hidden: ${el.getAttribute("aria-label") ?? el.textContent}`);
						else if (box.left < 0 || box.right > window.innerWidth) out.push(`off screen: ${el.getAttribute("aria-label") ?? el.textContent}`);
					}
					return out;
				});
				expect(fits).toEqual([]);
				expect(await phone.locator("header").getByRole("link", { name: "Yard home" }).isVisible()).toBe(true);
				expect(await switcher(phone, "org").isVisible()).toBe(true);
				await switcher(phone, "workspace").click();
				const box = (await panel(phone).boundingBox())!;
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

describe("the sidebar", () => {
	let slow: Ctr;
	/** Someone with the slow project open, so what is written into its spec.md reaches the document the agent is given. */
	let viewer: Page | undefined;
	afterAll(() => viewer?.context().close());

	test(
		"collapsed, Show sidebar carries the number of open projects",
		journey("frame-sidebar-count", pages, async () => {
			await openWorkspace(alex);
			const created = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Slow task", instructions: "A task that takes a while.", blockIds: [], repos: [] } });
			slow = await until("the spec draft", () => containerOf(created.id), (c) => c.status === "draft", 30_000);
			await rowButton(alex, slow.slug).waitFor(T);
			const open = (await e2e.api<{ containers: unknown[] }>("alex", `/v1/workspaces/${workspaceId}/containers`)).containers.length;
			expect(open).toBe(2);

			await alex.locator("[data-sidebar='left']").getByRole("button", { name: "Hide sidebar" }).click();
			const show = alex.locator("[data-content] [data-sidebar-toggle='left']");
			await show.waitFor(T);
			expect(await show.getAttribute("data-count")).toBe(String(open));
			expect((await show.locator("[data-sidebar-count]").innerText()).trim()).toBe(String(open));
			expect(await show.getAttribute("title")).toBe("Show sidebar · 2 open projects");
			// Nobody's agent is at work: the number is not tinted.
			expect(await show.getAttribute("data-activity")).toBeNull();
			await show.click();
			await rowButton(alex, slow.slug).waitFor(T);
		}),
		90_000,
	);

	test(
		"a row's quick Start sets the agent to work; its bar follows the agent's task list with the task it is on; quick Stop returns it to draft",
		journey("frame-sidebar-progress", pages, async () => {
			// What the scripted agent does once started: a list of four tasks, ticked one at a time, slowly. Each line is a paragraph of its own in the spec.
			viewer = await e2e.open("alex", `/:org/w/:workspace/c/${slow.slug}`);
			await viewer.locator("[data-spec-editor] .paper-doc h1").waitFor(T);
			const spec = [...new Glob(`**/${slow.slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0]!;
			appendFileSync(join(dirname(spec), "spec.md"), ["", "@@todo Read the spec | Sketch the change | Write the code | Run the tests", "@@sleep 1500", "@@step 1", "@@run echo first-task", "@@sleep 1500", "@@step 2", "@@run echo second-task", "@@sleep 30000", ""].join("\n\n"));
			await viewer.locator("[data-spec-editor]").filter({ hasText: "@@sleep 30000" }).waitFor(T);

			// From the workspace canvas: the project itself is not open.
			const item = row(alex, slow.slug);
			expect(await item.getAttribute("data-status")).toBe("draft");
			expect(await item.getAttribute("data-progress")).toBeNull();
			await rowButton(alex, slow.slug).hover();
			expect(await item.locator("[data-row-action]").evaluateAll((els) => els.map((el) => el.getAttribute("data-row-action")))).toEqual(["start", "close", "menu"]);
			await item.getByRole("button", { name: "Work: Slow task" }).click();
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
			expect(await item.locator("[data-progress-text]").innerText()).toBe("2/4 tasks · 50%");
			expect(await item.locator("[data-progress-caption]").innerText()).toContain("Write the code");
			// Under the task: the steps the agent took in it, not those of the task before.
			const steps = await until("the row lists the task's steps", () => item.locator("[data-row-steps] [data-row-step]").allInnerTexts(), (lines) => lines.some((line) => line.includes("second-task")), 10_000);
			expect(steps.every((line) => line.startsWith("✓"))).toBe(true);
			expect(steps.some((line) => line.includes("first-task"))).toBe(false);
			expect(await item.locator("[data-progress-bar] > span").evaluate((el) => (el as HTMLElement).style.width)).toBe("50%");
			// While it runs the quick action is Stop; Show sidebar would say an agent is at work.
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
			await item.getByRole("button", { name: "Work: Slow task" }).click();
			await alex.waitForSelector(`[data-container-row='${slow.slug}'][data-agent='running']`, T);

			// Collapsed, the number is tinted while an agent works.
			await alex.locator("[data-sidebar='left']").getByRole("button", { name: "Hide sidebar" }).click();
			await alex.locator("[data-content] [data-sidebar-toggle='left'][data-activity='running'][data-count='2']").waitFor(T);
			await alex.locator("[data-content] [data-sidebar-toggle='left']").click();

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
				await until("the footer says the workspace is healthy", () => status.innerText(), (t) => t.includes("Healthy"), 20_000);
				expect(await page.locator("[data-footer-ping]").count()).toBe(0);
				await status.getByRole("button").click();
				const card = page.locator("[data-health-card]");
				await page.waitForSelector("[data-health-card][data-api-ms][data-runner-ms]", T);
				expect(await card.getByRole("tab").allInnerTexts()).toEqual(["Connection", "Runner", "Storage"]);
				expect(await card.innerText()).toMatch(/This browser → API\s+\d+ ms\s+API → runner\s+\d+ ms/);
				expect(Number(await card.getAttribute("data-api-ms"))).toBeLessThan(2000);
				expect(await page.locator("[data-footer-stale]").count()).toBe(0);
				expect(await status.getAttribute("data-lagging")).toBeNull();
				await card.getByRole("tab", { name: "Runner" }).click();
				expect(await card.locator("[data-health-tab='runner']").innerText()).toMatch(/Runner\s+online\s+Canvas and files\s+editable/);
				// The runner's machine says how busy it is with its next pong to the API.
				await page.waitForSelector("[data-health-host] [data-meter='RAM']", { timeout: 20_000 });
				expect(await card.locator("[data-health-host]").innerText()).toMatch(/RAM\s+[\d.]+ of [\d.]+ GB/);
				await card.getByRole("tab", { name: "Storage" }).click();
				expect(await card.locator("[data-health-tab='storage']").innerText()).toMatch(/Storage\s+(persisted|not synced yet)\s+Last sync/);
				await card.getByRole("tab", { name: "Connection" }).click();
				expect(await tools(page).getByRole("button", { name: "Add", exact: true }).isDisabled()).toBe(false);

				dropPongs = true;
				// Over five seconds without a reply: the card says how long ago the last one was.
				const stale = page.locator("[data-health-card] [data-footer-stale]");
				await stale.waitFor({ timeout: 15_000 });
				expect(await stale.innerText()).toMatch(/last reply \d+ s ago/);
				// Over twelve: lagging, the status and its dot say so, and the canvas is read-only.
				await page.waitForSelector("[data-footer-status][data-lagging]", { timeout: 20_000 });
				expect(await status.innerText()).toContain("Lagging");
				await until("the canvas is read-only", () => tools(page).getByRole("button", { name: "Add", exact: true }).isDisabled(), Boolean, 10_000);
				await card.getByRole("tab", { name: "Runner" }).click();
				expect(await card.locator("[data-health-tab='runner']").innerText()).toMatch(/read-only[\s\S]*Lag\s+(no reply from the API|reconnecting)/);
				await card.getByRole("tab", { name: "Connection" }).click();

				dropPongs = false;
				// The next answered ping clears it.
				await page.waitForSelector("[data-footer-status]:not([data-lagging])", { timeout: 20_000 });
				await until("the status is healthy again", () => status.innerText(), (t) => t.includes("Healthy"), 20_000);
				await until("the canvas is editable again", () => tools(page).getByRole("button", { name: "Add", exact: true }).isDisabled(), (disabled) => !disabled, 20_000);
				await until("the stale note is gone", () => page.locator("[data-footer-stale]").count(), (n) => n === 0);
				expect(await card.innerText()).toMatch(/This browser → API\s+\d+ ms/);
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

test("the frame's quick ways logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
