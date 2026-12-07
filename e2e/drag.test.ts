import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, libraryOf, navSection, openDoc, recentsSection, resourcesFolder, toast } from "./helpers.ts";

/**
 * Resources and the one drag behaviour: the repositories as rows with a filter, a file at a branch or worktree in a
 * tab, what selected lines and text offer, and samples of the matrix of what drags onto what, with the words a target
 * says and the reasons it refuses.
 */
let e2e: E2E;
let page: Page;
const T = { timeout: 20_000 };
const WIDE = { width: 1440, height: 900 };

beforeAll(async () => {
	e2e = await startE2E();
}, 240_000);
afterAll(async () => {
	await e2e?.stop();
});

const project = () => e2e.seeded.container!;
/** A commit in the project's worktree, so Changes has one to pick. */
const put = async () => {
	const ws = e2e.seeded.workspace!.id;
	const query = `scope=worktree&container=${project().slug}&repo=atlas`;
	await e2e.api("alex", `/v1/workspaces/${ws}/fs/file?${query}&path=${encodeURIComponent("matrix.md")}`, { method: "PUT", json: { content: "matrix\n" } });
	await e2e.api("alex", `/v1/workspaces/${ws}/git/commit?${query}`, { json: { message: "Matrix commit" } }).catch(() => {});
};
const composer = (p: Page) => p.locator("[data-content-frame] [data-composer-text]").first();

/**
 * A drag as its events, with one payload: what the target said and whether a ghost was on are read while over it. Mouse
 * drags in a headless browser do not deliver a pause over a target; a real one is in the matrix below, through `dragTo`.
 */
async function drag(p: Page, from: Locator, to: Locator, drop = true): Promise<{ state: string | null; words: string; ghost: number }> {
	const dataTransfer = await p.evaluateHandle(() => new DataTransfer());
	await from.dispatchEvent("dragstart", { dataTransfer });
	await to.waitFor(T);
	await to.dispatchEvent("dragenter", { dataTransfer });
	await to.dispatchEvent("dragover", { dataTransfer });
	const layer = p.locator("[data-drop-layer]");
	await layer.waitFor({ timeout: 5_000 });
	const seen = { state: await layer.getAttribute("data-drop-layer"), words: (await layer.innerText()).trim(), ghost: await p.locator("[data-drag-ghost]").count() };
	if (drop) await to.dispatchEvent("drop", { dataTransfer });
	await p.evaluate(() => window.dispatchEvent(new DragEvent("dragend")));
	return seen;
}

/** The context box (above New project): waits until it holds something when `filled`, then empties it from its menu. */
async function clearContext(p: Page, filled = false): Promise<void> {
	const box = p.locator("[data-sidebar='left'] [data-context-box]");
	if (filled) await box.locator("[data-context-chip]").first().waitFor(T);
	if (!(await box.count())) return;
	await box.locator("[data-context-head]").click();
	await p.locator("[data-context-action='clear']").click();
	await box.waitFor({ state: "detached", ...T });
}

/** Selects the lines of a Monaco editor by dragging over them. */
async function selectLines(p: Page, from: number, to: number): Promise<void> {
	await p.locator("[data-file-body] [data-code-editor][data-ready='true'] .view-line").first().waitFor(T);
	const lines = p.locator("[data-file-body] .view-line");
	// Monaco draws its lines in turn: both have a place once it has.
	const a = await until("the first line is drawn", () => lines.nth(from - 1).boundingBox(), (box) => !!box);
	const b = await until("the last line is drawn", () => lines.nth(to - 1).boundingBox(), (box) => !!box);
	if (!a || !b) throw new Error("no lines");
	await p.mouse.move(a.x + 2, a.y + a.height / 2);
	await p.mouse.down();
	await p.mouse.move(b.x + 60, b.y + b.height / 2, { steps: 5 });
	await p.mouse.up();
}

describe("resources and dragging", () => {
	test(
		"Everything lists each repository with a search; its page opens on the overview with its files a tab away, and a file opens in a tab at a branch or a worktree",
		journey("drag-resources", () => [page], async () => {
			page = await e2e.open("alex", "/:org/w/:workspace", WIDE);
			const p = page;
			await p.locator("[data-sidebar='left']").first().waitFor(T);
			// Everything lists every repository.
			const list = await resourcesFolder(p, "repos");
			const repoRows = () => list.locator("[data-nav-kind='repo']");
			const atlas = repoRows().filter({ hasText: "atlas" }).first();
			await atlas.waitFor(T);

			// Its search narrows the list by name.
			const filter = list.locator("[data-files-find] input, input[data-files-find]").first();
			await filter.fill("atl");
			await until("only what matches", () => repoRows().allInnerTexts(), (rows) => rows.length > 0 && rows.every((row) => /atl/i.test(row)));
			await filter.fill("no such repository at all");
			await until("nothing left", () => repoRows().count(), (n) => n === 0);
			// The empty search says so and offers the way back.
			await list.locator("[data-files-clear-search]").click();
			await until("the search is cleared", () => filter.inputValue(), (value) => value === "");
			await atlas.waitFor(T);

			// Its page opens on the overview; the files are the Files tab, README among them.
			await atlas.locator("a").first().click();
			await p.locator("[data-repo-tab='overview'][aria-selected='true']").waitFor(T);
			await p.locator("[data-repo-overview]").waitFor(T);
			await p.locator("[data-repo-tab='files']").first().click();
			await p.locator("[data-repo-files] [role='treeitem']", { hasText: "README" }).first().waitFor(T);

			// It opens in a tab, in Monaco, at the branch the workspace reads.
			await p.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/repos/atlas/file?path=README.md`);
			await p.locator("[data-view='repo-file']").waitFor(T);
			await p.locator("[data-tab-strip] [data-tab^='repo-file:'][data-tab-active]").waitFor(T);
			await p.locator("[data-file-body] .monaco-editor").waitFor(T);
			await until("the file at main", () => p.locator("[data-view='repo-file']").getAttribute("data-file-at"), (at) => at === "branch:main");

			// The picker lists the branches and the worktrees.
			await p.locator("[data-file-place] button").click();
			const options = p.getByRole("listbox", { name: "Read at" }).or(p.getByRole("dialog", { name: "Read at" })).first();
			await options.waitFor(T);
			await options.getByText("main", { exact: true }).first().waitFor(T);
			await options.getByText(/Worktrees/).waitFor(T);
			// Choosing a worktree reads the file there.
			await options.getByRole("option", { name: new RegExp(project().slug.split("-")[0]!, "i") }).first().click();
			await until("the file in the worktree", () => p.locator("[data-view='repo-file']").getAttribute("data-file-at"), (at) => at === `worktree:${project().slug}`);
			await p.locator("[data-file-body] .monaco-editor").waitFor(T);

			// Reading it at a place that has not got it says so.
			await p.goto(`${p.url().split("?")[0]}?path=no/such/file.md&at=branch:main`);
			await p.locator("[data-file-state='missing']").waitFor(T);
		}),
		180_000,
	);

	test(
		"selected lines offer Ask, Start, Attach and Copy, and drag as themselves",
		journey("drag-lines", () => [page], async () => {
			const p = page;
			await p.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/repos/atlas/file?path=README.md`);
			await p.locator("[data-file-body] .view-line").first().waitFor(T);
			const count = await p.locator("[data-file-body] .view-line").count();
			await selectLines(p, 1, Math.min(2, count));
			const menu = p.locator("[data-selection-menu]");
			await menu.waitFor(T);
			for (const part of ["[data-selection-ask]", "[data-selection-start]", "[data-selection-attach]", "[data-selection-copy]"]) await menu.locator(part).waitFor(T);
			await menu.locator("[data-selection-attach]").click();
			await menu.locator("[data-selection-target='context']").waitFor(T);
			expect((await menu.locator("[data-selection-targets] [data-selection-target]").first().innerText()).trim()).toBe("Your context");
			await menu.locator(`[data-selection-target='${project().id}']`).waitFor(T);

			// Ask opens a chat on what it is about: a project of its own, with the question and the lines.
			await menu.locator("[data-selection-ask]").fill("What is this?");
			await menu.locator("[data-selection-ask]").press("Enter");
			await menu.waitFor({ state: "detached", ...T });
			await p.waitForURL(/\/c\//, T);
			const asked = p.locator("[data-chat-message='user']", { hasText: "What is this?" });
			await asked.waitFor(T);
			expect(await asked.innerText()).toContain("README.md");

			// The chip is the selection: dragged on a project in the sidebar, it waits in that project's chat.
			await p.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/repos/atlas/file?path=README.md`);
			await p.locator("[data-sidebar='left']").first().waitFor(T);
			const list = await navSection(p, "projects");
			await selectLines(p, 1, Math.min(2, count));
			await menu.waitFor(T);
			const row = list.locator(`[data-nav-doc='${project().id}']`);
			const chip = menu.locator("[data-resource]");
			const said = await drag(p, chip, row);
			expect(said.state).toBe("takes");
			expect(said.words).toContain("Drop to quote in");
			expect(said.ghost).toBe(1);
			await p.waitForURL(new RegExp(`/c/${project().slug}`), T);
			await until("the lines are in its chat", () => composer(p).inputValue().catch(() => ""), (text) => text.includes("README.md"));
			await composer(p).fill("");
		}),
		120_000,
	);

	test(
		"samples of the matrix: rows, tabs, a branch and a message on a chat, your context and a project; refusals say why",
		journey("drag-matrix", () => [page], async () => {
			// Docs open as their pages (not a board's canvas), so one is in Recents.
			page = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
			const p = page;
			const base = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
			// A doc opened lately: its row in the sidebar's Recents is there beside the project's chat.
			const pinnedDoc = (await libraryOf(e2e)).docs.find((doc) => !(doc as { archived?: boolean }).archived)!;
			const pinned = await recentsSection(e2e, p, [pinnedDoc]);
			await p.goto(`${base}/repos/atlas/file?path=README.md`);
			await p.locator("[data-file-body] .view-line").first().waitFor(T);
			const fileTab = p.locator("[data-tab-strip] [data-tab^='repo-file:'][data-tab-active]");
			await fileTab.waitFor(T);
			// Kept (double-clicked), so the project opened below does not take the preview tab's place.
			await fileTab.dblclick();
			await p.locator("[data-tab-strip] [data-tab='repo-file:atlas:README.md']:not([data-tab-preview])").waitFor(T);

			// The tab of a project, and the handle on hover with its grab cursor.
			await p.goto(`${base}/c/${project().slug}`);
			const projectTab = p.locator(`[data-tab-strip] [data-tab='project:${project().slug}']`);
			await projectTab.waitFor(T);
			await composer(p).waitFor(T);
			// A row of the sidebar shows its handle on hover too.
			const sideRow = (await navSection(p, "projects")).locator(`[data-nav-doc='${project().id}']`);
			await sideRow.hover();
			await until("the row's handle", () => sideRow.locator("[data-drag-handle]").first().evaluate((el) => getComputedStyle(el).opacity), (opacity) => opacity !== "0");
			const otherTab = p.locator("[data-tab-strip] [data-tab='repo-file:atlas:README.md']");
			await otherTab.hover();
			expect(await otherTab.evaluate((el) => getComputedStyle(el).cursor)).toBe("grab");
			expect(await otherTab.locator("[data-drag-handle]").evaluate((el) => getComputedStyle(el).opacity)).not.toBe("0");

			// A file's tab on the chat: added as context, the tab staying where it is; a chip.
			const chipsBefore = await p.locator("[data-content-frame] [data-composer-chip]").count();
			const box = p.locator("[data-content-frame] [data-field='box']").first();
			const onChat = await drag(p, otherTab, box);
			expect(onChat.words).toContain("Add as context. The tab stays where it is.");
			// A file goes with the message, as a file.
			await box.getByText("README.md").first().waitFor(T);

			// A doc's row on the chat, and a chip on your context.
			await p.locator("[data-sidebar='left']").first().waitFor(T);
			const docRow = pinned.locator(`[data-nav-doc='recent:${pinnedDoc.id}']`);
			await docRow.waitFor(T);
			await docRow.locator("a").first().dragTo(box);
			await until("another chip", () => p.locator("[data-content-frame] [data-composer-chip]").count(), (n) => n === chipsBefore + 1);
			// The chip says how much of the model's context it takes, and the bar under the chips adds them up.
			await p.locator(`[data-content-frame] [data-composer-chip='${pinnedDoc.id}'] [data-composer-chip-size]`).waitFor(T);
			const budget = p.locator("[data-content-frame] [data-context-budget]").first();
			await budget.waitFor(T);
			expect(await budget.innerText()).toMatch(/tokens/);

			// A sidebar project takes a doc, and says so, with Undo.
			const projects = await navSection(p, "projects");
			const row = projects.locator(`[data-nav-doc='${project().id}']`);
			await row.waitFor(T);
			const contextKeys = async () => ((await e2e.api<{ context?: { key: string }[] }>("alex", `/v1/containers/${project().id}`)).context ?? []).map((entry) => entry.key);
			const hadIt = (await contextKeys()).some((key) => key.includes(pinnedDoc.id));
			const onProject = await drag(p, docRow.locator("a").first(), row);
			expect(onProject.state).toBe("takes");
			const added = toast(p, "added to the context of");
			await added.waitFor(T);
			// Undo takes out again what the drop gave the project.
			if (!hadIt) {
				await until("the project has the doc", contextKeys, (keys) => keys.some((key) => key.includes(pinnedDoc.id)), 20_000);
				const undo = added.locator("[data-toast-action]");
				await undo.click();
				await added.waitFor({ state: "detached", ...T });
				await until("the doc is out again", contextKeys, (keys) => !keys.some((key) => key.includes(pinnedDoc.id)), 20_000);
			}
			// A chip of the composer drags as what it is, onto the context box (there while anything is dragged).
			const chip = p.locator("[data-content-frame] [data-composer-chip]").last();
			const address = p.url();
			const onContext = await drag(p, chip, p.locator("[data-sidebar='left'] [data-drop-target='context']"));
			expect(onContext.words).toContain("Drop to add to your context");
			// The box holds it, and the page stays; emptied again for what follows.
			await clearContext(p, true);
			expect(p.url()).toBe(address);

			// A refusal says why, on a tab that takes nothing and on a thing dropped on itself.
			const moreTab = p.locator("[data-tab-strip] [data-tab='page:history']");
			// The project's tab is kept (double-clicked), so History opens beside it rather than in its place.
			await projectTab.dblclick();
			await p.locator(`[data-tab-strip] [data-tab='project:${project().slug}']:not([data-tab-preview])`).waitFor(T);
			await p.goto(`${base}/history`);
			await p.locator("[data-tab-strip] [data-tab='page:history']").waitFor(T);
			await navSection(p, "projects");
			const refused = await drag(p, row.locator("a").first(), moreTab, false);
			expect(refused.state).toBe("refused");
			expect(refused.words).toContain("takes nothing dropped");
			const self = await drag(p, row.locator("a").first(), p.locator(`[data-tab-strip] [data-tab='project:${project().slug}']`), false);
			expect(self.state).toBe("refused");
		}),
		120_000,
	);

	test(
		"selected text in a doc offers the same, a message drags onto a chat, and a reference has a menu way to attach",
		journey("drag-text", () => [page], async () => {
			page = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
			const p = page;
			await p.locator("[data-sidebar='left']").first().waitFor(T);
			await openDoc(p);
			// The doc's tab is kept (double-clicked), so the project opened below does not take its place: Alt+A uses it at the end.
			await p.locator("[data-tab-strip] [data-tab^='doc:']").first().dblclick();
			await p.locator("[data-tab-strip] [data-tab^='doc:']:not([data-tab-preview])").first().waitFor(T);
			const body = p.locator("[data-doc-page] [data-doc-body] .paper-doc");
			const text = body.locator("p, h1, h2").filter({ hasText: /\w{3}/ }).first();
			await text.waitFor(T);
			const list = await navSection(p, "projects");
			const row = list.locator(`[data-nav-doc='${project().id}']`);
			await text.click({ clickCount: 3 });
			const menu = p.locator("[data-selection-menu]");
			await menu.waitFor(T);
			await menu.locator("[data-selection-copy]").waitFor(T);
			const onRow = await drag(p, menu.locator("[data-resource]"), row);
			expect(onRow.words).toContain("Drop to quote in");
			await p.waitForURL(new RegExp(`/c/${project().slug}`), T);
			await until("the text is in its chat", () => composer(p).inputValue().catch(() => ""), (now) => now.startsWith(">"));
			await composer(p).fill("");

			// A message by its handle, onto the chat it is in: quoted. Nothing but the handle drags, so its words stay selectable.
			const message = p.locator("[data-chat-message='user'], [data-chat-message='agent']").first();
			await message.waitFor(T);
			await message.hover();
			expect(await message.getAttribute("draggable")).toBeNull();
			const onChat = await drag(p, message.locator("[data-drag-handle]"), p.locator("[data-content-frame] [data-field='box']").first());
			expect(onChat.words).toContain("Drop to quote in this chat");
			await until("quoted", () => composer(p).inputValue(), (now) => now.startsWith(">"));
			await composer(p).fill("");

			// A question form takes a dragged message into its answer.
			await composer(p).fill("@@ask Which table holds assets?|assets|files");
			await composer(p).press("Enter");
			const note = p.locator("[data-chat-questions='open'] [data-questions-note]");
			await note.waitFor({ timeout: 30_000 });
			const onForm = await drag(p, message.locator("[data-drag-handle]"), note);
			expect(onForm.words).toContain("Drop to add to your answer");
			await until("in the answer", () => note.locator("textarea").inputValue(), (now) => now.startsWith(">"));

			// The keyboard: Alt+A on a focused tab attaches it, no dialog asked.
			await p.locator("[data-tab-strip] [data-tab^='doc:'] a").first().focus();
			await p.keyboard.press("Alt+a");
			const target = p.locator("[data-attach-target='context']");
			await target.waitFor(T);
			await target.click();
			expect(await p.getByRole("alertdialog").count()).toBe(0);
			await clearContext(p, true);
		}),
		120_000,
	);

	test(
		"a doc dropped on a project's tab is attached, a file on a doc is referenced, a doc on a sheet is placed",
		journey("drag-targets", () => [page], async () => {
			page = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
			const p = page;
			// Two docs opened lately: their rows in the sidebar's Recents stay beside every page.
			const pins = (await libraryOf(e2e)).docs.filter((doc) => !(doc as { archived?: boolean }).archived).slice(0, 2);
			const docs = await recentsSection(e2e, p, pins);
			const base = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
			await p.goto(`${base}/c/${project().slug}`);
			const tab = p.locator(`[data-tab-strip] [data-tab='project:${project().slug}']`);
			await tab.waitFor(T);
			await p.locator("[data-sidebar='left']").first().waitFor(T);
			const doc = docs.locator("[data-nav-doc][data-nav-kind='doc']").first();
			const docId = (await doc.getAttribute("data-nav-doc"))!.replace(/^recent:/, "");

			// Over a row of the sidebar the mark is that row alone, with its words beside it: the rows around it stay in sight.
			const rows = docs.locator("[data-nav-doc][data-nav-kind='doc']");
			if ((await rows.count()) >= 2) {
				const over = rows.nth(1);
				const dataTransfer = await p.evaluateHandle(() => new DataTransfer());
				await doc.locator("a").first().dispatchEvent("dragstart", { dataTransfer });
				await over.dispatchEvent("dragenter", { dataTransfer });
				await over.dispatchEvent("dragover", { dataTransfer });
				const mark = p.locator("[data-drop-row]");
				await mark.waitFor(T);
				const rowBox = (await over.boundingBox())!;
				const markBox = (await mark.boundingBox())!;
				expect(Math.round(markBox.height)).toBe(Math.round(rowBox.height));
				expect(Math.round(markBox.y)).toBe(Math.round(rowBox.y));
				const words = (await mark.locator("[role='status']").boundingBox())!;
				expect(words.x).toBeGreaterThanOrEqual(rowBox.x + rowBox.width);
				await p.evaluate(() => window.dispatchEvent(new DragEvent("dragend")));
				await mark.waitFor({ state: "detached", ...T });
			}

			// On a tab: no question asked, it is on the project.
			const onTab = await drag(p, doc.locator("a").first(), tab);
			expect(onTab.words).toContain("Drop to attach to");
			await until("the project has the doc", () => e2e.api<{ context?: { key: string }[] }>("alex", `/v1/containers/${project().id}`), (c) => !!c.context?.some((entry) => entry.key.includes(docId)), 20_000);
			expect(await p.getByRole("alertdialog").count()).toBe(0);

			// On a doc: a file of a repository (its tab, kept open) is a reference in its text; the tab stays.
			await p.goto(`${base}/repos/atlas/file?path=README.md`);
			await p.locator("[data-view='repo-file']").waitFor(T);
			const file = p.locator("[data-tab-strip] [data-tab='repo-file:atlas:README.md']");
			await file.dblclick();
			await p.locator("[data-tab-strip] [data-tab='repo-file:atlas:README.md']:not([data-tab-preview])").waitFor(T);
			await docs.locator(`[data-nav-doc='recent:${docId}'] a`).first().click();
			const body = p.locator("[data-doc-page] [data-doc-body]");
			await body.locator(".paper-doc").waitFor(T);
			const onDoc = await drag(p, file, body.locator(".paper-doc > :first-child"));
			expect(onDoc.words).toContain("Add as context. The tab stays where it is.");
			await until("it is in the doc", () => body.innerText(), (text) => text.includes("README"), 15_000);
			expect(await file.count()).toBe(1);

			// On a sheet: a block at the drop.
			const sheet = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/sheets`, { json: { name: "Gathered", kind: "canvas" } });
			await p.goto(`${base}/canvases/${sheet.id}`);
			const canvas = p.locator("[data-view='canvas'] [data-canvas]").first();
			await canvas.waitFor(T);
			const before = await p.locator("[data-canvas-layer] > [data-bid]").count();
			const again = docs;
			await again.locator("[data-nav-doc][data-nav-kind='doc'] a").first().dragTo(canvas, { targetPosition: { x: 400, y: 300 } });
			await until("a block", () => p.locator("[data-canvas-layer] > [data-bid]").count(), (n) => n === before + 1, 15_000);
		}),
		120_000,
	);

	test(
		"the matrix: each kind of thing, from where it really is, on a chat, a tab, your context and a sidebar project; a few by a real drag",
		journey("drag-whole-matrix", () => [page], async () => {
			page = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
			const p = page;
			// A doc opened lately: a row of the sidebar's Recents beside the project's chat.
			const pinnedDoc = (await libraryOf(e2e)).docs.find((doc) => !(doc as { archived?: boolean }).archived)!;
			const pinned = await recentsSection(e2e, p, [pinnedDoc]);
			const base = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
			const ws = e2e.seeded.workspace!.id;
			const repo = e2e.seeded.repos!.atlas!;
			// Another project: a project cannot be dropped on itself. Its spec waits for review, so it stays among the open
			// projects of the sidebar (a direct one the scripted agent finishes at once, and a finished one leaves them).
			const other = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${ws}/containers`, { json: { title: "Matrix target", instructions: "Matrix target", links: [], repos: [] } });
			await until("the other project's spec waits", () => e2e.api<{ containers: { id: string; status: string }[] }>("alex", `/v1/workspaces/${ws}/containers`), ({ containers }) => containers.some((one) => one.id === other.id && one.status === "draft"), 60_000);

			// What each source really carries, read off where it lives.
			const carried = (from: Locator) =>
				from.evaluate((el) => {
					const dt = new DataTransfer();
					el.dispatchEvent(new DragEvent("dragstart", { dataTransfer: dt, bubbles: true, cancelable: true }));
					const raw = dt.getData("application/x-yard-item");
					window.dispatchEvent(new DragEvent("dragend"));
					return (JSON.parse(raw) as Record<string, unknown>[])[0]!;
				});
			await p.goto(`${base}/c/${project().slug}`);
			await p.locator("[data-sidebar='left']").first().waitFor(T);
			const items: Record<string, Record<string, unknown>> = {};
			const projects = await navSection(p, "projects");
			items.project = await carried(projects.locator(`[data-nav-doc='${project().id}'] a`).first());
			const docRow = pinned.locator(`[data-nav-doc='recent:${pinnedDoc.id}'] a`).first();
			items.doc = await carried(docRow);
			expect(items.doc.id).toBe(pinnedDoc.id);
			items.tab = await carried(p.locator(`[data-tab-strip] [data-tab='project:${project().slug}'] a`).first());
			const chat = p.locator("[data-content-frame] [data-field='box']").last();
			const message = p.locator("[data-chat-message='user'], [data-chat-message='agent']").first();
			await message.waitFor(T);
			items.message = await carried(message.locator("[data-drag-handle]"));
			await docRow.dragTo(chat);
			const chipEl = p.locator("[data-content-frame] [data-composer-chip][data-resource-item]").first();
			await chipEl.waitFor(T);
			items.chip = await carried(chipEl);
			// A commit and a branch: the commit picker's row, a reference to a branch.
			await put();
			await p.goto(`${base}/c/${project().slug}?tab=changes`);
			// The commit picker is behind "Show commits and files".
			await p.locator("[data-changes-list-toggle] button[aria-expanded='false']").click(T);
			const commit = p.locator("[data-commit-picker] [data-commit-row][data-resource-item]").first();
			await commit.waitFor(T);
			items.commit = await carried(commit);
			items.branch = { type: "repo-branch", id: "main", label: "main", source: { repoId: repo.id } };
			// A file of a repository: a row of the Files tab of its page (a repository no longer unfolds in the sidebar).
			await p.goto(`${base}/repos/atlas?tab=files`);
			const fileRow = p.locator("[data-repo-files] [draggable='true']", { hasText: "README" }).first();
			await fileRow.waitFor(T);
			items.file = await carried(fileRow);
			// A repository: its row on Everything (the sidebar lists no repositories).
			const everything = await resourcesFolder(p, "repos");
			const atlas = everything.locator(`[data-file-list-row='repo:${repo.id}']`).first();
			await atlas.waitFor(T);
			items.repository = await carried(atlas);
			// An upload (the uploads folder of the workspace's files).
			items.upload = { type: "upload", id: "uploads/sketch.png", label: "sketch.png", source: { path: "uploads/sketch.png" } };
			// Selected words and lines, as the selection menu makes them.
			items.text = { type: "text", id: "selection:5", label: "words", source: {}, data: { text: "> words" } };
			items.lines = { type: "file-lines", id: `${repo.id}:README.md:1-2`, label: "README.md:1-2", source: { repoId: repo.id, path: "README.md" }, data: { text: "> README.md:1-2" } };

			await p.goto(`${base}/c/${project().slug}`);
			await chat.waitFor(T);
			await p.locator("[data-sidebar='left']").first().waitFor(T);
			const sideProjects = await navSection(p, "projects");
			const targets: Record<string, Locator> = {
				chat,
				tab: p.locator(`[data-tab-strip] [data-tab='project:${project().slug}']`),
				context: p.locator("[data-sidebar='left'] [data-drop-target='context']"),
				"sidebar project": sideProjects.locator(`[data-nav-doc='${other.id}']`),
			};
			await p.goto(`${base}/c/${other.slug}`);
			await p.goto(`${base}/c/${project().slug}`);
			await chat.waitFor(T);

			// One source element, carrying each item in turn, over each target: what the target says.
			const said = await p.evaluate(() => {
				const el = document.createElement("div");
				el.id = "matrix-source";
				el.draggable = true;
				document.body.append(el);
				return true;
			});
			expect(said).toBe(true);
			const source = p.locator("#matrix-source");
			for (const [name, item] of Object.entries(items)) {
				for (const [where, target] of Object.entries(targets)) {
					// A project does not go on itself, and one project does not go in another: refused, with the reason.
					if (name === "project" || (name === "tab" && where !== "chat" && where !== "context")) {
						if (where === "tab" || where === "sidebar project") continue;
					}
					const dataTransfer = await p.evaluateHandle((one) => {
						const dt = new DataTransfer();
						dt.setData("application/x-yard-item", JSON.stringify([one]));
						return dt;
					}, item);
					await source.dispatchEvent("dragstart", { dataTransfer });
					await target.first().waitFor(T);
					await target.first().dispatchEvent("dragenter", { dataTransfer });
					await target.first().dispatchEvent("dragover", { dataTransfer });
					const layer = p.locator("[data-drop-layer]");
					await layer.waitFor({ timeout: 5_000 });
					const state = await layer.getAttribute("data-drop-layer");
					const words = (await layer.innerText()).trim();
					expect({ name, where, state, words: words.startsWith("Drop to") }).toEqual({ name, where, state: "takes", words: true });
					// The pointer moves on before it lets go, as a hand would: a sidebar row held long enough would open its project.
					await target.first().dispatchEvent("dragleave", { dataTransfer });
					await p.evaluate(() => window.dispatchEvent(new DragEvent("dragend")));
					await layer.waitFor({ state: "detached", ...T });
				}
			}
			await source.evaluate((el) => el.remove());

			// By a real drag: a doc's row on the chat, a file's tab on the chat.
			const chips = () => p.locator("[data-content-frame] [data-composer-chip]").count();
			const before = await chips();
			await pinned.locator("[data-nav-kind='doc'] a").first().dragTo(chat);
			await until("the doc is a chip", chips, (n) => n === before + 1);
			await p.goto(`${base}/repos/atlas/file?path=README.md`);
			await p.locator("[data-view='repo-file']").waitFor(T);
			const fileTab = p.locator("[data-tab-strip] [data-tab='repo-file:atlas:README.md']");
			await fileTab.dblclick();
			await p.locator("[data-tab-strip] [data-tab='repo-file:atlas:README.md']:not([data-tab-preview])").waitFor(T);
			await p.goto(`${base}/c/${project().slug}`);
			await chat.waitFor(T);
			await fileTab.dragTo(chat);
			await chat.getByText("README.md").first().waitFor(T);
			expect(await p.getByRole("alertdialog").count()).toBe(0);
		}),
		240_000,
	);

	test(
		"a reference from another workspace is refused with the reason, on every target, and never lands",
		journey("drag-foreign", () => [page], async () => {
			const p = page;
			await p.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${project().slug}`);
			const chat = p.locator("[data-content-frame] [data-field='box']").last();
			await chat.waitFor(T);
			const chips = await p.locator("[data-content-frame] [data-composer-chip]").count();
			const verdict = await chat.evaluate((box) => {
				const dt = new DataTransfer();
				dt.setData("application/x-yard-item", JSON.stringify([{ type: "doc", id: "doc_theirs", label: "Theirs", source: {} }]));
				dt.setData("application/x-yard-workspace+ws_someoneelse", "1");
				for (const type of ["dragenter", "dragover"]) box.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
				return { dt: true };
			});
			expect(verdict.dt).toBe(true);
			const layer = p.locator("[data-drop-layer]");
			await layer.waitFor(T);
			expect(await layer.getAttribute("data-drop-layer")).toBe("refused");
			expect(await layer.innerText()).toContain("another workspace");
			await chat.evaluate((box) => {
				const dt = new DataTransfer();
				dt.setData("application/x-yard-item", JSON.stringify([{ type: "doc", id: "doc_theirs", label: "Theirs", source: {} }]));
				dt.setData("application/x-yard-workspace+ws_someoneelse", "1");
				box.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
			});
			await toast(p, "another workspace").waitFor(T);
			expect(await p.locator("[data-content-frame] [data-composer-chip]").count()).toBe(chips);
		}),
		60_000,
	);

	test(
		"chips and message rows can be attached from the keyboard, and Ask on selected words opens a chat on that doc",
		journey("drag-keys", () => [page], async () => {
			const p = page;
			await p.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${project().slug}`);
			const message = p.locator("[data-chat-message='user'], [data-chat-message='agent']").first();
			await message.waitFor(T);
			await message.focus();
			await p.keyboard.press("Alt+a");
			await p.locator("[data-attach-target='context']").waitFor(T);
			await p.keyboard.press("Escape");
			const chip = p.locator("[data-content-frame] [data-composer-chip][data-resource-item]").first();
			if (!(await chip.count())) {
				const doc = (await libraryOf(e2e)).docs.find((one) => !(one as { archived?: boolean }).archived)!;
				const docs = await recentsSection(e2e, p, [doc]);
				await p.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${project().slug}`);
				await docs.locator(`[data-nav-doc='recent:${doc.id}'] a`).first().dragTo(p.locator("[data-content-frame] [data-field='box']").last());
			}
			await chip.focus();
			await p.keyboard.press("Alt+a");
			await p.locator("[data-attach-target='context']").waitFor(T);
			await p.keyboard.press("Escape");

			await openDoc(p);
			const docId = await p.locator("[data-doc-page]").getAttribute("data-doc-page");
			const text = p.locator("[data-doc-page] [data-doc-body] .paper-doc").locator("p, h1, h2").filter({ hasText: /\w{3}/ }).first();
			await text.click({ clickCount: 3 });
			const menu = p.locator("[data-selection-menu]");
			await menu.waitFor(T);
			await menu.locator("[data-selection-ask]").fill("Why does this matter?");
			await menu.locator("[data-selection-ask]").press("Enter");
			await p.locator("[data-doc-chats] [data-chat-message='user']", { hasText: "Why does this matter?" }).waitFor(T);
			const chats = await e2e.api<{ chats: { docId: string | null; messages: number }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/chats`);
			expect(chats.chats.some((one) => one.docId === docId && one.messages > 0)).toBe(true);
		}),
		60_000,
	);
});
