import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey } from "./helpers.ts";

/**
 * Chat (W33–W38) with the scripted agent answering: an agent DM started at `/:org/chat/agent/new` (a chat of the
 * project's own, in no container), listed under the agents once it has a message, its reply as it comes, Stop and
 * the queue, steering a queued message into the running turn, the agent's questions card and a reload in the middle
 * of a turn; then an agent's conversation from Chat's list, which answers every message there (no mention needed),
 * and a project channel. One conversation: later tests rely on what earlier ones said.
 */
let e2e: E2E;
let alex: Page;
let chatId: string;

const T = { timeout: 20_000 };
const DM = "[data-agent-dm]";
const pages = () => [alex];

interface ChatState {
	id: string;
	status: string;
	messages: { role: string; text: string; cancelled: boolean }[];
	queue: { id: string; text: string }[];
}
const chatState = () => e2e.api<ChatState>("alex", `/v1/chats/${chatId}`);
const chatUrl = () => `${e2e.baseUrl}/${e2e.seeded.org.slug}/chat/agent/${chatId}`;
const field = () => alex.locator(`${DM} [data-composer-field]`);
const live = () => alex.locator(`${DM} [data-agent-live]`);
/** The last agent reply's text. */
const lastAgent = () => alex.locator(`${DM} [data-agent-message='agent']`).last().innerText();
const flat = (text: string) => text.replace(/\s+/g, " ").trim();
const words = (n: number, word = "word") => Array.from({ length: n }, (_, i) => `${word}${i + 1}`).join(" ");
/** Waits for the chat to settle on the server: no turn running, nothing queued. */
const idle = () => until("the chat to be idle", chatState, (s) => s.status === "idle" && !s.queue.length, 60_000);

async function send(text: string) {
	await field().fill(text);
	await field().press("Enter");
}

beforeAll(async () => {
	e2e = await startE2E();
	// New agent DM: the app makes a chat of the project's own (no container) and moves to its address.
	alex = await e2e.open("alex", `/:org/chat/agent/new`);
	await alex.waitForURL(/\/chat\/agent\/cht_/, T);
	chatId = alex.url().split("/").pop()!;
	await alex.locator(`${DM}[data-agent-dm='${chatId}'] [data-composer-field]`).waitFor(T);
	expect((await e2e.api<{ containerId: string | null }>("alex", `/v1/chats/${chatId}`)).containerId).toBeNull();
}, 120_000);
afterAll(() => e2e?.stop());

describe("an agent DM", () => {
	test(
		"a message: the reply comes in as it is written and ends as the stored message",
		journey("chat-send", pages, async () => {
			const first = `Part one ${words(30)}.`;
			const second = `Part two ${words(30, "more")}.`;
			await send(`@@say ${first}\n@@sleep 1500\n@@say ${second}`);
			// Optimistic: the composer empties at once, and the message shows.
			expect(await field().inputValue()).toBe("");
			await alex.locator(`${DM} [data-agent-message='user']`, { hasText: "Part one" }).waitFor(T);
			// The reply so far shows while the turn runs.
			await live().filter({ hasText: "Part one" }).waitFor(T);
			await live().waitFor({ state: "detached", timeout: 30_000 });
			await idle();
			const stored = (await chatState()).messages.filter((m) => m.role === "agent").pop()!;
			expect(stored.text).toBe(`${first}\n\n${second}`);
			await until("the stored reply shows", async () => flat(await lastAgent()), (t) => t.includes(flat(second)));
			// With a message it is one of my agent DMs in Chat's list, after a reload too.
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.locator(`[data-section='agents'] [data-chat-row='agent/${chatId}']`).waitFor(T);
		}),
		90_000,
	);

	test(
		"during a long turn messages queue and can be taken back one by one or all at once; Stop ends the turn",
		journey("chat-stop", pages, async () => {
			await send("@@say working\n@@sleep 30000");
			await until("the turn to run", chatState, (s) => s.status === "running");
			const stop = alex.locator(`${DM} .send button`, { hasText: /^Stop$/ });
			await stop.waitFor(T);
			await live().filter({ hasText: "working" }).waitFor(T);

			// Typing still works while it runs; Enter queues.
			await send("second message for the queue");
			const queue = alex.locator(`${DM} [data-agent-queue]`);
			await queue.filter({ hasText: "second message for the queue" }).waitFor(T);
			await until("the message is queued on the server", chatState, (s) => s.queue.length === 1);
			await queue.getByRole("button", { name: "Take back" }).click();
			await queue.waitFor({ state: "detached", ...T });
			await until("the queue is empty on the server", chatState, (s) => s.queue.length === 0);
			expect((await chatState()).status).toBe("running");

			// Clear queue takes every queued message back.
			await send("queued one");
			await until("one is queued", chatState, (s) => s.queue.length === 1);
			await send("and one more");
			await until("both are queued on the server", chatState, (s) => s.queue.length === 2);
			await queue.getByRole("button", { name: "Clear queue" }).click();
			await queue.waitFor({ state: "detached", ...T });
			await until("the queue is empty on the server", chatState, (s) => s.queue.length === 0);

			await stop.click();
			await idle();
			await stop.waitFor({ state: "detached", ...T });
			const state = await chatState();
			expect(state.messages[state.messages.length - 1]!.cancelled).toBe(true);
			expect(state.messages.some((m) => ["second message for the queue", "queued one", "and one more"].includes(m.text))).toBe(false);
		}),
		90_000,
	);

	test(
		"during a long turn a queued message is steered into it with Send now, and the agent answers it",
		journey("chat-steer", pages, async () => {
			await send("@@say working\n@@sleep 8000\n@@say end");
			await until("the turn to run", chatState, (s) => s.status === "running");
			await live().filter({ hasText: "working" }).waitFor(T);
			await send("steer this one");
			const queue = alex.locator(`${DM} [data-agent-queue]`);
			const now = queue.getByRole("button", { name: "Send now" });
			await now.waitFor(T);
			await now.click();
			await queue.waitFor({ state: "detached", ...T });
			expect((await chatState()).status).toBe("running");
			await idle();
			const state = await chatState();
			expect(state.messages.some((m) => m.role === "user" && m.text === "steer this one")).toBe(true);
			expect(state.messages.filter((m) => m.role === "agent").pop()!.text).toContain("Steered: steer this one");
		}),
		90_000,
	);

	test(
		"a question from the agent is a card; Send answers sends the picked option and the chat is idle again",
		journey("chat-question", pages, async () => {
			await send("@@ask Which table holds assets?|assets|files");
			await until("the agent to wait for an answer", chatState, (s) => s.status === "awaiting_input");
			const card = alex.locator(`${DM} [data-agent-card='questions']`);
			await card.waitFor(T);
			expect(await card.locator("[role='radio']").count()).toBe(2);
			await card.locator("[role='radio']", { hasText: "files" }).click();
			await card.getByRole("button", { name: "Send answers" }).click();
			await card.waitFor({ state: "detached", ...T });
			await idle();
			const answer = (await chatState()).messages.filter((m) => m.role === "user").pop()!;
			expect(answer.text).toContain("Which table holds assets?");
			expect(answer.text).toContain("files");
		}),
		60_000,
	);

	test(
		"reloading in the middle of a turn brings the reply so far back, and it finishes",
		journey("chat-reload", pages, async () => {
			const parts = [`Alpha ${words(20, "a")}.`, `Beta ${words(20, "b")}.`, `Gamma ${words(20, "c")}.`];
			await send(parts.map((part) => `@@say ${part}\n@@sleep 1500`).join("\n"));
			await live().filter({ hasText: "Beta" }).waitFor(T);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await live().filter({ hasText: "Alpha a1 a2" }).waitFor(T);
			await idle();
			const stored = (await chatState()).messages.filter((m) => m.role === "agent").pop()!;
			expect(stored.text).toBe(parts.join("\n\n"));
			await until("the stored reply shows once", async () => await lastAgent(), (t) => t.includes("Gamma") && t.split("Alpha").length === 2);
		}),
		90_000,
	);

	test(
		"an agent in Chat's list opens its conversation; it answers a message there without being mentioned",
		journey("chat-agent", pages, async () => {
			await alex.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/chat`, { waitUntil: "domcontentloaded" });
			const agent = alex.locator("[data-chat-sidebar] [data-chat-row^='agent-']").first();
			await agent.waitFor(T);
			await agent.click();
			// The agent's DM is made on first open and replaces the address.
			await alex.waitForURL(/\/chat\/cnv_/, T);
			const box = alex.locator("[data-composer-field]:visible").first();
			await box.fill("hi there\n@@say hello from the chat journey");
			await box.press("Enter");
			await alex.locator("[data-message]", { hasText: "hi there" }).waitFor(T);
			const reply = alex.locator("[data-message]", { hasText: "Agent" }).filter({ hasText: "hello from the chat journey" });
			await reply.waitFor({ timeout: 30_000 });
		}),
		60_000,
	);

	test(
		"a project channel in Chat's list opens; a message posted there shows",
		journey("chat-channel", pages, async () => {
			await alex.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/chat`, { waitUntil: "domcontentloaded" });
			const channel = alex.locator("[data-chat-sidebar] [data-chat-row]", { hasText: "asset-library" }).first();
			await channel.waitFor(T);
			await channel.click();
			await alex.waitForURL(/\/chat\/cnv_/, T);
			const box = alex.locator("[data-composer-field]:visible").first();
			await box.fill("Posted by the chat journey");
			await box.press("Enter");
			await alex.locator("[data-message]", { hasText: "Posted by the chat journey" }).waitFor(T);
			// The DM of the first tests is still at its address.
			await alex.goto(chatUrl(), { waitUntil: "domcontentloaded" });
			await alex.locator(`${DM}[data-agent-dm='${chatId}'] [data-agent-message='agent']`).first().waitFor(T);
		}),
		60_000,
	);
});

test("the chat logged no errors", () => {
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
