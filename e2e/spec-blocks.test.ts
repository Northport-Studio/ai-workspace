import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { addOnCanvas, type E2E, startE2E, until } from "./harness.ts";
import { barOf, boardRequest, byId, requestComposer, journey, keepShot, modeList, openCanvas, requestFromBoard, selectionOf, showProjects, specTab, TOP, WIDE } from "./helpers.ts";

/**
 * Specs as blocks on a board, and the ways from context to work that start there:
 * a spec block linked to the blocks it is about (each joined to it by a thin line), writing in the opened
 * spec (text and a checklist that are still there after a reload), "Write spec" (a project made from the block, whose
 * page opens; the block then shows the project's status and opens it, with one spec for both), and "Start work" on a
 * selection (a project with no spec block). The scripted agent completes a board's draft instead of replacing it.
 */
let e2e: E2E;
let alex: Page;
let brief = "";
let thread = "";

type Ctr = { id: string; slug: string; title: string; status: string; flow: string; links: string[]; specBlockId: string | null; sourceSheetId: string | null };
const containers = async () => (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/containers`)).containers;
const T = { timeout: 15_000 };
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFUlEQVR4nGP8z8Dwn4EIwESMolGFAGzbAhHVVrBXAAAAAElFTkSuQmCC";
/** The board the journeys work on, at its own address. */
const toBoard = (page: Page) => page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`, { waitUntil: "domcontentloaded" });
const panel = (page: Page) => page.locator("[data-spec-panel]");
/**
 * Pans the board with the wheel (over an empty part of it) until a block's head is near its top: not under the board's
 * toolbar, and not down where the selection's bar and the work composer come up once the block is pressed.
 */
async function headInView(page: Page, id: string) {
	const bar = (await page.locator("[data-canvas-topbar]").boundingBox())!;
	const block = (await byId(page, id).boundingBox())!;
	const dy = bar.y + bar.height + 24 - block.y;
	if (dy <= 0 && dy > -300) return;
	const empty = await page.evaluate(() => {
		const surface = document.querySelector("[data-view='canvas'] [data-canvas-surface]")!;
		const frame = surface.getBoundingClientRect();
		for (let y = frame.top + frame.height / 2; y < frame.bottom - 40; y += 20) for (let x = frame.left + 40; x < frame.right - 40; x += 20) if (document.elementFromPoint(x, y) === surface) return { x, y };
		return { x: frame.left + frame.width / 2, y: frame.top + frame.height / 2 };
	});
	await page.mouse.move(empty.x, empty.y);
	await page.mouse.wheel(0, -dy);
	await until("the block's head is near the top of the board", async () => (await byId(page, id).boundingBox())!.y, (y) => y >= bar.y + bar.height && y < bar.y + bar.height + 324);
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex", WIDE);
	brief = e2e.seeded.blocks!.brief;
	thread = e2e.seeded.blocks!.thread;
}, 120_000);
afterAll(() => e2e?.stop());

describe("spec blocks", () => {
	let specId = "";
	/** The empty spec block the third journey adds: the last one makes its project. */
	let emptySpec = "";
	let before: Ctr[] = [];

	test(
		"A selection offers the work composer; a spec block opens with the blocks linked to it as chips",
		journey("spec-create", () => [alex], async () => {
			before = await containers();
			// Nothing is selected: nothing floats over the board.
			expect(await alex.locator("[data-board-request]").count()).toBe(0);
			await byId(alex, brief).locator("[data-note-head]").click();
			await alex.keyboard.down("Shift");
			await byId(alex, thread).click({ position: { x: 12, y: 12 } });
			await alex.keyboard.up("Shift");
			await until("two blocks selected", () => selectionOf(alex), (ids) => ids.length === 2);
			// The work composer takes the selection bar's place: the selected blocks as chips, what to ask for, and one
			// primary button (Start work, until another mode is picked). Frame is in the selection's "More" menu.
			const field = boardRequest(alex);
			await field.waitFor(T);
			expect((await alex.locator("[data-board-request] [data-selection-count]").innerText()).trim()).toBe("2 selected");
			expect(await field.locator("[data-composer-chip]").count()).toBe(2);
			expect((await modeList(field)).map((item) => item.split(":")[0])).toEqual(["ask", "work", "prototype", "goal"]);
			expect(await field.locator("[data-composer-spec-first]").getAttribute("data-composer-spec-first")).toBe("off");
			expect(await field.locator("[data-composer-submit]").innerText()).toMatch(/^New project/);
			// "Create spec" is not offered on a selection any more ("Create a spec first" in the composer makes the project at once):
			// a spec block is added from "Add", and the blocks it is about are linked from its panel, one press each.
			const blocksBefore = await alex.locator(TOP).count();
			await addOnCanvas(alex.locator("[data-canvas-toolbar]"), "Spec");
			await panel(alex).waitFor(T);
			await until("the spec block is on the board", () => alex.locator(TOP).count(), (n) => n === blocksBefore + 1);
			specId = (await alex.locator("[data-spec-pane]").getAttribute("data-spec-pane"))!;
			expect(specId).toMatch(/^blk_/);
			expect(await panel(alex).locator("[data-spec-link]").count()).toBe(0);
			const pick = panel(alex).locator("[data-spec-link-add]");
			await pick.click();
			await until("the panel waits for a block", () => pick.getAttribute("aria-pressed"), (v) => v === "true");
			await byId(alex, brief).locator("[data-note-head]").click();
			await until("one linked", () => panel(alex).locator("[data-spec-link]").count(), (n) => n === 1);
			// Linking goes on until it is cancelled: the next block pressed is linked too.
			if ((await pick.getAttribute("aria-pressed")) !== "true") await pick.click();
			await byId(alex, thread).click({ position: { x: 12, y: 12 } });
			// The two blocks are linked: chips in the opened spec.
			await until("two linked", () => panel(alex).locator("[data-spec-link]").count(), (n) => n === 2);
			if ((await pick.getAttribute("aria-pressed")) === "true") await pick.click();
			expect(await panel(alex).locator("[data-spec-link]").count()).toBe(2);
			expect(await panel(alex).locator("[data-spec-links]").getAttribute("data-spec-links")).toBe("2");
			// No project, box or branch exists before "Write spec" is pressed.
			expect((await containers()).length).toBe(before.length);
			expect((await byId(alex, specId).locator("[data-spec-state]").innerText()).trim()).toBe("No project yet");
		}),
		60_000,
	);

	test(
		"text, a picture and a checklist written in the opened spec are on the block, and still there after a reload; a chip unlinks and Link a block links again",
		journey("spec-write", () => [alex], async () => {
			const editor = panel(alex).locator("[data-spec-editor] .ProseMirror");
			await editor.waitFor(T);
			await until("the spec can be written in", () => editor.getAttribute("contenteditable"), (v) => v === "true");
			// The title is the first line; then a paragraph and a checklist.
			await editor.locator("h1").click();
			await alex.keyboard.type("Add bulk select to the asset library");
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("People select a batch of assets, then delete them.");
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("[ ] Shift-click selects a range");
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("Delete asks once");
			const block = byId(alex, specId);
			await until("the block shows the title", () => block.locator("[data-spec-title]").innerText().catch(() => ""), (text) => text.trim() === "Add bulk select to the asset library");
			await until("the block counts what the spec holds", () => block.locator("[data-spec-counts]").innerText().catch(() => ""), (text) => text.trim() === "2 linked blocks, 2 criteria");
			expect((await block.locator("[data-spec-paragraph]").innerText()).trim()).toBe("People select a batch of assets, then delete them.");
			// A picture added to the spec is uploaded like a note's and shown, in the spec and on the block.
			const chooser = alex.waitForEvent("filechooser");
			await panel(alex).getByRole("button", { name: "Add image or file" }).click();
			await (await chooser).setFiles({ name: "asset-grid.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") });
			await until("the picture is in the spec", () => editor.locator("img[alt='asset-grid.png']").evaluate((img) => (img as HTMLImageElement).naturalWidth).catch(() => 0), (w) => w > 0, 20_000);
			await until("the block counts the picture", () => block.locator("[data-spec-counts]").innerText().catch(() => ""), (text) => text.trim() === "2 linked blocks, 2 criteria, 1 image");
			await until("the block shows the picture", () => block.locator("[data-spec-image]").evaluate((img) => (img as HTMLImageElement).naturalWidth).catch(() => 0), (w) => w > 0, 20_000);

			// "x" on a chip unlinks. "Link a block", then a press on the block, links it again.
			await panel(alex).locator(`[data-spec-unlink='${thread}']`).click();
			await until("one linked", () => panel(alex).locator("[data-spec-link]").count(), (n) => n === 1);
			await panel(alex).locator("[data-spec-link-add]").click();
			await byId(alex, thread).click({ position: { x: 12, y: 12 } });
			await until("two linked again", () => panel(alex).locator("[data-spec-link]").count(), (n) => n === 2);
			expect(await panel(alex).locator("[data-spec-link]").count()).toBe(2);

			// Saved on the board: a reload shows the same block and the same text.
			await alex.reload();
			await byId(alex, specId).waitFor(T);
			await until("the title after a reload", () => byId(alex, specId).locator("[data-spec-title]").innerText().catch(() => ""), (text) => text.trim() === "Add bulk select to the asset library", 20_000);
			await byId(alex, specId).locator("[data-spec-title]").click();
			await panel(alex).waitFor(T);
			const again = panel(alex).locator("[data-spec-editor] .ProseMirror");
			await until("the checklist after a reload", () => again.locator("ul[data-type='taskList'] li").count(), (n) => n >= 2, 15_000);
			expect(await again.innerText()).toContain("Shift-click selects a range");
			await until("the picture after a reload", () => again.locator("img[alt='asset-grid.png']").evaluate((img) => (img as HTMLImageElement).naturalWidth).catch(() => 0), (w) => w > 0, 20_000);
			expect(await panel(alex).locator("[data-spec-link]").count()).toBe(2);
		}),
		90_000,
	);

	test(
		"Write spec makes a project whose spec starts as the block's text and opens its page; the block shows the project's status and opens it, and an edit in either place shows in the other",
		journey("spec-project", () => [alex], async () => {
			await panel(alex).getByRole("button", { name: "Write spec" }).click();
			// No dialog: the work composer, with the spec and the blocks it is about as chips and "Create a spec first" on. Nothing needs writing.
			const composer = requestComposer(alex);
			await composer.waitFor(T);
			expect(await alex.locator("[data-dialog='create-spec']").count()).toBe(0);
			await composer.locator(`[data-composer-chip='block:${specId}']`).waitFor(T);
			await composer.locator("[data-composer-spec-first='on']").waitFor(T);
			await composer.locator("[data-composer-submit]").click();
			const made = await until("the project", containers, (list) => list.some((c) => c.specBlockId === specId), 30_000);
			const project = made.find((c) => c.specBlockId === specId)!;
			expect(project.title).toBe("Add bulk select to the asset library");
			// The linked blocks are its context; the spec block itself is not.
			expect(project.links).toEqual(expect.arrayContaining([brief, thread]));
			expect(project.links).not.toContain(specId);

			// The project's page opens: while the spec is written and reviewed, the spec is the page.
			await alex.waitForURL(new RegExp(`/c/${project.slug}`), T);
			await alex.locator("[data-view='container'][data-project-form='spec'] [data-spec-page]").waitFor({ timeout: 30_000 });
			expect((await alex.locator("[data-project-header] [data-project-title]").innerText()).trim()).toBe("Add bulk select to the asset library");

			// Back on the board, the block names the project's status and offers to open it.
			await toBoard(alex);
			const block = byId(alex, specId);
			await block.waitFor({ timeout: 30_000 });
			await until("the block mirrors the project", () => block.locator("[data-spec-block]").getAttribute("data-spec-project"), (label) => !!label, 20_000);
			expect(await block.getByRole("button", { name: "Open project" }).count()).toBe(1);
			expect(await block.getByRole("button", { name: "Write spec" }).count()).toBe(0);
			// The agent completes the draft and waits for review: the text written on the board is still the spec.
			await until("the spec is ready for review", containers, (list) => list.find((c) => c.id === project.id)?.status === "draft", 90_000);
			await until("the block says Draft", () => block.locator("[data-spec-block]").getAttribute("data-spec-project"), (label) => label === "Draft", 20_000);
			await block.getByRole("button", { name: "Open the spec" }).click();
			await panel(alex).waitFor(T);
			const source = panel(alex).locator("[data-spec-editor]");
			await until("the panel shows the project's spec", () => source.getAttribute("data-spec-source").catch(() => null), (v) => v === "project", 20_000);
			const editor = source.locator(".ProseMirror");
			await until("the completed spec", () => editor.innerText(), (text) => text.includes("Shift-click selects a range") && text.includes("Plan"), 20_000);

			// One document: a line written on the board is in the project's spec…
			// The click itself puts the caret at the end of the title (right of its text). A click in the middle followed
			// by End is a race no person can lose: 20 ms after a click that focuses it, ProseMirror puts its own selection
			// (where the click was) back when the page's differs, which undoes an End pressed within those 20 ms.
			const title = (await editor.locator("h1").boundingBox())!;
			await editor.locator("h1").click({ position: { x: title.width - 4, y: title.height - 8 } });
			await alex.keyboard.type(" (v2)");
			const projectPage = await e2e.open("alex", `/:org/w/:workspace/c/${project.slug}`, WIDE);
			try {
				await until("the project's spec has the edit", () => projectPage.locator("body").innerText(), (text) => text.includes("Add bulk select to the asset library (v2)"), 30_000);
			} finally {
				await projectPage.context().close();
			}
			await until("the block's title follows", () => block.locator("[data-spec-title]").innerText().catch(() => ""), (text) => text.trim() === "Add bulk select to the asset library (v2)", 15_000);

			// "Open project" on the block opens it (the panel, which may lie over the block, has the same button).
			expect(await panel(alex).getByRole("button", { name: "Open project" }).count()).toBe(1);
			await panel(alex).locator("[data-spec-close]").click();
			await panel(alex).waitFor({ state: "detached", ...T });
			// A spec added from "Add" is put under what is there, and selected the work composer lies over its foot: the
			// block's own actions, above it, open the project too.
			expect(await block.getByRole("button", { name: "Open project" }).count()).toBe(1);
			await barOf(alex, specId).getByRole("button", { name: "More actions" }).click();
			await alex.getByRole("menuitem", { name: "Open project" }).click();
			await alex.waitForURL(new RegExp(`/c/${project.slug}`), T);
			await alex.goBack();
			await byId(alex, specId).waitFor(T);

			// Discarding the project gives the block its draft back.
			await e2e.api("alex", `/v1/containers/${project.id}?force=true`, { method: "DELETE" });
			await until("the block is a draft again", () => byId(alex, specId).locator("[data-spec-state]").innerText().catch(() => ""), (text) => text.trim() === "No project yet", 30_000);
			expect((await byId(alex, specId).locator("[data-spec-title]").innerText()).trim()).toBe("Add bulk select to the asset library (v2)");
		}),
		240_000,
	);

	test(
		"Add, then Spec puts an empty spec on the tab; Start work on a selection takes one line and makes a project without a spec block",
		journey("spec-add-start", () => [alex], async () => {
			if (await panel(alex).count()) await panel(alex).locator("[data-spec-close]").click();
			const specsBefore = await alex.locator("[data-spec-block]").count();
			await addOnCanvas(alex.locator("[data-canvas-toolbar]"), "Spec");
			await panel(alex).waitFor(T);
			await until("another spec block", () => alex.locator("[data-spec-block]").count(), (n) => n === specsBefore + 1);
			expect(await panel(alex).locator("[data-spec-link]").count()).toBe(0);
			const added = (await alex.locator("[data-spec-pane]").getAttribute("data-spec-pane"))!;
			emptySpec = added;
			// Linked from its panel: one chip, and the block counts it.
			await panel(alex).locator("[data-spec-link-add]").click();
			// The new spec is put under what is there and shown: the brief may have gone up under the toolbar.
			await headInView(alex, brief);
			await byId(alex, brief).locator("[data-note-head]").click();
			await until("one linked", () => panel(alex).locator("[data-spec-link]").count(), (n) => n === 1);
			if ((await panel(alex).locator("[data-spec-link-add]").getAttribute("aria-pressed")) === "true") await panel(alex).locator("[data-spec-link-add]").click();
			await panel(alex).locator("[data-spec-close]").click();
			await panel(alex).waitFor({ state: "detached", ...T });
			expect((await byId(alex, added).locator("[data-spec-counts]").innerText()).trim()).toBe("1 linked block");
			const known = new Set((await containers()).map((c) => c.id));
			await headInView(alex, brief);
			await byId(alex, brief).locator("[data-note-head]").click();
			await until("one block selected", () => selectionOf(alex), (ids) => ids.length === 1 && ids[0] === brief);
			// The board's work composer, with the block as its chip: one line, and the project is made at once (no dialog).
			// (The field comes up a moment after the press, so a double-click on a block still opens it.)
			await boardRequest(alex).waitFor({ timeout: 15_000 });
			expect(await boardRequest(alex).locator("[data-composer-chip]").count()).toBe(1);
			await requestFromBoard(alex, "work", "Tidy the asset grid");
			const list = await until("the project without a spec block", containers, (all) => all.some((c) => !known.has(c.id)), 30_000);
			const direct = list.find((c) => !known.has(c.id))!;
			expect([direct.flow, direct.specBlockId]).toEqual(["direct", null]);
			expect(direct.links).toContain(brief);
			// Its page opens: started without a spec, it is the project page with its cards at once.
			await alex.waitForURL(new RegExp(`/c/${direct.slug}`), T);
			await alex.locator("[data-view='container'] [data-project-work]").waitFor({ timeout: 30_000 });
			expect(await alex.locator("[data-dialog='create-spec']").count()).toBe(0);
			await toBoard(alex);
			await byId(alex, emptySpec).waitFor({ timeout: 30_000 });
			await e2e.api("alex", `/v1/containers/${direct.id}?force=true`, { method: "DELETE" }).catch(() => {});
		}),
		120_000,
	);

	test(
		"the project page: Start work in the bar over the spec, Worktrees and Context under the Context tab, no canvas; finished, it opens read-only from Done and can be reopened",
		journey("spec-project-page", () => [alex], async () => {
			// A spec written on the board, then its project. (The journey before left the page on the project it started.)
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`, { waitUntil: "domcontentloaded" });
			await byId(alex, emptySpec).waitFor({ timeout: 30_000 });
			await headInView(alex, emptySpec);
			await byId(alex, emptySpec).getByRole("button", { name: "Open the spec" }).click();
			const editor = panel(alex).locator("[data-spec-editor] .ProseMirror");
			await until("the spec can be written in", () => editor.getAttribute("contenteditable").catch(() => null), (v) => v === "true", 20_000);
			await editor.locator("h1").click();
			await alex.keyboard.type("Tidy the asset grid");
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("Rows line up and the empty state says what to do.");
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("[ ] Rows line up");
			const known = new Set((await containers()).map((c) => c.id));
			await panel(alex).getByRole("button", { name: "Write spec" }).click();
			const composer = requestComposer(alex);
			await composer.locator("[data-composer-spec-first='on']").waitFor(T);
			await composer.locator("[data-composer-submit]").click();
			const project = (await until("the project", containers, (list) => list.some((c) => !known.has(c.id) && c.specBlockId === emptySpec), 30_000)).find((c) => c.specBlockId === emptySpec)!;
			await until("the spec is ready for review", containers, (list) => list.find((c) => c.id === project.id)?.status === "draft", 90_000);
			// "Write spec" opens the project's page by itself.
			await alex.waitForURL(new RegExp(`/c/${project.slug}`), T);

			// While the spec waits for its review the Plan tab shows it, and the only actions are the bar above it.
			const view = alex.locator("[data-view='container']");
			const section = (id: string) => alex.locator(`[data-project-section='${id}']`);
			const tab = (name: string) => alex.locator("[data-project-tabs] a", { hasText: name }).first();
			await until("the spec's title", () => alex.locator("[data-project-header] [data-project-title]").innerText().catch(() => ""), (text) => text.trim() === "Tidy the asset grid", 20_000);
			expect((await alex.locator("[data-project-header] [data-status-pill]").innerText()).trim()).toBe("Spec to review");
			await until("the spec in its editor", () => view.locator("[data-project-panel='plan'] [data-spec-editor]").innerText().catch(() => ""), (text) => text.includes("Tidy the asset grid") && text.includes("Rows line up"), 20_000);
			expect(await view.locator("[data-canvas]").count()).toBe(0);
			const bar = view.locator("[data-spec-actions]");
			expect(await bar.count()).toBe(1);
			expect((await bar.locator("[data-next-action] button").allInnerTexts()).map((t) => t.trim())).toEqual(["Start work"]);
			expect((await bar.locator("[data-next-text]").innerText()).trim()).toBe("Nothing is built until you start. The agent then works in the project's own files.");

			// Its chat stays at the right; the Context tab lists the repositories and the linked blocks.
			await alex.locator("[data-chat-window][data-chat-pinned]").waitFor(T);
			await alex.locator("[data-project-attached-count]").click();
			await view.locator("[data-project-context]").waitFor(T);
			// No repository came with the spec: one is added read-only, marked so, and made writable there.
			await section("worktrees").locator("[data-worktrees-state='empty']").waitFor(T);
			await section("worktrees").locator("[data-add-repo]").click();
			await alex.getByRole("menu", { name: "Add a repository" }).getByRole("menuitem", { name: "northport/atlas, read-only" }).click();
			const worktree = section("worktrees").locator("[data-worktree-row='atlas']");
			await worktree.waitFor({ timeout: 60_000 });
			expect(await worktree.getAttribute("data-worktree-mode")).toBe("readonly");
			expect(await worktree.innerText()).toContain("Read-only, on main");
			await worktree.getByRole("button", { name: "Make writable" }).click();
			await section("worktrees").locator("[data-worktree-row='atlas'][data-worktree-mode='worktree']").waitFor({ timeout: 60_000 });
			expect(await worktree.innerText()).toMatch(/northport\/atlas[\s\S]*yard\/[\s\S]*No changes yet[\s\S]*No pull request/);
			// The bar says where the agent will work now.
			await until("the bar names the branch's repository", () => bar.locator("[data-next-text]").innerText(), (text) => text.includes("branch of atlas"));
			// The linked block, with the place it is in.
			const linked = section("context").locator(`[data-context-block='${brief}']`);
			await linked.waitFor(T);
			await keepShot(alex, "impl-project-review");

			// Start work from the bar: what moves it on stays in the bar, while the agent works and once it is done.
			await bar.getByRole("button", { name: "Start work" }).click();
			await view.locator("[data-spec-actions] :is([data-working-bar], [data-done-bar])").first().waitFor({ timeout: 30_000 });
			if (await view.locator("[data-working-bar]").count()) await keepShot(alex, "impl-project-working");
			await alex.locator("[data-view='container'][data-container-status='done']").waitFor({ timeout: 90_000 });
			const doneBar = view.locator("[data-spec-actions] [data-done-bar]");
			await doneBar.waitFor(T);
			await alex.locator("[data-project-attached-count]").click();
			await until("the worktree's changes", () => worktree.innerText(), (text) => /\+\d+ −\d+/.test(text), 30_000);
			expect(await doneBar.locator("[data-primary]").count()).toBe(1);
			await tab("Plan").click();
			await view.locator("[data-project-panel='plan'] [data-spec-editor]").waitFor(T);
			await keepShot(alex, "impl-project-done");

			// Finish: the project leaves for "Done". Its work is not on GitHub, so the bar does not offer closing: the project menu does.
			expect(await alex.locator("[data-next-floating] [data-next-action='close']").count()).toBe(0);
			await alex.locator("[data-project-more] button").click();
			await alex.getByRole("menu", { name: "Project menu" }).locator("[data-project-command='close']").click();
			const confirm = alex.locator("[role='dialog']").filter({ hasText: "Close project" });
			await confirm.getByRole("button", { name: "Close project" }).click();
			// Its work is not on GitHub: closing asks once more.
			await alex.getByRole("button", { name: "Close anyway" }).click({ timeout: 30_000 });

			// From "Closed" on the Projects page: read-only, with Reopen in the header.
			await showProjects(alex);
			const done = alex.locator("[data-view='projects'] [data-closed-section]");
			await done.waitFor(T);
			if ((await done.getAttribute("data-closed-section")) !== "open") await done.click();
			await alex.locator(`[data-view='projects'] [data-closed-row='${project.slug}']`).getByRole("button", { name: "Tidy the asset grid", exact: true }).click();
			const closed = alex.locator("[data-view='container'] [data-container-state='closed']");
			await closed.waitFor(T);
			await until("the archived spec", () => closed.locator("[data-spec-summary-title]").innerText().catch(() => ""), (text) => text.trim() === "Tidy the asset grid", 20_000);
			expect(await closed.locator("[data-project-section='spec'] [data-spec-summary-criteria] li").first().innerText()).toContain("Rows line up");
			await closed.locator(`[data-project-section='context'] [data-context-block='${brief}']`).waitFor(T);
			expect(await closed.locator("[data-project-section='worktrees'] [data-worktree-row='atlas']").innerText()).toContain("worktree removed");
			// Nothing to press but Reopen: no footer, no unlink, no Make writable.
			expect(await alex.locator("[data-view='container'] :is([data-spec-actions], [data-context-unlink], [data-context-add], [data-add-repo])").count()).toBe(0);
			await closed.locator("[data-spec-open]").click();
			const archived = alex.locator("[data-spec-opened] [data-spec-editor][data-spec-source='archive'] .ProseMirror");
			await until("the whole spec, to read", () => archived.innerText().catch(() => ""), (text) => text.includes("Tidy the asset grid") && text.includes("Rows line up"), 20_000);
			expect(await archived.getAttribute("contenteditable")).toBe("false");
			await alex.locator("[data-spec-opened] [data-spec-close]").click();
			await keepShot(alex, "impl-project-closed");

			// Reopen: the project is back, with its worktree and its next step.
			await alex.locator("[data-project-header]").getByRole("button", { name: "Reopen", exact: true }).click();
			await alex.locator("[data-view='container'][data-container-status='done'] [data-spec-actions] [data-done-bar]").waitFor({ timeout: 90_000 });
			await alex.locator("[data-project-attached-count]").click();
			await section("worktrees").locator("[data-worktree-row='atlas'][data-worktree-mode='worktree']").waitFor(T);
			expect((await containers()).some((c) => c.id === project.id)).toBe(true);
			await e2e.api("alex", `/v1/containers/${project.id}?force=true`, { method: "DELETE" }).catch(() => {});
		}),
		360_000,
	);

	test("the spec journey logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
