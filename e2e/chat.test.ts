import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page, Route } from "@playwright/test";
import { type E2E, startE2E, until, type Who } from "./harness.ts";
import { journey, keepShot, libraryOf, recentRows, resourcesFolder, setRole, TOP, userId, viaPalette } from "./helpers.ts";

/**
 * The chat of a project, and the notifications menu, with the
 * scripted agent answering. One conversation per place: later tests rely on what
 * earlier ones said.
 */
let e2e: E2E;
let alex: Page;
let other: Page | undefined;
let workspaceId: string;
/** The workspace's canvas, with three notes a reply can name. */
let board: string;

const T = { timeout: 20_000 };
const SIDEBAR = "[data-sidebar='right']";
const pages = () => [alex, other];

interface ChatState {
	id: string;
	status: string;
	messages: { role: string; text: string; cancelled: boolean; attachments: string[]; context: { title: string }[] }[];
	queue: { id: string; text: string }[];
}
/** The chat on Alex's page. */
const chatState = async () => e2e.api<ChatState>("alex", `/v1/chats/${await alex.locator(`${SIDEBAR}[data-chat-id]`).first().getAttribute("data-chat-id")}`);

async function open(who: Who, init?: string): Promise<Page> {
	const context = await e2e.context(who);
	// The bare workspace address opens Home for a browser with no last place: this one was last on the canvas.
	const key = `${await userId(e2e, who)}:${e2e.seeded.workspace!.id}`;
	await context.addInitScript((key) => {
		try {
			localStorage.setItem("yard:last-place", JSON.stringify({ [key]: "" }));
		} catch {
			// No storage (a sandboxed frame): nothing to set.
		}
	}, key);
	// Init scripts also run in the blank document a new tab starts with, where storage is not available.
	if (init) await context.addInitScript(`if (location.origin === ${JSON.stringify(e2e.baseUrl)}) { ${init} }`);
	const page = await context.newPage();
	// Chats have a place: the seeded project's.
	await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${e2e.seeded.container!.slug}`, { waitUntil: "domcontentloaded" });
	await page.waitForSelector(`${SIDEBAR}[data-chat-id]`, T);
	return page;
}

beforeAll(async () => {
	e2e = await startE2E();
	workspaceId = e2e.seeded.workspace!.id;
	// The workspace's own canvas: extra canvases (sheets) are gone.
	board = `${e2e.path("/:org/w/:workspace")}/canvases/main`;
	const put = (name: string, content: string) => e2e.api("alex", `/v1/workspaces/${workspaceId}/fs/file?scope=workspace&path=${encodeURIComponent(`canvas/${name}.md`)}`, { method: "PUT", json: { content } });
	await put("bulk-select", "# Bulk select in the asset library\n\nTeams delete assets one at a time.\n");
	await put("open-questions", "# Open questions\n\nDoes Undo cover moves?\n");
	await put("tokens-only", "# Tokens only\n\nNever raw hex.\n");
	alex = await open("alex");
}, 120_000);
afterAll(() => e2e?.stop());

async function send(page: Page, text: string, how: "button" | "enter" = "button") {
	await page.fill(`${SIDEBAR} textarea`, text);
	if (how === "enter") await page.press(`${SIDEBAR} textarea`, "Enter");
	else await page.click(`${SIDEBAR} [aria-label='Message composer'] button[aria-label='Send']`);
}
const status = (page: Page, value: string) => page.waitForSelector(`${SIDEBAR}[data-chat-status='${value}']`, T);
const streamed = (page: Page) => page.evaluate(() => document.querySelector("[data-chat-streaming]")?.textContent ?? "");
/** The last agent reply as read: without what its turn used, which shows only while the pointer rests on it. */
const lastAgent = (page: Page) =>
	page.evaluate(() => {
		const last = [...document.querySelectorAll("[data-chat-message='agent']")].pop()?.cloneNode(true) as HTMLElement | undefined;
		last?.querySelectorAll("[data-chat-turn-usage]").forEach((el) => el.remove());
		return last?.textContent?.trim() ?? "";
	});
/** Text with whitespace collapsed, the way a paragraph is read. */
const flat = (text: string) => text.replace(/\s+/g, " ").trim();
const words = (n: number, word = "word") => Array.from({ length: n }, (_, i) => `${word}${i + 1}`).join(" ");
/** How far the feed is from its end, in pixels. */
const fromEnd = (page: Page) => page.locator("[data-chat-feed]").evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
/** Lengths of the streaming reply, sampled until it is replaced by the final message. */
async function sample(page: Page, forMs: number): Promise<number[]> {
	const seen: number[] = [];
	const end = Date.now() + forMs;
	while (Date.now() < end) {
		const length = (await streamed(page)).length;
		if (length && seen[seen.length - 1] !== length) seen.push(length);
		if (seen.length && !length) break;
		await new Promise((r) => setTimeout(r, 40));
	}
	return seen;
}
/** To the seeded project from anywhere in the workspace, without a page in between: by its name in the command palette. */
async function toProject(page: Page) {
	await viaPalette(page, "Bulk select for assets");
	await page.waitForURL(new RegExp(`/c/${e2e.seeded.container!.slug}`), T);
}
/** Away from the project to the workspace's canvas, in the app (what lives only in memory, like a chat's draft, stays). */
async function toBoard(page: Page) {
	await viaPalette(page, "Go to the canvas");
	await page.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid] .paper-doc", T);
}
const projectUrl = () => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${e2e.seeded.container!.slug}`;
/** Whole page load of the seeded project, its chat ready. */
async function reopenProject(page: Page) {
	await page.goto(projectUrl(), { waitUntil: "domcontentloaded" });
	await page.waitForSelector(`${SIDEBAR} textarea`, T);
}
const growing = (lengths: number[]) => lengths.every((n, i) => i === 0 || n > lengths[i - 1]!);

describe("a chat", () => {
	test(
		"a message in a project's chat: the reply streams, shows its tool step and ends as the stored message",
		journey("chat-send", pages, async () => {
			await reopenProject(alex);
			const first = `Part one ${words(30)}.`;
			const second = `Part two ${words(30, "more")}.`;
			await send(alex, `@@say ${first}\n@@write check-one.md\n# Check one\n\nWritten by the check.\n@@end\n@@sleep 200\n@@say ${second}`);
			// Optimistic: the composer empties at once.
			expect(await alex.inputValue(`${SIDEBAR} textarea`)).toBe("");
			await alex.waitForSelector("[data-chat-message='user'] >> text=Part one", T);

			await alex.waitForSelector("[data-chat-streaming]", T);
			const lengths = await sample(alex, 15_000);
			expect(lengths.length).toBeGreaterThanOrEqual(4);
			expect(growing(lengths)).toBe(true);

			await status(alex, "idle");
			await alex.waitForSelector("[data-chat-live]", { state: "detached", ...T });
			const summary = alex.locator("[data-chat-activity]").last();
			// The tool row in short ("1 edited"), with the lines the edit added and removed.
			expect(await summary.innerText()).toContain("1 edited");
			expect(await summary.locator("[data-activity-lines]").innerText()).toMatch(/^\+\d+ −\d+$/);
			await summary.locator("button").click();
			await until("the tool step names the file", () => summary.innerText(), (t) => /check-one\.md/.test(t));

			const stored = (await chatState()).messages.filter((m) => m.role === "agent").pop()!;
			expect(stored.text).toBe(`${first}\n\n${second}`);
			expect(flat(await lastAgent(alex))).toBe(flat(stored.text));
			expect(await alex.locator("[data-chat-streaming]").count()).toBe(0);
		}),
		90_000,
	);

	test(
		"during a long turn Stop replaces Send and Queue shows with text; messages queue, can be taken back one by one or all at once; Stop ends the turn",
		journey("chat-stop", pages, async () => {
			await send(alex, "@@say working\n@@sleep 30000");
			await status(alex, "running");
			await alex.waitForSelector(`${SIDEBAR} button:text-is('Stop')`, T);
			expect(await alex.locator(`${SIDEBAR} button[aria-label='Send']`).count()).toBe(0);
			await alex.waitForSelector("[data-chat-streaming] >> text=working", T);
			// Queue shows next to Stop only while there is something to send.
			const queueButton = alex.locator(`${SIDEBAR} button[aria-label='Queue']`);
			expect(await queueButton.count()).toBe(0);

			// Typing still works while it runs; Enter queues.
			await send(alex, "second message for the queue", "enter");
			const strip = alex.locator(`${SIDEBAR} [aria-label='Queued messages']`);
			await strip.waitFor(T);
			expect(await strip.innerText()).toContain("second message for the queue");
			// The one sent shows once, after the server has it (the socket can tell before the send returns).
			await until("the strip shows one queued message", () => strip.innerText(), (t) => t.includes("1 queued"));
			await until("the message is queued on the server", chatState, (s) => s.queue.length === 1);
			await until("the feed stays at its end when the queue strip takes room", () => fromEnd(alex), (px) => px < 4);
			await strip.locator("[aria-label='Remove queued message']").click();
			await strip.waitFor({ state: "detached", ...T });
			await until("the queue is empty on the server", chatState, (s) => s.queue.length === 0);
			expect((await chatState()).status).toBe("running");

			// Edit puts a queued message's words in the box; Send saves them in its place, and what was being typed comes back.
			await send(alex, "queued before the edit", "enter");
			await until("it is queued on the server", chatState, (s) => s.queue.length === 1);
			const queuedId = (await chatState()).queue[0]!.id;
			await alex.fill(`${SIDEBAR} textarea`, "half typed");
			await strip.locator("[aria-label='Edit queued message']").click();
			await alex.locator(`${SIDEBAR} [data-composer-editing]`).waitFor(T);
			expect(await alex.inputValue(`${SIDEBAR} textarea`)).toBe("queued before the edit");
			await alex.fill(`${SIDEBAR} textarea`, "queued after the edit");
			await alex.press(`${SIDEBAR} textarea`, "Enter");
			await until("the edit is saved in place", chatState, (s) => s.queue.length === 1 && s.queue[0]!.id === queuedId && s.queue[0]!.text === "queued after the edit");
			await alex.locator(`${SIDEBAR} [data-composer-editing]`).waitFor({ state: "detached", ...T });
			expect(await alex.inputValue(`${SIDEBAR} textarea`)).toBe("half typed");
			await until("the strip shows the new words", () => strip.innerText(), (t) => t.includes("queued after the edit"));
			await alex.fill(`${SIDEBAR} textarea`, "");
			await strip.locator("[aria-label='Remove queued message']").click();
			await strip.waitFor({ state: "detached", ...T });
			await until("the queue is empty on the server again", chatState, (s) => s.queue.length === 0);

			// The Queue button queues too, and Clear all takes every queued message back.
			await alex.fill(`${SIDEBAR} textarea`, "queued by the button");
			await queueButton.waitFor(T);
			expect(await queueButton.getAttribute("title")).toBe("Queue this message to send when the turn ends");
			await queueButton.click();
			await strip.waitFor(T);
			expect(await alex.inputValue(`${SIDEBAR} textarea`)).toBe("");
			expect(await queueButton.count()).toBe(0);
			expect(await strip.locator("button:text-is('Clear all')").count()).toBe(0);
			await send(alex, "and one more", "enter");
			await until("both are queued on the server", chatState, (s) => s.queue.length === 2);
			await strip.locator("button:text-is('Clear all')").click();
			await strip.waitFor({ state: "detached", ...T });
			await until("the queue is empty on the server", chatState, (s) => s.queue.length === 0);
			expect((await chatState()).status).toBe("running");

			await alex.click(`${SIDEBAR} button:text-is('Stop')`);
			await status(alex, "idle");
			const stopped = alex.locator("[data-chat-stopped]").last();
			await stopped.waitFor(T);
			expect(await stopped.innerText()).toContain("Stopped");
			await alex.waitForSelector(`${SIDEBAR} button[aria-label='Send']`, T);
			const state = await chatState();
			expect(state.messages[state.messages.length - 1]!.cancelled).toBe(true);
			expect(state.messages.some((m) => ["second message for the queue", "queued by the button", "and one more"].includes(m.text))).toBe(false);
		}),
		90_000,
	);

	test(
		"during a long turn a queued message is steered into it: it leaves the queue, shows as steered while the turn runs, and the agent answers it; ⌘/Ctrl+Enter steers the draft",
		journey("chat-steer", pages, async () => {
			await send(alex, "@@say working\n@@sleep 12000\n@@say end");
			await status(alex, "running");
			await alex.waitForSelector("[data-chat-streaming] >> text=working", T);

			await send(alex, "steer this one", "enter");
			const strip = alex.locator(`${SIDEBAR} [aria-label='Queued messages']`);
			await strip.waitFor(T);
			const steer = strip.locator("[aria-label='Send now without stopping']");
			await steer.waitFor(T);
			expect(await steer.getAttribute("title")).toBe("Push into the running turn: the agent reads it at its next step");
			await steer.click();
			await strip.waitFor({ state: "detached", ...T });
			await alex.waitForSelector(`${SIDEBAR} [data-chat-steered] >> text=steer this one`, T);
			await alex.waitForSelector(`${SIDEBAR} >> text=Steered: the agent read it mid-turn`, T);
			// The turn goes on: nothing stopped it and nothing new started.
			expect((await chatState()).status).toBe("running");
			expect(await alex.locator(`${SIDEBAR} button:text-is('Stop')`).count()).toBe(1);

			// The draft goes straight in with ⌘/Ctrl+Enter, past the queue; Steer sits next to Queue meanwhile.
			await alex.fill(`${SIDEBAR} textarea`, "and this one too");
			await alex.waitForSelector(`${SIDEBAR} button[aria-label='Steer']`, T);
			await alex.press(`${SIDEBAR} textarea`, "ControlOrMeta+Enter");
			await alex.waitForSelector(`${SIDEBAR} [data-chat-steered] >> text=and this one too`, T);
			expect(await alex.inputValue(`${SIDEBAR} textarea`)).toBe("");
			expect((await chatState()).status).toBe("running");

			await status(alex, "idle");
			const reply = flat(await lastAgent(alex));
			expect(reply).toContain("Steered: steer this one");
			expect(reply).toContain("Steered: and this one too");
			const state = await chatState();
			expect(state.queue).toEqual([]);
			const tail = state.messages.slice(-4).map((m) => [m.role, m.text]);
			expect(tail).toEqual([
				["agent", "working"],
				["user", "steer this one"],
				["user", "and this one too"],
				["agent", expect.stringContaining("Steered: steer this one")],
			]);
		}),
		90_000,
	);

	test(
		"a question from the agent is a form; submitting it sends the answer and the chat is idle again",
		journey("chat-question", pages, async () => {
			await send(alex, "@@ask Which table holds assets?|assets|files");
			await status(alex, "awaiting_input");
			const card = alex.locator("[data-chat-questions='open']");
			await card.waitFor(T);
			expect(await card.locator("[role='radio']").count()).toBe(2);
			// The fence the agent wrote is not shown as text.
			expect(await alex.locator(SIDEBAR).innerText()).not.toContain("chat-questions");
			expect(await card.locator("button:text-is('Submit')").isDisabled()).toBe(true);
			await card.locator("[role='radio'] >> text=assets").click();
			await card.locator("button:text-is('Submit')").click();
			await alex.waitForSelector("[data-chat-message='user'] >> text=**Which table holds assets?**", T);
			await status(alex, "idle");
			await alex.waitForSelector("[data-chat-questions]", { state: "detached", ...T });
			const state = await chatState();
			expect(state.messages.filter((m) => m.role === "user").pop()!.text).toBe("**Which table holds assets?**\nassets");
			expect(state.status).toBe("idle");
		}),
		60_000,
	);

	test(
		"a note under the questions goes in the same message as the answers; Ctrl+Enter sends it",
		journey("chat-question-note", pages, async () => {
			await send(alex, "@@ask Which table holds assets?|assets|files");
			await status(alex, "awaiting_input");
			const card = alex.locator("[data-chat-questions='open']");
			await card.waitFor(T);
			const note = card.locator("[data-questions-note] textarea");
			const submit = card.locator("button:text-is('Submit')");
			// Whitespace is not a note.
			await note.fill("   ");
			expect(await submit.isDisabled()).toBe(true);
			await card.locator("[role='radio'] >> text=files").click();
			await note.fill("Keep the old table.");
			// Enter is a new line, not a send.
			await note.press("Enter");
			await note.pressSequentially("It is still read by the importer.");
			expect(await note.inputValue()).toBe("Keep the old table.\nIt is still read by the importer.");
			await note.press("Control+Enter");
			await alex.waitForSelector("[data-chat-message='user'] >> text=**Anything else**", T);
			await status(alex, "idle");
			await alex.waitForSelector("[data-chat-questions]", { state: "detached", ...T });
			const state = await chatState();
			expect(state.messages.filter((m) => m.role === "user").pop()!.text).toBe("**Which table holds assets?**\nfiles\n\n**Anything else**\nKeep the old table.\nIt is still read by the importer.");
		}),
		60_000,
	);

	test(
		"two people on the same chat both see the reply stream; the other's message carries their name",
		journey("chat-two-people", pages, async () => {
			const hannah = (other = await open("hannah"));
			// Hannah's own chat opens first; Alex's is the tab beside it.
			await hannah.click(`${SIDEBAR} [data-chat-tab]:has-text('Alex Kim')`);
			await hannah.waitForSelector(`${SIDEBAR}:not([data-chat-mine]) [data-chat-message='agent']`, T);
			const text = `Shared ${words(60, "both")}.`;
			const [a, h] = await Promise.all([
				alex.waitForSelector("[data-chat-streaming]", T).then(() => sample(alex, 15_000)),
				hannah.waitForSelector("[data-chat-streaming]", T).then(() => sample(hannah, 15_000)),
				send(alex, `@@say ${text}`),
			]);
			expect(a.length).toBeGreaterThanOrEqual(3);
			expect(h.length).toBeGreaterThanOrEqual(3);
			expect(growing(a) && growing(h)).toBe(true);
			await status(hannah, "idle");
			await status(alex, "idle");
			expect(flat(await lastAgent(hannah))).toBe(text);
			expect(flat(await lastAgent(alex))).toBe(text);
			// Someone else's message carries their name; your own does not.
			expect(await hannah.locator("[data-chat-message='user']").last().innerText()).toContain("Alex Kim");
			expect(await alex.locator("[data-chat-message='user']").last().innerText()).not.toContain("Alex Kim");
			// Only Alex carries his chat on: an editor gets a note in place of the composer.
			expect(await hannah.locator(`${SIDEBAR} [data-chat-owner-note]`).innerText()).toContain("This is Alex Kim's chat. Only they can continue it.");
			expect(await hannah.locator(`${SIDEBAR} textarea`).count()).toBe(0);
			await hannah.context().close();
			other = undefined;
		}),
		90_000,
	);

	test(
		"reloading in the middle of a turn brings the reply so far back, and it keeps growing",
		journey("chat-reload", pages, async () => {
			const parts = [`Alpha ${words(40, "a")}.`, `Beta ${words(40, "b")}.`, `Gamma ${words(40, "c")}.`];
			await send(alex, parts.map((part) => `@@say ${part}\n@@sleep 900`).join("\n"));
			await alex.waitForFunction(() => (document.querySelector("[data-chat-streaming]")?.textContent ?? "").includes("Beta"), undefined, T);
			const before = (await streamed(alex)).length;
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.waitForSelector("[data-chat-streaming]", T);
			const after = await streamed(alex);
			expect(after).toContain("Alpha a1 a2");
			expect(after).toContain("Beta");
			expect(after.length).toBeGreaterThanOrEqual(before - 2);
			await alex.waitForSelector(`${SIDEBAR} button:text-is('Stop')`, T);
			const lengths = await sample(alex, 20_000);
			expect(lengths.length).toBeGreaterThanOrEqual(3);
			await status(alex, "idle");
			const stored = (await chatState()).messages.filter((m) => m.role === "agent").pop()!;
			expect(stored.text).toBe(parts.join("\n\n"));
			expect(flat(await lastAgent(alex))).toBe(flat(stored.text));
			// Nothing doubled where the fetched copy and the socket overlapped.
			expect((await lastAgent(alex)).split("Alpha").length).toBe(2);
		}),
		90_000,
	);

	test(
		"a subagent is listed while it runs, survives a reload, opens in its own thread, and stops alone while the turn finishes",
		journey("chat-subagents", pages, async () => {
			await send(alex, "@@say Handing off.\n@@subagent Count files | 300\n@@subagent Slow count | 40000\n@@say Carried on.");
			const list = alex.locator("[data-chat-subagents='live']");
			const slow = () => list.locator("[data-subagent]:has-text('Slow count')");
			await slow().locator("[data-subagent-stop]").waitFor(T);
			expect(await list.locator("h3").textContent()).toBe("Running agents (1)");
			expect(await slow().innerText()).toContain("general-purpose");
			// The one that has ended is not among them: it is behind the row under the list, which lists the ended ones over the chat.
			expect(await list.locator("[data-subagent]:has-text('Count files')").count()).toBe(0);
			const ended = list.locator("[data-subagents-completed]");
			expect(await ended.innerText()).toContain("View 1 completed agent");
			await ended.click();
			const completedView = alex.locator("[data-completed-view]");
			expect(await completedView.locator("[data-subagent]:has-text('Count files')").getAttribute("data-subagent-status")).toBe("completed");
			expect(await completedView.locator("[data-subagent]:has-text('Slow count')").count()).toBe(0);
			await completedView.locator("[data-completed-back]").click();
			await completedView.waitFor({ state: "detached", ...T });
			// Its time counts up while it runs.
			const first = await slow().locator("[data-subagent-duration]").innerText();
			await until("the duration ticks", () => slow().locator("[data-subagent-duration]").innerText(), (now) => now !== first, 5000);
			// The main step list has the hand-offs, not what the subagents did; the reply has none of their text.
			const steps = alex.locator("[data-chat-activity='live']");
			await steps.locator("button[aria-expanded]").click();
			expect(await steps.locator("li").allInnerTexts()).toEqual(["Delegated: Count files", "Delegated: Slow count"]);
			expect(await streamed(alex)).not.toContain("Working on:");

			// After a reload the list is drawn from the live turn.
			await alex.reload({ waitUntil: "domcontentloaded" });
			await slow().locator("[data-subagent-stop]").waitFor(T);

			// Its thread opens over the feed: what it was asked, its steps, and Stop.
			const feedTop = await alex.locator("[data-chat-feed]").evaluate((el) => el.scrollTop);
			await slow().locator("button[title^='Open']").click();
			const thread = alex.locator("[data-subagent-view] [data-subagent-thread]");
			await thread.waitFor(T);
			await thread.locator("[data-subagent-prompt] summary").click();
			expect(await thread.locator("[data-subagent-prompt]").innerText()).toContain("@@sleep 40000");
			// A command that has not ended yet is named as running.
			expect(await thread.locator("[data-subagent-steps]").innerText()).toContain("Running sleep 40");
			expect(await thread.innerText()).toContain("Working on: Slow count.");
			await thread.locator("[data-subagent-stop]").click();
			await until("only the subagent stops", () => thread.locator("[data-subagent-state]").innerText(), (text) => text === "Stopped", 10_000);
			// The turn goes on to its end.
			await status(alex, "idle");
			expect(flat(await lastAgent(alex))).toBe("Handing off. The subagent says: Count files: finished. The subagent says: Slow count was stopped. Carried on.");
			// The finished thread stays open, read-only.
			expect(await thread.locator("[data-subagent-stop]").count()).toBe(0);
			// Esc goes back to the chat where it was.
			await alex.keyboard.press("Escape");
			await thread.waitFor({ state: "detached", ...T });
			expect(Math.abs((await alex.locator("[data-chat-feed]").evaluate((el) => el.scrollTop)) - feedTop)).toBeLessThan(400);

			// The stored message keeps them: its Delegated step opens the other one's thread.
			const done = alex.locator("[data-chat-activity]:not([data-chat-activity='live'])").last();
			await done.locator("button[aria-expanded]").click();
			await done.locator("[data-step-opens]:has-text('Delegated: Count files')").click();
			await thread.waitFor(T);
			expect(await thread.innerText()).toContain("Count files: finished");
			expect(await thread.locator("[data-subagent-state]").innerText()).toBe("Done");
			await thread.locator("[data-subagent-back]").click();
			await thread.waitFor({ state: "detached", ...T });
			const stored = (await e2e.api<{ messages: { role: string; subagents: { description: string; status: string }[] }[] }>("alex", `/v1/workspaces/${workspaceId}/chat?container=${e2e.seeded.container!.id}`)).messages.filter((m) => m.role === "agent").pop()!;
			expect(stored.subagents.map((s) => [s.description, s.status])).toEqual([["Count files", "completed"], ["Slow count", "stopped"]]);

			// On a phone the thread fills the chat and fits.
			const phone = await e2e.open("alex", `/:org/w/:workspace/c/${e2e.seeded.container!.slug}`, { width: 390, height: 844 });
			try {
				// A phone shows the chat over the work: the header's Chat.
				await phone.locator("[data-project-chat-toggle] button").click();
				await phone.locator(`[data-chat-window='open'] ${SIDEBAR}`).waitFor(T);
				// Both have ended: the message has one row for them, which lists them over the chat.
				const endedRow = phone.locator(`${SIDEBAR} [data-subagents-completed]`).last();
				expect(await endedRow.innerText()).toContain("View 2 completed agents");
				await endedRow.click();
				await phone.locator("[data-completed-view] [data-subagent]:has-text('Slow count')").locator("button[title^='Open']").click();
				const small = phone.locator("[data-subagent-view] [data-subagent-thread]");
				await small.waitFor(T);
				const box = (await small.boundingBox())!;
				expect(box.x).toBeGreaterThanOrEqual(0);
				expect(box.x + box.width).toBeLessThanOrEqual(390);
				expect(await small.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
				await small.locator("[data-subagent-back]").click();
				await small.waitFor({ state: "detached", ...T });
				// Back from the thread is the list it was opened from; Chat leaves that.
				await phone.locator("[data-completed-view] [data-completed-back]").click();
				await phone.locator("[data-completed-view]").waitFor({ state: "detached", ...T });
			} finally {
				await phone.context().close();
			}
		}),
		120_000,
	);

	test(
		"asking an agent you are not signed in to shows Connect an agent and gives the message back; the scripted agent then answers",
		journey("chat-no-agent", pages, async () => {
			// Sam has no agent account. The scripted agent would answer by default, so the remembered pick is Claude Code.
			const sam = (other = await open("sam", `localStorage.setItem("yard:chat-agent:${workspaceId}", JSON.stringify({ provider: "claude", model: "opus", effort: "high" }))`));
			// The project opens on its running conversation, Alex's: Sam's own is the tab beside it.
			await sam.click(`${SIDEBAR} [data-chat-tab]:has-text('New chat')`);
			const pill = sam.locator(`${SIDEBAR} button[data-composer-model]`);
			await until("the remembered pick on the pill", () => pill.innerText(), (t) => t.includes("Opus"));
			await pill.click();
			const picker = sam.locator("[data-chat-picker]");
			await picker.waitFor(T);
			expect(await picker.locator("[data-model-row] >> text=Opus").isDisabled()).toBe(true);
			const scripted = picker.locator("[data-model-row][data-model-agent='Scripted agent (tests)']");
			expect(await scripted.isEnabled()).toBe(true);
			await sam.keyboard.press("Escape");
			await picker.waitFor({ state: "detached", ...T });

			await send(sam, "hello from sam");
			// In the feed, not a toast: a card that connects an agent right here.
			const card = sam.locator("[data-chat-feed] [data-chat-connect]");
			await card.waitFor(T);
			expect(await card.getAttribute("data-chat-connect")).toBe("offer");
			expect(await card.innerText()).toContain("Connect an agent to chat");
			await until("the feed follows the card into view", () => fromEnd(sam), (px) => px < 4);
			expect(await card.locator("[data-chat-action]").allInnerTexts()).toEqual(["Claude Code", "Codex", "Cursor", "Grok", "Scripted agent (tests)", "Use an API key"]);
			// The refused message is back in the composer, not lost and not queued.
			expect(await sam.inputValue(`${SIDEBAR} textarea`)).toBe("hello from sam");
			expect(await sam.locator(`${SIDEBAR} [aria-label='Queued messages']`).count()).toBe(0);
			expect(await sam.locator("[data-chat-message='user'] >> text=hello from sam").count()).toBe(0);

			// "Use an API key" offers the agents that take one; the add dialog asks for the key.
			await card.locator("[data-chat-action='agent-key']").click();
			const keyMenu = sam.getByRole("menu", { name: "Use an API key for" });
			expect(await keyMenu.getByRole("menuitem").allInnerTexts()).toEqual(["Claude Code", "Codex", "Cursor"]);
			await keyMenu.getByRole("menuitem", { name: "Claude Code" }).click();
			await sam.waitForSelector("[role='dialog'] [data-agent-add-way='key'] >> text=Use an API key", T);
			await sam.keyboard.press("Escape");
			await sam.waitForSelector("[role='dialog']", { state: "detached", ...T });

			// Signing in to the scripted agent from the card, in the same dialog as under Account → Agents.
			await card.locator("[data-chat-action='agent:fake']").click();
			await sam.waitForSelector("[role='dialog'] [data-login-phase='awaiting_code']", T);
			await sam.fill("input[name='agent-login-code']", "letmein");
			await sam.click("[role='dialog'] >> text=Submit");
			await sam.waitForSelector("[role='dialog'] [data-login-phase='authorized']", T);
			await sam.click("[role='dialog'] >> text=Done");
			await sam.waitForSelector("[role='dialog']", { state: "detached", ...T });
			// Connected: the chat uses it, and asks before sending what is still in the composer.
			await sam.locator("[data-chat-connect='ready']").waitFor(T);
			expect(await card.innerText()).toContain("is connected");
			expect(await card.innerText()).toContain("“hello from sam” is still in the composer.");
			await until("the pill names the agent just connected", async () => (await pill.innerText()).trim(), (t) => t === "Scripted"); // the model; the logo says the agent
			expect(await sam.locator("[data-chat-message='user'] >> text=hello from sam").count()).toBe(0);
			// When the API still refuses the message, the card says why instead of nothing happening.
			const refuse = async (route: Route) => {
				if (route.request().method() !== "POST") return route.fallback();
				await route.fulfill({ status: 412, contentType: "application/json", body: JSON.stringify({ error: "Sign in to that agent first (Account → Agents).", code: "agent_not_connected" }) });
			};
			await sam.route("**/v1/chats/*/messages", refuse);
			await card.getByRole("button", { name: "Send it now" }).click();
			await until("the card says why it did not send", () => card.locator("[data-chat-action-error]").innerText(), (t) => t.includes("Sign in to that agent first"));
			expect(await sam.inputValue(`${SIDEBAR} textarea`)).toBe("hello from sam");
			await sam.unroute("**/v1/chats/*/messages", refuse);
			await sam.locator("[data-chat-connect='ready']").waitFor(T);
			await card.getByRole("button", { name: "Send it now" }).click();
			await sam.waitForSelector("[data-chat-message='user'] >> text=hello from sam", T);
			await card.waitFor({ state: "detached", ...T });
			expect(await sam.inputValue(`${SIDEBAR} textarea`)).toBe("");
			await status(sam, "idle");
			expect(await lastAgent(sam)).toContain("hello from sam");
			expect(JSON.parse(await sam.evaluate((key) => localStorage.getItem(key) ?? "{}", `yard:chat-agent:${workspaceId}`)).provider).toBe("fake");
			await sam.context().close();
			other = undefined;
		}),
		90_000,
	);

	test(
		"a notification arrives live: the bell counts it, the menu lists it, opening it goes to the container and marks it read",
		journey("chat-notifications", pages, async () => {
			const container = e2e.seeded.container!;
			// Away from the project: a notification about the page being looked at is read there at once, never counted.
			await toBoard(alex);
			const bell = alex.locator("[data-notifications]");
			expect(await bell.getAttribute("data-unread")).toBe("0");
			await bell.locator("button").click();
			// The questions earlier in this project's chat were news, handled by now: Clear all leaves the empty state.
			const clearAll = alex.locator("[role='dialog'][aria-label='Notifications'] button:text-is('Clear all')");
			if (await clearAll.count()) await clearAll.click();
			await alex.waitForSelector("[role='dialog'][aria-label='Notifications'] [data-notifications-empty]", T);
			await alex.keyboard.press("Escape");

			// Work on the seeded container, started through the API; the scripted agent finishes it.
			await e2e.api("alex", `/v1/containers/${container.id}/start`, { json: {} });
			await alex.waitForSelector("[data-notifications][data-unread='1'] [data-unread-dot]", { timeout: 60_000 });
			await alex.locator("text=/“Bulk select for assets” is done/").first().waitFor(T);
			await bell.locator("button").click();
			const item = alex.locator("[role='dialog'][aria-label='Notifications'] [data-notification='done']");
			await item.waitFor(T);
			expect(await item.innerText()).toContain("“Bulk select for assets” is done");
			expect(await item.locator("button").textContent()).toContain(", unread");
			await item.locator("button").click();
			await alex.waitForSelector("[data-notifications][data-unread='0']", T);
			await alex.waitForURL(new RegExp(`/w/${e2e.seeded.workspace!.slug}/c/${container.slug}`), T);
			const listed = await until("the notification is read on the server", () => e2e.api<{ unread: number; notifications: { readAt: string | null }[] }>("alex", "/v1/notifications"), (n) => n.unread === 0);
			expect(listed.notifications[0]?.readAt).toBeTruthy();
		}),
		120_000,
	);

	test(
		"the draft and an attachment of a project's chat survive going to the canvas and back; the attachment is sent",
		journey("chat-draft", pages, async () => {
			await reopenProject(alex);
			const chatId = (await chatState()).id;
			await alex.fill(`${SIDEBAR} textarea`, "a draft that must survive");
			await alex.setInputFiles(`${SIDEBAR} input[type='file']`, { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("attached by the check\n") });
			await alex.waitForSelector(`${SIDEBAR} [aria-label='Remove notes.txt']`, T);
			await alex.waitForSelector(`${SIDEBAR} [role='progressbar']`, { state: "detached", ...T });

			// Away and back in the app: the same chat, with its draft and its attachment.
			await toBoard(alex);
			await toProject(alex);
			await alex.waitForSelector(`${SIDEBAR}[data-chat-id='${chatId}']`, T);
			expect(await alex.inputValue(`${SIDEBAR} textarea`)).toBe("a draft that must survive");
			expect(await alex.locator(`${SIDEBAR} [aria-label='Remove notes.txt']`).count()).toBe(1);

			await alex.click(`${SIDEBAR} button[aria-label='Send']`);
			// What it was sent with is a chip under the bubble, in the Files group.
			await alex.locator(`${SIDEBAR} [data-message-mentions] [data-mention-kind='file']`, { hasText: "notes.txt" }).last().waitFor(T);
			await status(alex, "idle");
			const sent = (await chatState()).messages.filter((m) => m.role === "user").pop()!;
			expect(sent.text).toBe("a draft that must survive");
			expect(sent.attachments.length).toBe(1);
			expect(sent.attachments[0]).toMatch(/notes.*\.txt$/);
			await reopenProject(alex);
		}),
		90_000,
	);

	test(
		"a sent @file is a chip in the text, what the message was sent with is a grouped row, and a chip shows a card on hover",
		journey("chat-mentions", pages, async () => {
			// A note of the canvas, for a reply to name.
			await toBoard(alex);
			const bid = (await alex.locator(`${TOP}:has-text('Bulk select')`).first().getAttribute("data-bid"))!;
			await toProject(alex);
			await alex.waitForSelector(`${SIDEBAR} textarea`, T);
			await alex.setInputFiles(`${SIDEBAR} input[type='file']`, { name: "brief.txt", mimeType: "text/plain", buffer: Buffer.from("First line of the brief\nsecond line\n") });
			await alex.waitForSelector(`${SIDEBAR} [aria-label='Remove brief.txt']`, T);
			await alex.waitForSelector(`${SIDEBAR} [role='progressbar']`, { state: "detached", ...T });
			await alex.fill(`${SIDEBAR} textarea`, "Read @brief.txt and ask me@example.com");
			await alex.click(`${SIDEBAR} button[aria-label='Send']`);
			const bubble = alex.locator(`${SIDEBAR} [data-chat-message='user']`, { hasText: "Read" }).last();
			// The @file is a chip inside the words; an email address stays text.
			const chip = bubble.locator("[data-chat-bubble] .mention-chip[data-mention-kind='file']", { hasText: "brief.txt" });
			await chip.waitFor(T);
			expect(await chip.getAttribute("aria-label")).toBe("File: brief.txt");
			expect(await bubble.locator("[data-chat-bubble]").innerText()).toContain("ask me@example.com");
			expect(await bubble.locator("[data-chat-bubble] .mention-chip").count()).toBe(1);
			// The file is not repeated in the row of what the message was sent with.
			await status(alex, "idle");
			expect(await bubble.locator("[data-message-mentions] [data-mention-kind='file']").count()).toBe(0);
			// Resting on the chip shows a card: the file's first line when the chat can open it, else what it is.
			await chip.hover();
			const card = alex.locator("[data-file-peek], [data-mention-peek]").first();
			await card.waitFor(T);
			await until("the card names the file", () => card.innerText(), (t) => /brief\.txt|First line of the brief/.test(t));
			await keepShot(alex, "chat-mentions-card");
			// Leaving the chip (and not entering the card) closes it.
			await alex.mouse.move(2, 2);
			await card.waitFor({ state: "detached", ...T });
			// Keyboard: focus opens it, Escape closes it and focus stays on the chip.
			await chip.focus();
			await alex.keyboard.press("Shift+Tab");
			await alex.keyboard.press("Tab");
			await card.waitFor(T);
			await alex.keyboard.press("Escape");
			await card.waitFor({ state: "detached", ...T });
			expect(await chip.evaluate((el) => el === document.activeElement)).toBe(true);

			// A reply's references are chips: a block of the canvas (named by its type), one that is gone, a web address.
			await send(alex, `@@say Put it in [[block:${bid}]](Bulk select), not [[block:blk_gone00000000000000000000]](Old sketch); see [[link:https://example.com/notes]](the notes).`);
			await status(alex, "idle");
			const reply = alex.locator(`${SIDEBAR} [data-chat-message='agent']`).last();
			const block = reply.locator(`.mention-chip[data-mention-kind='block'][data-mention-key='block:${bid}']`);
			await block.waitFor(T);
			expect(await block.getAttribute("aria-label")).toBe("Note: Bulk select");
			expect(await reply.locator(".mention-chip[data-mention-missing]").innerText()).toBe("Old sketch");
			// Resting on the block's chip: its card says what and where it is, with Open.
			await block.hover();
			const blockCard = alex.locator("[data-mention-peek='ready']");
			await blockCard.waitFor(T);
			expect(await blockCard.innerText()).toContain("Bulk select in the asset library");
			expect(await blockCard.innerText()).toContain("Note");
			// The chip names its card; and only one card is open at a time: the file's card closes the block's.
			expect(await block.getAttribute("aria-describedby")).toBe(await blockCard.getAttribute("id"));
			await chip.hover();
			await alex.locator("[data-file-peek]").waitFor(T);
			await blockCard.waitFor({ state: "detached", ...T });
			await block.hover();
			await blockCard.waitFor(T);
			await alex.locator("[data-file-peek]").waitFor({ state: "detached", ...T });
			// A web address opens in a new tab.
			const link = reply.locator(".mention-chip[data-mention-kind='url']");
			expect(await link.getAttribute("target")).toBe("_blank");
			expect(await link.getAttribute("href")).toBe("https://example.com/notes");
			// The pointer can go onto the card; Open there brings the block into view on the canvas and closes the card.
			await blockCard.hover();
			await alex.waitForTimeout(300);
			expect(await blockCard.count()).toBe(1);
			await blockCard.locator("[data-mention-peek-open]").click();
			await blockCard.waitFor({ state: "detached", ...T });
			await until("the block is shown on the canvas", () => new URL(alex.url()).pathname, (path) => path === board || `${path}/canvases/main` === board);
			await toProject(alex);
			// On a phone a tap on a chip shows its card instead of opening it.
			// A touch screen as wide as a desktop, so the chat is open beside the page.
			const touch = await alex.context().browser()!.newContext({ isMobile: true, hasTouch: true, viewport: { width: 1440, height: 900 }, storageState: await alex.context().storageState() });
			try {
				const phone = await touch.newPage();
				await phone.goto(alex.url(), { waitUntil: "domcontentloaded" });
				const phoneChip = phone.locator("[data-chat-bubble] .mention-chip[data-mention-kind='file']", { hasText: "brief.txt" }).last();
				await phoneChip.waitFor(T);
				const before = phone.url();
				await phoneChip.tap();
				const phoneCard = phone.locator("[data-file-peek]");
				await phoneCard.waitFor(T);
				expect(phone.url()).toBe(before);
				const box = (await phoneCard.boundingBox())!;
				expect(box.x).toBeGreaterThanOrEqual(0);
				expect(box.x + box.width).toBeLessThanOrEqual(1440);
			} finally {
				await touch.close();
			}
			// The file chip opens the file.
			await chip.click();
			await alex.waitForURL(/[?&]path=/, T);
			expect(decodeURIComponent(alex.url())).toContain("brief.txt");
			await reopenProject(alex);
		}),
		90_000,
	);

	test(
		"@ in a project's chat offers Resources before files; Enter or Tab picks one as a chip, once; the sent message carries it; Mention in this chat and a clicked @ repository are chips, and the sent message's row names it",
		journey("chat-mention-resources", pages, async () => {
			await reopenProject(alex);
			// A doc of the workspace is the resource picked here.
			const picked = (await libraryOf(e2e)).docs[0]!;
			const query = picked.title.slice(0, 4);
			const text = alex.locator(`${SIDEBAR} textarea`);
			const list = alex.locator(`${SIDEBAR} [data-composer-suggest='ref']`);
			const option = list.locator(`[role='option']:has([data-suggest-ref='doc:${picked.id}'])`);
			// A word's start is enough: the doc is listed with its icon, before any file.
			await text.fill(`Look at @${query}`);
			await option.waitFor(T);
			expect(await option.locator("svg").count()).toBe(1);
			const kinds = await list.locator("[role='option']").evaluateAll((els) => els.map((el) => (el.querySelector("[data-suggest-ref]") ? "ref" : "file")));
			expect(kinds.indexOf("file") === -1 || kinds.lastIndexOf("ref") < kinds.indexOf("file")).toBe(true);
			expect(await text.getAttribute("aria-activedescendant")).toBeTruthy();
			await keepShot(alex, "chat-mention-resources");
			// Escape closes the list and keeps the words.
			await text.press("Escape");
			await list.waitFor({ state: "detached", ...T });
			expect(await text.inputValue()).toBe(`Look at @${query}`);
			// Typed again, Enter picks it: the @query becomes the doc's tag in the text, and the doc is a chip, attached as a link from elsewhere.
			await text.fill(`Look at @${query}`);
			await option.waitFor(T);
			await text.press("Enter");
			const chip = alex.locator(`${SIDEBAR} [data-composer-chip$='${picked.id}']`);
			await chip.waitFor(T);
			expect((await text.inputValue()).trim()).toBe(`Look at @${picked.title}`);
			expect(await alex.locator(`${SIDEBAR} [data-token-backdrop] [data-token]`, { hasText: picked.title }).count()).toBe(1);
			// The keyboard alone shows the tag's card: with the caret right after the tag, and gone once it moves away.
			const card = alex.locator(`${SIDEBAR} [data-token-card]`);
			if ((await text.inputValue()).endsWith(" ")) await text.press("ArrowLeft");
			await card.waitFor(T);
			expect(await card.textContent()).toContain(picked.id);
			expect(await text.getAttribute("aria-describedby")).toBe(await card.getAttribute("id"));
			await text.press("Home");
			await card.waitFor({ state: "detached", ...T });
			expect(await chip.getAttribute("data-composer-linked")).toBeTruthy();
			// Picked again with Tab: still one chip.
			await text.fill(`Look at @${query}`);
			await option.waitFor(T);
			await text.press("Tab");
			await list.waitFor({ state: "detached", ...T });
			expect(await alex.locator(`${SIDEBAR} [data-composer-chip$='${picked.id}']`).count()).toBe(1);
			// Sent, the message gives the doc as context, the way a drop of its row does; the chip goes with it.
			const request = alex.waitForRequest((req) => req.method() === "POST" && /\/chats\/[^/]+\/messages/.test(req.url()) && (req.postData() ?? "").includes("Look at the doc"), T);
			await send(alex, "Look at the doc");
			const body = (await request).postDataJSON() as { context?: { kind: string; id: string }[] };
			expect(body.context?.some((thing) => thing.id === picked.id)).toBe(true);
			await alex.locator(`${SIDEBAR} [data-composer-chip$='${picked.id}']`).waitFor({ state: "detached", ...T });
			await status(alex, "idle");
			// The workspace's repository, as Everything lists it (repositories are not in the sidebar any more), and a doc.
			const repoRow = (await resourcesFolder(alex, "repos")).locator("[data-nav-doc][data-nav-kind='repo']").first();
			const repoId = (await repoRow.getAttribute("data-nav-doc"))!;
			const repoName = (await repoRow.locator("[data-list-title]").first().innerText()).trim();
			const doc = (await libraryOf(e2e)).docs[0]!;
			// A sidebar row's "Mention in this chat" attaches it as a chip too, and leaves the words as they are.
			const docRow = (await recentRows(e2e, alex, [{ kind: "doc", id: doc.id, label: doc.title }])).locator(`[data-nav-doc='recent:${doc.id}']`);
			await toProject(alex);
			await alex.waitForSelector(`${SIDEBAR} textarea`, T);
			await text.fill("About this");
			await docRow.hover();
			await docRow.locator("[data-doc-menu]").click();
			const menu = alex.locator("[data-nav-item-menu='doc']");
			await menu.waitFor(T);
			await menu.locator("[data-doc-command='mention']").click();
			const docChip = alex.locator(`${SIDEBAR} [data-composer-chip$='${doc.id}']`);
			await docChip.waitFor(T);
			expect(await text.inputValue()).toBe("About this");
			await docChip.locator("button[aria-label^='Remove']").click();
			await docChip.waitFor({ state: "detached", ...T });
			// The repository picked with @: sent, the message's chip row names it.
			const repoChip = alex.locator(`${SIDEBAR} [data-composer-chip='${repoId}']`);
			await text.fill(`Check @${repoName.slice(0, 3)}`);
			await list.locator(`[role='option']:has([data-suggest-ref='repo:${repoId}'])`).click();
			await repoChip.waitFor(T);
			await send(alex, "Check the repository");
			await status(alex, "idle");
			const bubble = alex.locator(`${SIDEBAR} [data-chat-message='user']`, { hasText: "Check the repository" }).last();
			await bubble.locator("[data-message-mentions] .mention-chip", { hasText: repoName }).waitFor(T);
			await reopenProject(alex);
		}),
		90_000,
	);

	test(
		"scrolled up while a reply streams, the feed stays put and offers New messages",
		journey("chat-scrolled-up", pages, async () => {
			const feed = alex.locator("[data-chat-feed]");
			expect(await feed.evaluate((el) => el.scrollHeight > el.clientHeight + 200)).toBe(true);
			await send(alex, `@@say ${words(50, "s")}\n@@sleep 600\n@@say ${words(20, "t")}`);
			await alex.waitForSelector("[data-chat-streaming]", T);
			await feed.evaluate((el) => el.scrollTo({ top: 0 }));
			await alex.waitForSelector("[data-chat-new]", T);
			expect(await feed.evaluate((el) => el.scrollTop)).toBeLessThan(5);
			await alex.click("[data-chat-new]");
			await alex.waitForSelector("[data-chat-new]", { state: "detached", ...T });
			await status(alex, "idle");
			await until("the feed follows the end again", () => fromEnd(alex), (px) => px < 40);
		}),
		60_000,
	);

	test(
		"the turn rail marks the turn being read, says what a turn was, and jumps to it",
		journey("chat-turn-rail", pages, async () => {
			const feed = alex.locator("[data-chat-feed]");
			const ticks = alex.locator("[data-chat-turn-tick]");
			const current = () => alex.locator("[data-chat-turn-tick][aria-current='true']").getAttribute("data-chat-turn-tick");
			const ids = () => alex.locator("[data-chat-message='user']").evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.chatTurn));
			const sent = await ids();
			expect(sent.length).toBeGreaterThan(1);
			expect(await ticks.evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.chatTurnTick))).toEqual(sent);

			// It has its own column: left of the feed, which does not scroll sideways, so a message's drag handle stays clear of it.
			const rail = (await alex.locator("[data-chat-turn-rail]").boundingBox())!;
			expect((await feed.boundingBox())!.x).toBeGreaterThanOrEqual(rail.x + rail.width - 1);
			expect(await feed.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

			// At the end of the feed the last turn is the current one.
			await until("the last turn is current", current, (id) => id === sent[sent.length - 1]);

			// A click puts the message at the top and marks its tick.
			await ticks.first().click();
			await until("the first turn is current", current, (id) => id === sent[0]);
			const offset = () => feed.evaluate((el, id) => el.querySelector(`[data-chat-turn="${id}"]`)!.getBoundingClientRect().top - el.getBoundingClientRect().top, sent[0]!);
			expect(Math.abs((await offset()) - 12)).toBeLessThan(3);
			// The message is tinted for a moment, and with motion off the tint does not fade.
			await alex.locator(`[data-chat-turn="${sent[0]}"][data-chat-turn-tinted]`).waitFor(T);
			await alex.emulateMedia({ reducedMotion: "reduce" });
			expect(await alex.locator(`[data-chat-turn="${sent[1]}"] [data-chat-bubble]`).evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");
			await alex.emulateMedia({ reducedMotion: "no-preference" });
			await alex.locator("[data-chat-turn-tinted]").waitFor({ state: "detached", ...T });

			// Hover says what it was: the first line and the time.
			// The click left the pointer on the tick and closed its tooltip: come to it again.
			await alex.mouse.move(rail.x + 200, rail.y + 40);
			await ticks.first().hover();
			const tip = alex.locator("#yard-tooltip");
			await until("the tooltip", () => tip.innerText().catch(() => ""), (text) => text.includes("Add bulk select") && /\d\d:\d\d/.test(text));
			await alex.mouse.move(rail.x + 200, rail.y + 40);

			// Scrolling by hand moves the mark.
			await feed.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
			await until("the mark follows the scroll", current, (id) => id === sent[sent.length - 1]);

			// The keyboard: one tab stop, arrows move, Enter jumps; Alt+arrows go from turn to turn.
			expect(await ticks.evaluateAll((els) => els.filter((el) => (el as HTMLElement).tabIndex === 0).length)).toBe(1);
			await ticks.last().focus();
			await alex.keyboard.press("ArrowUp");
			await alex.keyboard.press("Enter");
			await until("Enter jumped", current, (id) => id === sent[sent.length - 2]);
			await feed.focus();
			await alex.keyboard.press("Alt+ArrowUp");
			if (sent.length > 2) await until("Alt+Up went back", current, (id) => id === sent[sent.length - 3]);
			await alex.keyboard.press("Alt+ArrowDown");
			await until("Alt+Down went on", current, (id) => id === sent[sent.length - 2]);

			// Jumping while a reply streams stays there and offers New messages.
			await send(alex, `@@say ${words(50, "s")}\n@@sleep 600\n@@say ${words(20, "t")}`);
			await alex.waitForSelector("[data-chat-streaming]", T);
			await ticks.first().click();
			await alex.waitForSelector("[data-chat-new]", T);
			expect(Math.abs((await offset()) - 12)).toBeLessThan(3);
			expect(await ticks.count()).toBe(sent.length + 1);
			await alex.click("[data-chat-new]");
			await status(alex, "idle");
			await until("the feed follows the end again", () => fromEnd(alex), (px) => px < 40);
			// The new turn is last in the rail, after the others in their order, and marked while following the end.
			const now = await ticks.evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.chatTurnTick));
			expect(now.slice(0, sent.length)).toEqual(sent);
			await until("the new turn is current", current, (id) => id === now[now.length - 1]);

			// Where nothing can hover the rail takes no room: the feed starts where the column does.
			const touch = await alex.context().browser()!.newContext({ isMobile: true, hasTouch: true, viewport: { width: 1440, height: 900 }, storageState: await alex.context().storageState() });
			try {
				const phone = await touch.newPage();
				await phone.goto(alex.url(), { waitUntil: "domcontentloaded" });
				await phone.waitForSelector("[data-chat-message='user']", T);
				expect(await phone.evaluate(() => matchMedia("(hover: none)").matches)).toBe(true);
				expect(await phone.locator("[data-chat-turn-rail]").isVisible()).toBe(false);
				expect((await phone.locator("[data-chat-turn-rail]").evaluate((el) => el.getBoundingClientRect().width))).toBe(0);
			} finally {
				await touch.close();
			}
		}),
		90_000,
	);

	test(
		"a failed turn shows an error card; an account failure signs in right here, then says so and offers Try again",
		journey("chat-errors", pages, async () => {
			await send(alex, "@@fail The build exploded.");
			await alex.waitForSelector("[data-chat-error='failed'] >> text=The build exploded.", T);
			await status(alex, "error");
			await send(alex, "@@authfail");
			const card = alex.locator("[data-chat-error='auth']").last();
			await card.waitFor(T);
			// Sign in again opens the sign-in on this page, not Account → Agents.
			expect(await card.locator("a").count()).toBe(0);
			await card.getByRole("button", { name: "Sign in again" }).click();
			await alex.waitForSelector("[role='dialog'] [data-login-phase='awaiting_code']", T);
			await alex.fill("input[name='agent-login-code']", "letmein");
			await alex.click("[role='dialog'] >> text=Submit");
			await alex.waitForSelector("[role='dialog'] [data-login-phase='authorized']", T);
			await alex.click("[role='dialog'] >> text=Done");
			await alex.waitForSelector("[role='dialog']", { state: "detached", ...T });
			// Without a reload the notice says it is fixed, and Try again sends the message once more.
			const fixed = alex.locator("[data-chat-error='auth-fixed']").last();
			await fixed.waitFor(T);
			expect(await fixed.innerText()).toContain("Signed in again.");
			await keepShot(alex, "chat-signed-in-again");
			const agentMessages = await alex.locator("[data-chat-message='agent']").count();
			await fixed.getByRole("button", { name: "Try again" }).click();
			await until("the turn ran again", () => alex.locator("[data-chat-error]").count(), (n) => n >= 3);
			await status(alex, "error");
			expect(await alex.locator("[data-chat-message='agent']").count()).toBeGreaterThanOrEqual(agentMessages);
			// The account the scripted failure signed out goes, so the next chats run as before.
			const { accounts } = await e2e.api<{ accounts: { id: string }[] }>("alex", "/v1/agent-accounts");
			for (const account of accounts) await e2e.api("alex", `/v1/agent-accounts/${account.id}`, { method: "DELETE" });
			// The chat is not stuck: the next message is answered.
			await send(alex, "@@say recovered");
			await until("the reply after the failures", () => lastAgent(alex), (t) => t === "recovered");
			await status(alex, "idle");
		}),
		60_000,
	);

	test(
		"a reply that offers a suggestion is a form; sent, it says so, after a reload too",
		journey("chat-feedback", pages, async () => {
			const fence = JSON.stringify([{ kind: "feedback", title: "Generate videos with Luma", summary: "A teaser video made from the canvas sketches." }]);
			await send(alex, ["@@say Yard cannot make videos yet.", "@@say ```json chat-actions", `@@say ${fence}`, "@@say ```"].join("\n"));
			const card = alex.locator("[data-chat-action-kind='feedback']").last();
			await card.waitFor(T);
			await status(alex, "idle");
			// The fence is drawn as the card, not as code.
			expect(await lastAgent(alex)).toBe("Yard cannot make videos yet.");
			expect(await card.innerText()).toContain("Suggest this to the Yard team");
			const title = card.locator("input");
			expect(await title.inputValue()).toBe("Generate videos with Luma");
			const details = card.locator("textarea");
			expect(await details.inputValue()).toBe("A teaser video made from the canvas sketches.");
			await details.fill("A teaser video made from the canvas sketches. 10 seconds is enough.");
			await card.getByRole("button", { name: "Send" }).click();
			await card.locator("[data-chat-action-state='sent'] >> text=Sent. Thank you.").waitFor(T);
			const message = (await chatState()).messages.filter((m) => m.role === "agent").pop() as unknown as { feedbackSent: string[] };
			expect(message.feedbackSent.length).toBe(1);

			// After a reload (and on a browser that never sent it) the message says it was sent.
			await alex.evaluate(() => localStorage.removeItem("yard:feedback-sent"));
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.waitForSelector(`${SIDEBAR} textarea`, T);
			await alex.locator("[data-chat-action-kind='feedback']").last().locator("[data-chat-action-state='sent']").waitFor(T);
		}),
		60_000,
	);

	test(
		"in a long conversation Load earlier brings the older page in without moving what is being read",
		journey("chat-load-earlier", pages, async () => {
			// Sixty messages fit a page: make the conversation longer than that, through the API.
			const chat = await chatState();
			for (let i = 1; i <= 34; i++) {
				await e2e.api("alex", `/v1/chats/${chat.id}/messages`, { json: { text: `@@say filler reply ${i}`, provider: "fake" } });
				await until(`filler reply ${i}`, chatState, (now) => now.status !== "running" && now.queue.length === 0 && now.messages[now.messages.length - 1]?.text === `filler reply ${i}`, 20_000);
			}
			await alex.reload({ waitUntil: "domcontentloaded" });
			const button = alex.locator("[data-chat-older]");
			await button.waitFor(T);
			const feed = alex.locator("[data-chat-feed]");
			const messages = alex.locator("[data-chat-message]");
			// A long chat draws only the messages around what is in view: the rail's ticks count every turn loaded.
			const ticks = alex.locator("[data-chat-turn-tick]");
			const before = await ticks.count();
			// The bar says how many are not loaded yet.
			expect(await button.innerText()).toMatch(/^Show \d+ earlier messages?$/);
			// A freshly opened chat starts at the end.
			await until("the feed opens at its end", () => fromEnd(alex), (px) => px < 40);
			// The person moves up and stays there; the page is still settling after the reload, so look again after a frame.
			await until(
				"the feed rests at the top",
				() =>
					feed.evaluate(async (el) => {
						el.scrollTo({ top: 0 });
						await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
						return el.scrollTop;
					}),
				(top) => top < 3,
			);
			// The message at the top of what is being read, marked: messages above it arrive.
			await messages.first().evaluate((el) => el.setAttribute("data-read-from", ""));
			const y = (await messages.first().boundingBox())!.y;
			await button.click();
			await until("the older messages", () => ticks.count(), (n) => n > before);
			const moved = async () => Math.abs((await alex.locator("[data-read-from]").boundingBox())!.y - y);
			await until("what was being read is where it was", moved, (px) => px < 3);
			await button.waitFor({ state: "detached", ...T });
			expect(await moved()).toBeLessThan(3);
			// Everything is here now, back to the first message of the conversation.
			await feed.evaluate((el) => el.scrollTo({ top: 0 }));
			await until("the first message", () => alex.locator("[data-chat-message='user']").first().innerText(), (text) => text.includes("Add bulk select to the asset library"));
		}),
		180_000,
	);
	test(
		"a file the agent names in its reply or changes in a step is a link that opens it; names that are not files stay as they are",
		journey("chat-file-links", pages, async () => {
			const base = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
			const links = (reply: ReturnType<Page["locator"]>) => reply.locator("a[data-file-link]");
			const openFile = (page: Page, scope: string) => page.locator(`[data-file-workbench='${scope}'] [role='treeitem'][aria-selected='true']`);

			// A project's chat: its own files, and its worktrees under the repository's name.
			const container = e2e.seeded.container!;
			await alex.goto(`${base}/c/${container.slug}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector(`${SIDEBAR}[data-chat-status='idle'] textarea:not([disabled])`, T);
			// On a project's page the header over its chat names the project's room.
			await until("the container's chat is shown", () => alex.locator("[data-project-header] [data-project-title]").innerText(), (t) => t.trim() === "Bulk select for assets");
			await send(alex, "@@write test.md\n# Test\n\nMade by the agent.\n@@end\n@@append atlas/yard-notes.md A note in the worktree.\n@@say test.md now exists at the root of the task directory, laid out as the spec describes. The worktree has `atlas/yard-notes.md`, and `example.com` is not a file. I did not run `npm test`.");
			const made = alex.locator("[data-chat-message='agent']").filter({ hasText: "now exists at the root of the task directory" }).last();
			await until("the file names become links", () => links(made).allInnerTexts(), (names) => names.length === 2, 20_000);
			// A bare `test.md` in the sentence is the file, not a web address; code that is not a file stays code.
			expect(await links(made).allInnerTexts()).toEqual(["test.md", "atlas/yard-notes.md"]);
			expect(await made.locator("code").allInnerTexts()).toContain("npm test");
			// The step that wrote it links to it as well.
			const steps = alex.locator("[data-chat-activity]").last();
			await steps.locator("button").click();
			await steps.locator("summary", { hasText: "Wrote test.md" }).click();
			await steps.locator("a[data-file-link]", { hasText: "Open test.md" }).waitFor(T);
			expect(await links(made).first().getAttribute("href")).toBe(`${e2e.path("/:org/w/:workspace")}/c/${container.slug}?tab=files&path=test.md`);
			expect(await links(made).nth(1).getAttribute("href")).toBe(`${e2e.path("/:org/w/:workspace")}/c/${container.slug}?tab=files&root=atlas&path=yard-notes.md`);
			expect(await made.locator("a:not([data-file-link])").count()).toBe(0);

			// On a project's page a file named in its chat opens in place, over the chat; Expand takes it to the Files tab.
			const pane = alex.locator("[data-pane-overlay]");
			const inPane = (path: string) => pane.locator(`[data-pane-file='${path}']`).innerText().catch(() => "");
			await links(made).first().click();
			await until("the container's file opens over the chat", () => inPane("test.md"), (text) => text.includes("Made by the agent."), 20_000);
			await pane.locator("[data-pane-expand] button").click();
			await alex.waitForURL(/\?tab=files&path=test\.md$/, T);
			await pane.waitFor({ state: "detached", ...T });
			await until("the container's file is open", () => openFile(alex, "container").innerText().catch(() => ""), (name) => name.includes("test.md"), 20_000);
			const rendered = () => alex.locator("[data-file-workbench] [data-workbench-md-preview]").innerText().catch(() => "");
			await until("its contents are shown", rendered, (text) => text.includes("Made by the agent."), 20_000);
			// From the Files tab the other link opens the worktree's file; expanded, the Files tab switches to the worktree.
			await links(made).nth(1).click();
			await until("the worktree's file opens over the chat", () => inPane("yard-notes.md"), (text) => text.includes("A note in the worktree."), 20_000);
			await pane.locator("[data-pane-expand] button").click();
			await alex.waitForURL(/\?tab=files&root=atlas&path=yard-notes\.md$/, T);
			await until("the worktree's file is open", () => openFile(alex, "worktree").innerText().catch(() => ""), (name) => name.includes("yard-notes.md"), 20_000);
			await until("its contents are shown", rendered, (text) => text.includes("A note in the worktree."), 20_000);

			await reopenProject(alex);
		}),
		120_000,
	);

	test(
		"a viewer can read the chat but not write",
		journey("chat-viewer", pages, async () => {
			await setRole(e2e, "hannah", "viewer");
			const hannah = (other = await open("hannah"));
			await hannah.waitForSelector("[data-chat-blocked]", T);
			expect(await hannah.locator("[data-chat-blocked]").innerText()).toContain("Viewers");
			expect(await hannah.locator(`${SIDEBAR} textarea`).isDisabled()).toBe(true);
			// Everyone's chats are readable: Alex's is a tab.
			await hannah.click(`${SIDEBAR} [data-chat-tab]:has-text('Alex Kim')`);
			await until("the conversation is readable", () => hannah.locator("[data-chat-message]").count(), (n) => n > 5);
			// The API agrees.
			const chat = await chatState();
			const res = await fetch(`${e2e.apiUrl}/v1/chats/${chat.id}/messages`, {
				method: "POST",
				headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.hannah, "content-type": "application/json" },
				body: JSON.stringify({ text: "let me in", provider: "fake" }),
			});
			expect([403, 404]).toContain(res.status);
			await hannah.context().close();
			other = undefined;
		}),
		60_000,
	);
});

test("the chat logged no errors", () => {
	// A refused send (no agent account) is answered 4xx on purpose; the browser logs it as a failed resource.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
