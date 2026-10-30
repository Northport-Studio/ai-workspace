import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { navSection, boxOf, dock, drag, grip, journey, keepShot, openCanvas, openDoc, openDock, openFilesPage, TOP, newDocFromSidebar } from "./helpers.ts";

/**
 * The doc page and what hangs off it: the header (the repository selector, whose choices stay on the doc, "Add
 * reference", and "Chat N" while ⌘. has the chat column hidden, which a reload keeps); a question the agent wrote into
 * the doc, answered there and posted to its chat; the ⋯ menu of a row under a board; ⌘J away from a doc; and context
 * dragged onto the Start work composer from the sidebar and from the Files page.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
const ws = () => e2e.seeded.workspace!.id;
const file = (path: string) => e2e.api<{ content: string }>("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`);
const put = (path: string, content: string) => e2e.api("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });
/** The file the doc "Main" is kept in (`docs/<id prefix>-main.md`), from the workspace's index of docs. */
const mainFile = async () => (JSON.parse((await file(".yard/docs.json")).content) as { title: string; file: string }[]).find((d) => d.title === "Main")!.file;
type Chat = { id: string; docId: string | null; messages: number; blockId: string | null };
const chats = () => e2e.api<{ chats: Chat[] }>("alex", `/v1/workspaces/${ws()}/chats`).then((r) => r.chats.filter((c) => !c.blockId && c.messages > 0));
const chipIds = () => dock(alex).locator("[data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")!));
const closeDock = async () => {
	if (await dock(alex).count()) await alex.locator("[data-work-dock] [data-work-dock-head] button[aria-label='Close']").click();
	await alex.locator("[data-work-dock='open']").waitFor({ state: "detached", ...T });
};
const reloadDoc = async () => {
	await alex.reload();
	await alex.waitForSelector(DOC_READY, T);
};

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	await openDoc(alex, "Main");
}, 180_000);
afterAll(() => e2e?.stop());

describe("the doc page", () => {
	test(
		"the header has Add repo and Add reference; ⌘. hides the chat column, Chat N brings it back, and a reload keeps the choice",
		journey("doc-page-header", () => [alex], async () => {
			const page = alex.locator("[data-doc-page]");
			await page.locator("[data-doc-add-repo]").waitFor(T);
			await page.locator("[data-doc-add-reference]").waitFor(T);
			await alex.locator("[data-doc-chats]").waitFor(T);
			expect(await page.locator("[data-doc-show-chat]").count()).toBe(0);

			await alex.locator(DOC_READY).click();
			await alex.keyboard.press("ControlOrMeta+Period");
			await alex.locator("[data-doc-chats]").waitFor({ state: "detached", ...T });
			const show = page.locator("[data-doc-show-chat]");
			await show.waitFor(T);
			expect(await show.innerText()).toMatch(/^Chat/);
			await keepShot(alex, "doc-page-chat-hidden");
			await reloadDoc();
			await alex.locator("[data-doc-page] [data-doc-show-chat]").waitFor(T);
			expect(await alex.locator("[data-doc-chats]").count()).toBe(0);

			await alex.locator("[data-doc-page] [data-doc-show-chat]").click();
			await alex.locator("[data-doc-chats]").waitFor(T);
			await reloadDoc();
			await alex.locator("[data-doc-chats]").waitFor(T);
			expect(await alex.locator("[data-doc-page] [data-doc-show-chat]").count()).toBe(0);
		}),
	);

	test(
		"Add repo lists the workspace's repositories and mentions the one picked at the end of the doc, kept after a reload",
		journey("doc-page-repos", () => [alex], async () => {
			await alex.locator("[data-doc-page] [data-doc-add-repo]").click();
			const picker = alex.locator("[data-reference-menu='repo']");
			const first = picker.getByRole("option").first();
			await first.waitFor(T);
			const name = (await first.getAttribute("data-reference-option"))!;
			await keepShot(alex, "doc-page-repos");
			await alex.keyboard.press("Enter");
			await picker.waitFor({ state: "detached", ...T });
			const mention = alex.locator("[data-doc-page] p [data-reference='repo']").filter({ hasText: name }).last();
			await mention.waitFor(T);
			// The doc keeps it: through the runner's file of Main, so wait until it is written before reloading.
			await until("the mention is stored", async () => file(await mainFile()).then((f) => f.content).catch(() => ""), (text) => text.includes("[[repo:"), 20_000);
			await reloadDoc();
			await alex.locator("[data-doc-page] p [data-reference='repo']").filter({ hasText: name }).first().waitFor(T);
		}),
	);

	test(
		"questions the agent wrote into the doc are cards; a pick replaces one with the answer and Change, the picks go to the chat together on Send answers; Change puts the question back",
		journey("doc-page-question", () => [alex], async () => {
			// A chat on the doc to ask from.
			await alex.locator("[data-doc-chats] [data-composer-text]").click();
			await alex.locator("[data-doc-chats] [data-composer-text]").fill("@@say Let me ask in the doc.");
			await alex.locator("[data-doc-chats] [data-composer-send]").click();
			const chat = (await until("a chat on the doc", chats, (list) => list.some((c) => !!c.docId), 30_000)).find((c) => !!c.docId)!;

			const main = await mainFile();
			const { content } = await file(main);
			const fence = (id: string, of: string, lines: string[]) => ["```question", `id: ${id}`, `chat: ${chat.id}`, `of: ${of}`, ...lines, "```"].join("\n");
			const where = fence("q-where", "1 of 2", ["Where should research live?", "- Under the board | screens.md does this today", "- Under the doc that started it"]);
			const who = fence("q-who", "2 of 2", ["Who may see it?", "- Everyone in the workspace", "- Only its members"]);
			await put(main, `${content.trimEnd()}\n\n${where}\n\n${who}\n`);
			const card = alex.locator(`${DOC_READY} [data-doc-question]`);
			await card.nth(1).waitFor({ timeout: 30_000 });
			expect(await card.first().innerText()).toContain("The agent asks");
			expect(await card.first().innerText()).toContain("Where should research live?");
			await keepShot(alex, "doc-page-question");

			await card.first().getByRole("radio", { name: /Under the board/ }).click();
			const answered = alex.locator(`${DOC_READY} [data-doc-answered]`);
			await answered.waitFor(T);
			expect(await answered.innerText()).toContain("Change");
			await alex.locator(`${DOC_READY}`, { hasText: "Under the board" }).waitFor(T);
			expect(await card.count()).toBe(1);
			// Not posted yet: the picks wait for Send answers, so several make one message.
			const unsent = alex.locator("[data-doc-unsent-answers]");
			await unsent.waitFor(T);
			expect(await unsent.innerText()).toContain("1 question still open");
			await card.first().getByRole("radio", { name: /Only its members/ }).click();
			await alex.locator("[data-doc-unsent-answers='2']").waitFor(T);
			expect(await alex.locator("[data-doc-chats]", { hasText: "You answered in the doc" }).count()).toBe(0);
			await keepShot(alex, "doc-page-unsent-answers");

			await unsent.getByRole("button", { name: "Send answers" }).click();
			await unsent.waitFor({ state: "detached", ...T });
			// Posted to the chat as one message, so the agent sees both.
			const posted = alex.locator("[data-doc-chats]", { hasText: "You answered in the doc" });
			await posted.waitFor({ timeout: 30_000 });
			expect(await posted.innerText()).toContain("“Only its members”");
			await keepShot(alex, "doc-page-answered");

			await answered.first().locator("[data-answer-change]").click();
			await card.first().waitFor(T);
		}),
	);

	test(
		"the file dialog offers Attach to chat, Attach to composer and Add to this doc only while each is open, and each one works",
		journey("doc-page-file-uses", () => [alex], async () => {
			// A file of the workspace opens in the file dialog from where it is placed (a doc) or from Uploads. Dropped on
			// the doc, before its second heading, it is an upload placed there, clear of the Start work dock.
			await alex.evaluate(() => {
				const dt = new DataTransfer();
				dt.items.add(new File(["# Use me\n"], "use-me.md", { type: "text/markdown" }));
				const target = document.querySelector("[data-doc-body] .paper-doc > h2")!;
				const rect = target.getBoundingClientRect();
				for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: rect.left + 10, clientY: rect.top + 4 }));
			});
			const placed = alex.locator(`${DOC_READY} [data-doc-embed]`, { hasText: "use-me.md" });
			await placed.first().waitFor(T);
			const dialog = alex.locator("[data-file-dialog]");
			const uses = () => dialog.locator("[data-file-use]").evaluateAll((els) => els.map((el) => el.getAttribute("data-file-use")!));
			const openFile = async (opener = placed.first()) => {
				await opener.click();
				await dialog.locator("[data-file-dialog-foot]").waitFor(T);
			};
			const closeFile = async () => {
				await dialog.locator("[data-file-dialog-close] button").click();
				await dialog.waitFor({ state: "detached", ...T });
			};

			// On the doc, with its chat open and no composer: the chat and the doc.
			await openFile();
			expect(await uses()).toEqual(["chat", "doc"]);
			await dialog.locator("[data-file-use='chat'] button").click();
			await alex.locator("[data-doc-chats] [data-chat-reply]", { hasText: "use-me.md" }).waitFor(T);
			if (await dialog.count()) await closeFile();
			await openFile();
			await dialog.locator("[data-file-use='doc'] button").click();
			await until("placed in the doc again", () => placed.count(), (n) => n === 2);
			if (await dialog.count()) await closeFile();

			// With the Start work composer open, it is offered too, and the file goes into it.
			await openDock(alex);
			await openFile();
			expect(await uses()).toEqual(["chat", "composer", "doc"]);
			await keepShot(alex, "doc-page-file-uses");
			await dialog.locator("[data-file-use='composer'] button").click();
			if (await dialog.count()) await closeFile();
			await until("the file is in the composer", () => dock(alex).innerText(), (text) => text.includes("use-me.md"));
			await closeDock();

			// Away from the doc (its row on the Uploads page) nothing offers Add to this doc.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/uploads")}`);
			const row = alex.locator("[data-upload-row]", { hasText: "use-me.md" }).first();
			await openFile(row.getByRole("button", { name: /^use-me\.md/ }));
			expect(await uses()).not.toContain("doc");
			expect(await uses()).not.toContain("composer");
			await closeFile();
			await alex.goBack();
			await alex.waitForSelector(DOC_READY, T);
		}),
	);

	test(
		"a doc row's ⋯ menu offers Start work, New chat, Open beside, Mention in this chat, Reference in…, Copy link, Rename and Archive, and no Move to board; with the dock open, Add to the open composer too, which adds it",
		journey("doc-page-row-menu", () => [alex], async () => {
			const docs = await navSection(alex, "docs");
			// A second doc, for "Reference in…" to offer: Main is not offered for itself.
			if ((await docs.locator("[data-nav-doc][data-nav-kind='doc']").count()) < 2) {
				await newDocFromSidebar(alex);
				await until("an untitled doc opens", () => alex.locator("[data-doc-crumb]").innerText(), (title) => title === "Untitled");
			}
			const row = docs.locator("[data-nav-doc][data-nav-kind='doc']", { hasText: "Main" }).first();
			const docId = (await row.getAttribute("data-nav-doc"))!;
			const open = async () => {
				await row.hover();
				await row.locator("[data-doc-menu]").click();
				const menu = alex.locator("[data-nav-item-menu='doc']");
				await menu.waitFor(T);
				return menu;
			};
			let menu = await open();
			const commands = async () => menu.locator("[data-nav-item-command], [data-doc-command], [data-nav-item-refer]").evaluateAll((els) => els.map((el) => el.getAttribute("data-nav-item-command") ?? el.getAttribute("data-doc-command") ?? "refer"));
			const has = await commands();
			for (const c of ["start-work", "new-chat", "open-beside", "mention", "refer", "copy-link", "rename", "archive"]) expect(has).toContain(c);
			expect(await menu.innerText()).not.toContain("Move to board");
			expect(await menu.locator("[data-nav-item-meta]").innerText()).toMatch(/^Doc · /);
			await keepShot(alex, "doc-page-row-menu");
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", ...T });

			// A right-click on the row opens the same menu at the pointer, with "Open in new tab" for the browser's own.
			const box = (await row.boundingBox())!;
			await row.click({ button: "right", position: { x: 48, y: box.height / 2 } });
			menu = alex.locator("[data-nav-item-menu='doc']");
			await menu.waitFor(T);
			expect(await commands()).toEqual(expect.arrayContaining(["start-work", "copy-link", "rename", "archive", "open-new-tab"]));
			const at = (await menu.boundingBox())!;
			expect(Math.abs(at.x - (box.x + 48))).toBeLessThan(12);
			await keepShot(alex, "doc-page-row-context-menu");
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", ...T });

			await openDock(alex);
			menu = await open();
			expect(await commands()).toContain("add-to-composer");
			await menu.locator("[data-doc-command='add-to-composer']").click();
			await until("the doc is a chip", chipIds, (ids) => ids.includes(`doc:${docId}`));
			await closeDock();
		}),
	);

	test(
		"on Home a doc row's ⋯ menu still renames, duplicates, archives and deletes: Archive opens the board and archives the doc there",
		journey("doc-page-home-menu", () => [alex], async () => {
			await alex.locator("[data-sidebar='left'] [data-sidebar-nav='home']").first().click();
			await alex.locator("[data-view='home']").waitFor(T);
			const docs = await navSection(alex, "docs");
			const row = docs.locator("[data-nav-doc][data-nav-kind='doc']:not([data-archived])", { hasText: "Untitled" }).first();
			const docId = (await row.getAttribute("data-nav-doc"))!;
			await row.hover();
			await row.locator("[data-doc-menu]").click();
			const menu = alex.locator("[data-nav-item-menu='doc']");
			await menu.waitFor(T);
			const has = await menu.locator("[data-doc-command]").evaluateAll((els) => els.map((el) => el.getAttribute("data-doc-command")!));
			for (const c of ["rename", "duplicate", "tick", "archive", "delete"]) expect(has).toContain(c);
			await menu.locator("[data-doc-command='archive']").click();
			// Out of the docs (it is listed under Archived, folded).
			await until("the doc is archived", () => alex.locator(`[data-sidebar='left'] [data-nav-doc='${docId}']:not([data-archived])`).count(), (n) => n === 0, 20_000);
			await openDoc(alex, "Main");
		}),
	);

	test(
		"⌘J opens the Start work composer away from a doc too, on the Monitors page",
		journey("doc-page-anywhere", () => [alex], async () => {
			await alex.locator("[data-sidebar='left'] [data-rail-place='live']").first().click();
			await alex.locator("[data-view='monitors']").waitFor(T);
			await openDock(alex);
			await keepShot(alex, "doc-page-anywhere");
			await closeDock();
			await alex.goBack();
			await alex.waitForSelector(DOC_READY, T);
		}),
	);

	test(
		"a sidebar row and a Files row dragged onto the Start work composer each become a context chip",
		journey("doc-page-drag", () => [alex], async () => {
			await openDock(alex);
			const zone = alex.locator("[data-work-dock='open'] [data-work-drop] [data-composer='work']");
			const docs = await navSection(alex, "docs");
			const row = docs.locator("[data-nav-doc][data-nav-kind='doc']", { hasText: "Main" }).first();
			const docId = (await row.getAttribute("data-nav-doc"))!;
			await row.locator("a").first().dragTo(zone);
			await until("the dragged doc is a chip", chipIds, (ids) => ids.includes(`doc:${docId}`));

			await put("uploads/dragged-note.md", "# Dragged\n");
			// A row of the Files page: the dock stays open over it.
			const tree = await openFilesPage(alex);
			const fileRow = tree.locator("[data-file-row='uploads/dragged-note.md'] [role='treeitem']");
			if (!(await fileRow.count())) await tree.locator("[data-file-row='uploads'] [role='treeitem']").click();
			await fileRow.waitFor(T);
			const before = (await chipIds()).length;
			await fileRow.dragTo(zone);
			const ids = await until("the dragged file is a chip", chipIds, (list) => list.length === before + 1);
			expect(ids.some((id) => id.includes("dragged-note.md"))).toBe(true);
			await keepShot(alex, "doc-page-drag");
			await closeDock();
			await alex.goBack();
			await alex.waitForSelector(DOC_READY, T);
		}),
	);

	test(
		"a block dragged from the board's canvas onto the Start work composer becomes a context chip, and stays on the canvas",
		journey("doc-page-drag-block", () => [alex], async () => {
			// The board's canvas, in a browser that shows it. Pressing a block selects it, and the board's own work bar (the
			// same draft) takes the dock's place: the block is let go on that.
			const board = await openCanvas(e2e, "alex", { width: 1440, height: 900 });
			try {
				const chips = () => board.locator("[data-work-drop] [data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")!));
				await openDock(board);
				const block = board.locator(TOP, { hasText: "Open questions" }).first();
				const id = (await block.getAttribute("data-bid"))!;
				const was = await boxOf(block);
				const zone = await boxOf(board.locator("[data-work-dock='open'] [data-work-drop] [data-composer='work']"));
				await drag(board, await grip(block), { x: zone.x + zone.width / 2, y: zone.y + zone.height / 2 });
				await until("the dragged block is a chip", chips, (list) => list.includes(`block:${id}`));
				// It stays where it was on the canvas.
				const now = await boxOf(block);
				expect(Math.round(now.x)).toBe(Math.round(was.x));
				expect(Math.round(now.y)).toBe(Math.round(was.y));
			} finally {
				await board.close();
			}
		}),
	);
});

test("the doc page logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
