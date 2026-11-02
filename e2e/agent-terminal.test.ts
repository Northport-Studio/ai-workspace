import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until, type Who } from "./harness.ts";
import { journey, keepShot, newDocFromSidebar } from "./helpers.ts";

/**
 * A chat's agent in a terminal ("Open in terminal"): its own CLI on a PTY in the box, shown as a tab of the bottom
 * panel. What is typed there shows in the chat, what is sent from the chat is typed there, closing the tab only puts it
 * away, and ending it leaves the chat free to carry the conversation on. The scripted agent stands in for the CLI.
 */
let e2e: E2E;
let alex: Page | undefined;
let hannah: Page | undefined;
/** Sam's page while he signs in. */
let sam: Page | undefined;
let workspaceId: string;

const T = { timeout: 20_000 };
const SIDEBAR = "[data-sidebar='right']";
const PANEL = "[data-panel='terminal']";
const AGENT_TAB = `${PANEL} [data-terminal-tab='agent']`;
const pages = () => [alex, hannah, sam];

interface ChatState {
	id: string;
	status: string;
	queue: unknown[];
	messages: { role: string; text: string }[];
}

async function openWorkspace(who: Who): Promise<Page> {
	const page = await (await e2e.context(who)).newPage();
	// Chats have a place now: the seeded project's.
	await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${e2e.seeded.container!.slug}`, { waitUntil: "domcontentloaded" });
	await page.waitForSelector(`${SIDEBAR}[data-chat-id]`, T);
	return page;
}
async function send(page: Page, text: string) {
	await page.fill(`${SIDEBAR} textarea`, text);
	await page.press(`${SIDEBAR} textarea`, "Enter");
}
const status = (page: Page, value: string) => page.waitForSelector(`${SIDEBAR}[data-chat-status='${value}']`, T);
const terminalText = (page: Page) => page.locator(`${PANEL} [data-terminal] .xterm-rows`).innerText().catch(() => "");
/** The chat on the person's page: the seeded project's, since nothing else has a chat without a place. */
const chatOf = async (who: Who) => {
	const page = who === "alex" ? alex! : hannah!;
	const id = await page.locator(`${SIDEBAR}[data-chat-id]`).first().getAttribute("data-chat-id");
	return e2e.api<ChatState>(who, `/v1/chats/${id}`);
};

/** Signs a seeded person in to the scripted agent, the way the seed does it for Alex. */
async function connectAgent(who: Who) {
	const account = await e2e.api<{ id: string }>(who, "/v1/agent-accounts", { json: { provider: "fake", label: "Scripted agent" } });
	await e2e.api(who, `/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until("the sign-in URL", () => e2e.api<{ phase: string }>(who, `/v1/agent-accounts/${account.id}/login`), (s) => s.phase === "awaiting_code", 20_000);
	await e2e.api(who, `/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until("the account", () => e2e.api<{ accounts: { status: string }[] }>(who, "/v1/agent-accounts"), (r) => r.accounts.some((a) => a.status === "active"), 20_000);
}

beforeAll(async () => {
	e2e = await startE2E();
	workspaceId = e2e.seeded.workspace!.id;
	await connectAgent("hannah");
}, 180_000);
afterAll(() => e2e?.stop());

describe("the chat's agent in a terminal", () => {
	test(
		"open it from the chat, type in it and the chat follows, send from the chat and it is typed there, put the tab away, end it, and the chat carries on",
		journey("agent-terminal", pages, async () => {
			alex = await openWorkspace("alex");
			// A headless turn first: the chat's CLI session, which the terminal resumes.
			await send(alex, "@@say Before the terminal.");
			await alex.waitForSelector(`${SIDEBAR} [data-chat-message='agent']`, T);
			await status(alex, "idle");
			await keepShot(alex, "agent-terminal-button");

			// Open in terminal: the bottom panel shows the agent's tab, and the chat says it is live there.
			await alex.locator(`${SIDEBAR} [data-chat-open-terminal] button`).click();
			await alex.waitForSelector(`${AGENT_TAB} [role='tab'][aria-selected='true']`, T);
			await alex.waitForSelector(`${PANEL} [data-terminal] .xterm-rows`, T);
			await status(alex, "terminal");
			await alex.waitForSelector(`${SIDEBAR} [data-chat-terminal-banner]`, T);
			await until("the CLI's prompt", () => terminalText(alex!), (t) => t.includes("fake-agent (session"));

			// Typed in the terminal: the owner's message in the chat, marked, and the answer under it.
			await alex.locator(`${PANEL} [data-terminal]`).click();
			await until("the terminal has the keyboard", () => alex!.evaluate(() => document.activeElement?.classList.contains("xterm-helper-textarea") ?? false), Boolean);
			await alex.keyboard.type("@@say Typed in the TUI.\r");
			await alex.waitForSelector(`${SIDEBAR} [data-chat-message='user'][data-chat-message-via='terminal']`, T);
			await until("the reply in the chat", () => chatOf("alex"), (c) => c.messages.at(-1)?.role === "agent" && c.messages.at(-1)!.text.includes("Typed in the TUI."));
			expect(await alex.locator(`${SIDEBAR} [data-chat-message='user'][data-chat-message-via='terminal']`).last().innerText()).toContain("Typed in the terminal");

			// Sent from the chat while it is live: typed into the CLI, answered there and in the chat, nothing queued.
			await send(alex, "@@say From the composer.");
			await until("the message typed into the terminal", () => terminalText(alex!), (t) => t.includes("● From the composer."));
			const live = await until("the reply in the chat", () => chatOf("alex"), (c) => c.messages.at(-1)?.role === "agent" && c.messages.at(-1)!.text.includes("From the composer."));
			expect([live.status, live.queue]).toEqual(["terminal", []]);

			// While the CLI works, its steps show in the chat as they happen, not only "Working…" until it is done.
			await send(alex, "@@run echo one\n@@hold 4000\n@@say Ran it.");
			await alex.waitForSelector(`${SIDEBAR} [data-chat-activity='live']`, T);
			await until("the reply after the step", () => chatOf("alex"), (c) => c.messages.at(-1)?.role === "agent" && c.messages.at(-1)!.text.includes("Ran it."));

			// Someone else sees the banner and can watch the terminal, but has no composer in Alex's chat.
			hannah = await openWorkspace("hannah");
			await hannah.locator(`${SIDEBAR} [data-chat-tab]`, { hasText: "Alex Kim" }).first().click();
			await hannah.waitForSelector(`${SIDEBAR}[data-chat-status='terminal'] [data-chat-terminal-banner]`, T);
			expect(await hannah.locator(`${SIDEBAR} textarea`).count()).toBe(0);
			expect(await hannah.locator(`${SIDEBAR} [data-chat-terminal-end]`).count()).toBe(0);
			expect(await hannah.locator(`${SIDEBAR} [data-chat-open-terminal]`).count()).toBe(0);
			await hannah.locator(`${SIDEBAR} [data-chat-terminal-show] button`).click();
			await until("her copy of the screen", () => terminalText(hannah!), (t) => t.includes("From the composer."));
			await hannah.locator(`${PANEL} [data-terminal]`).click();
			await hannah.keyboard.type("@@say Not mine to type.\r");
			await hannah.context().close();
			hannah = undefined;

			// Closing the tab only puts it away: the session lives on, and showing it again replays its screen.
			await alex.locator(`${AGENT_TAB} [data-terminal-tab-close]`).click();
			await alex.waitForSelector(AGENT_TAB, { state: "detached", ...T });
			await status(alex, "terminal");
			await alex.locator(`${SIDEBAR} [data-chat-terminal-show] button`).click();
			await alex.waitForSelector(`${AGENT_TAB} [role='tab'][aria-selected='true']`, T);
			const replayed = await until("the earlier screen", () => terminalText(alex!), (t) => t.includes("Typed in the TUI.") && t.includes("From the composer."));
			expect(replayed).not.toContain("Not mine to type.");
			expect((await chatOf("alex")).messages.some((m) => m.text.includes("Not mine to type."))).toBe(false);

			// A longer answer streams into the chat as the CLI draws it, then stands as the finished block, once.
			await send(alex, "@@rowms 900\n@@reply\nThe plan for the **bulk bar**:\n1. Add it above the grid.\n2. Keep the selection.\n3. Count what is selected.\n@@end");
			await until("the reply as it is written", () => alex!.locator(`${SIDEBAR} [data-chat-streaming]`).innerText().catch(() => ""), (t) => t.includes("Add it above the grid."));
			expect(await alex.locator(`${SIDEBAR} [data-chat-streaming]`).innerText()).not.toContain("Count what is selected.");
			await keepShot(alex, "agent-terminal-streaming");
			const written = await until("the finished reply", () => chatOf("alex"), (c) => c.messages.at(-1)?.role === "agent" && c.messages.at(-1)!.text.includes("Count what is selected."));
			expect(written.messages.at(-1)!.text).toBe("The plan for the **bulk bar**:\n1. Add it above the grid.\n2. Keep the selection.\n3. Count what is selected.");
			await alex.waitForSelector(`${SIDEBAR} [data-chat-streaming]`, { state: "detached", ...T });
			expect(await alex.locator(`${SIDEBAR} [data-chat-message='agent']`).last().innerText()).toContain("bulk bar");

			// End: the CLI is hung up on, the chat says so and is free; the next message carries the same conversation on.
			await alex.locator(`${SIDEBAR} [data-chat-terminal-end] button`).click();
			await status(alex, "idle");
			await alex.waitForSelector(`${SIDEBAR} [data-chat-terminal-banner]`, { state: "detached", ...T });
			await until("the session's end in the chat", () => chatOf("alex"), (c) => c.messages.some((m) => m.role === "system" && m.text.startsWith("Terminal session ended")));
			await send(alex, "@@recall");
			const after = await until("the resumed turn's answer", () => chatOf("alex"), (c) => c.status === "idle" && c.messages.at(-1)?.role === "agent" && c.messages.at(-1)!.text.startsWith("Recalled:"));
			expect(after.messages.at(-1)!.text).toContain("@@say Typed in the TUI.");
			expect(after.messages.at(-1)!.text).toContain("@@say From the composer.");
		}),
		120_000,
	);

	test(
		"opening it while a turn runs lets the turn finish, then opens the terminal on the same conversation",
		journey("agent-terminal-after-turn", pages, async () => {
			alex ??= await openWorkspace("alex");
			await send(alex, "@@say Working.\n@@sleep 5000\n@@say Done working.");
			await status(alex, "running");
			// Nothing is stopped: the chat says the terminal opens when the turn is done.
			await alex.locator(`${SIDEBAR} [data-chat-open-terminal] button`).click();
			await alex.waitForSelector(`${SIDEBAR} [data-chat-terminal-pending]`, T);
			expect(await alex.getByRole("dialog", { name: "The agent is working" }).count()).toBe(0);
			await keepShot(alex, "agent-terminal-pending");
			// The turn's reply reaches the chat once, then the terminal opens on its own, resuming that conversation.
			await status(alex, "terminal");
			await alex.waitForSelector(`${AGENT_TAB} [role='tab'][aria-selected='true']`, T);
			await alex.waitForSelector(`${SIDEBAR} [data-chat-terminal-pending]`, { state: "detached", ...T });
			await until("the CLI's prompt", () => terminalText(alex!), (t) => t.includes("fake-agent (session"));
			const chat = await chatOf("alex");
			expect(chat.messages.filter((m) => m.role === "agent" && m.text.includes("Done working."))).toHaveLength(1);
			await alex.locator(`${SIDEBAR} [data-chat-terminal-end] button`).click();
			await status(alex, "idle");
		}),
		90_000,
	);

	test(
		"the chat pinned to a project page offers it too",
		journey("agent-terminal-pinned", pages, async () => {
			// The project page has its chat as a column beside it: Open in terminal is in its head, as in the floating chat.
			const project = await e2e.open("alex", "/:org/w/:workspace/c/:container", { width: 1440, height: 900 });
			const pinned = project.locator("[data-chat-pinned] [data-sidebar='right'] [data-chat-open-terminal] button");
			await pinned.waitFor(T);
			await pinned.click();
			await project.waitForSelector(`${AGENT_TAB} [role='tab'][aria-selected='true']`, T);
			await project.waitForSelector("[data-chat-pinned] [data-sidebar='right'][data-chat-status='terminal'] [data-chat-terminal-banner]", T);
			await until("the CLI's prompt", () => terminalText(project), (t) => t.includes("fake-agent (session"));
			await keepShot(project, "agent-terminal-pinned");
			await project.locator("[data-chat-pinned] [data-chat-terminal-end] button").click();
			await project.waitForSelector("[data-chat-pinned] [data-sidebar='right'][data-chat-status='idle']", T);
			await project.context().close();
		}),
		120_000,
	);

	test(
		"the chat shown in a board's chat column offers it too",
		journey("agent-terminal-doc-chats", pages, async () => {
			// A new doc on the board (the sidebar's "New doc").
			const board = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
			await board.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
			await board.reload();
			await newDocFromSidebar(board);
			// It is listed under Docs; opening it there shows the doc with the board's chat column.
			await board.locator("[data-sidebar='left']").getByText("Untitled", { exact: true }).first().click(T);
			await board.waitForSelector("[data-doc-page] [data-doc-body] .paper-doc", T);
			await board.locator("[data-composer-text]").first().click();
			await board.locator("[data-composer-text]").first().fill("@@say On the doc.");
			await board.locator("[data-composer-send]").first().click();
			await board.waitForSelector("[data-doc-chats] [data-chat-message='agent']", T);
			await board.locator("[data-doc-chats] [data-chat-open-terminal] button").click();
			await board.waitForSelector(`${AGENT_TAB} [role='tab'][aria-selected='true']`, T);
			await board.waitForSelector("[data-doc-chats] [data-chat-terminal-banner]", T);
			await until("the CLI's prompt", () => terminalText(board), (t) => t.includes("fake-agent (session"));
			await keepShot(board, "agent-terminal-doc-chats");
			await board.locator("[data-doc-chats] [data-chat-terminal-end] button").click();
			await board.waitForSelector("[data-doc-chats] [data-chat-terminal-banner]", { state: "detached", ...T });
			await board.context().close();
		}),
		120_000,
	);

	test(
		"a sign-in opens as a terminal: typing the code into the CLI takes over, and the account is saved",
		journey("agent-terminal-login", pages, async () => {
			const page = (sam = await e2e.open("sam", "/account#agents"));
			const dialog = "[role='dialog']:not([aria-label='Account settings'])";
			await page.waitForSelector("[data-agent-list]", T);
			await page.click("text=Add agent");
			await page.click("[role='menu'] >> text=Scripted agent");
			await page.waitForSelector(`${dialog} [data-login-phase='awaiting_code']`, T);
			await page.locator(`${dialog} [data-login-terminal='closed']`).getByRole("button", { name: "Open terminal" }).click();
			const rows = page.locator(`${dialog} [data-login-terminal='open'] [data-terminal] .xterm-rows`);
			await rows.waitFor(T);
			await until("the sign-in CLI on the screen", () => rows.innerText().catch(() => ""), (text) => text.trim().length > 0);
			// Typed into the CLI rather than pasted into Yard: the driver hands over, and still sees the sign-in through.
			await page.locator(`${dialog} [data-login-terminal='open'] [data-terminal]`).click();
			await until("the terminal has the keyboard", () => page.evaluate(() => document.activeElement?.classList.contains("xterm-helper-textarea") ?? false), Boolean);
			await page.keyboard.type("letmein\r");
			await page.waitForSelector(`${dialog} [data-login-phase='authorized']`, T);
			await page.click(`${dialog} >> text=Done`);
			await page.waitForSelector("[data-agent-list] >> text=Signed in", T);
			await page.context().close();
			sam = undefined;
		}),
		60_000,
	);
});
