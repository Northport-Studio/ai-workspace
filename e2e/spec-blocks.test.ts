import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { addOnCanvas, type E2E, startE2E, until } from "./harness.ts";
import { byId, journey, keepShot, openCanvas, selectionOf, showProjects, TOP, WIDE } from "./helpers.ts";

/**
 * Specs as blocks on a board, and the three ways from context to work that start there:
 * "Create spec" on a selection (a spec block joined to each selected block by a thin line), writing in the opened
 * spec (text and a checklist that are still there after a reload), "Write spec" (a project made from the block, which
 * then shows the project's status and opens it, with one spec for both), and "Start work" on a selection (a project
 * with no spec block). The scripted agent completes a board's draft instead of replacing it.
 */
let e2e: E2E;
let alex: Page;
let brief = "";
let thread = "";

type Ctr = { id: string; slug: string; title: string; status: string; flow: string; links: string[]; specBlockId: string | null; sourceSheetId: string | null };
const containers = async () => (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/containers`)).containers;
const T = { timeout: 15_000 };
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFUlEQVR4nGP8z8Dwn4EIwESMolGFAGzbAhHVVrBXAAAAAElFTkSuQmCC";
const bar = (page: Page) => page.locator("[data-canvas-selection-bar]");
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
		"Create spec on a selection: a spec block joined to each selected block by a thin line, opened with those blocks as chips",
		journey("spec-create", () => [alex], async () => {
			before = await containers();
			// Nothing is selected: nothing floats over the board.
			expect(await bar(alex).locator("[data-selection-head]").count()).toBe(0);
			await byId(alex, brief).locator("[data-note-head]").click();
			await alex.keyboard.down("Shift");
			await byId(alex, thread).click({ position: { x: 12, y: 12 } });
			await alex.keyboard.up("Shift");
			await until("two blocks selected", () => selectionOf(alex), (ids) => ids.length === 2);
			expect((await bar(alex).locator("[data-selection-head]").innerText()).trim()).toBe("2 blocks selected");
			// One primary button: Start work. Pin and Create spec beside it; Prototype only once the page can make one.
			expect(await bar(alex).getByRole("button", { name: "Pin", exact: true }).count()).toBe(1);
			expect(await bar(alex).getByRole("button", { name: "Start work" }).count()).toBe(1);

			const blocksBefore = await alex.locator(TOP).count();
			await bar(alex).getByRole("button", { name: "Create spec" }).click();
			await panel(alex).waitFor(T);
			await until("the spec block is on the board", () => alex.locator(TOP).count(), (n) => n === blocksBefore + 1);
			specId = (await alex.locator("[data-spec-pane]").getAttribute("data-spec-pane"))!;
			expect(specId).toMatch(/^blk_/);
			// The two selected blocks are linked: thin lines on the board, chips in the opened spec.
			await until("two thin lines", () => alex.locator("[data-edge='thin']").count(), (n) => n === 2);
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
		"Write spec makes a project whose spec starts as the block's text; the block shows the project's status and opens it, and an edit in either place shows in the other",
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

			// The board stays open; the block names the project's status and offers to open it.
			const block = byId(alex, specId);
			await until("the block mirrors the project", () => block.locator("[data-spec-block]").getAttribute("data-spec-project"), (label) => !!label, 20_000);
			expect(await block.getByRole("button", { name: "Open project" }).count()).toBe(1);
			expect(await block.getByRole("button", { name: "Write spec" }).count()).toBe(0);
			// The agent completes the draft and waits for review: the text written on the board is still the spec.
			await until("the spec is ready for review", containers, (list) => list.find((c) => c.id === project.id)?.status === "draft", 90_000);
			await until("the block says Draft", () => block.locator("[data-spec-block]").getAttribute("data-spec-project"), (label) => label === "Draft", 20_000);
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
			await block.getByRole("button", { name: "Open project" }).click();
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
		"Add, then Spec puts an empty spec on the tab; Start work on a selection asks for one line and makes a project without a spec block",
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
			await bar(alex).getByRole("button", { name: "Start work" }).click();
			const dialog = alex.locator("[data-dialog='create-spec'][data-spec-mode='brief']");
			await dialog.waitFor(T);
			await dialog.locator("[data-spec-brief] input").fill("Tidy the asset grid");
			await dialog.getByRole("button", { name: "Start work" }).click();
			const list = await until("the project without a spec block", containers, (all) => all.some((c) => !known.has(c.id)), 30_000);
			const direct = list.find((c) => !known.has(c.id))!;
			expect([direct.flow, direct.specBlockId]).toEqual(["direct", null]);
			expect(direct.links).toContain(brief);
			await e2e.api("alex", `/v1/containers/${direct.id}?force=true`, { method: "DELETE" }).catch(() => {});
		}),
		120_000,
	);

	test(
		"the project page: Start work in the Spec section, Worktrees and Context listed, no canvas and no action bar; finished, it opens read-only from Done and can be reopened",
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
			await panel(alex).getByRole("button", { name: "Open project" }).click();
			await alex.waitForURL(new RegExp(`/c/${project.slug}`), T);

			// One page of sections. No canvas, no tabs, and the only actions are the Spec section's footer.
			const page = alex.locator("[data-view='container'] [data-project-page]");
			await page.waitFor(T);
			const section = (id: string) => page.locator(`[data-project-section='${id}']`);
			await until("the spec's title", () => section("spec").locator("[data-spec-summary-title]").innerText().catch(() => ""), (text) => text.trim() === "Tidy the asset grid", 20_000);
			expect(await alex.locator("[data-view='container'] :is([data-canvas], [data-view-tabs], [data-container-canvas])").count()).toBe(0);
			expect(await section("spec").locator("[data-spec-summary-criteria] li").first().innerText()).toContain("Rows line up");
			expect(await alex.locator("[data-view='container'] [data-spec-actions]").count()).toBe(1);
			expect(await section("spec").locator("[data-spec-actions]").count()).toBe(1);
			expect((await section("spec").locator("[data-spec-actions] button").allInnerTexts()).map((t) => t.trim())).toEqual(["Discard", "Start work"]);
			// Where it came from: the board tab its spec block is on.
			expect((await section("spec").locator("[data-spec-source]").innerText()).trim()).toMatch(/^From /);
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
			expect((await section("worktrees").locator("[data-list-section-count]").innerText()).trim()).toBe("1 writable");
			// Every attached repository, with its branch and what changed.
			expect(await worktree.innerText()).toMatch(/northport\/atlas[\s\S]*ctr\/[\s\S]*No changes yet[\s\S]*No pull request/);
			// The linked block, with the board it is on.
			const linked = section("context").locator(`[data-context-block='${brief}']`);
			await linked.waitFor(T);
			await until("the block's place", () => linked.innerText(), (text) => /On /.test(text), 20_000);
			// It made nothing yet: that section is not shown.
			expect(await section("made").isVisible()).toBe(false);
			// The header: the title, the status word, and the views it links to.
			expect((await alex.locator("[data-project-header] [data-project-links] [data-view-tab]").evaluateAll((els) => els.map((el) => el.getAttribute("data-view-tab")))).join()).toBe("files,git,terminal,apps");
			await keepShot(alex, "impl-project-review");

			// An address from before the page had sections still leads somewhere sensible.
			await alex.goto(alex.url().replace(/[?#].*$/, "") + "?tab=context");
			await alex.waitForURL(/#context$/, T);
			await alex.goto(alex.url().replace(/[?#].*$/, "") + "?tab=spec");
			await alex.waitForURL(/\?open=spec/, T);
			await alex.locator("[data-spec-opened] [data-spec-editor]").waitFor(T);
			await alex.locator("[data-spec-opened] [data-spec-close]").click();
			await alex.locator("[data-spec-opened]").waitFor({ state: "detached", ...T });

			// Start work, from the Spec section.
			await section("spec").getByRole("button", { name: "Start work" }).click();
			await section("spec").locator("[data-working-bar], [data-done-bar]").first().waitFor({ timeout: 30_000 });
			if (await section("spec").locator("[data-working-bar]").count()) await keepShot(alex, "impl-project-working");
			await alex.locator("[data-view='container'][data-container-status='done']").waitFor({ timeout: 90_000 });
			await section("spec").locator("[data-done-bar]").waitFor(T);
			await until("the worktree's changes", () => worktree.innerText(), (text) => /\+\d+ −\d+/.test(text), 30_000);
			expect(await section("spec").locator("[data-done-bar] [data-primary]").count()).toBe(1);
			await keepShot(alex, "impl-project-done");

			// Finish: the project leaves for "Done".
			await section("spec").locator("[data-done-action='close']").click();
			const confirm = alex.locator("[role='dialog']").filter({ hasText: "Close project" });
			await confirm.getByRole("button", { name: "Close project" }).click();
			// Its work is not on GitHub: closing asks once more.
			await alex.getByRole("button", { name: "Close anyway" }).click({ timeout: 30_000 });
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]", { state: "attached", timeout: 60_000 });

			// From "Done" in the sidebar: the same sections, read-only, with Reopen in the header.
			await showProjects(alex);
			const done = alex.locator("[data-sidebar='left'] [data-closed-section]");
			if ((await done.getAttribute("data-closed-section")) !== "open") await done.click();
			await alex.locator(`[data-sidebar='left'] [data-closed-row='${project.slug}'] button`).first().click();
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

			// Reopen: the project is back, with its worktree and its footer.
			await alex.locator("[data-project-header]").getByRole("button", { name: "Reopen", exact: true }).click();
			await alex.locator("[data-view='container'][data-container-status='done'] [data-project-section='spec'] [data-spec-actions] [data-done-bar]").waitFor({ timeout: 90_000 });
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
