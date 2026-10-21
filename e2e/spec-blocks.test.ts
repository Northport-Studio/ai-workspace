import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { addOnCanvas, type E2E, startE2E, until } from "./harness.ts";
import { barOf, boardRequest, byId, journey, keepShot, openCanvas, requestFromBoard, selectionOf, showProjects, specTab, TOP, WIDE } from "./helpers.ts";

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
		"A selection offers the work composer; a spec block is joined to each block linked to it by a thin line, opened with those blocks as chips",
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
			// primary button (Start work, until another mode is picked). Pin is in the selection's "More" menu.
			const field = boardRequest(alex);
			await field.waitFor(T);
			expect((await alex.locator("[data-board-request] [data-selection-count]").innerText()).trim()).toBe("2 selected");
			expect(await field.locator("[data-composer-chip]").count()).toBe(2);
			expect(await field.locator("[data-composer-mode]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-mode")))).toEqual(["ask", "work", "goal", "prototype", "investigate"]);
			expect(await field.locator("[data-composer-spec-first]").getAttribute("data-composer-spec-first")).toBe("off");
			expect(await field.locator("[data-composer-submit]").innerText()).toMatch(/^Start work/);
			await alex.locator("[data-selection-more]").click();
			expect((await alex.locator("[data-selection-action='pin']").innerText()).trim()).toBe("Pin");
			await alex.keyboard.press("Escape");
			await alex.locator("[data-selection-action='pin']").waitFor({ state: "detached", ...T });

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
			await until("one thin line", () => alex.locator("[data-edge='thin']").count(), (n) => n === 1);
			// Linking goes on until it is cancelled: the next block pressed is linked too.
			if ((await pick.getAttribute("aria-pressed")) !== "true") await pick.click();
			await byId(alex, thread).click({ position: { x: 12, y: 12 } });
			// The two blocks are linked: thin lines on the board, chips in the opened spec.
			await until("two thin lines", () => alex.locator("[data-edge='thin']").count(), (n) => n === 2);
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

			// "x" on a chip unlinks: one thin line less. "Link a block", then a press on the block, links it again.
			await panel(alex).locator(`[data-spec-unlink='${thread}']`).click();
			await until("one thin line", () => alex.locator("[data-edge='thin']").count(), (n) => n === 1);
			await panel(alex).locator("[data-spec-link-add]").click();
			await byId(alex, thread).click({ position: { x: 12, y: 12 } });
			await until("two thin lines again", () => alex.locator("[data-edge='thin']").count(), (n) => n === 2);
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
			expect(await alex.locator("[data-edge='thin']").count()).toBe(2);
		}),
		90_000,
	);

	test(
		"Write spec makes a project whose spec starts as the block's text and opens its page; the block shows the project's status and opens it, and an edit in either place shows in the other",
		journey("spec-project", () => [alex], async () => {
			await panel(alex).getByRole("button", { name: "Write spec" }).click();
			// A confirmation: the linked blocks and the repositories, with their defaults filled in. Nothing else is asked.
			const dialog = alex.locator("[data-dialog='create-spec'][data-spec-mode='block']");
			await dialog.waitFor(T);
			expect(await dialog.locator("[data-spec-instructions]").count()).toBe(0);
			await dialog.getByRole("button", { name: "Write spec" }).click();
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
			await panel(alex).locator("[data-spec-close]").click();
			await panel(alex).waitFor({ state: "detached", ...T });
			// Dragging from the handle on the block's edge to another block links it: one more thin line, one chip.
			const thin = await alex.locator("[data-edge='thin']").count();
			const handle = (await byId(alex, added).locator("[data-spec-connector]").boundingBox())!;
			const target = (await byId(alex, brief).boundingBox())!;
			await alex.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
			await alex.mouse.down();
			await alex.mouse.move(target.x + 40, target.y + 30, { steps: 10 });
			await until("a dashed line follows the pointer", () => alex.locator("[data-edge-pending]").count(), (n) => n === 1);
			await alex.mouse.up();
			await until("one more thin line", () => alex.locator("[data-edge='thin']").count(), (n) => n === thin + 1);
			expect((await byId(alex, added).locator("[data-spec-counts]").innerText()).trim()).toBe("1 linked block");

			const known = new Set((await containers()).map((c) => c.id));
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
			await alex.locator("[data-view='container'][data-project-form='project'] [data-project-cards]").waitFor({ timeout: 30_000 });
			expect(await alex.locator("[data-dialog='create-spec']").count()).toBe(0);
			await toBoard(alex);
			await byId(alex, emptySpec).waitFor({ timeout: 30_000 });
			await e2e.api("alex", `/v1/containers/${direct.id}?force=true`, { method: "DELETE" }).catch(() => {});
		}),
		120_000,
	);

	test(
		"the project page: Start work at the foot of the spec, Worktrees and Context listed, no canvas and no action bar; finished, it opens read-only from Done and can be reopened",
		journey("spec-project-page", () => [alex], async () => {
			// A spec written on the board, then its project. (The journey before left the page on the project it started.)
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`, { waitUntil: "domcontentloaded" });
			await byId(alex, emptySpec).waitFor({ timeout: 30_000 });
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
			const dialog = alex.locator("[data-dialog='create-spec'][data-spec-mode='block']");
			await dialog.waitFor(T);
			await dialog.getByRole("button", { name: "Write spec" }).click();
			const project = (await until("the project", containers, (list) => list.some((c) => !known.has(c.id) && c.specBlockId === emptySpec), 30_000)).find((c) => c.specBlockId === emptySpec)!;
			await until("the spec is ready for review", containers, (list) => list.find((c) => c.id === project.id)?.status === "draft", 90_000);
			// "Write spec" opens the project's page by itself.
			await alex.waitForURL(new RegExp(`/c/${project.slug}`), T);

			// While the spec waits for its review the spec is the page: no canvas, no tabs, no cards, and the only actions
			// are the foot of the page.
			const view = alex.locator("[data-view='container']");
			await alex.locator("[data-view='container'][data-project-form='spec'] [data-spec-page='draft']").waitFor({ timeout: 30_000 });
			const section = (id: string) => alex.locator(`[data-project-section='${id}']`);
			await until("the spec's title", () => alex.locator("[data-project-header] [data-project-title]").innerText().catch(() => ""), (text) => text.trim() === "Tidy the asset grid", 20_000);
			expect((await alex.locator("[data-project-header] [data-status-pill]").innerText()).trim()).toBe("Spec to review");
			expect(await view.locator(":is([data-canvas], [data-view-tabs], [data-container-canvas], [data-project-cards])").count()).toBe(0);
			// The spec's text and its criteria are in the editor, which is the page (the summary with its list is gone).
			await until("the spec in its editor", () => section("spec").locator("[data-spec-pane] [data-spec-editor]").innerText().catch(() => ""), (text) => text.includes("Tidy the asset grid") && text.includes("Rows line up"), 20_000);
			expect(await alex.locator("[data-spec-opened]").count()).toBe(0);
			expect(await view.locator("[data-spec-actions]").count()).toBe(1);
			const foot = view.locator("[data-spec-actions] [data-spec-foot]");
			expect((await foot.locator("button").allInnerTexts()).map((t) => t.trim())).toEqual(["Discard", "Start work"]);
			expect((await foot.locator("[data-spec-foot-text]").innerText()).trim()).toBe("Nothing is built until you start. The agent then works in the project's own files.");
			// (Where it came from, the board its spec block is on, is said in the head of the project page: see below.)

			// Its chat is a fixed column at the right; the tab "Context" of that column lists the repositories and the linked blocks.
			await alex.locator("[data-chat-window][data-chat-pinned]").waitFor(T);
			await specTab(alex, "context");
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
			// Every attached repository, with its branch and what changed. ("1 writable" is beside the Worktrees heading of the project page: see below.)
			expect(await worktree.innerText()).toMatch(/northport\/atlas[\s\S]*ctr\/[\s\S]*No changes yet[\s\S]*No pull request/);
			// The foot says where the agent will work now.
			await until("the foot names the branch's repository", () => foot.locator("[data-spec-foot-text]").innerText(), (text) => text.trim() === "Nothing is built until you start. The agent then works in its own branch of atlas.", 20_000);
			// The linked block, with the board it is on.
			const linked = section("context").locator(`[data-context-block='${brief}']`);
			await linked.waitFor(T);
			await until("the block's place", () => linked.innerText(), (text) => /On /.test(text), 20_000);
			await specTab(alex, "chat");
			// The header: the title, the status word, and the project's menu, which holds the views (the spec's page has no row of links).
			expect(await alex.locator("[data-project-links]").count()).toBe(0);
			await alex.locator("[data-project-header]").getByRole("button", { name: "More" }).click();
			const menu = alex.getByRole("menu", { name: "Project menu" });
			await menu.waitFor(T);
			expect((await menu.getByRole("menuitem").allInnerTexts()).map((t) => t.trim()).slice(0, 4)).toEqual(["Files", "Git", "Apps", "Ports"]);
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", ...T });
			await keepShot(alex, "impl-project-review");

			// An address from before the page had sections still leads somewhere sensible: here the spec is the page,
			// so nothing opens over it.
			const address = alex.url().replace(/[?#].*$/, "");
			await alex.goto(address + "?tab=spec");
			await alex.waitForURL(/\?open=spec/, T);
			await alex.locator("[data-spec-page] [data-spec-pane] [data-spec-editor]").waitFor({ timeout: 30_000 });
			expect(await alex.locator("[data-spec-opened]").count()).toBe(0);

			// Start work, from the foot of the spec: the page becomes the project page, with its cards.
			await alex.locator("[data-spec-foot]").getByRole("button", { name: "Start work" }).click();
			await alex.locator("[data-view='container'][data-project-form='project'] [data-project-cards]").waitFor({ timeout: 30_000 });
			// What moves it on is the strip under the head while the agent works, and in the Git card once it is done.
			await view.locator(":is([data-project-next] [data-working-bar], [data-project-card='git'] [data-done-bar])").first().waitFor({ timeout: 30_000 });
			if (await view.locator("[data-working-bar]").count()) await keepShot(alex, "impl-project-working");
			await alex.locator("[data-view='container'][data-container-status='done']").waitFor({ timeout: 90_000 });
			const doneBar = view.locator("[data-project-card='git'] [data-spec-actions] [data-done-bar]");
			await doneBar.waitFor(T);
			await until("the worktree's changes", () => worktree.innerText(), (text) => /\+\d+ −\d+/.test(text), 30_000);
			expect(await doneBar.locator("[data-primary]").count()).toBe(1);
			expect(await view.locator("[data-spec-actions]").count()).toBe(1);
			// The Criteria card counts the criteria; the Spec card is the way to the whole spec.
			expect(await view.locator("[data-project-card='criteria'] [data-criteria]").getAttribute("data-criteria")).toMatch(/^\d+\/[1-9]\d*$/);
			expect(await view.locator("[data-project-card='spec'] [data-spec-open]").count()).toBe(1);
			// Where it came from: the board its spec block is on, in the head.
			expect(await alex.locator("[data-project-started]").innerText()).toMatch(/on the board /);
			expect((await alex.locator("[data-project-started] [data-spec-source]").innerText()).trim()).toBe("Open the board");
			expect((await section("worktrees").locator("[data-list-section-count]").innerText()).trim()).toBe("1 writable");
			// It made nothing: that section is not shown.
			expect(await section("made").isVisible()).toBe(false);
			// The head: the title, the status word, and the views it links to.
			expect((await alex.locator("[data-project-header] [data-project-links] [data-view-tab]").evaluateAll((els) => els.map((el) => el.getAttribute("data-view-tab")))).join()).toBe("files,git,terminal,apps,ports");
			await keepShot(alex, "impl-project-done");

			// The old addresses on the project page: the Context card, and the spec opened over (or beside) the cards.
			await alex.goto(address + "?tab=context");
			await alex.waitForURL(/#context$/, T);
			await alex.goto(address + "?tab=spec");
			await alex.waitForURL(/\?open=spec/, T);
			await alex.locator("[data-spec-opened] [data-spec-editor]").waitFor({ timeout: 30_000 });
			await alex.locator("[data-spec-opened] [data-spec-close]").click();
			await alex.locator("[data-spec-opened]").waitFor({ state: "detached", ...T });
			await doneBar.waitFor({ timeout: 30_000 });

			// Finish: the project leaves for "Done".
			await doneBar.locator("[data-done-action='close']").click();
			const confirm = alex.locator("[role='dialog']").filter({ hasText: "Close project" });
			await confirm.getByRole("button", { name: "Close project" }).click();
			// Its work is not on GitHub: closing asks once more.
			await alex.getByRole("button", { name: "Close anyway" }).click({ timeout: 30_000 });
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]", { state: "attached", timeout: 60_000 });

			// From "Done" on the Projects page: its sections, read-only, with Reopen in the header.
			await showProjects(alex);
			const done = alex.locator("[data-view='projects'] [data-closed-section]");
			await done.waitFor(T);
			if ((await done.getAttribute("data-closed-section")) !== "open") await done.click();
			await alex.locator(`[data-view='projects'] [data-closed-row='${project.slug}'] button`).first().click();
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
			await alex.locator("[data-view='container'][data-container-status='done'] [data-project-card='git'] [data-spec-actions] [data-done-bar]").waitFor({ timeout: 90_000 });
			await alex.locator("[data-project-section='worktrees'] [data-worktree-row='atlas'][data-worktree-mode='worktree']").waitFor(T);
			expect((await containers()).some((c) => c.id === project.id)).toBe(true);
			await e2e.api("alex", `/v1/containers/${project.id}?force=true`, { method: "DELETE" }).catch(() => {});
		}),
		360_000,
	);

	test("the spec journey logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
