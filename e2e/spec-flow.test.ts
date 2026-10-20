import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until, blockActionNames } from "./harness.ts";
import { boardRequest, boxOf, byId, CANVAS_READY, caretToEnd, closeProjectSpec, gotoProject, journey, newProject, openCanvas, openProjectSpec, projectForm, projectPage, requestFromBoard, selectionAction, setRole, specTab, startFrom, toast, toWorkspaceCanvas, workMode } from "./helpers.ts";

/**
 * A project (a "container" in code, routes and the API) from start to
 * finish, with two people watching: created from a selection, its spec
 * edited together, a block linked and synced back, the agent working to
 * Done, the branch pushed, reviewed, merged, its chat log put on the canvas
 * on request, and the project closed, reopened and deleted. Then the side
 * paths: Stop, a question, failures, the runner going offline, a delete that would lose work, what a
 * viewer may do, a project without a repository, and a project started from
 * a finished one.
 *
 * While its spec is written or reviewed a project's page IS the spec (the
 * request, the editor, Discard and "Start work" at its foot), with the chat
 * and "Context N" as tabs of the column at its right. Once started it is the
 * project page: the stage line, the next step, and the cards Spec, Progress,
 * Context, Changes and Git. There spec.md is read and written in the opened
 * spec ("Open the spec"), which at the size these windows have lies over
 * the cards: it is closed again before a card is pressed.
 *
 * Projects are listed on the Projects page, not in the sidebar: each person
 * keeps a second window on it (`listOf`), where the rows are watched.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let wsUrl: string;
let workspaceId: string;
/** Each person's second window, on the Projects page. */
const lists = new Map<Page, Page>();
const listOf = (page: Page) => lists.get(page) ?? page;
async function toProjects(page: Page) {
	await page.goto(`${wsUrl}/projects`, { waitUntil: "domcontentloaded" });
	await page.locator("[data-view='projects'] [data-projects-list]").waitFor(T);
}

beforeAll(async () => {
	e2e = await startE2E();
	workspaceId = e2e.seeded.workspace!.id;
	wsUrl = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
	alex = await openCanvas(e2e, "alex");
	hannah = await openCanvas(e2e, "hannah");
	for (const page of [alex, hannah]) {
		const list = await page.context().newPage();
		await toProjects(list);
		lists.set(page, list);
	}
	mkdirSync(shots, { recursive: true });
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 20_000 };
const shots = join(import.meta.dir, "..", "test-results", "screenshots", "spec-flow-e2e");
const pages = () => [alex, hannah, ...lists.values()];

interface Ctr {
	id: string;
	slug: string;
	title: string;
	status: string;
	flow: string;
	agentState: string;
	error: string | null;
	chatId: string;
	chatLogBlockId: string | null;
	/** Ids of the workspace blocks linked into it. */
	links: string[];
	closedAt: string | null;
	criteria: { done: number; total: number; open: { text: string; reason: string | null }[]; acceptedAt: string | null };
	repos: { slug: string; commits: number; dirty: number; pushed: boolean; unpushed: number; worktreeRemoved: boolean; pr: { url: string; number: number; state: string; draft: boolean } | null }[];
}
const containerOf = (id: string) => e2e.api<Ctr>("alex", `/v1/containers/${id}`);
const createContainer = (title: string, instructions: string) => e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title, instructions, blockIds: [], repos: [] } });

/** A block drawn on the canvas itself (not a tile inside a container block). */
const top = (page: Page, scope = "[data-canvas-layer]") => page.locator(`${scope} > [data-bid]`);
const note = (page: Page, text: string) => top(page).filter({ has: page.locator(".paper-doc") }).filter({ hasText: text });
/** A project's frame on the workspace canvas, as there used to be. There is none: a project is a row of the Projects page. */
const projectFrames = (page: Page) => top(page).filter({ hasText: "PROJECT" }).filter({ hasText: /(drop|release) to link|PROJECT CANVAS|LINKED FROM THE WORKSPACE/ });
const chatLogBlock = (page: Page, title: string) => top(page).filter({ hasText: "Chat log" }).filter({ hasText: title });
/** A project's row on the Projects page, in that person's second window. */
const row = (page: Page, slug: string) => listOf(page).locator(`[data-view='projects'] [data-container-row='${slug}']`);
/** A project under "Done" on the Projects page (the section has to be unfolded first). */
const closedRow = (page: Page, slug: string) => listOf(page).locator(`[data-view='projects'] [data-closed-row='${slug}']`);
const closedSection = (page: Page) => listOf(page).locator("[data-view='projects'] [data-closed-section]");
/** How many projects the Projects page lists as closed (0 when the section is not there). */
const closedCount = async (page: Page) => Number((await closedSection(page).getAttribute("data-closed-count", { timeout: 500 }).catch(() => "0")) ?? 0);
async function unfoldClosed(page: Page) {
	await closedSection(page).waitFor(T);
	if ((await closedSection(page).getAttribute("data-closed-section")) !== "open") await closedSection(page).click();
}
/** The project's stage (Explore, Draft, Working, Done), as its row's status says. */
const STAGE_NAME: Record<string, string> = { creating: "Explore", draft: "Draft", ready: "Working", done: "Done" };
const stage = async (page: Page, slug: string) => STAGE_NAME[(await row(page, slug).getAttribute("data-status")) ?? ""] ?? "";
/** Where the project's page says it is, on the line under its name: Spec, Work, Review or Merged. */
const stageLine = (page: Page) => page.locator("[data-view='container'] [data-project-stage]").getAttribute("data-project-stage");
const specAction = (page: Page, label: string) => page.locator("[data-spec-actions]").getByRole("button", { name: label, exact: true });
const specEditor = (page: Page) => page.locator("[data-spec-editor]");
/**
 * A section of the project's page: spec, worktrees, context or made. On the spec page Context and Worktrees are in the
 * chat column's "Context N" tab (`showContext` brings them up); on the project page Context is a card.
 */
const section = (page: Page, id: "spec" | "worktrees" | "context" | "made") => page.locator(`[data-project-section='${id}']`);
const card = (page: Page, id: "spec" | "progress" | "criteria" | "app" | "context" | "changes" | "git" | "report") => page.locator(`[data-view='container'] [data-project-card='${id}']`);
/** What the project was given and where it works, whichever form the page has. */
async function showContext(page: Page) {
	await projectPage(page);
	if ((await projectForm(page)) === "spec") await specTab(page, "context");
	await section(page, "context").waitFor(T);
}
/** The row of a linked block under Context (a block has the same id in a project as on its board). */
const contextRow = (page: Page, blockId: string) => section(page, "context").locator(`[data-context-block='${blockId}']`);
/** The project's chat: a fixed column at the right of its page. */
const chatColumn = (page: Page) => page.locator("[data-chat-window][data-chat-pinned]");
/** The spec.md files the runner has written, one per container. */
const specFiles = () => Promise.all([...new Glob("**/spec.md").scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })].map((f) => Bun.file(f).text().catch(() => "")));

/** The container once its agent has finished, with the agent's work committed in its worktree. */
async function finishedWithCommit(id: string): Promise<Ctr> {
	const done = await until("the finished container's numbers", () => containerOf(id), (c) => c.status === "done" && c.agentState !== "running" && c.criteria.total > 0 && c.criteria.done === c.criteria.total && c.repos[0]!.commits + c.repos[0]!.dirty > 0, 60_000);
	expect(done.repos[0]).toMatchObject({ dirty: 0 });
	expect(done.repos[0]!.commits).toBeGreaterThan(0);
	return done;
}

/** Fits the canvas and waits until the view has stopped moving. */
async function fit(page: Page, scope = "[data-view='canvas']") {
	await page.locator(scope).getByRole("button", { name: "Fit" }).click();
	const layer = page.locator(`${scope} [data-canvas-layer]`);
	let last = "";
	await until(
		"the canvas to settle after Fit",
		async () => {
			const now = (await layer.getAttribute("style")) ?? "";
			const same = now === last;
			last = now;
			return same;
		},
		Boolean,
	);
}
/** The project's page with the opened spec put away: on the project page the cards, whose buttons the opened spec would cover. */
async function toPage(page: Page) {
	await closeProjectSpec(page);
	await projectPage(page);
	await section(page, "spec").waitFor(T);
}
/** "Rename" in the project's menu (More in its header), a new title, Enter. */
async function renameProject(page: Page, title: string) {
	await page.locator("[data-project-header]").getByRole("button", { name: "More", exact: true }).click();
	await page.getByRole("menu", { name: "Project menu" }).getByRole("menuitem", { name: "Rename" }).click();
	const field = page.locator("[data-project-header] input[aria-label='Project name']");
	await field.fill(title);
	await field.press("Enter");
	await page.locator("[data-project-header] [data-project-title]").filter({ hasText: title }).waitFor(T);
}
/** The first board, through the sidebar's Workspace row. */
async function boardFromNav(page: Page) {
	await toWorkspaceCanvas(page);
	await page.waitForSelector(CANVAS_READY, T);
}
/** Opens a project's page at its address (where these journeys work). */
async function openContainer(page: Page, slug: string) {
	await gotoProject(e2e, page, slug);
	await toPage(page);
}
async function backToCanvas(page: Page) {
	await page.goto(wsUrl, { waitUntil: "domcontentloaded" });
	await page.waitForSelector(CANVAS_READY, T);
}
/** A row's menu on the Projects page ("Actions for <title>"), in that person's second window. */
async function rowMenu(page: Page, slug: string, title: string) {
	await row(page, slug).hover();
	await row(page, slug).getByRole("button", { name: `Actions for ${title}` }).click();
	return listOf(page).getByRole("menu", { name: `Actions for ${title}` });
}
/** Types a line of its own at the end of the spec, and waits until the runner's spec.md has it (the agent reads the file). */
async function addSpecLine(page: Page, line: string) {
	await openProjectSpec(page);
	const editor = specEditor(page).locator(".ProseMirror");
	// The editor takes focus first (on the spec page nothing has focused it yet), then the caret goes to the end.
	await editor.locator("h1").first().click();
	await caretToEnd(page, editor);
	await page.keyboard.press("Enter");
	await page.keyboard.press("Enter");
	await page.keyboard.type(line);
	await until(`spec.md on the runner has "${line}"`, specFiles, (files) => files.some((f) => f.split("\n").some((l) => l.trim() === line)), 15_000);
}

const TITLE_A = "Add keyboard shortcuts to the asset grid";
const MARK = "EDITED-IN-CONTAINER";
let slugA = "";
let idA = "";
let slugB = "";
let idB = "";

describe("a project from selection to merged pull request, then closed, reopened and deleted", () => {
	test(
		"select blocks, Start with a spec in the board's work composer: the agent drafts spec.md; the project opens as its spec page and shows up for everyone, without a chat-log block",
		journey("spec-create", pages, async () => {
			await note(alex, "Bulk select in the asset library").first().click({ position: { x: 40, y: 12 } });
			await top(alex).filter({ hasText: "support.northport.dev" }).first().click({ position: { x: 30, y: 10 }, modifiers: ["Shift"] });
			// The repository's block is part of the selection: the project gets a worktree of every repository its context names.
			await top(alex).filter({ hasText: "northport/atlas" }).filter({ hasNotText: "support.northport.dev" }).first().click({ position: { x: 30, y: 10 }, modifiers: ["Shift"] });
			// Selecting shows the work composer with what is selected as its context; there is no dialog any more.
			const field = boardRequest(alex);
			await field.waitFor(T);
			await until("three chips", () => field.locator("[data-composer-chip]").count(), (n) => n === 3);
			expect(await alex.locator("[data-board-request] [data-selection-count]").innerText()).toBe("3 selected");
			// A spec is Work with "Create a spec first" on.
			await workMode(field, "spec");
			expect(await field.locator("[data-composer-submit]").innerText()).toMatch(/^Start with a spec/);
			// The field is the chat composer: no format toolbar.
			expect(await field.getByRole("button", { name: "Bold" }).count()).toBe(0);
			expect(await field.locator("[data-composer-model]").innerText()).toContain("Scripted agent");

			// The row says WRITING SPEC from the moment the API answers; the page then moves to the project.
			const writing = listOf(alex).waitForSelector("[data-view='projects'] [data-container-row][data-status='creating']", T);
			await requestFromBoard(alex, "spec", `${TITLE_A}. Cmd+A selects all visible assets and Escape clears the selection. See @Bulk select in the asset library `);
			const rowEl = await writing;
			expect(await rowEl.innerText()).toContain("Writing spec");
			slugA = (await rowEl.getAttribute("data-container-row")) ?? "";
			expect(slugA).not.toBe("");
			// A new project opens on its page, with no dialog on the way.
			await alex.waitForURL(new RegExp(`/c/${slugA}$`), T);
			expect(await alex.locator("[data-dialog]").count()).toBe(0);
			const made = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers/by-slug/${slugA}`);
			idA = made.id;
			expect(made.flow).toBe("spec");
			expect(made.links.length).toBe(3);

			// The other person, on the workspace canvas, gets the row on the Projects page and nothing on the canvas: no frame for the project, and no chat log (that goes on the canvas when someone asks for it).
			await row(hannah, slugA).waitFor(T);
			await fit(hannah);
			expect(await projectFrames(hannah).count()).toBe(0);
			// (A repository block lists the project among its worktrees: that is not a block of the project.)
			expect(await top(hannah).filter({ hasText: TITLE_A }).filter({ hasNotText: "Repository" }).count()).toBe(0);
			expect(await row(hannah, slugA).innerText()).not.toContain("CONTAINER");
			expect(await listOf(hannah).locator("[data-view='projects'] [data-projects-lead]").innerText()).toMatch(/^\d+ open/);

			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", T);
			// A drafted spec is the page itself: the request it was written from, then the spec in its editor.
			await alex.locator("[data-view='container'][data-project-form='spec'] [data-spec-page='draft']").waitFor(T);
			expect(await alex.locator("[data-spec-opened], [data-spec-open]").count()).toBe(0);
			await specEditor(alex).locator(".paper-doc h1").filter({ hasText: TITLE_A }).waitFor(T);
			const spec = await specEditor(alex).innerText();
			expect(spec).toContain("Acceptance criteria");
			expect(spec).toContain("Context used");
			expect(await alex.locator("[data-spec-request] [data-spec-request-text]").innerText()).toContain("Cmd+A selects all visible assets");
			expect(await stage(alex, slugA)).toContain("Draft");
			expect(await alex.locator("[data-project-header]").innerText()).toContain(TITLE_A);
			expect(await alex.locator("[data-project-header] [data-status-pill]").innerText()).toBe("Spec to review");
			expect(await row(alex, slugA).innerText()).toContain("Draft");
			// The two selected blocks are the project's context, rows of the chat column's Context tab; its worktree is listed there with its branch.
			await showContext(alex);
			await section(alex, "context").locator("[data-context-block]").filter({ hasText: "Bulk select in the asset library" }).first().waitFor(T);
			await section(alex, "context").locator("[data-context-block]").filter({ hasText: "Support thread #4471" }).first().waitFor(T);
			expect(await section(alex, "worktrees").locator("[data-worktree-row='atlas'] [data-project-row-sub]").innerText()).toContain(`ctr/${slugA}`);
			await specTab(alex, "chat");
			// A project has no board of its own.
			expect(await alex.locator("[data-view='container'] [data-canvas]").count()).toBe(0);
			await until("the project's row says DRAFT for the other person", () => row(hannah, slugA).innerText(), (t) => t.includes("Draft"));
			// The project's header carries its title, and nothing put its conversation on the canvas.
			expect(await alex.locator("[data-project-header] [data-project-title]").innerText()).toBe(TITLE_A);
			expect(await chatLogBlock(hannah, TITLE_A).count()).toBe(0);
			expect((await containerOf(idA)).chatLogBlockId).toBeNull();
		}),
		90_000,
	);

	test(
		"the spec is edited together, and the title follows everywhere",
		journey("spec-edit-together", pages, async () => {
			await hannah.goto(`${wsUrl}/c/${slugA}?open=spec`, { waitUntil: "domcontentloaded" });
			await specEditor(hannah).locator(".paper-doc h1").waitFor(T);
			await openProjectSpec(alex);
			const firstParagraph = (page: Page) => specEditor(page).locator(".paper-doc p").first();
			await caretToEnd(alex, firstParagraph(alex));
			await alex.keyboard.type(" Typed by Alex in the spec.");
			await specEditor(hannah).filter({ hasText: "Typed by Alex in the spec." }).waitFor(T);
			await caretToEnd(hannah, firstParagraph(hannah));
			await hannah.keyboard.type(" Hannah agrees.");
			await specEditor(alex).filter({ hasText: "Hannah agrees." }).waitFor(T);
			// Both edits are in the file the agent will read.
			await until("spec.md on the runner has both edits", specFiles, (files) => files.some((f) => f.includes("Typed by Alex in the spec.") && f.includes("Hannah agrees.")), 15_000);

			await renameProject(alex, "Keyboard shortcuts for the asset grid");
			await row(hannah, slugA).filter({ hasText: "Keyboard shortcuts for the asset grid" }).waitFor(T);
			await until("the header follows", () => hannah.locator("[data-project-header]").innerText(), (t) => t.includes("Keyboard shortcuts for the asset grid"));
			await renameProject(alex, TITLE_A);
			await row(hannah, slugA).filter({ hasText: TITLE_A }).waitFor(T);
			await closeProjectSpec(alex);
		}),
		60_000,
	);

	test(
		"a block added with Add from a board is linked without moving; edited in the project it reads Edited here until it is sent to the board; Discard drops later edits",
		journey("spec-link-sync", pages, async () => {
			// The project's page has no "Back to the workspace": the sidebar goes there.
			expect(await alex.getByRole("button", { name: "Back to the workspace" }).count()).toBe(0);
			// (Projects are not rows of the sidebar any more, so nothing is dropped on one: a block is added from the project's page.)
			await backToCanvas(hannah);
			await fit(hannah);
			const source = note(hannah, "Open questions").first();
			const sourceId = (await source.getAttribute("data-bid"))!;
			const from = await boxOf(source);

			await showContext(alex);
			await section(alex, "context").locator("[data-context-add]").click();
			const picker = alex.locator("[data-dialog='context-picker']");
			await picker.waitFor(T);
			// What the project already links is marked, and cannot be picked twice.
			await picker.locator(`[data-pick-block='${e2e.seeded.blocks!.brief}'][data-linked]`).waitFor(T);
			await picker.locator(`[data-pick-block='${sourceId}']`).click();
			await picker.locator(`[data-pick-block='${sourceId}'][data-picked]`).waitFor(T);
			expect((await picker.locator("[data-picker-confirm] button").innerText()).trim()).toBe("Add 1 block");
			await picker.locator("[data-picker-confirm] button").click();
			await toast(alex, "Added 1 block to the project").waitFor(T);
			await picker.waitFor({ state: "detached", ...T });
			await until("the project links the note", () => containerOf(idA), (c) => c.links.includes(sourceId));
			await note(hannah, "Open questions").filter({ hasText: "In 1 project" }).first().waitFor(T);
			// Linking keeps the block where it was.
			const after = await boxOf(note(hannah, "Open questions").first());
			expect(Math.abs(after.x - from.x)).toBeLessThan(2);
			expect(Math.abs(after.y - from.y)).toBeLessThan(2);

			// The linked note is a row under Context, with where it is on the boards and a way to take it out again.
			const linked = contextRow(alex, sourceId);
			await linked.waitFor(T);
			expect(await linked.locator("[data-project-row-kind]").innerText()).toBe("Note");
			expect(await linked.locator("[data-project-row-title]").innerText()).toContain("Open questions");
			expect(await linked.locator("[data-project-row-sub]").innerText()).toMatch(/^On /);
			expect(await linked.locator("[data-context-unlink]").getByRole("button", { name: /^Remove Open questions.* from the context$/ }).count()).toBe(1);
			expect(await alex.locator("[data-local-edits]").count()).toBe(0);
			const edit = async (text: string) => {
				// A note is written in the window its row opens over the page.
				await linked.locator("[data-project-row-open]").click();
				const pane = alex.locator("[data-expand-pane] [role='dialog']");
				await pane.waitFor(T);
				await caretToEnd(alex, pane.locator(".ProseMirror h2"));
				await alex.keyboard.type(` ${text}`);
				await alex.keyboard.press("Escape");
				await pane.waitFor({ state: "detached", ...T });
			};
			await edit(MARK);
			await linked.filter({ hasText: "Edited here" }).waitFor(T);
			const bar = section(alex, "context").locator("[data-local-edits]");
			await bar.waitFor(T);
			expect(await bar.getAttribute("data-local-edits")).toBe("1");
			expect(await bar.innerText()).toContain("1 block edited here. The board still has the text from before.");

			// The workspace original is untouched until the edit is sent.
			expect(await note(hannah, "Open questions").first().innerText()).not.toContain(MARK);
			await bar.getByRole("button", { name: "Send to the board" }).click();
			await toast(alex, "to the workspace canvas").waitFor(T);
			await note(hannah, MARK).first().waitFor(T);
			await until("the bar goes away", () => alex.locator("[data-local-edits]").count(), (n) => n === 0);
			expect(await linked.innerText()).not.toContain("Edited here");

			// Discard brings the workspace text back.
			await edit("THROWAWAY");
			await alex.locator("[data-local-edits]").waitFor(T);
			await linked.filter({ hasText: "THROWAWAY" }).waitFor(T);
			await alex.locator("[data-local-edits]").getByRole("button", { name: "Discard" }).click();
			await until("the discarded text goes", () => linked.innerText(), (text) => !text.includes("THROWAWAY") && !text.includes("Edited here"));
			expect(await linked.innerText()).toContain(MARK);
			expect(await note(hannah, "Open questions").first().innerText()).not.toContain("THROWAWAY");
			await until("no edits are left to send", () => alex.locator("[data-local-edits]").count(), (n) => n === 0);
			// The chat is a column of the page: it has no button that puts it away.
			await specTab(alex, "chat");
			expect(await chatColumn(alex).getByRole("button", { name: "Minimise chat" }).count()).toBe(0);
		}),
		90_000,
	);

	test(
		"Work: the page becomes the project page, the plan advances, criteria fill, the row says Working, and it ends in Done with commits",
		journey("spec-start-done", pages, async () => {
			await toPage(alex);
			// Everything the page and the project's row show on the way, sampled faster than the scripted agent moves.
			await listOf(alex).evaluate((slug) => {
				const seen = { row: new Set<string>(), source: new Set<string>(), stage: new Set<string>() };
				(window as unknown as { __seen: typeof seen }).__seen = seen;
				const sample = () => {
					seen.row.add(document.querySelector(`[data-container-row="${slug}"]`)?.textContent?.match(/Writing spec|Draft|Working|Done|Needs input/)?.[0] ?? "");
					seen.source.add(document.querySelector(`[data-container-row="${slug}"][data-status="ready"]`)?.getAttribute("data-progress-source") ?? "");
					seen.stage.add(({ creating: "Explore", draft: "Draft", ready: "Working", done: "Done" } as Record<string, string>)[document.querySelector(`[data-container-row="${slug}"]`)?.getAttribute("data-status") ?? ""] ?? "");
				};
				new MutationObserver(sample).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
				setInterval(sample, 10);
			}, slugA);
			await alex.evaluate(() => {
				const seen = { plan: new Set<string>(), criteria: new Set<string>(), agent: new Set<string>(), line: new Set<string>(), steps: new Set<string>(), form: new Set<string>() };
				(window as unknown as { __seen: typeof seen }).__seen = seen;
				const sample = () => {
					// The strip under the stage line counts the plan as everywhere else ("Agent working: 1/4 steps done, 1 in progress: …"); the Spec card counts the criteria.
					const working = document.querySelector("[data-project-next] [data-working-bar]")?.textContent ?? "";
					seen.plan.add(working.match(/(\d+\/\d+) steps done/i)?.[1] ?? "");
					seen.criteria.add(document.querySelector("[data-project-card='criteria'] [data-criteria]")?.getAttribute("data-criteria") ?? "");
					seen.agent.add(working.match(/Agent working:.*\d+\/\d+ steps done/i)?.[0] ?? "");
					seen.line.add(document.querySelector("[data-project-stage]")?.getAttribute("data-project-stage") ?? "");
					seen.steps.add(document.querySelector("[data-project-card='progress']")?.getAttribute("data-plan-steps") ?? "");
					seen.form.add(document.querySelector("[data-view='container']")?.getAttribute("data-project-form") ?? "");
				};
				new MutationObserver(sample).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
				setInterval(sample, 10);
			});
			expect((await alex.locator("[data-spec-foot] [data-spec-foot-text]").innerText()).trim()).toBe("Nothing is built until you start. The agent then works in its own branch of atlas.");
			await specAction(alex, "Start work").click();
			await alex.waitForSelector("[data-view='container'][data-container-status='done']", { timeout: 60_000 });
			const seenRow = await listOf(alex).evaluate(() => {
				const s = (window as unknown as { __seen: Record<string, Set<string>> }).__seen;
				return Object.fromEntries(Object.entries(s).map(([key, set]) => [key, [...set].filter(Boolean)]));
			});
			const seen = await alex.evaluate(() => {
				const s = (window as unknown as { __seen: Record<string, Set<string>> }).__seen;
				return Object.fromEntries(Object.entries(s).map(([key, set]) => [key, [...set].filter(Boolean)]));
			});
			expect(seenRow.row).toContain("Working");
			expect(seenRow.stage).toContain("Working");
			// While it works, the row counts the progress file the scripted agent keeps.
			expect(seenRow.source).toContain("file");
			// The page was the spec, then the project page at Work.
			expect(seen.form).toEqual(["spec", "project"]);
			expect(seen.line).toContain("Work");
			expect(seen.plan!.length).toBeGreaterThanOrEqual(3);
			expect(seen.agent!.length).toBeGreaterThanOrEqual(2);
			// The Progress card counted the plan's steps as they were done.
			expect(seen.steps!.length).toBeGreaterThanOrEqual(3);

			const done = await finishedWithCommit(idA);
			await alex.locator(`[data-criteria='${done.criteria.total}/${done.criteria.total}']`).waitFor(T);
			const criteria = await alex.evaluate(() => [...(window as unknown as { __seen: Record<string, Set<string>> }).__seen.criteria!].filter(Boolean));
			expect(criteria.length).toBeGreaterThanOrEqual(2);
			expect(criteria[0]).toBe(`0/${done.criteria.total}`);
			// The steps the strip counted on the way belong to one plan, and it got to that plan's end.
			const counted = seen.plan!.map((step) => step.split("/").map(Number) as [number, number]);
			const total = Math.max(...counted.map(([, of]) => of));
			expect(total).toBeGreaterThanOrEqual(4);
			// The strip counts the steps done. The last step may end between two samples (the strip goes with it): the one before it was seen in progress at least.
			expect(Math.max(...counted.filter(([, of]) => of === total).map(([at]) => at))).toBeGreaterThanOrEqual(total - 2);
			expect(await stage(alex, slugA)).toContain("Done");
			// Done with commits that are not pushed, the row says where its branch stands rather than "Done".
			expect(await row(alex, slugA).innerText()).toContain("Ready to push");
			// Done with commits that are not pushed: the project is at Review, and the next step is in the Git card.
			await until("the stage line says Review", () => stageLine(alex), (at) => at === "Review");
			expect(await alex.locator("[data-view='container'] [data-project-next]").count()).toBe(0);
			await card(alex, "git").locator("[data-spec-actions]").getByRole("button", { name: "Push branch", exact: true }).waitFor(T);
			// The Criteria card counts every criterion as ticked, and the Progress card every step as done.
			expect(await card(alex, "criteria").locator("[data-criteria]").getAttribute("data-criteria")).toBe(`${done.criteria.total}/${done.criteria.total}`);
			await until("every step of the plan is done", () => card(alex, "progress").getAttribute("data-plan-steps"), (steps) => steps === `${total}/${total}`);
			expect(await card(alex, "progress").locator("[data-plan-row]:not([data-plan-row='done'])").count()).toBe(0);
			// +/− arrive with the fresh numbers, on the worktree's row; the Changes card lists the file the agent wrote.
			await until("additions on the worktree's row", () => section(alex, "worktrees").locator("[data-worktree-row='atlas']").innerText(), (text) => /\+[1-9]\d*/.test(text));
			await card(alex, "changes").locator("[data-changed-file='yard-changes.md']").waitFor(T);
			// The agent ended with a report (`.yard/report.md`): the Report card shows it as it reads, above the cards.
			await card(alex, "report").locator("[data-report-title]").waitFor(T);
			expect(await card(alex, "report").locator("[data-report-body]").innerText()).toMatch(/Summary[\s\S]*What changed[\s\S]*atlas[\s\S]*Checks[\s\S]*For the reviewer/);
			expect(await card(alex, "report").boundingBox().then((box) => box!.y)).toBeLessThan((await card(alex, "spec").boundingBox())!.y);
			// Git, where the review is pushed and merged, comes up with it: above the Spec card, not under the others.
			expect(await card(alex, "git").boundingBox().then((box) => box!.y)).toBeLessThan((await card(alex, "spec").boundingBox())!.y);
			// Rewritten with a picture of the project's own (the agent updates it after a later turn): the card follows, and the picture opens in the lightbox.
			{
				const home = dirname([...new Glob(`**/${slugA}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0]!);
				mkdirSync(join(home, "uploads"), { recursive: true });
				// A 2×1 PNG.
				writeFileSync(join(home, "uploads", "report-bulk-bar.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEklEQVR4nGP8z8Dwn4GBgYEJAA4GAgHgV9lMAAAAAElFTkSuQmCC", "base64"));
				writeFileSync(join(home, ".yard", "report.md"), ["# Bulk select in the asset grid", "", "## Summary", "", "People pick many assets and act on them at once.", "", "## Screenshots", "", "![The bulk bar with three assets selected](uploads/report-bulk-bar.png)", "", "## Checks", "", "- `bun run check`: passed.", "", "<script>document.title = 'owned'</script>", "", "![Somewhere else](https://example.com/away.png)", "", "## Follow-ups", "", "- **Undo for bulk delete**: deleting many assets cannot be undone yet; it needs a trash in `apps/web/src/lib/assets/`.", ""].join("\n"));
				await until("the rewritten report", () => card(alex, "report").locator("[data-report-title]").innerText().catch(() => ""), (title) => title === "Bulk select in the asset grid");
				const picture = card(alex, "report").locator("a[data-chat-image='uploads/report-bulk-bar.png'] img");
				await until("its picture has loaded from the project's directory", () => picture.evaluate((img) => (img as HTMLImageElement).naturalWidth).catch(() => 0), (width) => width === 2);
				// Nothing in a report runs, and it draws no picture from an address of its own.
				expect(await card(alex, "report").locator("script").count()).toBe(0);
				expect(await card(alex, "report").locator("img").count()).toBe(1);
				expect(await alex.title()).not.toBe("owned");
				// The follow-ups the agent left are listed apart from the text, each with a way to start it.
				const followUp = card(alex, "report").locator("[data-report-follow-up='Undo for bulk delete']");
				await followUp.waitFor(T);
				expect(await card(alex, "report").locator("[data-report-body]").innerText()).not.toContain("Undo for bulk delete");
				expect(await followUp.getByRole("button", { name: "New project" }).isVisible()).toBe(true);
				expect(await followUp.getByRole("button", { name: "Continue here" }).isVisible()).toBe(true);
				if (process.env.REPORT_SHOTS) {
					await alex.screenshot({ path: join(process.env.REPORT_SHOTS, "report-desktop.png") });
					await card(alex, "report").screenshot({ path: join(process.env.REPORT_SHOTS, "report-card.png") });
				}
				await picture.click();
				await alex.getByRole("dialog").locator("img").first().waitFor(T);
				if (process.env.REPORT_SHOTS) await alex.screenshot({ path: join(process.env.REPORT_SHOTS, "report-lightbox.png") });
				await alex.keyboard.press("Escape");
				await until("the lightbox is closed", () => alex.getByRole("dialog").count(), (n) => n === 0);
				// The first report went up large beside the project on its board; the rewrite updated that block, it added none.
				const board = await alex.context().newPage();
				await board.goto(wsUrl, { waitUntil: "domcontentloaded" });
				const block = board.locator("[data-report-block]");
				await until("the report block shows the rewritten report", () => block.locator("h3").innerText().catch(() => ""), (title) => title === "Bulk select in the asset grid");
				expect(await block.count()).toBe(1);
				await until("its picture loads", () => block.locator("a[data-chat-image='uploads/report-bulk-bar.png'] img").evaluate((img) => (img as HTMLImageElement).naturalWidth).catch(() => 0), (width) => width === 2);
				if (process.env.REPORT_SHOTS) {
					await board.locator("[data-canvas-topbar]").getByRole("button", { name: "Fit" }).click();
					await board.waitForTimeout(400);
					await board.screenshot({ path: join(process.env.REPORT_SHOTS, "report-block.png") });
					await block.screenshot({ path: join(process.env.REPORT_SHOTS, "report-block-close.png") });
				}
				await board.close();
			}
			// The other person sees it finished too.
			expect(await projectFrames(hannah).count()).toBe(0);
			await until("Ready to push in the other person's list", () => row(hannah, slugA).innerText(), (t) => t.includes("Ready to push"));

			// The scripted agent kept `.yard/progress.md` in two phases: the plan under the opened spec groups its steps. Done, the row counts the criteria.
			for (const page of [alex, hannah]) await row(page, slugA).and(listOf(page).locator("[data-progress-source='criteria'][data-progress='100']")).waitFor(T);
			await card(alex, "progress").locator("[data-plan-open]").click();
			const plan = alex.locator("[data-spec-opened='plan'] [data-project-progress]");
			await plan.waitFor(T);
			expect(await plan.locator("[data-progress-headline]").innerText()).toBe(`All ${total} steps done.`);
			expect(await plan.locator("[data-progress-phase]").count()).toBe(2);
			expect(await plan.locator("[data-progress-phase='2']").innerText()).toMatch(/IMPLEMENT AND VERIFY[\s\S]*[0-9a-f]{7}/i);
			for (const count of await plan.locator("[data-phase-count]").allInnerTexts()) expect(count).toMatch(/^(\d+)\/\1 done$/);
			// The agent ticked the criteria in the document people are looking at: the opened spec has every one checked.
			await until("ticked criteria in the editor", () => specEditor(alex).locator("ul[data-type='taskList'] input[type='checkbox']:checked").count(), (n) => n === done.criteria.total);
			await closeProjectSpec(alex);
		}),
		120_000,
	);

	test(
		"the progress file edited in a terminal moves the project's row for everyone: the same count on the row, the card and the plan, amber when blocked",
		journey("spec-progress-file", pages, async () => {
			const spec = [...new Glob(`**/${slugA}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0]!;
			const file = join(dirname(spec), ".yard", "progress.md");
			const before = readFileSync(file, "utf8");
			// The project changes under the Report card (here its progress): the report shown stays as it is, not read and drawn again.
			const body = card(alex, "report").locator("[data-report-body]");
			await body.evaluate((element) => element.setAttribute("data-e2e-kept", ""));
			let reads = 0;
			const counted = (request: { method(): string; url(): string }) => {
				if (request.method() === "GET" && /\/v1\/containers\/[^/]+\/report$/.test(new URL(request.url()).pathname)) reads += 1;
			};
			alex.on("request", counted);
			try {
				writeFileSync(file, ["---", "state: blocked", "current_phase: 2", "last_action: Which grid gets bulk select?", "---", "", "## Phase 1: Understand", "- [x] 1. Read the spec", "", "## Phase 2: Build", "- [x] 2. Selection state", "- [!] 3. Pick the grid", "- [ ] 4. Run the tests", ""].join("\n"));
				for (const page of [alex, hannah]) {
					const item = row(page, slugA).and(listOf(page).locator("[data-progress-source='file'][data-progress='50'][data-progress-blocked]"));
					await item.waitFor({ timeout: 10_000 });
					expect(await item.locator("[data-progress-text]").innerText()).toBe("2/4 steps done");
					expect(await item.locator("[data-progress-caption]").innerText()).toBe("Pick the grid");
					expect(await item.locator("[data-progress-bar][data-blocked]").count()).toBe(1);
				}
				expect(await body.getAttribute("data-e2e-kept")).toBe("");
				expect(reads).toBe(0);
				// The Progress card marks the step that waits; the plan under the opened spec says where: the step's phase reads Needs input, with a way to answer.
				await card(alex, "progress").locator("[data-plan-row='blocked']").filter({ hasText: "Pick the grid" }).waitFor(T);
				expect(await card(alex, "progress").getAttribute("data-plan-steps")).toBe("2/4");
				await card(alex, "progress").locator("[data-plan-open]").click();
				const plan = alex.locator("[data-spec-opened='plan'] [data-project-progress]");
				await plan.locator("[data-progress-phase='2']").filter({ hasText: "Needs input" }).filter({ hasText: "Pick the grid" }).waitFor(T);
				expect(await plan.locator("[data-progress-headline]").innerText()).toBe("2 of 4 steps done, paused for your answer.");
				expect(await plan.locator("[data-progress-phase='2']").getByRole("button", { name: "Answer" }).count()).toBe(1);
			} finally {
				alex.off("request", counted);
				// Put back what the agent wrote, whatever happened: the next journeys read this project.
				writeFileSync(file, before);
			}
			// Not blocked any more, the done project counts its criteria again.
			await row(alex, slugA).and(listOf(alex).locator("[data-progress-source='criteria']:not([data-progress-blocked])")).waitFor({ timeout: 10_000 });
			await closeProjectSpec(alex);
		}),
		60_000,
	);

	test(
		"the Git view shows the commit and its diff, Files the worktree; then Push → Open PRs → Merge PRs",
		journey("spec-git-prs", pages, async () => {
			// The Git card is the road from here: nothing pushed yet, so Push is the step it is at.
			const ladder = (step: string) => card(alex, "git").locator(`[data-git-ladder] [data-git-step='${step}']`).getAttribute("data-step-state");
			expect([await ladder("push"), await ladder("pr"), await ladder("merge")]).toEqual(["current", "later", "later"]);
			expect(await card(alex, "git").locator("[data-git-branch]").innerText()).toBe(`ctr/${slugA}`);
			await alex.locator("[data-project-links] [data-view-tab='git']").click();
			await alex.waitForURL(/tab=git/, T);
			const worktree = alex.locator("[data-git-view] [data-worktree='atlas']");
			await worktree.locator("[role='listbox']").filter({ hasText: "Implement:" }).waitFor(T);
			const diff = worktree.locator("[data-git-diff]");
			await diff.filter({ hasText: "yard-changes.md" }).waitFor(T);
			// The first changed file opens by itself, with what the agent wrote for each criterion.
			await diff.filter({ hasText: "Existing behaviour is unchanged" }).waitFor(T);
			expect(await diff.getByRole("button", { name: "yard-changes.md" }).getAttribute("aria-expanded")).toBe("true");

			// Files: the container's own files first (spec.md), then the worktree through the switcher.
			await alex.locator("[data-view-tab='files']").click();
			// spec.md, a Markdown file, opens rendered.
			await alex.waitForSelector("[data-file-workbench='container'] [data-workbench-md-preview] .file-md", T);
			expect(await alex.locator("[data-file-workbench] [role='treeitem'][aria-selected='true']").innerText()).toContain("spec.md");
			await alex.locator("[data-view='container'] [role='combobox'], [data-view='container'] button[aria-haspopup='listbox']").first().click();
			await alex.getByRole("option", { name: /atlas/ }).click();
			await alex.waitForURL(/root=atlas/, T);
			await alex.locator("[data-file-workbench='worktree'] [role='treeitem']").filter({ hasText: "yard-changes.md" }).waitFor(T);

			// Back on the project's page, the Git card says what is next.
			await toPage(alex);
			await specAction(alex, "Push branch").waitFor(T);
			// The bar says what comes next, and why the step after it cannot be taken yet.
			const bar = alex.locator("[data-done-bar]");
			expect(await bar.getAttribute("data-done-bar")).toBe("push");
			expect(await bar.innerText()).toContain("atlas has commits that are not on GitHub yet. Push them, then open pull requests.");
			expect(await specAction(alex, "Open PRs").isDisabled()).toBe(true);
			expect(await bar.locator("[data-done-reasons]").innerText()).toContain("Open PRs: push first");
			expect(await specAction(alex, "Close project").isEnabled()).toBe(true);
			expect(await bar.locator("[data-primary]").innerText()).toBe("Push branch");
			await specAction(alex, "Push branch").click();
			await until("the push lands", () => containerOf(idA), (c) => c.repos[0]!.pushed, 60_000);
			await until("Open PRs becomes available", () => specAction(alex, "Open PRs").isDisabled(), (disabled) => !disabled);
			expect(await specAction(alex, "Push branch").isDisabled()).toBe(true);
			expect(await bar.getAttribute("data-done-bar")).toBe("open-prs");
			expect(await bar.locator("[data-done-reasons]").innerText()).toContain("Push branch: everything committed is already on GitHub.");
			expect(await bar.locator("[data-primary]").innerText()).toBe("Open PRs");
			await specAction(alex, "Open PRs").click();
			const link = alex.locator("[data-pr-link='open']");
			await link.waitFor(T);
			await until("the Git card is at Merge", async () => [await ladder("push"), await ladder("pr"), await ladder("merge")].join(), (states) => states === "done,done,current");
			expect(await link.innerText()).toMatch(/atlas #\d+/);
			expect(await link.getAttribute("href")).toContain("/pull/");
			expect(await alex.locator("[data-spec-actions]").innerText()).toContain("PRs open");
			expect((await containerOf(idA)).repos[0]!.pr?.state).toBe("open");
			// The bottom panel's Git rows list the worktree.
			await alex.locator("footer").getByText("Git", { exact: true }).click();
			const gitRow = alex.locator("[data-git-panel] > div").filter({ hasText: "northport/atlas" }).filter({ hasText: TITLE_A });
			await gitRow.waitFor(T);
			// Merging and closing is the main button; merging alone is in its dropdown.
			// Once GitHub has said whether the pull request can be merged ("Checking merge status…" until then).
			await until("the merge button", () => bar.locator("[data-primary]").innerText(), (t) => t === "Merge PRs and finish");
			await bar.locator("[data-done-more='merge-close']").click();
			await alex.getByRole("menu", { name: "More ways to finish" }).getByRole("menuitem", { name: "Merge PRs only" }).click();
			await alex.locator("[role='dialog']").getByRole("button", { name: "Merge PRs", exact: true }).click();
			await alex.locator("[data-pr-link='merged']").waitFor(T);
			// Every step of the Git card is done, and the stage line is at its end.
			await until("the stage line says Merged", () => stageLine(alex), (at) => at === "Merged");
			expect([await ladder("push"), await ladder("pr"), await ladder("merge")]).toEqual(["done", "done", "done"]);
			// Merged: closing is what is left, and it is the main button. Deleting is in the menu.
			await alex.locator("[data-done-bar='merged']").waitFor(T);
			await specAction(alex, "View merged PRs").waitFor(T);
			expect(await bar.locator("[data-primary]").innerText()).toBe("Close project");
			expect(await bar.innerText()).toContain("Close the project to archive it; it can be reopened later.");
			expect(await bar.getByRole("button", { name: /Delete/ }).count()).toBe(0);
			await specAction(alex, "More actions").click();
			await alex.getByRole("menu", { name: "More actions" }).getByRole("menuitem", { name: "Delete project…" }).waitFor(T);
			await alex.keyboard.press("Escape");
			expect((await containerOf(idA)).repos[0]!.pr?.state).toBe("merged");
			// "Delete project worktrees when done": the merge was the moment. The checkout is gone, the project is not.
			await until("the merged checkout is removed", () => containerOf(idA), (c) => c.repos[0]!.worktreeRemoved);
			await until("its row leaves the Git panel", () => gitRow.count(), (n) => n === 0);
			await alex.locator("[data-panel='git'] [aria-label='Close panel']").click();
			// On the workspace canvas the note the project links follows it there: its badge's menu links the merged pull request, in a new tab.
			const pr = (await containerOf(idA)).repos[0]!.pr!;
			await fit(hannah);
			await note(hannah, "Open questions").first().locator("button[data-block-badge]").click();
			const prLink = hannah.getByRole("menu", { name: "Projects" }).locator(`a[data-project-pr='${pr.number}']`);
			await prLink.waitFor(T);
			expect(await prLink.getAttribute("href")).toBe(pr.url);
			expect(await prLink.getAttribute("target")).toBe("_blank");
			expect(await prLink.innerText()).toContain("merged");
			await hannah.keyboard.press("Escape");
		}),
		120_000,
	);

	test(
		"the chat log goes on the canvas when someone asks: from the project's More menu, with Show; asked again it shows the one that is there",
		journey("spec-chat-log", pages, async () => {
			expect(await chatLogBlock(hannah, TITLE_A).count()).toBe(0);
			// The chat's head has no chat-log button: it is in the project page's More menu.
			expect(await alex.locator("[data-sidebar='right'] [data-chat-log-button]").count()).toBe(0);
			const more = alex.locator("[data-project-header]").getByRole("button", { name: "More", exact: true });
			await more.click();
			await alex.getByRole("menu", { name: "Project menu" }).getByRole("menuitem", { name: "Add chat log to the board" }).click();
			// On the project's page the canvas is elsewhere: the toast offers to go there.
			const added = toast(alex, "Chat log added to the workspace canvas");
			await added.waitFor(T);
			// The other person, on the canvas, gets the block with the conversation in it.
			await fit(hannah);
			const log = chatLogBlock(hannah, TITLE_A);
			await log.waitFor(T);
			await until("the chat log's count", () => log.innerText(), (t) => /[1-9]\d* messages?/.test(t));
			const blockId = (await containerOf(idA)).chatLogBlockId;
			expect(blockId).not.toBeNull();
			expect(await log.getAttribute("data-bid")).toBe(blockId);

			await added.getByRole("button", { name: "Show" }).click();
			await alex.waitForURL(new RegExp(`/w/${e2e.seeded.workspace!.slug}$`), T);
			await alex.waitForSelector(CANVAS_READY, T);
			await until("the chat log is selected on the canvas", () => top(alex).evaluateAll((els) => els.filter((el) => el.classList.contains("shadow-selected")).map((el) => el.getAttribute("data-bid"))), (ids) => ids.length === 1 && ids[0] === blockId);

			// From the row's menu on the Projects page the entry now reads "Show…": no second block. That page has no canvas, so its toast offers the way there.
			const menu = await rowMenu(alex, slugA, TITLE_A);
			expect(await menu.getByRole("menuitem").allInnerTexts()).toEqual(["Open project", "Rename", "Show chat log on the board", "Queue for merge", "Close project", "Delete…"]);
			await menu.getByRole("menuitem", { name: "Show chat log on the board" }).click();
			const there = toast(listOf(alex), "The chat log is on the workspace canvas");
			await there.waitFor(T);
			await there.getByRole("button", { name: "Show" }).click();
			await listOf(alex).waitForSelector(CANVAS_READY, T);
			await until("the chat log is selected again", () => top(listOf(alex)).evaluateAll((els) => els.filter((el) => el.classList.contains("shadow-selected")).map((el) => el.getAttribute("data-bid"))), (ids) => ids.length === 1 && ids[0] === blockId);
			expect(await chatLogBlock(alex, TITLE_A).count()).toBe(1);
			await toProjects(listOf(alex));
		}),
		90_000,
	);

	test(
		"Close project: the confirm says what happens; it leaves the Projects page and the canvas for everyone and is listed under Done; its address shows the closed state; Reopen brings it back with its spec",
		journey("spec-close-reopen", pages, async () => {
			await openContainer(alex, slugA);
			await specAction(alex, "Close project").click();
			const confirm = alex.locator("[role='dialog']").filter({ hasText: `Close project "${TITLE_A}"?` });
			await confirm.waitFor(T);
			const says = await confirm.innerText();
			for (const part of ["It moves to Done on the Projects page, where its spec, its context and what it made stay readable and it can be reopened.", "Its worktrees and its box are removed until then."]) expect(says).toContain(part);
			// Two sentences, and a line about GitHub or the agent only when it applies: no essay.
			expect(says).not.toContain("archived, not deleted");
			await confirm.getByRole("button", { name: "Close project" }).click();
			// Whoever closed it is back on the workspace canvas.
			await alex.waitForURL(new RegExp(`/w/${e2e.seeded.workspace!.slug}$`), T);
			await alex.waitForSelector(CANVAS_READY, T);
			await toast(alex, `Closed "${TITLE_A}"`).waitFor(T);
			for (const page of pages()) {
				await until("the row goes", () => row(page, slugA).count(), (n) => n === 0);
				expect(await projectFrames(page).count()).toBe(0);
				// Folded away under the projects: "Done", 1.
				await until("the closed section counts it", () => closedCount(page), (n) => n === 1);
				expect((await closedSection(page).innerText()).replace(/\s+/g, " ")).toContain("Done 1");
				expect(await closedRow(page, slugA).count()).toBe(0);
			}
			// Nothing was deleted: the chat log is still on the canvas, the API lists the project among the closed ones only.
			await fit(alex);
			await chatLogBlock(alex, TITLE_A).waitFor(T);
			const listed = async (query: string) => (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${workspaceId}/containers${query}`)).containers.map((c) => c.id);
			expect(await listed("")).not.toContain(idA);
			expect(await listed("?closed=true")).toContain(idA);
			expect((await containerOf(idA)).closedAt).not.toBeNull();
			// On the runner its directory moved to the archive, spec and all.
			const archived = [...new Glob(`**/.archived/${slugA}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })];
			expect(archived.length).toBe(1);
			expect(await Bun.file(archived[0]!).text()).toContain("Typed by Alex in the spec.");
			// The block that was linked loses its badge; it is still on the canvas, with the synced edit.
			await until("the badge goes", () => note(alex, "Open questions").first().innerText(), (t) => !/IN 1 (PROJECT|CONTAINER)/.test(t));
			expect(await note(alex, "Open questions").first().innerText()).toContain(MARK);

			// Unfolded, the section lists it with what can be done.
			await unfoldClosed(hannah);
			await closedRow(hannah, slugA).waitFor(T);
			expect(await closedRow(hannah, slugA).innerText()).toContain(TITLE_A);
			expect(await closedRow(hannah, slugA).getByRole("button").allInnerTexts()).toEqual([TITLE_A, "Reopen", "Delete forever"]);

			// Its address is a calm finished state, not "does not exist": the same sections to read, and a closed project takes no actions.
			await hannah.goto(`${wsUrl}/c/${slugA}`, { waitUntil: "domcontentloaded" });
			const state = hannah.locator("[data-container-state='closed']");
			await state.waitFor(T);
			expect(await state.locator("[data-closed-note]").innerText()).toContain("This project is finished.");
			expect(await hannah.locator("[data-project-header] [data-project-title]").innerText()).toBe(TITLE_A);
			expect(await hannah.locator("[data-project-header] [data-status-pill='closed']").innerText()).toContain("Finished");
			await state.locator("[data-project-section='spec'] [data-spec-summary-title]").filter({ hasText: TITLE_A }).waitFor(T);
			expect(await hannah.locator("[data-view='container'] [data-spec-actions]").count()).toBe(0);
			expect(await hannah.locator("[data-container-state='missing']").count()).toBe(0);
			// Its report is kept with the project, and its picture is read from the archive.
			await until("the report of the finished project", () => card(hannah, "report").locator("[data-report-title]").innerText().catch(() => ""), (title) => title === "Bulk select in the asset grid");
			await until("its picture, from the archive", () => card(hannah, "report").locator("a[data-chat-image='uploads/report-bulk-bar.png'] img").evaluate((img) => (img as HTMLImageElement).naturalWidth).catch(() => 0), (width) => width === 2);
			if (process.env.REPORT_SHOTS) await hannah.screenshot({ path: join(process.env.REPORT_SHOTS, "report-closed.png") });
			const refused = await fetch(`${e2e.apiUrl}/v1/containers/${idA}/start`, { method: "POST", headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, "content-type": "application/json" }, body: "{}" });
			expect(refused.status).toBe(409);
			expect(((await refused.json()) as { code: string }).code).toBe("container_closed");

			// Reopen: the page becomes the project again, with the spec people wrote, and it is back for everyone.
			await hannah.locator("[data-project-header]").getByRole("button", { name: "Reopen", exact: true }).click();
			await hannah.waitForSelector("[data-view='container'][data-container-status='done']", { timeout: 60_000 });
			await openProjectSpec(hannah);
			await specEditor(hannah).locator(".paper-doc h1").filter({ hasText: TITLE_A }).waitFor(T);
			expect(await specEditor(hannah).innerText()).toContain("Typed by Alex in the spec.");
			await row(alex, slugA).waitFor(T);
			await fit(alex);
			// Back as a row; reopening puts no frame on the canvas either.
			expect(await projectFrames(alex).count()).toBe(0);
			for (const page of pages()) await until("nothing is listed as closed", () => closedCount(page), (n) => n === 0);
			expect((await containerOf(idA)).closedAt).toBeNull();
		}),
		120_000,
	);

	test(
		"Delete… in the row's menu on the Projects page deletes a project for good, after a confirm that points at closing; a chat log that was put on the canvas stays, and the address says the project is gone",
		journey("spec-delete", pages, async () => {
			await backToCanvas(hannah);
			await (await rowMenu(alex, slugA, TITLE_A)).getByRole("menuitem", { name: "Delete…" }).click();
			const confirm = listOf(alex).locator("[role='dialog']").filter({ hasText: `Delete project "${TITLE_A}"?` });
			await confirm.waitFor(T);
			expect(await confirm.innerText()).toContain("This cannot be undone");
			expect(await confirm.innerText()).toContain("To keep it, close it instead");
			await confirm.getByRole("button", { name: "Delete project" }).click();
			await toast(listOf(alex), `Deleted project "${TITLE_A}"`).waitFor(T);
			for (const page of pages()) {
				await until("the row goes", () => row(page, slugA).count(), (n) => n === 0);
				expect(await projectFrames(page).count()).toBe(0);
				// Deleted is not closed: nothing to reopen.
				expect(await closedCount(page)).toBe(0);
			}
			// Its chat log stays on the canvas, marked as deleted, with its messages.
			await fit(alex);
			const log = chatLogBlock(alex, TITLE_A);
			await log.waitFor(T);
			const text = await until("the chat log's count and deleted mark", () => log.innerText(), (t) => /[1-9]\d* messages?/.test(t) && t.includes("deleted"));
			expect(text).not.toContain("No messages yet");
			// Its address now says so.
			await hannah.goto(`${wsUrl}/c/${slugA}`, { waitUntil: "domcontentloaded" });
			await hannah.locator("[data-container-state='missing']").filter({ hasText: "This project does not exist (it may have been deleted)" }).waitFor(T);
			await hannah.getByRole("link", { name: "Back to the workspace" }).click();
			await hannah.waitForSelector(CANVAS_READY, T);
			expect((await fetch(`${e2e.apiUrl}/v1/containers/${idA}`, { headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex } })).status).toBe(404);
		}),
		90_000,
	);
});

describe("the other ways a project can go", () => {
	test(
		"Stop while the agent works returns the project to Draft",
		journey("spec-stop", pages, async () => {
			const created = await createContainer("Slow task", "A task that takes a while, to try Stop.");
			idB = created.id;
			slugB = created.slug;
			await until("the second spec draft", () => containerOf(idB), (c) => c.status === "draft");
			await openContainer(alex, slugB);
			await openProjectSpec(alex);
			await specEditor(alex).locator(".paper-doc h1").waitFor(T);
			await addSpecLine(alex, "@@sleep 20000");
			await closeProjectSpec(alex);
			await specAction(alex, "Start work").click();
			await alex.waitForSelector("[data-view='container'][data-container-status='ready'][data-container-agent='running']", T);
			// The strip under the stage line says the agent works, with Stop.
			await alex.locator("[data-project-next] [data-spec-actions]").filter({ hasText: "Agent working" }).waitFor(T);
			expect(await stageLine(alex)).toBe("Work");
			expect(await stage(alex, slugB)).toContain("Working");
			expect(await row(alex, slugB).innerText()).toContain("Working");
			// The header's status word says it too (the header has no sentence about the agent any more).
			expect(await alex.locator("[data-project-header] [data-status-pill]").innerText()).toBe("Working");

			// On a project's page the bottom panel shows that project's terminal only, and another can be opened next to it.
			await alex.locator("footer").getByRole("button", { name: "Terminal" }).click();
			const tabs = alex.locator("[data-panel='terminal'] [role='tablist'][aria-label='Terminals'] [role='tab']");
			await until("the project's terminal tab", () => tabs.allInnerTexts(), (names) => names.length === 1 && names[0] === slugB);
			await alex.locator(`[data-terminal='${slugB}'] .xterm-rows`).waitFor(T);
			await alex.locator("[data-panel='terminal']").getByRole("button", { name: "New terminal" }).click();
			await until("a second terminal", () => tabs.allInnerTexts(), (names) => names.length === 2 && names[1] === `${slugB} 2`);
			expect(await alex.locator("[data-panel='terminal'] [role='tab'][aria-selected='true']").innerText()).toBe(`${slugB} 2`);
			await alex.locator(`[data-terminal='${slugB}'] .xterm-rows`).waitFor(T);
			// Delete on the focused tab closes it (its × is for the pointer).
			await tabs.filter({ hasText: `${slugB} 2` }).press("Delete");
			await until("one terminal again", () => tabs.allInnerTexts(), (names) => names.length === 1 && names[0] === slugB);
			await alex.locator("[data-panel='terminal'] [aria-label='Close panel']").click();

			// It really is a long turn: still running after all that.
			const midway = await containerOf(idB);
			expect([midway.status, midway.agentState, midway.error]).toEqual(["ready", "running", null]);
			await specAction(alex, "Stop").click();
			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", T);
			// A draft again: the page is the spec, with Start work at its foot.
			await alex.locator("[data-view='container'][data-project-form='spec']").waitFor(T);
			await specAction(alex, "Start work").waitFor(T);
			expect(await stage(alex, slugB)).toContain("Draft");
			expect(await row(alex, slugB).innerText()).toContain("Draft");
			const stopped = await containerOf(idB);
			expect(stopped.status).toBe("draft");
			expect(stopped.agentState).not.toBe("running");
		}),
		90_000,
	);

	test(
		"a question the agent asks while drafting is answered from the chat, and the spec gets written",
		journey("spec-question", pages, async () => {
			const asking = await createContainer("Asking task", "Pick the table.\n@@ask Which table holds assets?|assets|files");
			await until("the question", () => containerOf(asking.id), (c) => c.status === "creating" && c.agentState === "awaiting_input");
			await openContainer(alex, asking.slug);
			// While the spec is being written the page says what is going on in its place.
			await alex.locator("[data-view='container'][data-project-form='spec'] [data-spec-page='creating']").waitFor(T);
			const pane = section(alex, "spec");
			await pane.filter({ hasText: "The agent has a question" }).waitFor(T);
			expect(await pane.innerText()).toContain("Reply in the chat");
			expect(await alex.locator("[data-project-header] [data-status-pill]").innerText()).toContain("Needs input");
			expect(await row(alex, asking.slug).innerText()).toContain("Needs input");
			expect(await pane.getByRole("button", { name: "Start work" }).count()).toBe(0);

			// The chat beside it is the container's, with the question as a form.
			await chatColumn(alex).locator(`[data-sidebar='right'][data-chat-id='${asking.chatId}']`).waitFor(T);
			expect(await alex.locator("[data-sidebar='right'] [data-chat-band]").getAttribute("data-chat-band")).toBe("project");
			expect(await alex.locator("[data-sidebar='right'] [data-chat-scope]").getAttribute("title")).toBe("Asking task");
			const card = alex.locator("[data-sidebar='right'] [data-chat-questions='open']");
			await card.waitFor(T);
			expect(await card.innerText()).toContain("Which table holds assets?");
			await card.locator("[role='radio'] >> text=assets").click();
			await card.locator("button:text-is('Submit')").click();
			await alex.waitForSelector("[data-sidebar='right'] [data-chat-message='user'] >> text=**Which table holds assets?**", T);

			// With the answer the agent finishes the draft.
			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", { timeout: 30_000 });
			await openProjectSpec(alex);
			await specEditor(alex).locator(".paper-doc h1").waitFor(T);
			expect(await specEditor(alex).innerText()).toContain("Acceptance criteria");
			await closeProjectSpec(alex);
			await specAction(alex, "Start work").waitFor(T);
			await until("the row says DRAFT", () => row(alex, asking.slug).innerText(), (t) => t.includes("Draft") && !t.includes("Needs input"));
			const answered = await containerOf(asking.id);
			expect(answered.status).toBe("draft");
			expect(answered.agentState).not.toBe("awaiting_input");
			await e2e.api("alex", `/v1/containers/${asking.id}?force=true`, { method: "DELETE" });
			await until("its row goes", () => row(alex, asking.slug).count(), (n) => n === 0);
		}),
		90_000,
	);

	test(
		"a run that leaves a criterion open reads 1 criterion open, says why, and can be continued or accepted",
		journey("spec-open-criteria", pages, async () => {
			// The scripted agent cannot verify a criterion that asks for a "manual check": it leaves it open, with a reason.
			const created = await createContainer("Wording check", "A manual check of the wording. Tidy the copy.");
			await until("the draft", () => containerOf(created.id), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			await openContainer(alex, created.slug);
			await specEditor(alex).locator(".paper-doc h1").waitFor(T);
			await specAction(alex, "Start work").click();
			const done = await until("done with one criterion open", () => containerOf(created.id), (c) => c.status === "done" && c.agentState !== "running" && c.criteria.total === 3 && c.criteria.done === 2, 60_000);
			expect(done.criteria.open).toMatchObject([{ text: "A manual check of the wording works as described", reason: "a person has to check this by hand" }]);
			expect(done.criteria.acceptedAt).toBeNull();

			// Amber "1 criterion open" wherever the project is shown, never plain DONE, with progress that says what it counts.
			await until("the row says 1 criterion open", () => row(alex, created.slug).innerText(), (t) => t.includes("1 criterion open") && t.includes("2/3 criteria"));
			expect(await row(alex, created.slug).locator("[data-status-label]").innerText()).toBe("1 criterion open");
			expect(await row(alex, created.slug).locator("[data-progress-text]").getAttribute("title")).toBe("2 of 3 acceptance criteria ticked");
			await alex.locator("[data-status-pill='done_open']").filter({ hasText: "1 criterion open" }).waitFor(T);
			await until("Hannah's row says it too", () => row(hannah, created.slug).innerText(), (t) => t.includes("1 criterion open"));
			// The notification names the open criterion.
			const { notifications } = await e2e.api<{ notifications: { title: string; body: string }[] }>("alex", "/v1/notifications");
			const told = notifications.find((n) => n.title.startsWith("“Wording check” finished"));
			expect(told?.title).toBe("“Wording check” finished · 2/3 · 1 criterion open");
			expect(notifications.some((n) => n.title.startsWith("“Wording check” is done"))).toBe(false);
			expect(told?.body).toContain("“A manual check of the wording works as described” (a person has to check this by hand)");

			// The chat says so too, with nothing pushed automatically.
			await alex.locator("[data-sidebar='right'] [data-chat-message='system']").filter({ hasText: "The agent finished with 1 of 3 criteria still open: “A manual check of the wording works as described” (a person has to check this by hand). Continue working, or accept as is." }).waitFor(T);

			// The Git card lists it with the agent's reason, and offers the two ways on.
			const card = alex.locator("[data-project-card='git'] [data-open-criteria='1']");
			await card.waitFor(T);
			expect(await card.locator("[data-open-criterion]").innerText()).toContain("A manual check of the wording works as described");
			expect(await card.locator("[data-open-reason]").innerText()).toBe("Open: a person has to check this by hand");

			// Continue working: the agent is told which criteria are open, and the project reads WORKING while it runs.
			await listOf(alex).evaluate((slug) => {
				const seen = new Set<string>();
				(window as unknown as { __labels: Set<string> }).__labels = seen;
				const sample = () => seen.add(document.querySelector(`[data-container-row="${slug}"] [data-status-label]`)?.textContent ?? "");
				new MutationObserver(sample).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
				setInterval(sample, 10);
			}, created.slug);
			await card.getByRole("button", { name: "Continue working" }).click();
			await alex.waitForSelector("[data-sidebar='right'] [data-chat-message='user'] >> text=Work on the acceptance criteria that are still open", T);
			await until("done again, still with it open", () => containerOf(created.id), (c) => c.status === "done" && c.agentState !== "running" && c.criteria.done === 2, 60_000);
			expect(await listOf(alex).evaluate(() => [...(window as unknown as { __labels: Set<string> }).__labels])).toContain("Working");
			await until("1 criterion open again", () => row(alex, created.slug).innerText(), (t) => t.includes("1 criterion open"));

			// Accept as is: nothing is ticked, the warning goes and the project reads DONE.
			await card.getByRole("button", { name: "Accept as is" }).click();
			await until("the row says Done", () => row(alex, created.slug).locator("[data-status-label]").innerText(), (t) => t === "Done");
			await until("the card goes", () => alex.locator("[data-open-criteria]").count(), (n) => n === 0);
			const accepted = await containerOf(created.id);
			expect(accepted.criteria.done).toBe(2);
			expect(accepted.criteria.acceptedAt).not.toBeNull();
			await e2e.api("alex", `/v1/containers/${created.id}?force=true`, { method: "DELETE" });
			await until("its row goes", () => row(alex, created.slug).count(), (n) => n === 0);
		}),
		150_000,
	);

	test(
		"with auto-push and auto-PRs on, a criterion left open: the chat says so, the PR is a draft that lists it first, and Accept as is makes it ready",
		journey("spec-draft-prs", pages, async () => {
			const github = e2e.stack.github;
			await e2e.api("alex", `/v1/workspaces/${workspaceId}`, { method: "PATCH", json: { autoApproveSpec: true, autoPush: true, autoOpenPr: true } });
			try {
				const created = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Copy check", instructions: "A manual check of the copy. Tidy the copy.", blockIds: [], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] } });
				// Nobody presses anything: the spec is worked on, pushed, and a pull request opened, as a draft.
				const opened = await until("the pull request", () => containerOf(created.id), (c) => c.repos[0]?.pr?.state === "open", 90_000);
				expect(opened.criteria).toMatchObject({ done: 2, total: 3, acceptedAt: null });
				expect(opened.repos[0]!.pr!.draft).toBe(true);
				await until("the row says 1 criterion open", () => row(alex, created.slug).locator("[data-status-label]").innerText(), (t) => t === "1 criterion open");
				const pull = github.pulls.find((p) => p.number === opened.repos[0]!.pr!.number)!;
				expect(pull.draft).toBe(true);
				expect(pull.body).toStartWith("<!-- yard:criteria -->\n## Open criteria\n");
				expect(pull.body).toContain("- [ ] A manual check of the copy works as described\n  - Open: a person has to check this by hand");

				// The chat warns when the agent finishes, and what was pushed and opened ends naming the open criterion.
				await openContainer(alex, created.slug);
				const sentence = "1 of 3 criteria still open: “A manual check of the copy works as described” (a person has to check this by hand)";
				const system = alex.locator("[data-sidebar='right'] [data-chat-message='system']");
				await system.filter({ hasText: `The agent finished with ${sentence}. Continue working, or accept as is.` }).waitFor(T);
				await system.filter({ hasText: "Opened a draft pull request" }).filter({ hasText: `${sentence}.` }).waitFor(T);
				// The card above the bar says the pull request stays a draft.
				const card = alex.locator("[data-open-criteria='1']");
				await card.waitFor(T);
				// It knows of the pull request once the project's pull requests have loaded, which can be after it shows.
				await until("the card names the draft", () => card.locator("[data-open-criteria-note]").innerText(), (t) => t.includes("Its pull request is a draft until then; Yard marks it ready for review."));

				// Accept as is: the section goes and GitHub is told the draft is ready for review.
				await card.getByRole("button", { name: "Accept as is" }).click();
				await until("GitHub marks it ready", () => github.readied.includes(pull.number), (ready) => ready, 20_000);
				await until("the section goes", () => pull.body, (body) => !body.includes("yard:criteria"), 20_000);
				expect(pull.draft).toBe(false);
				await system.filter({ hasText: "Pull requests marked ready for review: the open criteria were accepted as is" }).waitFor(T);
				// Its pull request is open and ready, so the row says so rather than "Done".
				await until("the row says Ready to merge", () => row(alex, created.slug).locator("[data-status-label]").innerText(), (t) => t === "Ready to merge");
				await e2e.api("alex", `/v1/containers/${created.id}?force=true`, { method: "DELETE" });
			} finally {
				await e2e.api("alex", `/v1/workspaces/${workspaceId}`, { method: "PATCH", json: { autoApproveSpec: false, autoPush: false, autoOpenPr: false } });
			}
		}),
		180_000,
	);

	test(
		"Open PRs with a criterion open asks first, then opens a draft that lists it",
		journey("spec-open-prs-confirm", pages, async () => {
			const github = e2e.stack.github;
			// Pushed by itself, but nobody opens a pull request.
			await e2e.api("alex", `/v1/workspaces/${workspaceId}`, { method: "PATCH", json: { autoApproveSpec: true, autoPush: true, autoOpenPr: false } });
			try {
				const created = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Headline check", instructions: "A manual check of the headline. Tidy the headline.", blockIds: [], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] } });
				await until("done and pushed", () => containerOf(created.id), (c) => c.status === "done" && c.agentState !== "running" && !!c.repos[0]?.pushed && c.repos[0]!.unpushed === 0, 90_000);
				await openContainer(alex, created.slug);
				// The bar is headed with the count, not "Done".
				await until("the bar says 2 of 3 met, 1 open", () => alex.locator("[data-spec-actions]").innerText(), (t) => t.includes("2 of 3 met, 1 open"));
				await until("Open PRs is there", () => specAction(alex, "Open PRs").isDisabled(), (disabled) => !disabled);
				await specAction(alex, "Open PRs").click();
				const dialog = alex.locator("[role='dialog']");
				await dialog.getByText("Open draft pull requests?").waitFor(T);
				expect(await dialog.innerText()).toContain("1 of 3 criteria still open: “A manual check of the headline works as described” (a person has to check this by hand). Pull requests open as drafts");
				await dialog.getByRole("button", { name: "Open draft PRs" }).click();
				const opened = await until("the draft pull request", () => containerOf(created.id), (c) => c.repos[0]?.pr?.state === "open", 30_000);
				expect(opened.repos[0]!.pr!.draft).toBe(true);
				const pull = github.pulls.find((p) => p.number === opened.repos[0]!.pr!.number)!;
				expect(pull.draft).toBe(true);
				expect(pull.body).toStartWith("<!-- yard:criteria -->\n## Open criteria\n");
				expect(pull.body).toContain("- [ ] A manual check of the headline works as described");
				await e2e.api("alex", `/v1/containers/${created.id}?force=true`, { method: "DELETE" });
			} finally {
				await e2e.api("alex", `/v1/workspaces/${workspaceId}`, { method: "PATCH", json: { autoApproveSpec: false, autoPush: false, autoOpenPr: false } });
			}
		}),
		180_000,
	);

	test(
		"a done project with a merge conflict and an open criterion keeps the spec's summary in view above them: both cards start collapsed and open on demand",
		journey("spec-conflict-and-open", pages, async () => {
			// Two projects add the same file in atlas: the first is merged, so the second's pull request conflicts with main.
			const atlas = [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }];
			const doneWithPr = async (title: string, instructions: string) => {
				const made = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title, instructions, blockIds: [], repos: atlas } });
				await until(`${title} drafted`, () => containerOf(made.id), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
				await e2e.api("alex", `/v1/containers/${made.id}/start`, { json: {} });
				await until(`${title} done`, () => containerOf(made.id), (c) => c.status === "done" && c.agentState !== "running" && c.criteria.total === 3 && c.criteria.done >= 2, 60_000);
				await e2e.api("alex", `/v1/containers/${made.id}/push`, { method: "POST" });
				await e2e.api("alex", `/v1/containers/${made.id}/prs`, { json: { allowOpenCriteria: true } });
				return made;
			};
			const rival = await doneWithPr("Rival copy", "Rewrite the empty state copy.");
			const created = await doneWithPr("Layout check", "A manual check of the layout. Tidy the grid.");
			await e2e.api("alex", `/v1/containers/${rival.id}/merge`, { json: { method: "merge" } });
			await until("its pull request conflicts", () => e2e.api<{ repos: { pr: { state: string; mergeable: string } | null }[] }>("alex", `/v1/containers/${created.id}`), (c) => c.repos[0]?.pr?.mergeable === "conflicting", 30_000);
			// The worktree learns of the merged main, so the card can name the file that conflicts.
			const worktree = `scope=worktree&container=${created.slug}&repo=atlas`;
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/git/fetch?${worktree}`, { method: "POST" });
			const { files } = await e2e.api<{ files: string[] }>("alex", `/v1/workspaces/${workspaceId}/git/conflicts?${worktree}`);
			expect(files).toContain("yard-changes.md");

			const check = async (page: Page) => {
				// Both cards are in the Git card, with the next step; the page has one such place.
				const pane = card(page, "git");
				const conflict = pane.locator("[data-conflict-card]");
				const open = pane.locator("[data-open-criteria='1']");
				await conflict.waitFor(T);
				await open.waitFor(T);
				// Both start collapsed, each with its headline and its buttons.
				expect(await conflict.getAttribute("data-expanded")).toBe("false");
				expect(await open.getAttribute("data-expanded")).toBe("false");
				await conflict.getByRole("button", { name: "Resolve with the agent" }).waitFor(T);
				await open.getByRole("button", { name: "Continue working" }).waitFor(T);
				await open.getByRole("button", { name: "Accept as is" }).waitFor(T);
				expect(await open.locator("[data-open-criterion]").count()).toBe(0);
				expect(await page.locator("[data-view='container'] [data-spec-actions]").count()).toBe(1);
				expect(await pane.locator("[data-spec-actions]").locator("[data-conflict-card], [data-open-criteria]").count()).toBe(2);
				// The project's name and what its spec asks for stay in view above them, not under them.
				const title = page.locator("[data-view='container'] [data-project-title]");
				await title.filter({ hasText: "Layout check" }).waitFor(T);
				const goal = card(page, "spec").locator("[data-spec-summary-goal]");
				await goal.waitFor(T);
				const heading = (await goal.boundingBox())!;
				const footerBox = (await pane.locator("[data-spec-actions]").boundingBox())!;
				const window = page.viewportSize()!;
				expect(heading.y).toBeGreaterThanOrEqual(0);
				expect(heading.y).toBeLessThanOrEqual(window.height);
				expect(heading.y).toBeLessThanOrEqual(footerBox.y);
				return { conflict, open };
			};

			// Everything above went through the API: the project is opened afresh, as someone coming to it now would.
			await alex.goto(`${e2e.baseUrl}${e2e.path(`/:org/w/:workspace/c/${created.slug}`)}`, { waitUntil: "domcontentloaded" });
			const { conflict, open } = await check(alex);
			await alex.screenshot({ path: join(shots, "conflict-and-open-desktop.png") });
			// Show criteria opens the list as it always was; it closes again.
			await open.getByRole("button", { name: "Show criteria" }).click();
			await until("the criteria open", () => open.getAttribute("data-expanded"), (v) => v === "true");
			expect(await open.locator("[data-open-criterion]").innerText()).toContain("A manual check of the layout works as described");
			expect(await open.locator("[data-open-reason]").innerText()).toBe("Open: a person has to check this by hand");
			await open.getByRole("button", { name: "Hide criteria" }).click();
			await until("the criteria close", () => open.getAttribute("data-expanded"), (v) => v === "false");
			// Show files lists the file both projects added.
			await conflict.getByRole("button", { name: "Show files" }).click();
			await until("the files open", () => conflict.getAttribute("data-expanded"), (v) => v === "true");
			expect(await conflict.locator("[data-conflict-files]").innerText()).toContain("yard-changes.md");
			await conflict.getByRole("button", { name: "Hide files" }).click();

			const phone = await e2e.open("alex", `/:org/w/:workspace/c/${created.slug}`, { width: 390, height: 844 });
			await check(phone);
			await phone.screenshot({ path: join(shots, "conflict-and-open-mobile.png") });
			await phone.close();

			await backToCanvas(alex);
			for (const id of [rival.id, created.id]) await e2e.api("alex", `/v1/containers/${id}?force=true`, { method: "DELETE" });
		}),
		240_000,
	);

	test(
		"a draft that fails says why and can still be started; a run that fails offers Resume and Back to draft",
		journey("spec-failures", pages, async () => {
			const failing = await createContainer("Failing draft", "Draft this.\n@@fail The model is overloaded");
			await until("the failed draft", () => containerOf(failing.id), (c) => c.status === "draft" && c.agentState === "error");
			await openContainer(alex, failing.slug);
			const pane = section(alex, "spec");
			await pane.filter({ hasText: "The agent stopped before the spec was finished" }).waitFor(T);
			expect(await projectForm(alex)).toBe("spec");
			expect(await pane.innerText()).toContain("The model is overloaded");
			await specAction(alex, "Start work").waitFor(T);

			// A run that fails leaves the container in Working with the error and a way on.
			await openProjectSpec(alex);
			await specEditor(alex).locator(".ProseMirror").click();
			await alex.keyboard.type("@@fail The tests could not be run");
			await until("spec.md on the runner has the line", specFiles, (files) => files.some((f) => f.includes("@@fail The tests could not be run")), 15_000);
			await closeProjectSpec(alex);
			await specAction(alex, "Start work").click();
			// The strip under the stage line says why it stopped, with Resume, Mark done and Back to draft.
			const stopped = alex.locator("[data-project-next] [data-spec-stopped]");
			await stopped.waitFor(T);
			expect(await stopped.innerText()).toContain("The tests could not be run");
			await stopped.getByRole("button", { name: "Resume" }).waitFor(T);
			await stopped.getByRole("button", { name: "Mark done" }).waitFor(T);
			await stopped.getByRole("button", { name: "Back to draft" }).click();
			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", T);
			await e2e.api("alex", `/v1/containers/${failing.id}?force=true`, { method: "DELETE" });
			await until("its row goes", () => row(alex, failing.slug).count(), (n) => n === 0);
		}),
		90_000,
	);

	test(
		"the runner going offline while the agent works: the chat says so and the row reads Failed; Resume in the chat, pressed while the runner is still away, carries the turn on once it is back; Resume on the project page carries it on too",
		journey("spec-runner-offline", pages, async () => {
			const created = await createContainer("Offline task", "A task that takes a while, to lose the runner under.");
			await until("the spec draft", () => containerOf(created.id), (c) => c.status === "draft");
			await openContainer(alex, created.slug);
			await openProjectSpec(alex);
			await specEditor(alex).locator(".paper-doc h1").waitFor(T);
			await addSpecLine(alex, "@@sleep 20000");
			await closeProjectSpec(alex);
			await specAction(alex, "Start work").click();
			await alex.waitForSelector("[data-view='container'][data-container-status='ready'][data-container-agent='running']", T);
			const mine = row(alex, created.slug);
			const label = mine.locator("[data-status-label]");
			const pill = alex.locator("[data-view='container'] [data-status-pill]");
			expect(await label.innerText()).toBe("Working");
			expect(await pill.innerText()).toBe("Working");
			const OFFLINE = "The runner went offline while the agent was working.";
			const chatError = alex.locator("[data-sidebar='right'] [data-chat-error='failed'][data-chat-interrupted]").filter({ hasText: OFFLINE });
			// A runner that stays away is waited for five minutes, and the turn is carried on by itself a few times; this
			// test hook skips both: the turn ends as one Yard no longer carries on by itself.
			const loseTurn = () => e2e.api("alex", `/v1/test/chats/lose-turns?workspace=${workspaceId}`, { method: "POST" });

			await e2e.stack.runner.stop();
			let back = false;
			try {
				await loseTurn();
				// Without a reload: the chat has the reason, and the row, the header and the other person's row say the same.
				await chatError.waitFor(T);
				await mine.and(listOf(alex).locator("[data-agent='error']")).waitFor(T);
				await until("the row says Failed", () => mine.innerText(), (text) => text.includes("Failed") && !text.includes("Working"));
				expect(await label.getAttribute("title")).toBe(OFFLINE);
				expect(await label.locator("[data-status='danger']").count()).toBe(1);
				expect(await label.locator("[data-status='info']").count()).toBe(0);
				await until("the header says Failed", () => pill.innerText(), (text) => text === "Failed");
				expect(await pill.getAttribute("title")).toBe(OFFLINE);
				await until("the other person's row says Failed", () => row(hannah, created.slug).innerText(), (text) => text.includes("Failed") && !text.includes("Working"));
				const failed = await containerOf(created.id);
				expect([failed.status, failed.agentState, failed.error]).toEqual(["ready", "error", OFFLINE]);

				// Resume in the chat while the runner is still away: the continuation waits for it, and nothing is sent again.
				expect(await chatError.locator("[data-chat-resume-hint]").innerText()).toBe("Resume starts when the runner is back.");
				await chatError.locator("[data-chat-resume-turn] button").click();
				// The message keeps saying what happened; the chat is no longer in error, so Resume goes.
				await chatError.locator("[data-chat-resume-turn]").waitFor({ state: "detached", ...T });
				await alex.locator("[data-sidebar='right']").getByText("Carry on after the interruption").waitFor(T);
				await until("the project is no longer in error", () => containerOf(created.id), (c) => c.agentState !== "error");
				// The other person sees the error, but no Resume: it would run on Alex's account.
				expect(await hannah.locator("[data-chat-resume-turn]").count()).toBe(0);

				await e2e.stack.runner.start();
				back = true;
			} finally {
				if (!back) await e2e.stack.runner.start();
			}

			// Back online, the queued continuation starts by itself and the label follows.
			await mine.and(listOf(alex).locator("[data-agent='running']")).waitFor({ timeout: 30_000 });
			await until("the row says Working again", () => label.innerText(), (text) => text === "Working");
			await until("the header says Working again", () => pill.innerText(), (text) => text === "Working");
			await alex.locator("[data-sidebar='right'] [data-chat-message='system']").filter({ hasText: "The agent was interrupted and carries on where it left off." }).first().waitFor(T);

			// Cut off once more: Resume in the strip under the stage line carries the turn on too, rather than starting the work again.
			await loseTurn();
			await chatError.last().locator("[data-chat-resume-turn]").waitFor(T);
			const stopped = alex.locator("[data-spec-stopped]");
			await stopped.getByRole("button", { name: "Resume" }).click();
			await mine.and(listOf(alex).locator("[data-agent='running']")).waitFor(T);
			await until("the row says Working again", () => label.innerText(), (text) => text === "Working");
			expect(await label.locator("[data-status='danger']").count()).toBe(0);
			await until("two continuations, no new start", () => alex.locator("[data-sidebar='right'] [data-chat-message='system']").filter({ hasText: "The agent was interrupted and carries on where it left off." }).count(), (n) => n === 2);
			await e2e.api("alex", `/v1/containers/${created.id}?force=true`, { method: "DELETE" });
			await until("its row goes", () => row(alex, created.slug).count(), (n) => n === 0);
		}),
		150_000,
	);

	test(
		"closing or deleting a project with work that is not on GitHub is refused first, with Close anyway / Delete anyway",
		journey("spec-delete-unpushed", pages, async () => {
			const seeded = e2e.seeded.container!;
			const work = async () => {
				await e2e.api("alex", `/v1/containers/${seeded.id}/start`, { json: {} });
				await until("the agent is at work", () => containerOf(seeded.id), (c) => c.status === "ready" || c.status === "done");
			};
			await work();
			await finishedWithCommit(seeded.id);
			await backToCanvas(alex);
			await fit(alex);
			const list = listOf(alex);
			// Closing would drop the same work with the worktree: it is refused first too, with Close anyway.
			await (await rowMenu(alex, seeded.slug, "Bulk select for assets")).getByRole("menuitem", { name: "Close project" }).click();
			const closing = list.locator("[role='dialog']").filter({ hasText: 'Close project "Bulk select for assets"?' });
			await closing.waitFor(T);
			// The confirm says so up front, in one line under the two sentences.
			expect(await closing.innerText()).toContain("has work that is not on GitHub yet");
			await closing.getByRole("button", { name: "Close project" }).click();
			await closing.getByRole("button", { name: "Close anyway" }).waitFor(T);
			expect(await closing.innerText()).toContain("not on GitHub");
			expect(await row(alex, seeded.slug).count()).toBe(1);
			expect((await containerOf(seeded.id)).closedAt).toBeNull();
			await closing.getByRole("button", { name: "Cancel" }).click();
			await closing.waitFor({ state: "detached", ...T });

			await (await rowMenu(alex, seeded.slug, "Bulk select for assets")).getByRole("menuitem", { name: "Delete…" }).click();
			const confirm = list.locator("[role='dialog']").filter({ hasText: 'Delete project "Bulk select for assets"?' });
			await confirm.getByRole("button", { name: "Delete project" }).click();
			await confirm.getByRole("button", { name: "Delete anyway" }).waitFor(T);
			expect(await confirm.innerText()).toContain("not on GitHub");
			expect(await row(alex, seeded.slug).count()).toBe(1);
			expect((await containerOf(seeded.id)).status).toBe("done");
			await confirm.getByRole("button", { name: "Delete anyway" }).click();
			await until("the forced delete", () => row(alex, seeded.slug).count(), (n) => n === 0);
			expect(await projectFrames(alex).count()).toBe(0);
		}),
		120_000,
	);

	test(
		"a viewer sees the project and watches the agent, with no Start, Stop, Close, Delete or rename",
		journey("spec-viewer", pages, async () => {
			await setRole(e2e, "hannah", "viewer");
			await hannah.goto(`${wsUrl}/c/${slugB}?open=spec`, { waitUntil: "domcontentloaded" });
			await specEditor(hannah).locator(".paper-doc h1").waitFor(T);
			const view = hannah.locator("[data-view='container']");
			const text = await view.innerText();
			expect(text).toContain("Slow task");
			expect(await view.locator("[data-project-header] [data-status-pill]").innerText()).toBe("Spec to review");
			expect(await specEditor(hannah).locator(".ProseMirror").getAttribute("contenteditable")).toBe("false");
			// The page and its Context tab, with nothing in them to press that changes the project: no foot with Start work, nothing to add or remove.
			await showContext(hannah);
			expect(await hannah.locator(":is([data-spec-actions], [data-spec-foot], [data-context-add], [data-context-attach], [data-context-unlink], [data-context-detach], [data-add-repo])").count()).toBe(0);
			for (const label of ["Start work", "Discard", "Stop", "Close project", "More actions", "Push branch", "Continue working"]) expect(await hannah.getByRole("button", { name: label, exact: true }).count()).toBe(0);
			// The spec page keeps its views in the More menu, so a viewer has it too: with the views to read, and nothing that changes the project.
			await view.locator("[data-project-header]").getByRole("button", { name: "More", exact: true }).click();
			expect(await hannah.getByRole("menu", { name: "Project menu" }).getByRole("menuitem").allInnerTexts()).toEqual(["Files", "Git", "Apps", "Ports"]);
			await hannah.keyboard.press("Escape");
			expect(await hannah.locator("input[aria-label='Project name']").count()).toBe(0);
			await specTab(hannah, "chat");
			// Nor may a viewer reach a row's menu.
			expect(await row(hannah, slugB).getByRole("button").count()).toBe(1);

			// While the agent works the viewer watches, without a Stop.
			await e2e.api("alex", `/v1/containers/${idB}/start`, { json: {} });
			await hannah.waitForSelector("[data-view='container'][data-container-status='ready']", T);
			await hannah.locator("[data-spec-actions]").filter({ hasText: "Agent working" }).waitFor(T);
			expect(await view.getByRole("button", { name: "Stop" }).count()).toBe(0);
			await e2e.api("alex", `/v1/containers/${idB}/stop`, { json: {} });
			await hannah.waitForSelector("[data-view='container'][data-container-status='draft']", T);

			// On the workspace canvas the project's row offers a viewer no actions (no Close, no Delete), a block cannot be linked into a project, and Create spec is off.
			await backToCanvas(hannah);
			await fit(hannah);
			await row(hannah, slugB).hover();
			expect(await row(hannah, slugB).getByRole("button", { name: /^(Actions for|Close project|Stop agent)/ }).count()).toBe(0);
			await note(hannah, "Open questions").first().click({ position: { x: 30, y: 6 } });
			const actions = hannah.locator("[aria-label='Block actions']");
			await actions.waitFor(T);
			expect(await blockActionNames(actions)).toEqual(["Expand", "Ask the agent"]);
			expect(await hannah.locator("[data-canvas] [data-selection-action='link']").count()).toBe(0);
			// A viewer starts nothing: selecting shows no work composer, and the Projects page has no "New project".
			expect(await hannah.locator("[data-board-request] [data-composer], [data-view='canvas'] [data-composer='work']").count()).toBe(0);
			expect(await listOf(hannah).locator("[data-view='projects'] [data-new-project]").count()).toBe(0);
			// A badge still follows the block to its projects, but its menu neither links, unlinks nor archives.
			await hannah.keyboard.press("Escape");
			const badged = hannah.locator("[data-canvas-layer] button[data-block-badge]").first();
			if (await badged.count()) {
				await badged.click();
				const menu = hannah.getByRole("menu", { name: "Projects" });
				await menu.waitFor(T);
				expect(await menu.locator("[data-project-open]").count()).toBeGreaterThan(0);
				expect(await menu.locator("[data-project-link], [data-project-unlink], [data-block-archive]").count()).toBe(0);
				await hannah.keyboard.press("Escape");
			}
			// The API agrees.
			for (const path of [`/v1/containers/${idB}/start`, `/v1/containers/${idB}/stop`]) {
				const res = await fetch(`${e2e.apiUrl}${path}`, { method: "POST", headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.hannah, "content-type": "application/json" }, body: "{}" });
				expect([403, 404]).toContain(res.status);
			}
		}),
		90_000,
	);
});

describe("a spec from the pinned blocks alone, and the chat that opens when the agent starts", () => {
	interface Meta {
		id: string;
		type: string;
		parent?: string;
	}
	/** The blocks the runner keeps for a canvas: the workspace home's, or a container directory's. */
	const blocksIn = (dir: string): Meta[] => [...new Glob("*.json").scanSync({ cwd: join(dir, ".yard", "canvas"), absolute: true, dot: true })].map((file) => JSON.parse(readFileSync(file, "utf8")) as Meta);
	const containerDir = (slug: string) => {
		const spec = [...new Glob(`**/${slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0];
		if (!spec) throw new Error(`no directory for the container ${slug}`);
		return dirname(spec);
	};
	/** The bar a phone keeps the chat behind; it says what the agent is doing. */
	const chatBar = (page: Page) => page.locator("[data-chat-window='minimised'] [data-chat-bar]");
	const home = (page: Page) => page.locator("[data-view='home'] [data-composer='work']").first();
	let slugC = "";
	let created: Ctr;

	test(
		"New project with nothing picked starts from the pinned blocks alone: Home's composer says \"and 1 pinned\" (pins are not chips), the project links exactly them, and its chat is beside its page",
		journey("spec-pinned-only", pages, async () => {
			await backToCanvas(alex);
			await fit(alex);
			expect(await alex.locator("[data-board-request]").count()).toBe(0);
			// One block pinned: with nothing selected it is all a new project starts from.
			const pinned = note(alex, "Open questions").first();
			const pinnedId = (await pinned.getAttribute("data-bid"))!;
			await pinned.click({ position: { x: 30, y: 6 } });
			await selectionAction(alex, "pin");
			await byId(alex, pinnedId).locator("[data-pin-marker]").waitFor(T);
			await alex.keyboard.press("Escape");
			await until("nothing is selected", () => alex.locator("[data-board-request]").count(), (n) => n === 0);

			// "New project" on the Projects page goes to Home, where the work composer has no chips: the pinned blocks go with
			// every project, which it says after the chips ("and 1 pinned"). The same composer starts the work right away, or
			// writes a spec first.
			await newProject(alex);
			const field = home(alex);
			await until("the pinned block is the note", async () => ((await field.locator("[data-composer-chips-note]").count()) ? (await field.locator("[data-composer-chips-note]").innerText()).trim() : ""), (text) => text === "and 1 pinned");
			expect(await field.locator("[data-composer-chip]").count()).toBe(0);
			await workMode(field, "work");
			expect(await field.locator("[data-composer-submit]").innerText()).toMatch(/^Start work/);
			await workMode(field, "spec");
			expect(await field.locator("[data-composer-submit]").innerText()).toMatch(/^Start with a spec/);
			// Nothing to send yet: the button waits for the request.
			expect(await field.locator("[data-composer-submit]").isDisabled()).toBe(true);
			await field.locator("[data-composer-text]").fill("Pinned only task. Start from what is pinned.");
			await field.locator("[data-composer-submit]").click();
			await alex.waitForURL(/\/c\/pinned-only-task[^/?]*$/, T);
			slugC = new URL(alex.url()).pathname.split("/").pop()!;
			created = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers/by-slug/${slugC}`);
			// It links the pinned block and nothing else.
			expect(created.links).toEqual([pinnedId]);

			// The agent is drafting: this project's conversation is the column beside its page.
			await chatColumn(alex).locator(`[data-sidebar='right'][data-chat-id='${created.chatId}']`).waitFor(T);
			expect(await alex.locator("[data-sidebar='right'] [data-chat-band]").getAttribute("data-chat-band")).toBe("project");
			expect(await alex.locator("[data-sidebar='right'] [data-chat-scope]").getAttribute("title")).toBe("Pinned only task");
			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", T);

			// On the runner and under Context: the pinned block alone.
			const dir = containerDir(slugC);
			const linked = await until("the container's blocks", () => blocksIn(dir).map((block) => block.id), (ids) => ids.length >= 1);
			expect(linked).toEqual([pinnedId]);
			// The tab counts it; what came from Pinned is one row, "From Pinned"; unfolded, it lists the block, which can be left out.
			await until("the tab counts the pinned block", async () => (await alex.locator("[data-chat-pin-tab='context']").innerText()).trim(), (label) => label === "Context 1");
			await showContext(alex);
			const pins = section(alex, "context").locator("[data-context-pinned='1'][data-context-left-out='0']");
			await pins.waitFor(T);
			expect(await pins.locator("[data-project-row-title]").innerText()).toBe("From Pinned");
			await pins.locator("[data-project-row-open]").click();
			await until("a row for the pinned block", () => section(alex, "context").locator("[data-context-pin]").evaluateAll((els) => els.map((el) => `${el.getAttribute("data-context-pin")}:${el.getAttribute("data-excluded")}`)), (rows) => rows.length === 1 && rows[0] === `${pinnedId}:false`);
			await section(alex, "context").locator(`[data-context-pin='${pinnedId}']`).getByRole("button", { name: "Leave out" }).waitFor(T);
			expect(await section(alex, "context").locator("[data-context-block]").count()).toBe(0);
			await specTab(alex, "chat");

			// Unpinned again for what follows, from another window: this one stays on the new project.
			const canvasPage = await e2e.open("alex", "/:org/w/:workspace");
			try {
				await canvasPage.waitForSelector(CANVAS_READY, T);
				await fit(canvasPage);
				await byId(canvasPage, pinnedId).click({ position: { x: 30, y: 6 } });
				await selectionAction(canvasPage, "pin");
				await until("unpinned", () => byId(canvasPage, pinnedId).locator("[data-pin-marker]").count(), (n) => n === 0);
			} finally {
				await canvasPage.close();
			}
		}),
		90_000,
	);

	test(
		"the project's chat is a column that stays, for whoever starts the work and whoever watches; a phone keeps it behind its bar, which says the agent is working",
		journey("spec-chat-opens", pages, async () => {
			// Someone else is watching the project.
			await hannah.goto(`${wsUrl}/c/${slugC}?open=spec`, { waitUntil: "domcontentloaded" });
			await specEditor(hannah).locator(".paper-doc h1").waitFor(T);
			await openProjectSpec(alex);
			// A turn long enough to look at: the line is written to spec.md the way an agent would, and shows in the editor once it is in the document.
			appendFileSync(join(containerDir(slugC), "spec.md"), "\n@@sleep 20000\n");
			await specEditor(alex).filter({ hasText: "@@sleep 20000" }).waitFor(T);
			await toPage(alex);
			// (The chat cannot be minimised on a project's page any more, so there is nothing to open by itself on a wide window.)
			for (const page of [alex, hannah]) expect(await chatColumn(page).getByRole("button", { name: "Minimise chat" }).count()).toBe(0);

			// From a phone the chat would lie over the page: it stays a bar, and the bar says the agent is working.
			const phone = await e2e.open("alex", `/:org/w/:workspace/c/${slugC}`, { width: 390, height: 844 });
			try {
				await specAction(phone, "Start work").click();
				await phone.waitForSelector("[data-view='container'][data-container-agent='running']", T);
				await chatBar(phone).and(phone.locator("[data-chat-status='running']")).getByRole("button", { name: /is working/ }).waitFor(T);
				expect(await phone.locator("[data-sidebar='right']").count()).toBe(0);
				// Their other window and the person watching have the chat beside the page, with the turn in it.
				for (const page of [alex, hannah]) {
					await page.waitForSelector("[data-view='container'][data-container-agent='running']", T);
					await chatColumn(page).locator(`[data-sidebar='right'][data-chat-id='${created.chatId}'][data-chat-status='running']`).waitFor(T);
				}
				// On the phone the bar opens the chat over the page, with the turn in it.
				await chatBar(phone).getByRole("button", { name: "Open chat" }).click();
				await phone.locator(`[data-chat-sheet] [data-sidebar='right'][data-chat-id='${created.chatId}'][data-chat-status='running']`).waitFor(T);
			} finally {
				await phone.context().close();
			}
			await specAction(alex, "Stop").click();
			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", T);
			await until("the chat is no longer running", () => chatColumn(alex).locator("[data-sidebar='right']").getAttribute("data-chat-status"), (status) => status !== "running");
		}),
		120_000,
	);
});

describe("the spec is a block editor that points at the project's blocks and files", () => {
	const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFUlEQVR4nGP8z8Dwn4EIwESMolGFAGzbAhHVVrBXAAAAAElFTkSuQmCC";
	const doc = (page: Page) => specEditor(page).locator(".ProseMirror");
	/** The blocks of the spec, top to bottom, as short strings: `h2:Goal`, `image:sketch.png`. */
	const outline = (page: Page) =>
		doc(page).evaluate((el) =>
			[...el.children]
				.map((child) => {
					const reference = (child as HTMLElement).dataset.reference;
					if (reference) return `${reference}:${child.textContent?.trim().split("\n")[0]?.slice(0, 24)}`;
					const tag = child.tagName.toLowerCase();
					return `${child.getAttribute("data-type") === "taskList" ? "todo" : tag}:${child.textContent?.trim().slice(0, 24)}`;
				})
				.filter((line) => line !== "p:"),
		);
	const specOf = async (slug: string) => {
		const files = [...new Glob(`**/${slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })];
		return files[0] ? Bun.file(files[0]).text().catch(() => "") : "";
	};
	const loaded = (image: Locator) => image.evaluate((el) => (el as HTMLImageElement).naturalWidth).catch(() => 0);
	/** The handle of the block the pointer is over. */
	async function handleOf(page: Page, target: Locator): Promise<{ x: number; y: number }> {
		const box = await boxOf(target);
		const at = { x: box.x + Math.min(box.width / 2, 60), y: box.y + Math.min(box.height / 2, 9) };
		await page.mouse.move(at.x + 3, at.y + 1);
		await page.mouse.move(at.x, at.y);
		return until(
			"the handle is beside the block",
			async () => {
				const grip = await specEditor(page).locator("[data-block-handle]").boundingBox();
				return grip && grip.y + grip.height > box.y - 2 && grip.y < box.y + Math.max(box.height, 20) ? { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 } : null;
			},
			(grip) => grip !== null,
		) as Promise<{ x: number; y: number }>;
	}
	/** Puts the caret in a new empty line at the end of the spec. */
	async function newLine(page: Page) {
		// The end of a long spec is below the fold of its pane.
		await doc(page).evaluate((el) => {
			for (let box = el.parentElement; box; box = box.parentElement) if (box.scrollHeight > box.clientHeight + 1) box.scrollTop = box.scrollHeight;
		});
		await caretToEnd(page, doc(page));
		await page.keyboard.press("Enter");
		await page.keyboard.press("Enter");
	}

	/** Drops a file from the desktop onto the opened spec at a point: the drop line shows first, where it will go. */
	async function dropFile(page: Page, file: { name: string; type: string; text?: string; base64?: string }, at: { x: number; y: number }) {
		await page.evaluate(
			async ({ file, x, y }) => {
				const data = new DataTransfer();
				const body = file.base64 === undefined ? file.text ?? "" : Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
				data.items.add(new File([body], file.name, { type: file.type }));
				const target = document.elementFromPoint(x, y)!;
				if (!target.closest("[data-spec-editor]")) throw new Error("the drop point is not on the spec");
				const init = { dataTransfer: data, clientX: x, clientY: y, bubbles: true, cancelable: true };
				target.dispatchEvent(new DragEvent("dragenter", init));
				target.dispatchEvent(new DragEvent("dragover", init));
				await new Promise((r) => requestAnimationFrame(() => r(null)));
				if (!document.querySelector("[data-spec-editor] [data-drop-line]")) throw new Error("no drop line while files are over the spec");
				target.dispatchEvent(new DragEvent("drop", init));
			},
			{ file, x: at.x, y: at.y },
		);
	}

	let slug = "";
	let briefId = "";
	/** The id of a note on the workspace canvas, by its title, as the runner has it. */
	async function idOfWorkspaceNote(title: string): Promise<string> {
		for (const path of new Glob("**/canvas/blk_*.md").scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })) {
			if ((await Bun.file(path).text().catch(() => "")).includes(title)) return path.split("/").pop()!.replace(/\.md$/, "");
		}
		throw new Error(`no note called "${title}" on the runner`);
	}

	test(
		"blocks of the spec are reordered by their handle; the runner's spec.md follows",
		journey("spec-blocks-reorder", pages, async () => {
			await setRole(e2e, "hannah", "editor");
			briefId = e2e.seeded.blocks!.brief;
			const created = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, {
				json: { title: "Spec with references", instructions: "Spec with references. Point at the sketch and the repository.", blockIds: [briefId], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] },
			});
			slug = created.slug;
			await until("the spec is drafted", () => containerOf(created.id), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			await alex.goto(`${wsUrl}/c/${slug}?open=spec`, { waitUntil: "domcontentloaded" });
			await doc(alex).locator("h1").waitFor(T);
			const before = await outline(alex);
			expect(before.slice(0, 3).map((line) => line.split(":")[0])).toEqual(["h1", "h2", "p"]);

			// The Goal heading is dragged by its handle to below its paragraph: a line shows where it will go.
			const grip = await handleOf(alex, doc(alex).locator("h2").first());
			const paragraph = await boxOf(doc(alex).locator(":scope > p").first());
			await alex.mouse.move(grip.x, grip.y);
			await alex.mouse.down();
			await alex.mouse.move(grip.x + 4, grip.y + 6, { steps: 2 });
			await alex.mouse.move(paragraph.x + 60, paragraph.y + paragraph.height - 2, { steps: 10 });
			await specEditor(alex).locator("[data-drop-line]").waitFor(T);
			await alex.locator("[data-block-ghost]").waitFor(T);
			await alex.mouse.up();
			const want = [before[0]!, before[2]!, before[1]!, ...before.slice(3)];
			await until("the heading is below its paragraph", () => outline(alex), (got) => JSON.stringify(got) === JSON.stringify(want));
			expect(await specEditor(alex).locator("[data-drop-line]").count()).toBe(0);
			await until("spec.md on the runner has the new order", () => specOf(slug), (text) => /^# .+\n\n(?!## Goal).+\n\n## Goal\n/.test(text), 15_000);

			// The menu on the handle moves it back.
			const again = await handleOf(alex, doc(alex).locator("h2").first());
			await alex.mouse.click(again.x, again.y);
			const menu = alex.getByRole("menu", { name: "Block options" });
			await menu.getByRole("menuitem", { name: "Move up" }).click();
			await until("the heading is back above its paragraph", () => outline(alex), (got) => JSON.stringify(got) === JSON.stringify(before));
			// The spec's menu offers what a block editor does, and what a spec adds to it.
			const third = await handleOf(alex, doc(alex).locator("h2").first());
			await alex.mouse.click(third.x, third.y);
			await menu.getByRole("menuitem", { name: "Duplicate" }).waitFor(T);
			const items = await menu.getByRole("menuitem").allInnerTexts();
			for (const label of ["Duplicate", "Move up", "Move down", "Delete", "Reference a block below…", "Mention a repository below…"]) expect(items.some((item) => item.includes(label))).toBe(true);
			expect(items.some((item) => item.startsWith("Turn into"))).toBe(true);
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", timeout: 5000 });
		}),
		120_000,
	);

	test(
		"an image dropped into the spec is uploaded and referenced, and a block of the project is referenced from the block menu; spec.md has both references, they survive a reload, and a referenced note opens when pressed",
		journey("spec-reference-drag", pages, async () => {
			// A project has no board of its own any more, so nothing is dragged from one into its spec: a block dragged from a
			// canvas into a text (referenced, not moved) is covered on a board in notes.test.ts. What the spec of a project
			// still takes is checked here: a picture from the desktop, and the blocks the project links.
			await openProjectSpec(alex);
			// The caret in the title: nothing selected in the spec, so no formatting bubble lies over it.
			await doc(alex).locator("h1").click();
			// The note the project links is the one thing in its context: the chat column's tab counts it.
			const contextTab = async () => (await alex.locator("[data-chat-pin-tab='context']").innerText()).trim();
			await until("the tab counts the linked note", contextTab, (label) => label === "Context 1");

			// A picture dropped above the second heading: the drop line shows between two blocks; let go, a reference is there.
			await doc(alex).locator("h2").nth(1).scrollIntoViewIfNeeded();
			const target = await boxOf(doc(alex).locator("h2").nth(1));
			await dropFile(alex, { name: "grid-sketch.png", type: "image/png", base64: PNG }, { x: target.x + 40, y: target.y + 2 });
			const card = doc(alex).locator(":scope > [data-reference='image']");
			await card.waitFor(T);
			expect(await card.getAttribute("data-target")).toMatch(/^uploads\/.*grid-sketch\.png$/);
			await until("the reference shows the picture", () => loaded(card.locator("img")), (width) => width > 0, 15_000);
			const lines = await outline(alex);
			const at = lines.findIndex((line) => line.startsWith("image:"));
			expect(lines[at + 1]).toMatch(/^h2:/);
			expect(await specEditor(alex).locator("[data-drop-line]").count()).toBe(0);
			// The picture is one of the project's files (Files, under uploads/), not a block: the Context section lists what it did.
			const uploaded = () => [...new Glob(`**/${slug}/uploads/*grid-sketch.png`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })];
			await until("the picture is in the project's uploads", async () => uploaded().length, (count) => count === 1, 15_000);
			expect(await contextTab()).toBe("Context 1");

			// The agent reads the reference as a line of plain text.
			const path = (await card.getAttribute("data-target"))!;
			const line = `[[image:${path}]](grid-sketch.png)`;
			await until("spec.md on the runner has the reference line", () => specOf(slug), (text) => text.split("\n").includes(line), 15_000);

			// A note the project links is referenced by its id, from the block menu, and shows its kind and title.
			const grip = await handleOf(alex, doc(alex).locator("h2").nth(1));
			await alex.mouse.click(grip.x, grip.y);
			await alex.getByRole("menu", { name: "Block options" }).getByRole("menuitem", { name: "Reference a block below…" }).click();
			const blocks = alex.locator("[data-reference-menu='block']");
			await blocks.getByRole("combobox").fill("Bulk select in");
			await blocks.getByRole("option", { name: /Bulk select in the asset library/ }).click();
			const noteCard = doc(alex).locator(`:scope > [data-reference='block'][data-target='${briefId}']`);
			await noteCard.waitFor(T);
			expect(await noteCard.innerText()).toContain("Bulk select in the asset library");
			expect(await noteCard.innerText()).toContain("Note");
			// Referencing it neither moved nor copied it: still the one row.
			expect(await contextTab()).toBe("Context 1");
			await showContext(alex);
			expect(await contextRow(alex, briefId).count()).toBe(1);
			await specTab(alex, "chat");
			await until("spec.md has the block reference", () => specOf(slug), (text) => text.includes(`[[block:${briefId}]](Bulk select in the asset library)`), 15_000);

			// After a reload both are still references, and the picture still shows.
			// (A spec that waits for its review is the page itself.)
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.locator("[data-spec-page] [data-spec-pane]").waitFor(T);
			await doc(alex).locator(":scope > [data-reference='image']").waitFor(T);
			await until("the picture shows after the reload", () => loaded(doc(alex).locator(":scope > [data-reference='image'] img")), (width) => width > 0, 15_000);
			expect(await doc(alex).locator(`:scope > [data-reference='block'][data-target='${briefId}']`).innerText()).toContain("Bulk select in the asset library");
			expect(uploaded().length).toBe(1);

			// Pressing the reference to the note opens the note.
			await doc(alex).locator(`:scope > [data-reference='block'][data-target='${briefId}'] [data-reference-card]`).click();
			await alex.locator("[data-expand-pane] [data-expand-close]").first().waitFor(T);
			await alex.keyboard.press("Escape");
			// Esc closes the note alone: the spec it was opened from is still there.
			await alex.locator("[data-expand-pane]").waitFor({ state: "detached", ...T });
			expect(await alex.locator("[data-spec-page] [data-spec-pane]").count()).toBe(1);
		}),
		120_000,
	);

	test(
		"a repository is mentioned from the slash menu and a block with @; a dropped file is uploaded and referenced; a workspace block is linked when referenced; a reference whose block is gone says so",
		journey("spec-reference-mention", pages, async () => {
			await openProjectSpec(alex);
			await newLine(alex);
			await alex.keyboard.type("/mention");
			const slash = alex.locator("[data-slash-menu]");
			await slash.getByRole("option", { name: "Mention a repository…" }).waitFor(T);
			await alex.keyboard.press("Enter");
			const picker = alex.locator("[data-reference-menu='repo']");
			await picker.getByRole("option", { name: /northport\/atlas/ }).waitFor(T);
			await alex.keyboard.type("atl");
			await alex.keyboard.press("Enter");
			const mention = doc(alex).locator("p [data-reference='repo'][data-target='atlas']");
			await mention.waitFor(T);
			expect(await mention.innerText()).toContain("northport/atlas");
			// The caret is after it: the sentence goes on.
			await alex.keyboard.type("gets the bar, as in @");
			const any = alex.locator("[data-reference-menu='any']");
			await any.getByRole("option", { name: /Bulk select in the asset library/ }).waitFor(T);
			await alex.keyboard.type("Bulk select in");
			await alex.keyboard.press("Enter");
			await doc(alex).locator(`p [data-reference='block'][data-target='${briefId}']`).waitFor(T);
			await alex.keyboard.type("for now.");
			const line = `[[repo:atlas]](northport/atlas) gets the bar, as in [[block:${briefId}]](Bulk select in the asset library) for now.`;
			await until("spec.md has the sentence with both mentions", () => specOf(slug), (text) => text.split("\n").includes(line), 15_000);

			// A file dragged in from the desktop is uploaded into the container and referenced where the line was.
			await doc(alex).locator("h2").first().scrollIntoViewIfNeeded();
			const heading = await boxOf(doc(alex).locator("h2").first());
			await dropFile(alex, { name: "export.csv", type: "text/csv", text: "a,b\n1,2\n" }, { x: heading.x + 40, y: heading.y + 2 });
			const file = doc(alex).locator(":scope > [data-reference='file']");
			await file.waitFor(T);
			expect(await file.getAttribute("data-target")).toMatch(/^uploads\/.*export\.csv$/);
			expect(await file.innerText()).toMatch(/export\.csv[\s\S]*CSV, 8 B/);
			expect((await outline(alex))[1]).toMatch(/^file:export\.csv/);
			await until("spec.md references the uploaded file", () => specOf(slug), (text) => /^\[\[file:uploads\/[^\]]*export\.csv\]\]\(export\.csv\)$/m.test(text), 15_000);
			const uploaded = [...new Glob(`**/${slug}/uploads/*export.csv`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })];
			expect(uploaded.length).toBe(1);

			// A block of the workspace canvas that is not in the container yet is linked when it is referenced: it becomes a row of the Context section.
			const questions = e2e.seeded.blocks!.brief === briefId ? await idOfWorkspaceNote("Open questions") : "";
			expect((await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers/by-slug/${slug}`)).links).not.toContain(questions);
			const grip = await handleOf(alex, doc(alex).locator("h2").first());
			await alex.mouse.click(grip.x, grip.y);
			await alex.getByRole("menu", { name: "Block options" }).getByRole("menuitem", { name: "Reference a block below…" }).click();
			const blocks = alex.locator("[data-reference-menu='block']");
			await blocks.getByRole("combobox").fill("Open q");
			await blocks.getByRole("option", { name: /Open questions/ }).click();
			const linked = doc(alex).locator(`:scope > [data-reference='block'][data-target='${questions}']`);
			await linked.waitFor(T);
			await until("the tab counts both notes", async () => (await alex.locator("[data-chat-pin-tab='context']").innerText()).trim(), (label) => label === "Context 2");
			await showContext(alex);
			await contextRow(alex, questions).waitFor(T);
			expect(await contextRow(alex, questions).locator("[data-project-row-title]").innerText()).toContain("Open questions");
			await specTab(alex, "chat");
			await until("the linked note is no longer missing", () => linked.getAttribute("data-missing"), (missing) => missing === null);
			expect(await linked.innerText()).toMatch(/Open questions[\s\S]*Note/);
			await until("the runner copied the note into the container", () => [...new Glob(`**/${slug}/canvas/${questions}.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })].length, (count) => count === 1, 15_000);

			// Hannah sees the same chips, live.
			await hannah.goto(`${wsUrl}/c/${slug}?open=spec`, { waitUntil: "domcontentloaded" });
			await doc(hannah).locator("p [data-reference='repo'][data-target='atlas']").waitFor(T);

			// The note leaves the container: its card and its mention say it is missing, the text keeps its label.
			await e2e.api("alex", `/v1/containers/${(await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers/by-slug/${slug}`)).id}/links/${briefId}`, { method: "DELETE" });
			await doc(alex).locator(`:scope > [data-reference='block'][data-target='${briefId}'][data-missing]`).waitFor(T);
			await doc(hannah).locator(`p [data-reference='block'][data-target='${briefId}'][data-missing]`).waitFor(T);
			expect(await doc(alex).locator(`:scope > [data-reference='block'][data-target='${briefId}']`).innerText()).toContain("Bulk select in the asset library");
			expect(await specOf(slug)).toContain(line);
		}),
		120_000,
	);
});

describe("a project without a repository, and a project started from a finished one", () => {
	const filesOf = (pattern: string) => [...new Glob(pattern).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })];
	let plain: Ctr;

	test(
		"with no repository attached the bar says so in plain words, takes the project's files into the workspace, and closes it",
		journey("spec-no-repo", pages, async () => {
			await setRole(e2e, "hannah", "editor");
			await backToCanvas(hannah);
			// The scripted agent drafts the spec and leaves a file and a folder next to it; nothing is attached to push.
			const script = ["@@write spec.md", "# Research notes", "", "## Goal", "", "Write down what was found.", "", "## Acceptance criteria", "", "- [x] The findings are written down", "@@end", "@@write findings.md", "# Findings", "", "The grid is fine.", "@@end", "@@write data/rows.csv", "a,b", "1,2", "@@end"];
			plain = await createContainer("Research notes", `Research notes. Write down what was found.\n${script.join("\n")}`);
			await until("the draft", () => containerOf(plain.id), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			expect(plain.repos).toEqual([]);
			await gotoProject(e2e, alex, plain.slug);
			await specEditor(alex).locator(".paper-doc h1").filter({ hasText: "Research notes" }).waitFor(T);
			// The Context tab says so under Repositories, and before the work starts the foot already says where the agent will work, instead of "0 worktrees".
			await showContext(alex);
			await section(alex, "worktrees").locator("[data-worktrees-state='empty']").filter({ hasText: "No repository is attached" }).waitFor(T);
			await specTab(alex, "chat");
			expect((await alex.locator("[data-spec-foot] [data-spec-foot-text]").innerText()).trim()).toBe("Nothing is built until you start. The agent then works in the project's own files.");
			await specAction(alex, "Start work").click();
			await alex.waitForSelector("[data-view='container'][data-container-status='done']", { timeout: 60_000 });

			// Nothing to push or merge: the stage line stays at Work, and the Git card has no steps.
			expect(await stageLine(alex)).toBe("Work");
			expect(await card(alex, "git").locator("[data-git-ladder]").count()).toBe(0);
			expect(await card(alex, "changes").count()).toBe(0);
			// No dead Push / Open PRs buttons: a sentence, and the two things that make sense.
			const bar = card(alex, "git").locator("[data-done-bar='no-repo']");
			await bar.waitFor(T);
			expect(await bar.innerText()).toContain("No repository is attached, so there is nothing to push. What was made is in this project's files.");
			expect(await bar.getByRole("button").allInnerTexts()).toEqual(["", "Take files into the workspace…", "Close project"]);
			expect(await bar.locator("button:disabled").count()).toBe(0);
			expect(await bar.locator("[data-primary]").innerText()).toBe("Close project");
			await alex.locator("[data-spec-actions]").getByRole("button", { name: "Continue working" }).waitFor(T);

			// The dialog lists what the project made, not its spec, canvas or bookkeeping.
			await specAction(alex, "Take files into the workspace…").click();
			const dialog = alex.locator("[data-dialog='take-files']");
			await dialog.locator("[data-take-list]").waitFor(T);
			const entries = await dialog.locator("[data-take-entry]").evaluateAll((els) => els.map((el) => el.getAttribute("data-take-entry")));
			expect(entries).toEqual(["data", "findings.md"]);
			expect(await dialog.locator("[data-take-list]").getByRole("checkbox", { checked: true }).count()).toBe(2);
			// What is taken goes on the workspace canvas too, unless that is turned off.
			expect(await dialog.locator("[data-take-to-canvas]").getByRole("checkbox").isChecked()).toBe(true);
			expect(await dialog.getByRole("tab", { name: "Copy" }).getAttribute("aria-selected")).toBe("true");
			await dialog.getByRole("button", { name: "Copy 2 items" }).click();
			await toast(alex, `Copied 2 files to ~/uploads/${plain.slug} and added them to the workspace canvas`).waitFor(T);
			await dialog.waitFor({ state: "detached", ...T });
			// In the workspace now, and still in the project: it was a copy.
			await until("the files are in the workspace", () => filesOf(`**/uploads/${plain.slug}/findings.md`).length + filesOf(`**/uploads/${plain.slug}/data/rows.csv`).length, (n) => n === 2, 15_000);
			expect(await Bun.file(filesOf(`**/uploads/${plain.slug}/findings.md`)[0]!).text()).toContain("The grid is fine.");
			expect(filesOf(`**/${plain.slug}/findings.md`).filter((file) => !file.includes("/uploads/")).length).toBe(1);
			// The other person, on the workspace canvas, gets a file block for each: the file and the one in the folder.
			await fit(hannah);
			await top(hannah).filter({ hasText: "findings.md" }).first().waitFor(T);
			await top(hannah).filter({ hasText: "rows.csv" }).first().waitFor(T);

			// Close: back on the canvas, gone for the other person, listed as closed, the workspace keeps the copies.
			await specAction(alex, "Close project").click();
			await alex.locator("[role='dialog']").filter({ hasText: 'Close project "Research notes"?' }).getByRole("button", { name: "Close project" }).click();
			await alex.waitForURL(new RegExp(`/w/${e2e.seeded.workspace!.slug}$`), T);
			await alex.waitForSelector(CANVAS_READY, T);
			await until("the row goes for the other person", () => row(hannah, plain.slug).count(), (n) => n === 0);
			expect(await projectFrames(hannah).count()).toBe(0);
			await unfoldClosed(hannah);
			await closedRow(hannah, plain.slug).waitFor(T);
			expect(filesOf(`**/uploads/${plain.slug}/findings.md`).length).toBe(1);
			expect(filesOf(`**/.archived/${plain.slug}/findings.md`).length).toBe(1);
		}),
		120_000,
	);

	test(
		"Reopen from the Done section of the Projects page brings a project back and opens it",
		journey("spec-reopen-sidebar", pages, async () => {
			const list = listOf(hannah);
			await closedRow(hannah, plain.slug).getByRole("button", { name: "Reopen" }).click();
			await list.waitForURL(new RegExp(`/c/${plain.slug}$`), { timeout: 60_000 });
			await list.waitForSelector("[data-view='container'][data-container-status='done']", T);
			await openProjectSpec(list);
			await specEditor(list).locator(".paper-doc h1").filter({ hasText: "Research notes" }).waitFor(T);
			await toast(list, 'Reopened "Research notes"').waitFor(T);
			await toProjects(list);
			await row(alex, plain.slug).waitFor(T);
			await fit(alex);
			expect(await projectFrames(alex).count()).toBe(0);
			// Its files came back with it.
			expect(filesOf(`**/${plain.slug}/findings.md`).filter((file) => !file.includes("/uploads/") && !file.includes("/.archived/")).length).toBe(1);
		}),
		90_000,
	);

	test(
		"a finished project still starts new ones: from its done bar (with its linked blocks) and New project on the Projects page",
		journey("spec-new-from-done", pages, async () => {
			const brief = e2e.seeded.blocks!.brief;
			const script = ["@@write spec.md", "# Finished source", "", "## Goal", "", "Collect the findings.", "", "## Acceptance criteria", "", "- [x] The findings are collected", "@@end"];
			const source = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Finished source", instructions: `Finished source. Collect the findings.\n${script.join("\n")}`, blockIds: [brief], repos: [] } });
			await until("the source's draft", () => containerOf(source.id), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			await e2e.api("alex", `/v1/containers/${source.id}/start`, { json: {} });
			await until("the source is done", () => containerOf(source.id), (c) => c.status === "done" && c.agentState !== "running", 60_000);
			await alex.goto(`${wsUrl}/c/${source.slug}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector("[data-view='container'][data-container-status='done']", T);
			// The block it links is a row of its Context section.
			await contextRow(alex, brief).waitFor(T);
			expect(await stage(alex, source.slug)).toBe("Done");
			const dialog = alex.locator("[role='dialog'][aria-label='Write spec']");

			// A project's page has no board and no selection bar.
			expect(await alex.locator("[data-view='container'] :is([data-canvas], [data-project-selection-bar])").count()).toBe(0);

			// The done bar's "Start a new project…" opens the dialog with the blocks this project linked from the workspace.
			await alex.locator("[data-spec-actions]").getByRole("button", { name: "Start a new project…" }).click();
			await dialog.locator(`[data-spec-from='${source.slug}']`).waitFor(T);
			expect(await dialog.innerText()).toContain("Context linked from the workspace");
			expect(await dialog.locator("button[aria-label^='Remove ']").count()).toBe(1);
			await dialog.locator("textarea").fill("Next step project. Build on the findings.");
			// The dialog's text field is the work composer: its button starts it ("Start with a spec").
			await dialog.locator("[data-composer-submit]").click();
			await alex.waitForURL(/\/c\/next-step-project[^/?]*$/, T);
			const next = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers/by-slug/${new URL(alex.url()).pathname.split("/").pop()!}`);
			expect(next.links).toEqual([brief]);
			await until("its draft", () => containerOf(next.id), (c) => c.status === "draft" && c.agentState !== "running", 60_000);

			// Back on the finished project: "New project" on the Projects page starts one too, from the request alone (it goes to Home, where the request is written).
			await alex.goto(`${wsUrl}/c/${source.slug}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector("[data-view='container'][data-container-status='done']", T);
			expect(await stage(alex, source.slug)).toBe("Done");
			await newProject(alex);
			await startFrom(alex.locator("[data-view='home'] [data-composer='work']").first(), "spec", "Sidebar project. Start fresh.");
			await alex.waitForURL(/\/c\/sidebar-project[^/?]*$/, T);
			const fresh = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers/by-slug/${new URL(alex.url()).pathname.split("/").pop()!}`);
			await until("its draft", () => containerOf(fresh.id), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			// The finished project is untouched.
			expect((await containerOf(source.id)).status).toBe("done");
			for (const id of [source.id, next.id, fresh.id]) await e2e.api("alex", `/v1/containers/${id}?force=true`, { method: "DELETE" });
		}),
		150_000,
	);

	test(
		"Delete forever under Done on the Projects page deletes a closed project for good, after the confirm",
		journey("spec-delete-forever", pages, async () => {
			const doomed = await createContainer("Throwaway", "Throwaway. Nothing to keep.");
			await until("its draft", () => containerOf(doomed.id), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			await backToCanvas(alex);
			await row(alex, doomed.slug).waitFor(T);
			await e2e.api("alex", `/v1/containers/${doomed.id}/close`, { json: {} });
			await until("the row goes", () => row(alex, doomed.slug).count(), (n) => n === 0);
			await unfoldClosed(alex);
			await closedRow(alex, doomed.slug).getByRole("button", { name: "Delete forever" }).click();
			const confirm = listOf(alex).locator("[role='dialog']").filter({ hasText: 'Delete project "Throwaway"?' });
			await confirm.waitFor(T);
			expect(await confirm.innerText()).toContain("This cannot be undone");
			await confirm.getByRole("button", { name: "Delete project" }).click();
			await toast(listOf(alex), 'Deleted project "Throwaway"').waitFor(T);
			for (const page of pages()) await until("it leaves Closed", () => closedRow(page, doomed.slug).count(), (n) => n === 0);
			expect((await fetch(`${e2e.apiUrl}/v1/containers/${doomed.id}`, { headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex } })).status).toBe(404);
			expect(filesOf(`**/.archived/${doomed.slug}/spec.md`).length).toBe(0);
		}),
		90_000,
	);
});

test(
	"reading a worktree's git state does not make the agent's commits fail",
	async () => {
		const commits = Array.from({ length: 8 }, (_, n) => `@@write atlas/probe-${n}.md\nprobe ${n}\n@@end\n@@run cd atlas && { git add -A && git commit -q -m probe-${n}; } 2>>../git-err.txt; true`).join("\n");
		let slug = "";
		let reading = true;
		const read = async () => {
			while (reading) {
				if (slug) await e2e.api("alex", `/v1/workspaces/${workspaceId}/git/status?scope=worktree&container=${slug}&repo=atlas`).catch(() => {});
				else await new Promise((r) => setTimeout(r, 5));
			}
		};
		const readers = [read(), read(), read()];
		try {
			const created = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Lock probe", instructions: `Lock probe.\n${commits}`, blockIds: [], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] } });
			slug = created.slug;
			await until("the scripted turn ends", () => containerOf(created.id), (c) => c.status === "draft", 60_000);
		} finally {
			reading = false;
			await Promise.all(readers);
		}
		const refused = await Promise.all([...new Glob(`**/${slug}/git-err.txt`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })].map((f) => Bun.file(f).text()));
		expect(refused.join("")).toBe("");
		expect((await containerOf((await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers/by-slug/${slug}`)).id)).repos[0]!.commits).toBe(8);
	},
	120_000,
);

test(
	"a project created without starting gets its worktree, an AI name and no agent turn; the first chat message starts it",
	async () => {
		type Idle = Ctr & { unstarted: boolean; repos: (Ctr["repos"][number] & { branch: string })[] };
		const atlas = e2e.seeded.repos!.atlas!.id;
		// The scripted agent answers the naming question with what `@@name` says.
		const make = () => e2e.api<Idle>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { instructions: "Idle task.\n@@name Fix the idle login | fix/idle-login", start: false, blockIds: [], repos: [{ repoId: atlas, mode: "worktree" }] } });
		// No text and nothing linked leaves the agent nothing to work from.
		await expect(e2e.api("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { instructions: "", blockIds: [], repos: [] } })).rejects.toThrow(/nothing_to_work_from|link at least one/);
		const first = await make();
		expect(first.unstarted).toBe(true);
		const named = await until("set up, named and idle", () => containerOf(first.id) as Promise<Idle>, (c) => c.status === "draft" && c.title === "Fix the idle login" && c.repos[0]?.branch === "ctr/fix-idle-login", 60_000);
		expect([named.agentState, named.unstarted, named.error]).toEqual(["idle", true, null]);
		expect((await e2e.api<{ messages: unknown[] }>("alex", `/v1/chats/${named.chatId}`)).messages).toEqual([]);

		// The same name again: the branch is made unique in the repository.
		const second = await make();
		await until("the second project's branch", () => containerOf(second.id) as Promise<Idle>, (c) => c.repos[0]?.branch === "ctr/fix-idle-login-2", 60_000);

		// The first message is what starts the agent.
		await e2e.api("alex", `/v1/chats/${named.chatId}/messages`, { json: { text: "@@say Starting now." } });
		await until("the agent answered", () => e2e.api<{ messages: { role: string }[] }>("alex", `/v1/chats/${named.chatId}`), (chat) => chat.messages.some((m) => m.role === "agent"), 60_000);
		expect(((await containerOf(first.id)) as Idle).unstarted).toBe(false);
		for (const id of [first.id, second.id]) await e2e.api("alex", `/v1/containers/${id}?force=true`, { method: "DELETE" });
	},
	150_000,
);

test(
	"with a block selected the work composer waits for a request; the agent then works from the context and says which it used",
	async () => {
		const page = await openCanvas(e2e, "alex");
		try {
			await note(page, "Bulk select in the asset library").first().click({ position: { x: 40, y: 12 } });
			const field = boardRequest(page);
			await field.waitFor(T);
			expect(await page.locator("[data-board-request] [data-selection-count]").innerText()).toBe("1 selected");
			await workMode(field, "spec");
			// (The dialog's "No instructions" box went with the dialog on a selection: the composer asks for a request, however short.)
			expect(await field.locator("[data-composer-text]").inputValue()).toBe("");
			const send = field.locator("[data-composer-submit]");
			expect(await send.isDisabled()).toBe(true);
			await field.locator("[data-composer-text]").fill("Use the context.");
			await until("Start with a spec is enabled", () => send.isDisabled(), (disabled) => !disabled);
			await field.locator("[data-composer-text]").fill("");
			await until("disabled again", () => send.isDisabled(), Boolean);
			await field.locator("[data-composer-text]").fill("Use the context.");
			await send.click();
			await page.waitForURL(/\/c\/[^/?]+$/, T);
			const slug = new URL(page.url()).pathname.split("/").pop()!;
			const made = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers/by-slug/${slug}`);
			const done = await until("the spec is drafted", () => containerOf(made.id), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			expect(done.links.length).toBe(1);
			// The first turn names the context it worked from.
			const chat = await e2e.api<{ messages: { role: string; text: string }[] }>("alex", `/v1/chats/${done.chatId}`);
			expect(chat.messages.some((m) => m.role === "agent")).toBe(true);
			await until("spec.md lists the context used", specFiles, (files) => files.some((f) => /Context used[\s\S]*Bulk select in the asset library/.test(f)), 15_000);
			await e2e.api("alex", `/v1/containers/${made.id}?force=true`, { method: "DELETE" });
		} finally {
			await page.context().close();
		}
	},
	120_000,
);

test(
	"a project created without starting starts when spec.md is written in; a name the model cannot give keeps the plain one, and a name it gives comes within seconds",
	async () => {
		type Idle = Ctr & { unstarted: boolean; repos: (Ctr["repos"][number] & { branch: string })[] };
		const atlas = e2e.seeded.repos!.atlas!.id;
		const make = (instructions: string) => e2e.api<Idle>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { instructions, start: false, blockIds: [], repos: [{ repoId: atlas, mode: "worktree" }] } });

		// The model's call fails: the title from the text and ctr/<slug> stay.
		const plain = await make("Tidy the upload queue.\n@@namefail");
		const kept = await until("set up, not renamed", () => containerOf(plain.id) as Promise<Idle>, (c) => c.status === "draft", 60_000);
		await new Promise((r) => setTimeout(r, 1500));
		const still = (await containerOf(plain.id)) as Idle;
		expect([still.title, still.repos[0]!.branch]).toEqual(["Tidy the upload queue", `ctr/${plain.slug}`]);
		expect(kept.title).toBe("Tidy the upload queue");

		// A name the model gives arrives within seconds of the project being set up.
		const named = await make("Speed up thumbnails.\n@@name Faster thumbnails | perf/faster-thumbnails");
		const setUp = await until("set up", () => containerOf(named.id) as Promise<Idle>, (c) => c.status === "draft", 60_000);
		const at = Date.now();
		if (setUp.title !== "Faster thumbnails") await until("named", () => containerOf(named.id) as Promise<Idle>, (c) => c.title === "Faster thumbnails" && c.repos[0]?.branch === "ctr/perf-faster-thumbnails", 10_000);
		expect(Date.now() - at).toBeLessThan(10_000);

		// Writing in spec.md starts the agent, as its creator, on what was written.
		const page = await e2e.open("alex", `/:org/w/:workspace/c/${plain.slug}?open=spec`);
		try {
			const editor = specEditor(page).locator(".ProseMirror");
			await editor.waitFor(T);
			await editor.click();
			await page.keyboard.type("Only the upload queue: keep its order when files fail.");
			await until("the agent started", () => containerOf(plain.id) as Promise<Idle>, (c) => !c.unstarted, 30_000);
			await until("the agent answered", () => e2e.api<{ messages: { role: string }[] }>("alex", `/v1/chats/${still.chatId}`), (chat) => chat.messages.some((m) => m.role === "agent"), 60_000);
		} finally {
			await page.context().close();
		}
		for (const id of [plain.id, named.id]) await e2e.api("alex", `/v1/containers/${id}?force=true`, { method: "DELETE" });
	},
	180_000,
);

test("the project journey logged no errors", () => {
	// Refused requests (the delete that would lose work, a project that is gone or closed) are logged by the browser as failed resources.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
