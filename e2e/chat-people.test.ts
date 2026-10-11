import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until, type Who } from "./harness.ts";
import { journey, setRole } from "./helpers.ts";

/**
 * Chats are per person: everyone reads everyone's, live; writing into
 * someone else's carries it on, on your own agent account. And the agent keeps working
 * when nobody has the page open.
 */
let e2e: E2E;
let alex: Page | undefined;
let hannah: Page | undefined;
/** A page of Hannah's while she is a viewer. */
let viewer: Page | undefined;
let workspaceId: string;

const T = { timeout: 20_000 };
const SIDEBAR = "[data-sidebar='right']";
const pages = () => [alex, hannah, viewer];

interface ChatState {
	id: string;
	status: string;
	owner: { id: string; name: string } | null;
	messages: { role: string; text: string }[];
}

async function openWorkspace(who: Who, path = "/:org/w/:workspace"): Promise<Page> {
	const page = await (await e2e.context(who)).newPage();
	await page.goto(`${e2e.baseUrl}${e2e.path(path)}`, { waitUntil: "domcontentloaded" });
	await page.waitForSelector(`${SIDEBAR} textarea`, T);
	return page;
}
async function send(page: Page, text: string) {
	await page.fill(`${SIDEBAR} textarea`, text);
	await page.click(`${SIDEBAR} [aria-label='Message composer'] button:text-is('Send')`);
}
const status = (page: Page, value: string) => page.waitForSelector(`${SIDEBAR}[data-chat-status='${value}']`, T);
/** The last agent reply as read: without what its turn used, which shows only while the pointer rests on it. */
const lastAgent = (page: Page) =>
	page.evaluate(() => {
		const last = [...document.querySelectorAll("[data-chat-message='agent']")].pop()?.cloneNode(true) as HTMLElement | undefined;
		last?.querySelectorAll("[data-chat-turn-usage]").forEach((el) => el.remove());
		return last?.textContent?.trim() ?? "";
	});
const tab = (page: Page, label: string) => page.locator(`${SIDEBAR} [data-chat-tab]`, { hasText: label });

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

describe("chats with several people", () => {
	test(
		"the agent finishes a turn after the page that asked closes; reopening shows the result",
		journey("chat-background", pages, async () => {
			alex = await openWorkspace("alex");
			await send(alex, "@@say Starting.\n@@sleep 2500\n@@say Finished with nobody watching.");
			await alex.waitForSelector("[data-chat-streaming]", T);
			await alex.context().close();
			alex = undefined;
			const done = await until("the turn to finish on the server", () => e2e.api<ChatState>("alex", `/v1/workspaces/${workspaceId}/chat`), (c) => c.status === "idle" && c.messages.at(-1)?.role === "agent", 30_000);
			expect(done.messages.at(-1)!.text).toBe("Starting.\n\nFinished with nobody watching.");
			alex = await openWorkspace("alex");
			await status(alex, "idle");
			expect((await lastAgent(alex)).replace(/\s+/g, " ")).toContain("Finished with nobody watching.");
		}),
		90_000,
	);

	test(
		"several chats of your own: + opens a new tab, the header's × only minimises, clearing empties the conversation, × on a tab closes it",
		journey("chat-people-tabs", pages, async () => {
			const own = alex!.locator(`${SIDEBAR} [data-chat-tab][data-chat-tab-mine]`);
			const shown = () => alex!.getAttribute(SIDEBAR, "data-chat-id");
			const messages = alex!.locator(`${SIDEBAR} [data-chat-message]`);
			await own.first().waitFor(T);
			expect(await own.count()).toBe(1);
			const first = await shown();

			// A new chat is empty, and its agent is told nothing of the first conversation.
			await alex!.click(`${SIDEBAR} [data-chat-new-tab]`);
			const second = await until("the new chat", shown, (id) => !!id && id !== first, 20_000);
			expect(await own.count()).toBe(2);
			expect(await messages.count()).toBe(0);
			// Nothing was used in it yet: the composer shows no usage ring.
			expect(await alex!.locator(`${SIDEBAR} [data-usage-meter]`).count()).toBe(0);
			await send(alex!, "@@say In the second chat.");
			await alex!.waitForSelector(`${SIDEBAR} [data-chat-message='agent']`, T);
			await status(alex!, "idle");
			expect(await own.nth(1).innerText()).toContain("In the second chat.");

			// The first one is as it was.
			await own.first().click();
			await until("the first chat", shown, (id) => id === first, 20_000);
			expect((await lastAgent(alex!)).replace(/\s+/g, " ")).toContain("Finished with nobody watching.");

			// The header's × puts the panel away, even on a chat of one's own that could be closed: nothing is asked, and
			// the chat is still there. The bar's one button counts what is unread and opens the panel again.
			await own.nth(1).click();
			await until("the second chat", shown, (id) => id === second, 20_000);
			await alex!.locator(`${SIDEBAR} [data-chat-tab-close='${second}']`).waitFor({ state: "attached", ...T });
			await alex!.locator("[data-chat-header]").getByRole("button", { name: "Minimise chat" }).click();
			const bar = alex!.locator("[data-canvas-dock] [data-chat-window='minimised'] [data-chat-bar]");
			await bar.waitFor(T);
			expect(await alex!.getByRole("dialog").count()).toBe(0);
			expect(await alex!.locator("[data-canvas-dock] [data-chat-bar]").count()).toBe(1);
			await e2e.api("alex", `/v1/chats/${second}/messages`, { json: { text: "@@say Said while minimised.", provider: "fake" } });
			await until("the bar counts what is unread", () => bar.locator("[data-chat-unread]").innerText().catch(() => ""), (text) => Number(text) > 0, 20_000);
			await until("the bar says the agent is ready again", () => bar.getByRole("button").getAttribute("aria-label"), (name) => /^Open chat: Workspace agent is ready, \d+ unread$/.test(name ?? ""), 20_000);
			expect(await bar.innerText()).toContain("Ready");
			await bar.getByRole("button", { name: "Open chat" }).click();
			await until("the second chat again", shown, (id) => id === second, 20_000);
			expect(await own.count()).toBe(2);
			expect(await alex!.locator("[data-canvas-dock] [data-chat-bar]").count()).toBe(0);
			// The × on its tab is what closes it, asked first since it has a conversation.
			await alex!.click(`${SIDEBAR} [data-chat-tab-close='${second}']`);
			const closing = alex!.getByRole("dialog", { name: "Close this chat?" });
			await closing.waitFor(T);
			await closing.getByRole("button", { name: "Cancel" }).click();
			await closing.waitFor({ state: "detached", ...T });
			expect(await own.count()).toBe(2);

			// Clearing asks first, then the tab starts over with nothing in it.
			await alex!.click(`${SIDEBAR} [data-chat-more] button`);
			await alex!.getByRole("menuitem", { name: "Clear conversation" }).click();
			await alex!.getByRole("button", { name: "Clear", exact: true }).click();
			const fresh = await until("the cleared chat", shown, (id) => !!id && id !== first && id !== second, 20_000);
			expect(await own.count()).toBe(2);
			expect(await messages.count()).toBe(0);
			expect(await own.nth(1).innerText()).toContain("New chat");

			// An empty chat closes at once; the one beside it is shown.
			await alex!.click(`${SIDEBAR} [data-chat-tab-close='${fresh}']`);
			await until("the first chat again", shown, (id) => id === first, 20_000);
			expect(await own.count()).toBe(1);
		}),
		90_000,
	);

	test(
		"each person has a tab; Hannah watches Alex's reply live, carries his chat on in place, and can still start her own from it",
		journey("chat-people-fork", pages, async () => {
			alex ??= await openWorkspace("alex");
			hannah = await openWorkspace("hannah");
			// Her own (empty) chat opens first; Alex's is listed beside it, by name.
			await hannah.waitForSelector(`${SIDEBAR}[data-chat-mine]`, T);
			await tab(hannah, "Alex Kim").click();
			await hannah.waitForSelector(`${SIDEBAR}:not([data-chat-mine]) [data-chat-message='agent']`, T);

			await send(alex, "@@say Plan: tags first, colours later.\n@@sleep 1500\n@@say Ready for the next step.");
			await hannah.waitForSelector("[data-chat-streaming]", T);
			await status(hannah, "idle");
			expect(await lastAgent(hannah)).toContain("Ready for the next step.");

			// Writing here carries on Alex's chat itself, on her own agent account. The first time, a line says so.
			expect(await hannah.locator(`${SIDEBAR} [data-chat-continue-note]`).innerText()).toContain("You're continuing Alex Kim's chat on your own agent account");
			expect(await hannah.getAttribute(`${SIDEBAR} textarea`, "placeholder")).toBe("Continue Alex Kim's chat…");
			const alexChatId = await hannah.getAttribute(SIDEBAR, "data-chat-id");
			await send(hannah, "@@history");
			await hannah.waitForSelector(`${SIDEBAR} >> text=Hannah continued this chat.`, T);
			await status(hannah, "idle");
			// Still Alex's chat: her message is in it, by her name, and her agent got the conversation so far.
			expect(await hannah.getAttribute(SIDEBAR, "data-chat-id")).toBe(alexChatId);
			expect(await hannah.locator(`${SIDEBAR}[data-chat-mine]`).count()).toBe(0);
			expect(await lastAgent(hannah)).toContain("Ready for the next step.");
			await hannah.locator(`${SIDEBAR} [data-chat-continue-note]`).waitFor({ state: "detached", ...T });
			// Alex sees it live in his own chat, with who wrote it.
			await alex.waitForSelector(`${SIDEBAR} [data-chat-author='Hannah Lee']`, T);
			await alex.waitForSelector(`${SIDEBAR} >> text=Hannah continued this chat.`, T);
			const state = await e2e.api<ChatState>("alex", `/v1/chats/${alexChatId}`);
			expect(state.owner?.name).toBe("Alex Kim");
			expect(state.messages.filter((m) => m.role === "system" && m.text.includes("continued this chat"))).toHaveLength(1);

			// "Start my own chat" is still there: it asks first, then the message goes to a chat of her own.
			await hannah.fill(`${SIDEBAR} textarea`, "@@say Colours too, then.");
			await hannah.click(`${SIDEBAR} [data-chat-more] button`);
			await hannah.getByRole("menuitem", { name: "Start my own chat from this one" }).click();
			const confirm = hannah.locator(`${SIDEBAR} [data-chat-fork]`);
			await confirm.waitFor(T);
			expect(await confirm.innerText()).toContain("This is Alex Kim's chat");
			await confirm.getByRole("button", { name: "Cancel" }).click();
			await confirm.waitFor({ state: "detached", ...T });
			expect(await hannah.inputValue(`${SIDEBAR} textarea`)).toBe("@@say Colours too, then.");

			await hannah.click(`${SIDEBAR} [data-chat-more] button`);
			await hannah.getByRole("menuitem", { name: "Start my own chat from this one" }).click();
			await confirm.getByRole("button", { name: "Start my chat" }).click();
			// Her new chat opens, says where it came from, and her agent answers there.
			await hannah.waitForSelector(`${SIDEBAR}[data-chat-mine] [data-chat-message='agent']`, { timeout: 30_000 });
			await status(hannah, "idle");
			expect(await hannah.locator(`${SIDEBAR} [data-chat-feed]`).innerText()).toContain("Started from Alex Kim's chat");
			expect(await lastAgent(hannah)).toContain("Colours too, then.");
			expect(await hannah.inputValue(`${SIDEBAR} textarea`)).toBe("");

			// Alex sees Hannah's chat appear as a tab, live.
			await tab(alex, "Hannah Lee").waitFor(T);
			await tab(alex, "Hannah Lee").click();
			await alex.waitForSelector(`${SIDEBAR}:not([data-chat-mine]) [data-chat-message='agent']`, T);
			expect(await lastAgent(alex)).toContain("Colours too, then.");
			await alex.locator(`${SIDEBAR} [data-chat-tab][data-chat-tab-mine]`).first().click();
		}),
		120_000,
	);

	test(
		"in Alex's project Hannah sees his spec chat; her Work runs in her own chat, live for Alex too",
		journey("chat-people-project", pages, async () => {
			const project = "/:org/w/:workspace/c/:container";
			await hannah!.goto(`${e2e.baseUrl}${e2e.path(project)}`, { waitUntil: "domcontentloaded" });
			// A project whose spec is still a draft opens on its spec page: the spec is the page, and its foot has the next step.
			await hannah!.waitForSelector("[data-view='container'][data-project-form='spec'] [data-spec-page] [data-spec-pane]", T);
			await hannah!.waitForSelector(`${SIDEBAR}:not([data-chat-mine]) [data-chat-message='agent']`, T);
			expect(await hannah!.locator(`${SIDEBAR} [data-chat-tab][aria-selected='true']`).innerText()).toContain("Alex Kim");

			await alex!.goto(`${e2e.baseUrl}${e2e.path(project)}`, { waitUntil: "domcontentloaded" });
			await alex!.waitForSelector(`${SIDEBAR}[data-chat-mine] [data-chat-message='agent']`, T);

			await hannah!.click("[data-spec-actions] button:has-text('Start work')");
			await hannah!.waitForSelector(`${SIDEBAR}[data-chat-mine] >> text=Hannah Lee started work on the spec.`, { timeout: 30_000 });
			// Alex gets her chat as a tab while the work runs, and can follow it.
			await tab(alex!, "Hannah Lee").waitFor(T);
			await tab(alex!, "Hannah Lee").click();
			await alex!.waitForSelector(`${SIDEBAR} >> text=Hannah Lee started work on the spec.`, T);
			const container = e2e.seeded.container!;
			await until("the work to finish", () => e2e.api<{ status: string }>("alex", `/v1/containers/${container.id}`), (c) => c.status === "done", 60_000);
		}),
		120_000,
	);

	test(
		"a viewer reads everyone's chats but cannot write",
		journey("chat-people-viewer", pages, async () => {
			await setRole(e2e, "hannah", "viewer");
			await hannah?.context().close();
			viewer = await openWorkspace("hannah");
			await tab(viewer, "Alex Kim").click();
			await viewer.waitForSelector(`${SIDEBAR} [data-chat-message='agent']`, T);
			expect(await viewer.locator(`${SIDEBAR} [data-chat-blocked]`).innerText()).toContain("Viewers can read the chat");
			expect(await viewer.locator(`${SIDEBAR} textarea`).isDisabled()).toBe(true);
			await viewer.context().close();
			viewer = undefined;
			await setRole(e2e, "hannah", "editor");
		}),
		60_000,
	);
});
