import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { findInFiles, journey, keepShot, libraryOf, openDoc, pinnedSection, openDock, openFilesPage, newDocFromSidebar } from "./helpers.ts";

/**
 * Chats belong to the doc they were started on: a question from a doc's composer makes a chat stored with that doc,
 * listed under it in "All chats by doc" and counted on the doc's row in the sidebar. Opening another doc shows that
 * doc's chat; a chat of another doc shown there says over the reply box that it is not attached to the open doc, and
 * leads to the open doc's chats. A turn that fails offers Retry; one that is stopped
 * says what it did and offers Continue. The box under a chat is the full composer: the model pill and its picker, the
 * paperclip's menu (this device, a workspace file with @), files attached to the reply, and Enter sends it in that chat.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
type Chat = { id: string; docId: string | null; messages: number; blockId: string | null; title: string | null };
const chats = () => e2e.api<{ chats: Chat[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/chats`).then((r) => r.chats.filter((c) => !c.blockId && c.messages > 0));

async function ask(text: string): Promise<void> {
	await alex.locator("[data-composer-text]").click();
	await alex.locator("[data-composer-text]").fill(text);
	await alex.locator("[data-composer-send]").click();
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	await openDoc(alex);
}, 180_000);
afterAll(() => e2e?.stop());

describe("the board's frame", () => {
	test(
		"the right panel is resized by its left edge and keeps the width, beside the one sidebar",
		journey("doc-panel-resize", () => [alex], async () => {
			const shots = process.env.DOC_PANEL_SHOTS;
			const panel = alex.locator("[data-doc-panel]");
			const width = async () => Math.round((await panel.boundingBox())!.width);
			expect(await width()).toBe(420);
			if (shots) await alex.screenshot({ path: `${shots}/board-before.png` });
			const handle = (await alex.locator("[data-doc-panel-resize]").boundingBox())!;
			await alex.mouse.move(handle.x + 2, handle.y + handle.height / 2);
			await alex.mouse.down();
			await alex.mouse.move(handle.x - 158, handle.y + handle.height / 2, { steps: 8 });
			await alex.mouse.up();
			expect(await width()).toBe(580);
			if (shots) await alex.screenshot({ path: `${shots}/board-panel-wide.png` });
			await alex.reload();
			await alex.waitForSelector(DOC_READY, T);
			expect(await width()).toBe(580);
			// Double-click: the default again.
			await alex.locator("[data-doc-panel-resize]").dblclick();
			expect(await width()).toBe(420);
			// One sidebar beside it: there is no rail left to collapse to.
			await alex.locator("[data-sidebar='left']").first().waitFor(T);
			expect(await alex.locator("[data-workspace-nav='rail']").count()).toBe(0);
		}),
	);
});

describe("chats per doc", () => {
	test(
		"a chat started from a doc's composer is stored with the doc and listed under it in the history, opens from there, and is counted on the doc's row in the sidebar",
		journey("doc-chats-stored", () => [alex], async () => {
			await ask("@@say Hello from Main.");
			await until("a chat on the doc", chats, (list) => list.some((c) => !!c.docId), 30_000);
			const [chat] = await chats();
			const docId = await alex.locator("[data-doc-page]").getAttribute("data-doc-page");
			expect(chat!.docId).toBe(docId);
			// Listed by doc in the history.
			await alex.locator("[aria-label='All chats by doc']").click();
			await alex.locator(`[data-chat-history] [data-history-doc='${docId}']`).waitFor(T);
			expect(await alex.locator(`[data-chat-history] [data-history-chat='${chat!.id}']`).count()).toBe(1);
			expect(await alex.locator("[data-chat-history]").innerText()).toContain("A chat belongs to the doc it was started on, and opens with it.");
			await alex.keyboard.press("Escape");
			await alex.locator("[aria-label='All chats by doc']").click();
			// Counted on the doc's row in the sidebar (pinned, so the sidebar lists it).
			await pinnedSection(e2e, alex, [{ kind: "doc", id: docId!, label: "Doc" }]);
			await until("the doc's row counts its chat", () => alex.locator(`[data-sidebar='left'] [data-nav-doc='${docId}'] [data-nav-doc-chats] >> nth=0`).innerText(), (n) => n.trim() === "1");
			// Opened from the doc page's "All chats by doc": it is the panel's open tab.
			if (!(await alex.locator("[data-chat-history]").count())) await alex.locator("[aria-label='All chats by doc']").click();
			await alex.locator(`[data-chat-history] [data-history-chat='${chat!.id}']`).click();
			await alex.locator(`[data-doc-chats] [data-chat-tab='chat:${chat!.id}'][aria-selected='true']`).waitFor(T);
			if (await alex.locator("[data-chat-history]").count()) await alex.keyboard.press("Escape");
		}),
	);

	test(
		"the chat column follows the open doc; a chat of another doc says it is not attached, over the reply box, and Ask on the doc starts the doc's own chat",
		journey("doc-chats-elsewhere", () => [alex], async () => {
			const [chat] = await chats();
			const selected = (key: string) => alex.locator(`[data-doc-chats] [data-chat-tab='${key}'][aria-selected='true']`);
			await newDocFromSidebar(alex);
			await until("the new doc is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Untitled");
			const untitled = (await alex.locator("[data-doc-page]").getAttribute("data-doc-page"))!;
			// The new doc has no chats: a new one is offered, not Main's chat.
			await alex.locator("[data-chat-empty]").waitFor(T);
			expect(await alex.locator("[data-chat-elsewhere]").count()).toBe(0);
			// Main's chat shown again on it: its tab names Main, and the reply box says it is not attached to this doc.
			await alex.locator(`[data-chat-tab='chat:${chat!.id}']`).click();
			expect(await alex.locator(`[data-chat-tab='chat:${chat!.id}'] [data-tab-doc-badge]`).innerText()).toBe("Main");
			const notice = alex.locator("[data-doc-chats] [data-chat-reply] [data-chat-elsewhere]");
			await notice.waitFor(T);
			expect(await notice.innerText()).toContain("Not attached to Untitled. This chat is on Main.");
			expect(await notice.getAttribute("role")).toBe("status");
			expect(await alex.locator("[data-chat-elsewhere]").count()).toBe(1);
			expect(await alex.locator("[data-doc-chats] [data-chat-reply] [data-composer-text]").getAttribute("placeholder")).toBe("Reply in the chat on Main…");
			await keepShot(alex, "doc-chats-detached");
			// Written in its reply box, on purpose: it goes to Main's chat, and no chat is made on this doc.
			await alex.locator("[data-doc-chats] [data-chat-reply] [data-composer-text]").fill("@@say Still on Main.");
			await alex.locator("[data-doc-chats] [data-chat-reply] [data-composer-text]").press("Enter");
			await until("the reply is in Main's chat", chats, (list) => (list.find((c) => c.id === chat!.id)?.messages ?? 0) > chat!.messages, 30_000);
			expect((await chats()).some((c) => c.docId === untitled)).toBe(false);
			// Its button, from the keyboard, leads to the open doc's chats.
			await alex.locator("[data-open-doc-chats]").focus();
			await alex.keyboard.press("Enter");
			await alex.locator("[data-chat-empty]").waitFor(T);
			// Asked from the doc (a suggestion of its new chat): a chat of this doc is made.
			await alex.locator("[data-chat-suggestion]").first().click();
			const mine = await until("a chat on the new doc", chats, (list) => list.some((c) => c.docId === untitled), 30_000).then((list) => list.find((c) => c.docId === untitled)!);
			await selected(`chat:${mine.id}`).waitFor(T);
			// Back on Main: its chat; the new doc's tab stays in the strip. And on the new doc again: its own chat.
			await openDoc(alex, "Main");
			await selected(`chat:${chat!.id}`).waitFor(T);
			expect(await alex.locator(`[data-doc-chats] [data-chat-tab='chat:${mine.id}']`).count()).toBe(1);
			expect(await alex.locator("[data-chat-elsewhere]").count()).toBe(0);
			await openDoc(alex, "Untitled");
			await selected(`chat:${mine.id}`).waitFor(T);
			expect(await alex.locator("[data-chat-elsewhere]").count()).toBe(0);
			await openDoc(alex, "Main");
		}),
	);

	test(
		"a turn that filed things shows the board's rules it followed, and Link it in <doc> places the write-up in the doc, marked New",
		journey("doc-chats-filed", () => [alex], async () => {
			await openDoc(alex, "Main");
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
			await ask(
				[
					"@@write research/editors-compared/editors-compared.md",
					"# Editors compared",
					"@@end",
					"@@write .yard/run/canvas/filed-e2e.json",
					'{"op":"file","target":"research/editors-compared/editors-compared.md","folder":"Research/editors-compared"}',
					"@@end",
					"@@run until [ -f .yard/run/canvas/filed-e2e.result.json ]; do sleep 0.2; done",
					"@@say Everything is in one new folder, Research › editors-compared.",
				].join("\n"),
			);
			const card = alex.locator("[data-doc-chats] [data-filed-card]");
			await card.waitFor({ timeout: 60_000 });
			expect(await card.innerText()).toContain("Filed by this board's rules");
			expect(await card.innerText()).toContain("Research: one folder per topic");
			await card.locator("[data-filed-link]").click();
			const embed = alex.locator(`${DOC_READY} [data-doc-embed]`, { hasText: "editors-compared" }).first();
			await embed.waitFor(T);
			expect(await embed.innerText()).toContain("New");
			// Filed in the folder its rules name (Research/editors-compared): "Find a file" on the Files page finds it by its name.
			await openFilesPage(alex);
			const hits = await findInFiles(alex, "editors-compared");
			expect(await hits.allInnerTexts()).toContainEqual(expect.stringContaining("Research/editors-compared"));
			// Back to the doc for the journeys after this one.
			await openDoc(alex, "Main");
			await alex.waitForSelector(DOC_READY, T);
		}),
	);

	test(
		"a failed turn says it could not finish and offers Retry; a stopped one says what it did and offers Continue",
		journey("doc-chats-states", () => [alex], async () => {
			await ask("@@fail");
			await alex.locator("[data-doc-chats] [data-chat-error]").waitFor({ timeout: 30_000 });
			expect(await alex.locator("[data-doc-chats] [data-chat-error]").innerText()).toContain("Couldn't finish");
			expect(await alex.locator("[data-doc-chats] [data-chat-retry]").count()).toBe(1);
			await ask("@@sleep 20000");
			await alex.locator("[data-composer-stop]").click();
			await alex.locator("[data-doc-chats] [data-chat-stopped='doc']").waitFor({ timeout: 30_000 });
			expect(await alex.locator("[data-doc-chats] [data-chat-stopped='doc']").innerText()).toMatch(/You stopped it after \d+ steps?\. Nothing was changed\./);
			expect(await alex.locator("[data-doc-chats] [data-chat-stopped='doc'] button:has-text('Continue')").count()).toBe(1);
		}),
	);

	test(
		"the reply box under a chat picks the model, attaches from this device or the workspace, and sends the files with the reply",
		journey("doc-chats-reply", () => [alex], async () => {
			const reply = alex.locator("[data-doc-chats] [data-chat-reply]");
			const box = reply.locator("textarea");
			await reply.locator("[data-composer-model]").click();
			const picker = alex.locator("[data-chat-picker]");
			await picker.waitFor(T);
			await keepShot(alex, "doc-chats-reply-model");
			await alex.keyboard.press("Escape");
			await picker.waitFor({ state: "detached", ...T });
			// The paperclip opens its menu: a workspace file starts an @ search in the box.
			await reply.locator("[data-composer-attach]").click();
			expect(await alex.locator("[data-attach-from='device']").count()).toBe(1);
			await keepShot(alex, "doc-chats-reply-attach");
			await alex.locator("[data-attach-from='workspace']").click();
			await until("the box asks for a file", () => box.inputValue(), (v) => v.endsWith("@"));
			await box.fill("");
			await reply.locator("input[data-composer-picker]").setInputFiles([{ name: "reply-notes.txt", mimeType: "text/plain", buffer: Buffer.from("Sam's notes\n") }]);
			await until("the file is uploaded", () => reply.locator("[role='progressbar']").count(), (n) => n === 0, 15_000);
			expect(await reply.innerText()).toContain("reply-notes.txt");
			await box.fill("@@say The notes are read.");
			await keepShot(alex, "doc-chats-reply-ready");
			await box.press("Enter");
			await until("the answer is in", () => alex.locator("[data-doc-chats] :text('The notes are read.')").count(), (n) => n > 0, 30_000);
			const tab = await alex.locator("[data-doc-chats] [data-chat-tab][aria-selected='true']").getAttribute("data-chat-tab");
			const full = await e2e.api<{ messages: { role: string; text: string; attachments: string[] }[] }>("alex", `/v1/chats/${tab!.slice("chat:".length)}`);
			const sent = full.messages.findLast((m) => m.role === "user")!;
			expect(sent.text).toContain("The notes are read.");
			expect(sent.attachments.some((path) => path.endsWith("reply-notes.txt"))).toBe(true);
			// Start work (the dock) has the model pill too.
			const work = await openDock(alex);
			await work.locator("[data-composer-model]").waitFor(T);
			await keepShot(alex, "doc-composer-model");
			// The dialog closes, and the draft stays for later.
			await alex.keyboard.press("Escape");
			await alex.locator("[data-start-dialog]").waitFor({ state: "detached", ...T });
			await openDoc(alex, "Main");
		}),
	);

	test(
		"a sidebar doc row dragged onto the reply box becomes a removable chip that goes with the next reply and clears; an OS file dropped there still attaches",
		journey("doc-chats-drop", () => [alex], async () => {
			const reply = alex.locator("[data-doc-chats] [data-chat-reply]");
			const row = alex.locator("[data-sidebar='left'] [data-nav-doc][data-nav-kind='doc']").first();
			const title = ((await row.innerText()) || "").trim().split("\n")[0]!.slice(0, 22);
			await row.locator("a").first().dragTo(reply.locator("[data-composer]"));
			const chip = reply.locator("[data-composer-chip]:not([data-composer-chip^='room:'])");
			await until("the dropped doc is a chip", () => chip.count(), (n) => n >= 1);
			// Dropped again: still one.
			await row.locator("a").first().dragTo(reply.locator("[data-composer]"));
			expect(await chip.count()).toBe(1);
			expect(await reply.innerText()).toContain(title.slice(0, 10));
			// An OS file still attaches.
			await alex.evaluate(() => {
				const dt = new DataTransfer();
				dt.items.add(new File(["dropped\n"], "dropped-os.txt", { type: "text/plain" }));
				const target = document.querySelector("[data-doc-chats] [data-chat-reply] [data-field='box']")!;
				for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
			});
			await until("the file is attached", () => reply.locator("[data-attachment='dropped-os.txt']").count(), (n) => n === 1, 15_000);
			await until("it is uploaded", () => reply.locator("[data-attachment='dropped-os.txt']").getAttribute("data-attachment-state"), (state) => state === "ready", 15_000);
			await keepShot(alex, "doc-chats-drop");
			const box = reply.locator("textarea");
			await box.fill("@@say Dropped context read.");
			await box.press("Enter");
			await until("the answer is in", () => alex.locator("[data-doc-chats] :text('Dropped context read.')").count(), (n) => n > 0, 30_000);
			const tab = await alex.locator("[data-doc-chats] [data-chat-tab][aria-selected='true']").getAttribute("data-chat-tab");
			const full = await e2e.api<{ messages: { role: string; attachments: string[]; context: unknown[] }[] }>("alex", `/v1/chats/${tab!.slice("chat:".length)}`);
			const sent = full.messages.findLast((m) => m.role === "user")!;
			expect(sent.context.length).toBeGreaterThan(0);
			expect(sent.attachments.some((path) => path.endsWith("dropped-os.txt"))).toBe(true);
			expect(await chip.count()).toBe(0);
		}),
	);

	test(
		"the doc chat's composer picks the agent and model the turn runs with; while the agent works it queues (edit, steer, take back), steers the draft and offers / commands",
		journey("doc-chats-composer", () => [alex], async () => {
			const composer = alex.locator("[data-doc-chats] [data-chat-reply]");
			const field = composer.locator("[data-composer-text]");
			await alex.locator("[data-doc-chats] [data-chat-new-tab]").click();
			// The agent and model: the same picker as the main chat's.
			await composer.locator("[data-composer-model]").click();
			const picker = alex.locator("[data-chat-picker]");
			await picker.locator("[data-model-row][data-model-agent='Scripted agent (tests)']").click();
			await picker.waitFor({ state: "detached", ...T });
			await until("the pill names the pick", async () => (await composer.locator("[data-composer-model]").innerText()).trim(), (t) => t === "Scripted");
			const sent: Record<string, unknown>[] = [];
			const track = (request: import("@playwright/test").Request) => {
				if (request.method() === "POST" && /\/v1\/chats\/[^/]+\/messages$/.test(request.url())) sent.push(request.postDataJSON());
			};
			alex.on("request", track);
			try {
				await ask("@@say working\n@@sleep 12000\n@@say end");
				await until("the message went with the pick", () => Promise.resolve(sent), (list) => list.length === 1);
				expect(sent[0]).toMatchObject({ provider: "fake", model: "scripted" });
				await composer.locator("[data-composer-stop]").waitFor(T);
				await alex.waitForSelector("[data-doc-chats] [data-chat-streaming] >> text=working", T);

				// Queue: the chat's queue shows over the composer.
				await field.fill("@@say queued one");
				await composer.locator("[data-composer-queue]").click();
				const strip = composer.locator("[data-composer-queued]");
				await strip.locator("[data-queued-message] >> text=@@say queued one").waitFor(T);
				expect(await field.inputValue()).toBe("");
				// Edit: its words come into the box, and Save puts them back in its place.
				await strip.locator("[aria-label='Edit queued message']").click();
				await composer.locator("[data-composer-editing]").waitFor(T);
				expect(await field.inputValue()).toBe("@@say queued one");
				await field.fill("@@say edited one");
				await composer.locator("[data-composer-save]").click();
				await strip.locator("[data-queued-message] >> text=@@say edited one").waitFor(T);
				await composer.locator("[data-composer-editing]").waitFor({ state: "detached", ...T });
				expect(await field.inputValue()).toBe("");
				// Steer a queued message into the running turn.
				await strip.locator("[aria-label='Send now without stopping']").click();
				await strip.waitFor({ state: "detached", ...T });
				await alex.waitForSelector("[data-doc-chats] [data-chat-steered] >> text=@@say edited one", T);
				// Steer the draft, past the queue.
				await field.fill("and this one too");
				await composer.locator("[data-composer-steer]").click();
				await alex.waitForSelector("[data-doc-chats] [data-chat-steered] >> text=and this one too", T);
				// Take one back.
				await field.fill("@@say never sent");
				await composer.locator("[data-composer-queue]").click();
				await strip.locator("[data-queued-message] >> text=@@say never sent").waitFor(T);
				await strip.locator("[aria-label='Remove queued message']").click();
				await strip.waitFor({ state: "detached", ...T });
				expect(sent.every((body) => body.provider === "fake" && body.model === "scripted")).toBe(true);

				// / commands, as in the main chat: /model opens the picker.
				await field.fill("/");
				const list = alex.locator("[data-doc-chats] [data-chat-reply] [data-composer-suggest='command']");
				await list.waitFor(T);
				for (const name of ["stop", "model", "attach", "discard"]) expect(await list.innerText()).toContain(name);
				await field.fill("/mod");
				await field.press("Enter");
				await picker.waitFor(T);
				await alex.keyboard.press("Escape");
				await picker.waitFor({ state: "detached", ...T });

				// The turn ran on the agent and model picked.
				await composer.locator("[data-composer-stop]").waitFor({ state: "detached", timeout: 30_000 });
				const chatId = await alex.locator("[data-doc-chats] [data-chat-tab^='chat:'][aria-selected='true']").getAttribute("data-chat-tab").catch(() => null);
				const id = chatId?.slice("chat:".length) ?? (await chats()).find((c) => c.title?.includes("working"))?.id;
				const { messages } = await e2e.api<{ messages: { role: string; agent: { provider: string; model: string | null } | null }[] }>("alex", `/v1/chats/${id}`);
				const replies = messages.filter((m) => m.role === "agent");
				expect(replies.length).toBeGreaterThan(0);
				for (const reply of replies) expect(reply.agent).toEqual({ provider: "fake", model: "scripted" });
			} finally {
				alex.off("request", track);
			}
		}),
	);

	test(
		"a chat tab closed with × stays closed after a reload and a trip to another doc, and opens again from All chats by doc",
		journey("doc-chats-closed", () => [alex], async () => {
			// Main, and another doc to go to and back (the docs are on the Files page; a doc page has no list of them).
			const other = (await libraryOf(e2e)).docs.find((doc) => doc.title !== "Main")!;
			await openDoc(alex, "Main");
			await alex.locator("[data-doc-chats] [data-chat-new-tab]").click();
			await ask("@@say Put this one away.");
			const chat = await until("the chat", () => chats().then((list) => list.find((c) => !!c.title?.includes("Put this one away"))), (c) => !!c, 30_000);
			const tab = alex.locator(`[data-chat-tab='chat:${chat!.id}']`);
			await tab.waitFor(T);
			await tab.hover();
			await alex.locator(`[data-chat-tab-close='chat:${chat!.id}']`).click();
			await tab.waitFor({ state: "detached", ...T });

			await alex.reload();
			await alex.waitForSelector(DOC_READY, T);
			await alex.waitForTimeout(500);
			expect(await tab.count()).toBe(0);
			await openDoc(alex, other.title);
			await alex.waitForTimeout(300);
			await openDoc(alex, "Main");
			await until("Main is open", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Main");
			await alex.waitForTimeout(500);
			expect(await tab.count()).toBe(0);

			// Still in the history, and it opens from there.
			await alex.locator("[aria-label='All chats by doc']").click();
			await alex.locator(`[data-chat-history] [data-history-chat='${chat!.id}']`).click();
			await tab.waitFor(T);
		}),
	);
});
