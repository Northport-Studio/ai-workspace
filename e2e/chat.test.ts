import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page, Route } from "@playwright/test";
import { type E2E, startE2E, until, type Who } from "./harness.ts";
import { journey, keepShot, libraryOf, recentRows, requestComposer, resourcesFolder, setRole, TOP, userId, viaPalette } from "./helpers.ts";

/**
 * The chat of a project and of a canvas, and the notifications menu, with the
 * scripted agent answering. One conversation per place: later tests rely on what
 * earlier ones said.
 */
let e2e: E2E;
let alex: Page;
let other: Page | undefined;
let workspaceId: string;
/** A canvas with its own chat and three notes: where a selection of blocks is a chat's context. */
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
	const made = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${workspaceId}/sheets`, { json: { name: "Planning", kind: "canvas" } });
	board = `${e2e.path("/:org/w/:workspace")}/canvases/${made.id}`;
	const put = (name: string, content: string) => e2e.api("alex", `/v1/workspaces/${workspaceId}/fs/file?scope=workspace&path=${encodeURIComponent(`sheets/${made.id}/canvas/${name}.md`)}`, { method: "PUT", json: { content } });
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
/** To the canvas with a chat, in the app when its tab is open (what lives only in memory, like a chat's draft, stays), else at its address. */
async function toBoard(page: Page) {
	const tab = page.locator("[data-tab-strip] [data-tab]", { hasText: "Planning" }).first();
	if (await tab.count()) await tab.click();
	else await page.goto(`${e2e.baseUrl}${board}`, { waitUntil: "domcontentloaded" });
	await page.waitForURL((url) => url.pathname === board, T);
	await page.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid] .paper-doc", T);
	await page.waitForSelector(`${SIDEBAR}[data-chat-id]`, T);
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
		"a message on a canvas reads that canvas; the reply streams, shows its tool step and ends as the stored message",
		journey("chat-send", pages, async () => {
			await toBoard(alex);
			// The canvas is the context, as a whole: its own chip in the box, and a selected block adds none.
			// By its corner: the chat box floats over the right of the canvas, so the canvas is moved left to show it.
			const area = (await alex.locator("[data-view='canvas'] [data-canvas-area]").boundingBox())!;
			await alex.mouse.move(area.x + 40, area.y + area.height - 60);
			await alex.mouse.wheel(400, 0);
			await until("the block is clear of the chat box", () => alex.locator(`${TOP}:has-text('Bulk select')`).boundingBox().then((box) => box?.x ?? 9999), (x) => x < 700);
			await alex.locator(`${TOP}:has-text('Bulk select')`).click({ position: { x: 12, y: 12 } });
			await alex.locator(`${SIDEBAR} [data-place-composer] [data-composer-chip]`, { hasText: "Planning" }).waitFor(T);
			expect(await alex.locator(`${SIDEBAR} [data-place-composer] [data-composer-chip] [aria-label^='Remove ']`).count()).toBe(0);

			const first = `Part one ${words(30)}.`;
			const second = `Part two ${words(30, "more")}.`;
			await send(alex, `@@say ${first}\n@@write canvas/check-one.md\n# Check one\n\nWritten by the check.\n@@end\n@@sleep 200\n@@say ${second}`);
			// Optimistic: the composer empties at once.
			expect(await alex.inputValue(`${SIDEBAR} textarea`)).toBe("");
			await alex.waitForSelector("[data-chat-message='user'] >> text=Part one", T);
			expect(await alex.locator(`${SIDEBAR} [data-chat-composer-area]`).innerText()).toContain("Planning");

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
			// What the agent wrote is a note on the workspace's canvas.
			const { content } = await e2e.api<{ content: string }>("alex", `/v1/workspaces/${workspaceId}/fs/file?scope=workspace&path=${encodeURIComponent("canvas/check-one.md")}`);
			expect(content).toContain("Written by the check.");
			await reopenProject(alex);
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
		"the draft and an attachment survive going to a container and back; each chat keeps its own; the attachment is sent",
		journey("chat-draft", pages, async () => {
			// Which conversation the sidebar shows: the workspace's, or the container's own.
			const container = (await chatState()).id;
			await toBoard(alex);
			const ids = { workspace: (await chatState()).id, container };
			expect(ids.container).not.toBe(ids.workspace);
			const scopeIs = async (scope: "workspace" | "container") => {
				await alex.waitForSelector(`${SIDEBAR}[data-chat-id='${ids[scope]}']`, T);
				// A canvas's box names its room in its first chip; a project's page names it in the header over its chat (its context row says what it reads).
				if (scope === "workspace") await until("the box's first chip names whose room it is", () => alex.locator(`${SIDEBAR} [data-place-composer] [data-composer-chip]`).first().innerText(), (t) => t.trim() === "Planning");
				else await until("the project's header names whose room it is", () => alex.locator("[data-project-header] [data-project-title]").innerText(), (t) => t.trim() === "Bulk select for assets");
			};
			await scopeIs("workspace");
			await alex.fill(`${SIDEBAR} textarea`, "a draft that must survive");
			await alex.setInputFiles(`${SIDEBAR} input[type='file']`, { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("attached by the check\n") });
			await alex.waitForSelector(`${SIDEBAR} [aria-label='Remove notes.txt']`, T);
			await alex.waitForSelector(`${SIDEBAR} [role='progressbar']`, { state: "detached", ...T });

			// The container has its own chat, with its own (empty) draft.
			await toProject(alex);
			await alex.waitForURL(/\/c\//, T);
			await scopeIs("container");
			expect(await alex.inputValue(`${SIDEBAR} textarea`)).toBe("");
			expect(await alex.locator(`${SIDEBAR} [aria-label='Remove notes.txt']`).count()).toBe(0);
			await alex.fill(`${SIDEBAR} textarea`, "container draft");

			await toBoard(alex);
			await scopeIs("workspace");
			expect(await alex.inputValue(`${SIDEBAR} textarea`)).toBe("a draft that must survive");
			expect(await alex.locator(`${SIDEBAR} [aria-label='Remove notes.txt']`).count()).toBe(1);

			await toProject(alex);
			await scopeIs("container");
			expect(await alex.inputValue(`${SIDEBAR} textarea`)).toBe("container draft");
			await alex.fill(`${SIDEBAR} textarea`, "");
			await toBoard(alex);
			await scopeIs("workspace");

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
			await toBoard(alex);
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
			// The file is not repeated in the row; the canvas the message was sent from is, in its own group.
			await status(alex, "idle");
			const sent = (await chatState()).messages.filter((m) => m.role === "user").pop()!;
			const row = bubble.locator("[data-message-mentions]");
			// The file comes back in the context too: still one chip. The canvas the message was sent from is the row's.
			expect(sent.context.map((c) => c.title)).toContain("Planning");
			await row.waitFor(T);
			expect(await row.locator("[data-mention-kind='file']").count()).toBe(0);
			expect(await row.locator(".mention-chip").count()).toBe(1);
			expect(await row.locator(".mention-chip").innerText()).toBe("Planning");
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

			// A reply's references are chips: a block of this canvas (named by its type), one that is gone, a web address.
			const bid = (await alex.locator(`${TOP}:has-text('Bulk select')`).first().getAttribute("data-bid"))!;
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
			// The pointer can go onto the card; Open there brings the block into view and closes the card.
			await blockCard.hover();
			await alex.waitForTimeout(300);
			expect(await blockCard.count()).toBe(1);
			await blockCard.locator("[data-mention-peek-open]").click();
			await blockCard.waitFor({ state: "detached", ...T });
			expect(new URL(alex.url()).pathname).toBe(board);
			// A web address opens in a new tab.
			const link = reply.locator(".mention-chip[data-mention-kind='url']");
			expect(await link.getAttribute("target")).toBe("_blank");
			expect(await link.getAttribute("href")).toBe("https://example.com/notes");
			// On a phone a tap on a chip shows its card instead of opening it.
			// A touch screen as wide as a desktop, so the chat is open beside the canvas.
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
		"@ in a project's chat offers Resources before files; Enter or Tab picks one as a chip, once; the sent message carries it; on the canvas, Mention in this chat and a clicked @ repository are chips, and the sent message's row names it",
		journey("chat-mention-resources", pages, async () => {
			await reopenProject(alex);
			const sheetId = board.split("/").pop()!;
			const text = alex.locator(`${SIDEBAR} textarea`);
			const list = alex.locator(`${SIDEBAR} [data-composer-suggest='ref']`);
			const option = list.locator(`[role='option']:has([data-suggest-ref='canvas:${sheetId}'])`);
			// A word's start is enough: "Planning" is a sheet, listed with its folder and icon, before any file.
			await text.fill("Look at @plan");
			await option.waitFor(T);
			expect(await option.getAttribute("aria-label")).toBe("Planning, Sheets");
			expect(await option.locator("svg").count()).toBe(1);
			const kinds = await list.locator("[role='option']").evaluateAll((els) => els.map((el) => (el.querySelector("[data-suggest-ref]") ? "ref" : "file")));
			expect(kinds.indexOf("file") === -1 || kinds.lastIndexOf("ref") < kinds.indexOf("file")).toBe(true);
			expect(await text.getAttribute("aria-activedescendant")).toBeTruthy();
			await keepShot(alex, "chat-mention-resources");
			// Escape closes the list and keeps the words.
			await text.press("Escape");
			await list.waitFor({ state: "detached", ...T });
			expect(await text.inputValue()).toBe("Look at @plan");
			// Typed again, Enter picks it: the @query goes and the sheet is a chip, attached as a link from elsewhere.
			await text.fill("Look at @Plann");
			await option.waitFor(T);
			await text.press("Enter");
			const chip = alex.locator(`${SIDEBAR} [data-composer-chip='${sheetId}']`);
			await chip.waitFor(T);
			expect((await text.inputValue()).trim()).toBe("Look at");
			expect(await chip.getAttribute("data-composer-linked")).toBeTruthy();
			// Picked again with Tab: still one chip.
			await text.fill("Look at @Plann");
			await option.waitFor(T);
			await text.press("Tab");
			await list.waitFor({ state: "detached", ...T });
			expect(await alex.locator(`${SIDEBAR} [data-composer-chip='${sheetId}']`).count()).toBe(1);
			// Sent, the message gives the sheet as context, the way a drop of its row does; the chip goes with it.
			const request = alex.waitForRequest((req) => req.method() === "POST" && /\/chats\/[^/]+\/messages/.test(req.url()) && (req.postData() ?? "").includes("Look at the sheet"), T);
			await send(alex, "Look at the sheet");
			const body = (await request).postDataJSON() as { context?: { kind: string; id: string }[] };
			expect(body.context?.some((thing) => thing.id === sheetId)).toBe(true);
			await alex.locator(`${SIDEBAR} [data-composer-chip='${sheetId}']`).waitFor({ state: "detached", ...T });
			await status(alex, "idle");
			// The workspace's repository, as Everything lists it (repositories are not in the sidebar any more), and a doc.
			const repoRow = (await resourcesFolder(alex, "repos")).locator("[data-nav-doc][data-nav-kind='repo']").first();
			const repoId = (await repoRow.getAttribute("data-nav-doc"))!;
			const repoName = (await repoRow.locator("[data-list-title]").first().innerText()).trim();
			const doc = (await libraryOf(e2e)).docs[0]!;
			// On the canvas, a sidebar row's "Mention in this chat" attaches it as a chip too, and leaves the words as they are.
			const docRow = (await recentRows(e2e, alex, [{ kind: "doc", id: doc.id, label: doc.title }])).locator(`[data-nav-doc='recent:${doc.id}']`);
			await toBoard(alex);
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
			// The repository picked with @ in the canvas's chat: sent, the message's chip row names it.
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
			expect(await alex.locator(`[data-chat-turn="${sent[1]}"] .rounded-panel`).evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");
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
		"a reply that offers to connect storage shows Connected or the way there; an integration Yard lacks turns into a suggestion",
		journey("chat-connect", pages, async () => {
			const fence = JSON.stringify([
				{ kind: "connect", target: "storage", label: "Set up storage" },
				{ kind: "connect", target: "integration", integration: "luma", label: "Connect Luma" },
			]);
			await send(alex, ["@@say Backups need storage, and video needs Luma.", "@@say ```json chat-actions", `@@say ${fence}`, "@@say ```"].join("\n"));
			const storage = alex.locator("[data-chat-action-target='storage']").last();
			await storage.waitFor(T);
			await status(alex, "idle");
			const { usable } = await e2e.api<{ usable: boolean }>("alex", `/v1/orgs/${e2e.seeded.org.id}/storage`);
			if (usable) {
				await storage.locator("[data-chat-action-state='connected'] >> text=Connected").waitFor(T);
				expect(await storage.getByRole("button").count()).toBe(0);
			} else {
				await storage.getByRole("button", { name: "Set up storage" }).waitFor(T);
				expect(await storage.innerText()).not.toContain("Connected");
			}

			// Luma cannot be connected: "Suggest it" opens the suggestion, prefilled, and Back goes back.
			const luma = alex.locator("[data-chat-action-target='integration']").last();
			expect(await luma.innerText()).toContain("Luma cannot be connected yet");
			await luma.getByRole("button", { name: "Suggest it" }).click();
			expect(await luma.locator("input").inputValue()).toBe("Connect Luma to Yard");
			await luma.getByRole("button", { name: "Back" }).click();
			await luma.getByRole("button", { name: "Suggest it" }).waitFor(T);

			if (!usable) {
				await storage.getByRole("button", { name: "Set up storage" }).click();
				// Storage is a section of the organization settings dialog, opened over the workspace.
				await alex.waitForURL((url) => url.pathname.startsWith(`/${e2e.seeded.org.slug}/w/`) && url.searchParams.get("org-settings") === "storage", T);
				await alex.locator("[data-dialog='org-settings'][data-org-settings-section='storage'] [data-page='settings-storage']").waitFor(T);
				await alex.goBack({ waitUntil: "domcontentloaded" });
				await alex.waitForSelector(`${SIDEBAR} textarea`, T);
			}
		}),
		60_000,
	);

	test(
		"spec cards: Create spec opens the card's own blocks without touching the selection, and only that card says it was created, live and after a reload; Create again makes another",
		journey("chat-spec-cards", pages, async () => {
			await toBoard(alex);
			const chatId = (await chatState()).id;
			await alex.locator("[data-view='canvas']").getByRole("button", { name: "Fit" }).click();
			let last = "";
			const transform = () => alex.locator("[data-canvas-layer]").first().evaluate((el) => (el as HTMLElement).style.transform);
			await until("the board has settled after Fit", async () => [last, (last = await transform())], ([before, now]) => before === now, 5_000);
			const notes = await alex.locator(`${TOP}:has(.paper-doc)`).evaluateAll((els) =>
				els.map((el) => {
					// Whether a press on its label row reaches it, or lands on the chat or the projects panel floating over the board.
					const box = el.getBoundingClientRect();
					const hit = document.elementFromPoint(box.left + 40, box.top + 12);
					return { id: el.getAttribute("data-bid")!, free: !!hit && el.contains(hit) };
				}),
			);
			expect(notes.length).toBeGreaterThanOrEqual(3);
			// The one selected on the board is one a person can press.
			const free = notes.find((note) => note.free);
			expect(free).toBeTruthy();
			const [a, b] = notes.filter((note) => note !== free).map((note) => note.id) as [string, string];
			const other = free!.id;
			const fence = JSON.stringify([
				{ kind: "spec", title: "Fix the chat cards", instructions: "Fix the chat cards. One step, and remember what was made.", blocks: [a, b, "blk_gone"] },
				{ kind: "spec", title: "Pinned only", instructions: "Pinned only. Nothing selected means the pinned blocks.", blocks: [other] },
			]);
			await send(alex, ["@@say Two projects.", "@@say ```json chat-actions", `@@say ${fence}`, "@@say ```"].join("\n"));
			const cards = alex.locator("[data-chat-action-kind='spec']");
			await status(alex, "idle");
			const first = cards.nth(-2);
			const second = cards.last();
			await first.waitFor(T);
			// One button each, and the blocks each names: a missing one says so.
			expect(await first.getByRole("button", { name: "Select on canvas" }).count()).toBe(0);
			expect(await first.locator("[data-chat-action]").allInnerTexts()).toEqual(["Write spec…"]);
			expect(await first.locator("[data-chat-action-item]").count()).toBe(3);
			expect(await first.locator("[data-chat-action-item][data-missing]").innerText()).toBe("missing");
			expect(await second.locator("[data-chat-action-item]").count()).toBe(1);

			// Something else is selected on the canvas. Pressing a block on a card shows it, and the selection stays.
			await alex.locator(`${TOP}[data-bid="${other}"]`).click({ position: { x: 40, y: 12 } });
			const bar = alex.locator("[data-canvas-selection-bar]");
			await until("one block selected", () => bar.locator("[data-selection-count]").innerText().catch(() => ""), (t) => t.trim() === "1 selected");
			// What is selected: the bar also holds the work composer, which a card fills.
			const selected = () => bar.locator("[data-selection-count]").innerText();
			const selection = await selected();
			await first.locator(`[data-chat-action-item='${a}']`).click();
			expect(await selected()).toBe(selection);

			// Write spec… on card 1: the work composer with its own blocks as chips, the selection unchanged.
			await first.getByRole("button", { name: "Write spec…" }).click();
			const composer = requestComposer(alex);
			await composer.locator(`[data-composer-chip='block:${a}']`).waitFor(T);
			await composer.locator(`[data-composer-chip='block:${b}']`).waitFor(T);
			await composer.locator("[data-composer-spec-first='on']").waitFor(T);
			expect(await first.locator("[data-chat-action-error]").innerText()).toContain("`blk_gone` is not on the workspace canvas");
			expect(await selected()).toBe(selection);

			// Another window of the same chat sees the card change without a reload.
			const watcher = await (await e2e.context("alex")).newPage();
			try {
				await watcher.goto(`${e2e.baseUrl}${board}`, { waitUntil: "domcontentloaded" });
				await watcher.locator("[data-chat-action-kind='spec']").nth(-2).waitFor(T);
				await composer.locator("[data-composer-submit]").click();
				await alex.waitForURL(/\/c\/fix-the-chat-cards[^/?]*(\?.*)?$/, T);
				const watched = watcher.locator("[data-chat-action-kind='spec']");
				await watched.nth(-2).locator("[data-chat-action-state='created']").waitFor(T);
				expect(await watched.nth(-2).innerText()).toContain("Spec created");
				expect(await watched.last().locator("[data-chat-action-state='offer']").count()).toBe(1);
			} finally {
				await watcher.close();
			}
			const message = (await e2e.api<ChatState>("alex", `/v1/chats/${chatId}`)).messages.filter((m) => m.role === "agent").pop() as unknown as { specsCreated: { index: number; containerId: string }[] };
			expect(message.specsCreated.map((entry) => entry.index)).toEqual([0]);

			// After a reload, back on the workspace: card 1 is created, card 2 still an offer.
			await alex.goto(`${e2e.baseUrl}${board}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector(`${SIDEBAR} textarea`, T);
			await first.locator("[data-chat-action-state='created']").waitFor(T);
			expect(await first.locator("[data-chat-action-created]").innerText()).toContain('Project "Fix the chat cards" created');
			expect(await first.getByRole("button", { name: "Open project" }).count()).toBe(1);
			expect(await second.locator("[data-chat-action-state='offer']").count()).toBe(1);
			expect(await second.getByRole("button", { name: "Write spec…" }).count()).toBe(1);

			// Create again… fills the work composer the same way; a second project is counted on card 1 only.
			await alex.waitForSelector("[data-canvas][data-sync='synced'] [data-bid] .paper-doc", T);
			await first.getByRole("button", { name: "Create again…" }).click();
			const again = requestComposer(alex);
			await again.locator(`[data-composer-chip='block:${a}']`).waitFor(T);
			await again.locator("[data-composer-text]").fill("Fix the chat cards again. Second try.");
			await again.locator("[data-composer-submit]").click();
			await alex.waitForURL(/\/c\/fix-the-chat-cards-again[^/?]*(\?.*)?$/, T);
			await alex.goto(`${e2e.baseUrl}${board}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector(`${SIDEBAR} textarea`, T);
			await until("both projects on card 1", () => first.locator("[data-chat-action-created]").innerText().catch(() => ""), (t) => t.includes('"Fix the chat cards again"') && t.includes("2 projects"));
			expect(await second.locator("[data-chat-action-state='offer']").count()).toBe(1);
			// Open project → goes to the latest one.
			await first.getByRole("button", { name: "Open project" }).click();
			await alex.waitForURL(/\/c\/fix-the-chat-cards-again[^/?]*(\?.*)?$/, T);
			await reopenProject(alex);
		}),
		120_000,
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
		"the rail's chevron brings in earlier messages and their ticks without moving what is being read",
		journey("chat-turn-rail-earlier", pages, async () => {
			await alex.reload({ waitUntil: "domcontentloaded" });
			const chevron = alex.locator("[data-chat-turn-earlier]");
			await chevron.waitFor(T);
			const feed = alex.locator("[data-chat-feed]");
			const ticks = alex.locator("[data-chat-turn-tick]");
			await until("the feed opens at its end", () => fromEnd(alex), (px) => px < 40);
			const before = await ticks.count();
			await feed.evaluate((el) => el.scrollTo({ top: 0 }));
			const first = alex.locator("[data-chat-message]").first();
			await first.evaluate((el) => el.setAttribute("data-read-from", ""));
			const y = (await first.boundingBox())!.y;
			await chevron.click();
			await until("the older ticks", () => ticks.count(), (n) => n > before);
			await until("what was being read is where it was", async () => Math.abs((await alex.locator("[data-read-from]").boundingBox())!.y - y), (px) => px < 3);

			// More ticks than fit: the rail scrolls, and the marked one stays in view at both ends of the feed.
			const size = alex.viewportSize()!;
			await alex.setViewportSize({ width: size.width, height: 600 });
			const rail = alex.locator("[data-chat-turn-rail]");
			try {
				await until("the rail overflows", () => rail.evaluate((el) => el.scrollHeight > el.clientHeight), Boolean);
				const inView = () =>
					rail.evaluate((el) => {
						const tick = el.querySelector("[aria-current='true']")?.getBoundingClientRect();
						const view = el.getBoundingClientRect();
						return !!tick && tick.top >= view.top - 1 && tick.bottom <= view.bottom + 1;
					});
				for (const place of ["end", "top"]) {
					await feed.evaluate((el, at) => el.scrollTo({ top: at === "end" ? el.scrollHeight : 0 }), place);
					await until(`the marked tick is in view at the ${place}`, inView, Boolean);
				}
			} finally {
				await alex.setViewportSize(size);
			}
		}),
		60_000,
	);


	test(
		"a file the agent names in its reply or changes in a step is a link that opens it; names that are not files stay as they are",
		journey("chat-file-links", pages, async () => {
			const base = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
			const links = (reply: ReturnType<Page["locator"]>) => reply.locator("a[data-file-link]");
			const openFile = (page: Page, scope: string) => page.locator(`[data-file-workbench='${scope}'] [role='treeitem'][aria-selected='true']`);

			// A canvas's chat: files of the workspace home.
			await alex.goto(`${e2e.baseUrl}${board}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector(`${SIDEBAR} textarea`, T);
			await send(alex, "@@write notes/release.md\n# Release notes\n\nSecond.\n\nBulk select shipped.\n@@end\n@@say `notes/release.md` now exists, the last line is `./notes/release.md:5`. I did not run `npm test` and there is no `notes/missing.md`.");
			const reply = alex.locator("[data-chat-message='agent']").filter({ hasText: "the last line is" }).last();
			await until("the file names become links", () => links(reply).allInnerTexts(), (names) => names.length === 2, 20_000);
			expect(await links(reply).allInnerTexts()).toEqual(["notes/release.md", "./notes/release.md:5"]);
			// Everything else in code is still just code.
			expect(await reply.locator("code").allInnerTexts()).toEqual(["notes/release.md", "./notes/release.md:5", "npm test", "notes/missing.md"]);
			expect(await links(reply).first().getAttribute("href")).toBe(`${e2e.path("/:org/w/:workspace")}/everything?path=notes%2Frelease.md`);
			// The step that wrote it links to it as well.
			const steps = alex.locator("[data-chat-activity]").last();
			await steps.locator("button").click();
			// Its row opens to what it wrote, with a link to the file.
			await steps.locator("summary", { hasText: "Wrote release.md" }).click();
			await steps.locator("a[data-file-link]", { hasText: "Open notes/release.md" }).waitFor(T);

			await links(reply).first().click();
			await alex.waitForURL(/\/everything\?path=notes%2Frelease\.md$/, T);
			await until("the file is open", () => openFile(alex, "workspace").innerText().catch(() => ""), (name) => name.includes("release.md"), 20_000);
			// A Markdown file opens rendered; the link with a line opens it in Source, on that line.
			await until("its contents are shown", () => alex.locator("[data-file-workbench] [data-workbench-md-preview]").innerText().catch(() => ""), (text) => text.includes("Release notes"), 20_000);
			// Back at the chat: the link with a line puts the caret on that line.
			await alex.goBack({ waitUntil: "domcontentloaded" });
			await links(reply).nth(1).waitFor(T);
			await links(reply).nth(1).click();
			await alex.waitForURL(/\/everything\?path=notes%2Frelease\.md&line=5$/, T);
			await until("the caret is on line 5", () => alex.locator("[data-code-editor] .active-line-number").innerText().catch(() => ""), (line) => line.trim() === "5");

			// A container's chat: its own files, and its worktrees under the repository's name.
			const container = e2e.seeded.container!;
			await alex.goto(`${base}/c/${container.slug}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector(`${SIDEBAR}[data-chat-status='idle'] textarea:not([disabled])`, T);
			// On a project's page the header over its chat names the project's room.
			await until("the container's chat is shown", () => alex.locator("[data-project-header] [data-project-title]").innerText(), (t) => t.trim() === "Bulk select for assets");
			await send(alex, "@@write test.md\n# Test\n\nMade by the agent.\n@@end\n@@append atlas/yard-notes.md A note in the worktree.\n@@say test.md now exists at the root of the task directory, laid out as the spec describes. The worktree has `atlas/yard-notes.md`, and `example.com` is not a file.");
			const made = alex.locator("[data-chat-message='agent']").filter({ hasText: "now exists at the root of the task directory" }).last();
			await until("the file names become links", () => links(made).allInnerTexts(), (names) => names.length === 2, 20_000);
			// A bare `test.md` in the sentence is the file, not a web address.
			expect(await links(made).allInnerTexts()).toEqual(["test.md", "atlas/yard-notes.md"]);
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
		"a turn that waits in the runner's queue says so, starts on request, and links to the runner's limit",
		journey("chat-queued", pages, async () => {
			const runnerId = e2e.seeded.runners.online.id;
			// The limit is set where the chat's link leads: the runner's settings, opened by the link.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/runners")}?runner=${runnerId}&runner-tab=agents`, { waitUntil: "domcontentloaded" });
			const limit = alex.locator("[data-runner-limit]");
			await limit.locator("input").fill("1", T);
			await limit.locator("button:text-is('Save')").click();
			await until("the limit is saved", () => e2e.api<{ runners: { id: string; agentConcurrency: number | null }[] }>("alex", "/v1/orgs/:org/runners"), (r) => r.runners.find((x) => x.id === runnerId)?.agentConcurrency === 1);

			// Hannah's turn takes the runner's only slot.
			await setRole(e2e, "hannah", "editor");
			const hers = await e2e.api<ChatState>("hannah", `/v1/workspaces/${workspaceId}/chat?container=${e2e.seeded.container!.id}`);
			try {
				await e2e.api("hannah", `/v1/chats/${hers.id}/messages`, { json: { text: "@@say busy\n@@sleep 60000", provider: "fake" } });
				await until("her turn runs", () => e2e.api<ChatState>("hannah", `/v1/workspaces/${workspaceId}/chat?container=${e2e.seeded.container!.id}`), (c) => c.status === "running");

				await reopenProject(alex);
				await send(alex, "@@say Started ahead of the queue.");
				const waiting = alex.locator("[data-chat-waiting]");
				await waiting.waitFor(T);
				expect(await waiting.innerText()).toContain("Queued: position 1 on the computer");
				expect(await waiting.locator("[data-chat-limit]").getAttribute("href")).toBe(`${e2e.path("/:org/runners")}?runner=${runnerId}&runner-tab=agents`);
				await waiting.locator("[data-chat-start-now]").click();
				await until("the reply arrives while the other turn still runs", () => lastAgent(alex), (text) => text.includes("Started ahead of the queue."), 20_000);
				expect((await e2e.api<ChatState>("hannah", `/v1/workspaces/${workspaceId}/chat?container=${e2e.seeded.container!.id}`)).status).toBe("running");
			} finally {
				await e2e.api("hannah", `/v1/chats/${hers.id}/cancel`, { method: "POST" });
				await e2e.api("alex", `/v1/orgs/:org/runners/${runnerId}`, { method: "PATCH", json: { agentConcurrency: null } });
			}
		}),
		90_000,
	);

	test(
		"the chat shows what the conversation used, and the owner's plan limits as the turn reports them; someone else sees the tokens only",
		journey("chat-usage", pages, async () => {
			// The usage is a ring in the composer, before the send buttons; the header shows none.
			const meter = alex.locator(`${SIDEBAR} [data-composer-toolbar] [data-usage-meter]`);
			await send(alex, "@@limits 42 18\n@@sleep 2500\n@@say measured");
			// While the turn still runs, the windows the CLI reported are in the ring: it fills with the fuller one.
			await until("the 5-hour and weekly windows", () => meter.getAttribute("aria-label").catch(() => ""), (text) => !!text && text.includes("5h 42%") && text.includes("wk 18%"));
			expect(await meter.getAttribute("data-usage-percent")).toBe("42");
			expect(await meter.getAttribute("data-usage-meter")).toBe("ok");
			expect(await alex.locator(`${SIDEBAR} [data-chat-header] [data-usage-meter]`).count()).toBe(0);
			expect(await alex.locator(`${SIDEBAR}[data-chat-status='running']`).count()).toBe(1);
			await status(alex, "idle");
			await meter.click();
			const details = alex.locator("[data-usage-details]");
			await details.waitFor(T);
			expect(await details.locator("[data-usage-window='five_hour']").innerText()).toContain("Resets in");
			await until("the conversation's tokens, without a reload", () => details.locator("[data-usage-totals]").innerText(), (text) => text.includes("This conversation") && /Total\s+[\d.]+k? tokens/.test(text));
			// Each reply says what its own turn used.
			expect(await alex.locator("[data-chat-message='agent']").last().locator("[data-chat-turn-usage]").textContent()).toContain("tokens");
			await alex.keyboard.press("Escape");

			const hannah = (other = await open("hannah"));
			await hannah.click(`${SIDEBAR} [data-chat-tab]:has-text('Alex Kim')`);
			// Someone else's chat has no composer (only its owner continues it), so no meter: the tokens are on each
			// reply, shown while the pointer rests on it, and never the owner's plan limits.
			expect(await hannah.locator(`${SIDEBAR} [data-chat-owner-note]`).count()).toBe(1);
			expect(await hannah.locator(`${SIDEBAR} [data-usage-meter]`).count()).toBe(0);
			const reply = hannah.locator(`${SIDEBAR} [data-chat-message='agent']`).filter({ hasText: "measured" }).last();
			await reply.hover();
			const theirs = reply.locator("[data-chat-turn-usage]");
			await until("the reply's tokens show", async () => ((await theirs.isVisible()) ? await theirs.innerText() : ""), (text) => /[\d.]+k? tokens/.test(text));
			expect(await theirs.innerText()).not.toContain("5h");
			expect(await theirs.innerText()).not.toContain("%");
			await hannah.context().close();
			other = undefined;
		}),
		60_000,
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

describe("closing a chat", () => {
	test(
		"a closed chat stays closed, also when a list of the chats was being fetched while it closed",
		journey("chat-closed-stays", pages, async () => {
			await reopenProject(alex);
			await alex.click(`${SIDEBAR} [aria-label='New chat']`);
			await send(alex, "@@say A chat to close.");
			await until("the reply arrives", () => lastAgent(alex), (text) => text.includes("A chat to close."), 20_000);
			const inProject = `container=${e2e.seeded.container!.id}`;
			const { chats } = await e2e.api<{ chats: { id: string; title: string | null; messages: number }[] }>("alex", `/v1/workspaces/${workspaceId}/chats?${inProject}`);
			const closing = chats.find((chat) => !!chat.title?.includes("A chat to close"))!;
			const tab = `${SIDEBAR} [data-chat-tab='${closing.id}']`;
			await alex.waitForSelector(tab, T);

			// A list fetch that starts now answers only after the chat is closed, with the chat still in it.
			const waiting: (() => void)[] = [];
			let released = false;
			const release = () => {
				released = true;
				waiting.splice(0).forEach((go) => go());
			};
			const hold = async (route: Route) => {
				if (route.request().method() !== "GET") return route.fallback();
				const response = await route.fetch();
				if (!released) await new Promise<void>((resolve) => waiting.push(resolve));
				await route.fulfill({ response });
			};
			await alex.route("**/v1/workspaces/*/chats?*", hold);
			await alex.route("**/v1/workspaces/*/chats", hold);
			try {
				// Someone else's chat starting to work is news to Alex's tabs: they fetch the list again.
				await setRole(e2e, "hannah", "editor");
				const hers = await e2e.api<{ id: string }>("hannah", `/v1/workspaces/${workspaceId}/chats?${inProject}`, { method: "POST", json: {} });
				await e2e.api("hannah", `/v1/chats/${hers.id}/messages`, { json: { text: "@@say Busy elsewhere.", provider: "fake" } });
				await until("a list fetch is held", () => Promise.resolve(waiting.length), (n) => n > 0, 20_000);

				await alex.locator(tab).hover();
				await alex.click(`${SIDEBAR} [data-chat-tab-close='${closing.id}']`);
				await alex.click("button:text-is('Close chat')");
				await until("the chat is closed", () => e2e.api<{ chats: { id: string }[] }>("alex", `/v1/workspaces/${workspaceId}/chats?${inProject}`), (r) => !r.chats.some((chat) => chat.id === closing.id));
				release();
				await alex.waitForTimeout(500);
				expect(await alex.locator(tab).count()).toBe(0);
			} finally {
				release();
				await alex.unroute("**/v1/workspaces/*/chats?*", hold);
				await alex.unroute("**/v1/workspaces/*/chats", hold);
			}
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.waitForSelector(`${SIDEBAR} textarea`, T);
			await alex.waitForTimeout(500);
			expect(await alex.locator(tab).count()).toBe(0);
		}),
		60_000,
	);
});

describe("memory kills in the chat", () => {
	test(
		"a command the box's memory limit ended is named in one line, and Raise memory limit opens Settings → Resources",
		journey("chat-memory", pages, async () => {
			// The process driver's stand-in cgroup: the command raises its kill count and dies as a killed one would.
			const killed = `bash -c 'n=$(sed -n "s/^oom_kill //p" "$YARD_OOM_CGROUP/memory.events"); printf "oom_kill %d\\n" $((n + 1)) > "$YARD_OOM_CGROUP/memory.events"; exit 137'`;
			await send(alex, `@@run ${killed}\n@@sleep 6000\n@@say carried on`);
			const line = alex.locator(`${SIDEBAR} [data-chat-memory]`).last();
			await line.waitFor({ timeout: 30_000 });
			expect(await line.innerText()).toContain("was killed: the box hit its 256 MB memory limit (peak 256 MB).");
			await status(alex, "idle");
			expect(await alex.locator(`${SIDEBAR} [data-chat-memory]`).count()).toBe(1);
			await line.locator("[data-chat-raise-memory]").click();
			await alex.waitForSelector("[data-dialog='workspace-settings'] [data-limits]", T);
			expect(new URL(alex.url()).searchParams.get("settings")).toBe("resources");
			await alex.keyboard.press("Escape");
			await alex.waitForSelector("[data-dialog='workspace-settings']", { state: "detached", ...T });
		}),
		90_000,
	);
});

describe("dictation", () => {
	test(
		"the microphone button listens, what is said joins the draft, and pressing it again stops; the draft is sent as written",
		journey("chat-dictation", pages, async () => {
			// A browser's own speech recognition, which headless Chromium does not have: the test speaks through it.
			const context = await e2e.context("alex");
			await context.addInitScript(() => {
				class Recognition {
					continuous = false;
					interimResults = false;
					lang = "";
					onresult: ((event: unknown) => void) | null = null;
					onend: (() => void) | null = null;
					onerror: ((event: unknown) => void) | null = null;
					start() {
						(window as unknown as { spoken: (words: string) => void }).spoken = (words) => this.onresult?.({ resultIndex: 0, results: { length: 1, 0: { 0: { transcript: words }, isFinal: true, length: 1 } } });
					}
					stop() {
						(window as unknown as { spoken: (words: string) => void }).spoken = () => {};
						this.onend?.();
					}
				}
				(window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = Recognition;
			});
			const page = await context.newPage();
			other = page;
			await page.goto(projectUrl(), { waitUntil: "domcontentloaded" });
			await page.waitForSelector(`${SIDEBAR}[data-chat-status='idle'] textarea:not([disabled])`, T);
			await page.fill(`${SIDEBAR} textarea`, "Written first");
			const mic = page.locator(`${SIDEBAR} [data-dictation]`);
			expect(await mic.getAttribute("data-dictation")).toBe("off");
			expect(await mic.getAttribute("aria-label")).toBe("Dictate");
			await mic.click();
			await until("it listens", () => mic.getAttribute("data-dictation"), (state) => state === "on");
			expect(await mic.getAttribute("aria-pressed")).toBe("true");
			await page.evaluate(() => (window as unknown as { spoken: (words: string) => void }).spoken("and then said aloud"));
			await until("the words join the draft", () => page.inputValue(`${SIDEBAR} textarea`), (text) => text === "Written first and then said aloud");
			await mic.click();
			await until("it stops", () => mic.getAttribute("data-dictation"), (state) => state === "off");
			await page.evaluate(() => (window as unknown as { spoken: (words: string) => void }).spoken("not heard"));
			expect(await page.inputValue(`${SIDEBAR} textarea`)).toBe("Written first and then said aloud");
			await page.click(`${SIDEBAR} [aria-label='Message composer'] button[aria-label='Send']`);
			await page.waitForSelector(`[data-chat-message='user'] >> text=Written first and then said aloud`, T);
			await page.waitForSelector(`${SIDEBAR}[data-chat-status='idle']`, T);
			await context.close();
			other = undefined;
		}),
		60_000,
	);
});

test("the chat logged no errors", () => {
	// A refused send (no agent account) is answered 4xx on purpose; the browser logs it as a failed resource.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
