import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { boxOf, CANVAS_READY, caretToEnd, journey, openCanvas, setRole, toast } from "./helpers.ts";

/**
 * A container from start to finish, with two people watching: created from
 * a selection, its spec edited together, a block linked and synced back, the
 * agent working to Done, the branch pushed, reviewed, merged, and the
 * container deleted. Then the side paths: Stop, a question, failures, a
 * delete that would lose work, and what a viewer may do.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let wsUrl: string;
let workspaceId: string;

beforeAll(async () => {
	e2e = await startE2E();
	workspaceId = e2e.seeded.workspace!.id;
	wsUrl = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
	alex = await openCanvas(e2e, "alex");
	hannah = await openCanvas(e2e, "hannah");
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 20_000 };
const pages = () => [alex, hannah];

interface Ctr {
	id: string;
	slug: string;
	title: string;
	status: string;
	agentState: string;
	error: string | null;
	chatId: string;
	criteria: { done: number; total: number };
	repos: { slug: string; commits: number; dirty: number; pushed: boolean; worktreeRemoved: boolean; pr: { number: number; state: string } | null }[];
}
const containerOf = (id: string) => e2e.api<Ctr>("alex", `/v1/containers/${id}`);
const createContainer = (title: string, instructions: string) => e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title, instructions, blockIds: [], repos: [] } });

/** A block drawn on the canvas itself (not a tile inside a container block). */
const top = (page: Page, scope = "[data-canvas-layer]") => page.locator(`${scope} > [data-bid]`);
const note = (page: Page, text: string) => top(page).filter({ has: page.locator(".paper-doc") }).filter({ hasText: text });
const containerBlock = (page: Page, title: string) => top(page).filter({ hasText: "CONTAINER" }).filter({ hasText: "drop to link" }).filter({ hasText: title });
const chatLogBlock = (page: Page, title: string) => top(page).filter({ hasText: "CHAT LOG" }).filter({ hasText: title });
const row = (page: Page, slug: string) => page.locator(`[data-sidebar='left'] [data-container-row='${slug}']`);
const stage = (page: Page) => page.locator("header [aria-current='step']").innerText();
const specAction = (page: Page, label: string) => page.locator("[data-spec-actions]").getByRole("button", { name: label });
const specEditor = (page: Page) => page.locator("[data-spec-editor]");
const CTR_CANVAS = "[data-container-canvas] [data-canvas-layer]";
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
async function openContainer(page: Page, slug: string) {
	await row(page, slug).getByRole("button").click();
	await page.waitForURL(new RegExp(`/c/${slug}$`), T);
}
async function backToCanvas(page: Page) {
	await page.goto(wsUrl, { waitUntil: "domcontentloaded" });
	await page.waitForSelector(CANVAS_READY, T);
}
/** Types a line of its own at the end of the spec, and waits until the runner's spec.md has it (the agent reads the file). */
async function addSpecLine(page: Page, line: string) {
	const editor = specEditor(page).locator(".ProseMirror");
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

describe("a container from selection to merged pull request", () => {
	test(
		"select two blocks → Create spec → the agent drafts spec.md; the container shows up for everyone",
		journey("spec-create", pages, async () => {
			await note(alex, "Bulk select in the asset library").first().click({ position: { x: 40, y: 12 } });
			await top(alex).filter({ hasText: "support.northport.dev" }).first().click({ position: { x: 30, y: 10 }, modifiers: ["Shift"] });
			await alex.getByText("SELECTION · 2 BLOCKS").waitFor(T);
			await alex.getByRole("button", { name: "Create spec →" }).click();
			const dialog = alex.locator("[role='dialog'][aria-label='Create spec']");
			await dialog.waitFor(T);
			expect(await dialog.locator("button[aria-label^='Remove ']").count()).toBe(2);

			const field = dialog.locator("textarea");
			await field.fill(`${TITLE_A}. Cmd+A selects all visible assets and Escape clears the selection. See `);
			await dialog.getByRole("button", { name: "@ Block" }).click();
			expect(await field.inputValue()).toMatch(/See @(Bulk select in the asset library|Support thread #4471) $/);

			const atlas = dialog.locator("label").filter({ hasText: "northport/atlas" }).getByRole("checkbox");
			expect(await atlas.getAttribute("aria-checked")).toBe("false");
			await atlas.click();
			expect(await dialog.getByRole("radio", { name: "new worktree" }).getAttribute("aria-checked")).toBe("true");
			expect(await dialog.locator("[data-agent-pill]").innerText()).toContain("Scripted agent");

			// The row says WRITING SPEC from the moment the API answers; the page then moves to the container.
			const writing = alex.waitForSelector("[data-sidebar='left'] [data-container-row][data-status='creating']", T);
			await dialog.getByRole("button", { name: "Create container" }).click();
			const rowEl = await writing;
			expect(await rowEl.innerText()).toContain("WRITING SPEC");
			slugA = (await rowEl.getAttribute("data-container-row")) ?? "";
			expect(slugA).not.toBe("");
			await alex.waitForURL(new RegExp(`/c/${slugA}$`), T);
			await toast(alex, "the agent is writing spec.md").waitFor(T);
			idA = (await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers/by-slug/${slugA}`)).id;

			// The other person, on the workspace canvas, gets the container block, its chat log and the row.
			await containerBlock(hannah, TITLE_A).waitFor(T);
			await fit(hannah);
			await chatLogBlock(hannah, TITLE_A).waitFor(T);
			await row(hannah, slugA).waitFor(T);

			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", T);
			await specEditor(alex).locator(".paper-doc h1").filter({ hasText: TITLE_A }).waitFor(T);
			const spec = await specEditor(alex).innerText();
			expect(spec).toContain("Acceptance criteria");
			expect(spec).toContain("Context used");
			expect(await stage(alex)).toContain("Draft");
			expect(await alex.locator("header").innerText()).toContain(TITLE_A);
			expect(await row(alex, slugA).innerText()).toContain("DRAFT");
			// The two selected blocks are cards on the container's canvas; its worktree is in the toolbar.
			await top(alex, CTR_CANVAS).filter({ hasText: "Bulk select in the asset library" }).first().waitFor(T);
			await top(alex, CTR_CANVAS).filter({ hasText: "Support thread #4471" }).first().waitFor(T);
			expect(await alex.locator("[data-view='container']").innerText()).toContain(`atlas @ ctr/${slugA}`);
			await until("the container block says DRAFT for the other person", () => containerBlock(hannah, TITLE_A).innerText(), (t) => t.includes("DRAFT"));
		}),
		90_000,
	);

	test(
		"the spec is edited together, and the title follows everywhere",
		journey("spec-edit-together", pages, async () => {
			await hannah.goto(`${wsUrl}/c/${slugA}`, { waitUntil: "domcontentloaded" });
			await specEditor(hannah).locator(".paper-doc h1").waitFor(T);
			const firstParagraph = (page: Page) => specEditor(page).locator(".paper-doc p").first();
			await caretToEnd(alex, firstParagraph(alex));
			await alex.keyboard.type(" Typed by Alex in the spec.");
			await specEditor(hannah).filter({ hasText: "Typed by Alex in the spec." }).waitFor(T);
			await caretToEnd(hannah, firstParagraph(hannah));
			await hannah.keyboard.type(" Hannah agrees.");
			await specEditor(alex).filter({ hasText: "Hannah agrees." }).waitFor(T);
			// Both edits are in the file the agent will read.
			await until("spec.md on the runner has both edits", specFiles, (files) => files.some((f) => f.includes("Typed by Alex in the spec.") && f.includes("Hannah agrees.")), 15_000);

			const title = alex.locator("input[aria-label='Container title']");
			await title.fill("Keyboard shortcuts for the asset grid");
			await title.press("Enter");
			await row(hannah, slugA).filter({ hasText: "Keyboard shortcuts for the asset grid" }).waitFor(T);
			await until("the header follows", () => hannah.locator("header").innerText(), (t) => t.includes("Keyboard shortcuts for the asset grid"));
			await title.fill(TITLE_A);
			await title.press("Enter");
			await row(hannah, slugA).filter({ hasText: TITLE_A }).waitFor(T);
		}),
		60_000,
	);

	test(
		"a block dropped on the container is linked without moving; edited in the container it is a LOCAL EDIT until synced; Discard drops later edits",
		journey("spec-link-sync", pages, async () => {
			await alex.getByRole("button", { name: "← Workspace" }).click();
			await alex.waitForSelector(CANVAS_READY, T);
			await fit(alex);
			const source = note(alex, "Open questions").first();
			const target = containerBlock(alex, TITLE_A);
			const from = await boxOf(source);
			const to = await boxOf(target);
			// Grab the note by its label row, away from its text and checkboxes.
			await alex.mouse.move(from.x + from.width / 2, from.y + 8);
			await alex.mouse.down();
			await alex.mouse.move(from.x + from.width / 2 + 20, from.y + 30, { steps: 4 });
			await alex.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
			await until("the container shows its drop state", () => target.locator("> div").first().getAttribute("class"), (c) => !!c && /(^|\s)border-accent(\s|$)/.test(c));
			await alex.mouse.up();
			await toast(alex, "Linked to").waitFor(T);
			await containerBlock(alex, TITLE_A).filter({ hasText: "Open questions" }).waitFor(T);
			await note(alex, "Open questions").filter({ hasText: "IN 1 CONTAINER" }).first().waitFor(T);
			// Linking keeps the block where it was.
			const after = await boxOf(note(alex, "Open questions").first());
			expect(Math.abs(after.x - from.x)).toBeLessThan(2);
			expect(Math.abs(after.y - from.y)).toBeLessThan(2);

			await openContainer(alex, slugA);
			await alex.waitForSelector("[data-container-canvas] [data-canvas][data-sync='synced']", T);
			// Room for the canvas: the chat goes away.
			await alex.getByRole("button", { name: "Hide chat" }).click();
			const card = top(alex, CTR_CANVAS).filter({ hasText: "Open questions" }).first();
			await card.waitFor(T);
			await fit(alex, "[data-container-canvas]");
			expect(await alex.locator("[data-local-edits]").count()).toBe(0);
			const edit = async (text: string) => {
				// A click selects the note, a second one edits it in place (a double-click would open it full size).
				await card.locator("h2").click();
				await card.locator("h2").click();
				await until("the card is being edited", () => card.locator(".ProseMirror").getAttribute("contenteditable"), (v) => v === "true");
				await caretToEnd(alex, card.locator("h2"));
				await alex.keyboard.type(` ${text}`);
			};
			await edit(MARK);
			await card.filter({ hasText: "LOCAL EDIT" }).waitFor(T);
			const bar = alex.locator("[data-local-edits]");
			await bar.waitFor(T);
			expect(await bar.innerText()).toContain("1 block(s) edited only in this container");

			// The workspace original is untouched until the sync.
			await backToCanvas(hannah);
			expect(await note(hannah, "Open questions").first().innerText()).not.toContain(MARK);
			await alex.locator("[data-container-canvas] [data-canvas]").click({ position: { x: 5, y: 300 } });
			await bar.getByRole("button", { name: "Sync to workspace" }).click();
			await toast(alex, "to the workspace canvas").waitFor(T);
			await note(hannah, MARK).first().waitFor(T);
			await until("the bar goes away", () => alex.locator("[data-local-edits]").count(), (n) => n === 0);
			expect(await card.innerText()).not.toContain("LOCAL EDIT");

			// Discard brings the workspace text back.
			await edit("THROWAWAY");
			await alex.locator("[data-local-edits]").waitFor(T);
			await alex.locator("[data-container-canvas] [data-canvas]").click({ position: { x: 5, y: 300 } });
			await alex.locator("[data-local-edits]").getByRole("button", { name: "Discard" }).click();
			await until("the discarded text goes", () => card.innerText(), (text) => !text.includes("THROWAWAY") && !text.includes("LOCAL EDIT"));
			expect(await card.innerText()).toContain(MARK);
			expect(await note(hannah, "Open questions").first().innerText()).not.toContain("THROWAWAY");
			await alex.getByRole("button", { name: "Show chat" }).click();
		}),
		90_000,
	);

	test(
		"Start working: the plan advances, criteria fill, row and stage say Working, and it ends in Done with commits",
		journey("spec-start-done", pages, async () => {
			await alex.locator("[data-spec-pane]").waitFor(T);
			// Everything the page shows on the way, sampled faster than the scripted agent moves.
			await alex.evaluate((slug) => {
				const seen = { row: new Set<string>(), stage: new Set<string>(), plan: new Set<string>(), criteria: new Set<string>(), agent: new Set<string>() };
				(window as unknown as { __seen: typeof seen }).__seen = seen;
				const sample = () => {
					seen.row.add(document.querySelector(`[data-container-row="${slug}"]`)?.textContent?.match(/WRITING SPEC|DRAFT|WORKING|DONE|needs input/)?.[0] ?? "");
					seen.stage.add(document.querySelector("header [aria-current='step']")?.textContent?.trim() ?? "");
					seen.plan.add(document.querySelector("[data-plan-card]")?.textContent?.match(/(\d+\/\d+) steps/)?.[1] ?? "");
					seen.criteria.add(document.querySelector("[data-criteria]")?.getAttribute("data-criteria") ?? "");
					seen.agent.add(document.querySelector("[data-view='container']")?.textContent?.match(/agent running · step \d+\/\d+/)?.[0] ?? "");
				};
				new MutationObserver(sample).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
				setInterval(sample, 10);
			}, slugA);
			await specAction(alex, "Start working →").click();
			await alex.waitForSelector("[data-view='container'][data-container-status='done']", { timeout: 60_000 });
			const seen = await alex.evaluate(() => {
				const s = (window as unknown as { __seen: Record<string, Set<string>> }).__seen;
				return Object.fromEntries(Object.entries(s).map(([key, set]) => [key, [...set].filter(Boolean)]));
			});
			expect(seen.row).toContain("WORKING");
			expect(seen.stage).toContain("Working");
			expect(seen.plan!.length).toBeGreaterThanOrEqual(3);
			expect(seen.agent!.length).toBeGreaterThanOrEqual(2);

			const done = await finishedWithCommit(idA);
			await alex.locator(`[data-criteria='${done.criteria.total}/${done.criteria.total}']`).waitFor(T);
			const criteria = await alex.evaluate(() => [...(window as unknown as { __seen: Record<string, Set<string>> }).__seen.criteria!].filter(Boolean));
			expect(criteria.length).toBeGreaterThanOrEqual(2);
			expect(criteria[0]).toBe(`0/${done.criteria.total}`);
			const plan = await alex.locator("[data-plan-card]").innerText();
			const [finished, total] = plan.match(/(\d+)\/(\d+) steps/)!.slice(1).map(Number);
			expect(finished).toBe(total!);
			expect(total).toBeGreaterThanOrEqual(4);
			expect(await stage(alex)).toContain("Done");
			expect(await row(alex, slugA).innerText()).toContain("DONE");
			await specAction(alex, "Push changes").waitFor(T);
			// The agent ticked the criteria in the document people are looking at.
			await until("ticked criteria in the editor", () => specEditor(alex).locator("ul[data-type='taskList'] input[type='checkbox']:checked").count(), (n) => n === done.criteria.total);
			// +/− arrive with the fresh numbers.
			await until("additions in the toolbar", () => alex.locator("[data-view='container']").innerText(), (text) => /\+[1-9]\d*/.test(text));
			// The other person sees it finished too.
			await until("DONE on the other person's canvas", () => containerBlock(hannah, TITLE_A).innerText(), (t) => t.includes("DONE"));
			await until("DONE in the other person's sidebar", () => row(hannah, slugA).innerText(), (t) => t.includes("DONE"));
		}),
		120_000,
	);

	test(
		"the Git tab shows the commit and its diff, Files the worktree; then Push → Open PRs → Merge PRs",
		journey("spec-git-prs", pages, async () => {
			await alex.getByRole("tab", { name: "Git", exact: true }).click();
			await alex.waitForURL(/tab=git/, T);
			const worktree = alex.locator("[data-git-view] [data-worktree='atlas']");
			await worktree.locator("[role='listbox']").filter({ hasText: "Implement:" }).waitFor(T);
			const diff = worktree.locator("[data-git-diff]");
			await diff.filter({ hasText: "yard-changes.md" }).waitFor(T);
			// The first changed file opens by itself, with what the agent wrote for each criterion.
			await diff.filter({ hasText: "Existing behaviour is unchanged" }).waitFor(T);
			expect(await diff.getByRole("button", { name: "yard-changes.md" }).getAttribute("aria-expanded")).toBe("true");

			// Files: the container's own files first (spec.md), then the worktree through the switcher.
			await alex.getByRole("tab", { name: "Files", exact: true }).click();
			await alex.waitForSelector("[data-file-workbench='container'] [data-code-editor][data-ready='true'] .view-line", T);
			expect(await alex.locator("[data-file-workbench] [role='treeitem'][aria-selected='true']").innerText()).toContain("spec.md");
			await alex.locator("[data-view='container'] [role='combobox'], [data-view='container'] button[aria-haspopup='listbox']").first().click();
			await alex.getByRole("option", { name: /atlas/ }).click();
			await alex.waitForURL(/root=atlas/, T);
			await alex.locator("[data-file-workbench='worktree'] [role='treeitem']").filter({ hasText: "yard-changes.md" }).waitFor(T);

			await alex.getByRole("tab", { name: "Canvas + spec" }).click();
			await specAction(alex, "Push changes").waitFor(T);
			expect(await specAction(alex, "Open PRs →").isDisabled()).toBe(true);
			await specAction(alex, "Push changes").click();
			await until("the push lands", () => containerOf(idA), (c) => c.repos[0]!.pushed, 60_000);
			await until("Open PRs becomes available", () => specAction(alex, "Open PRs →").isDisabled(), (disabled) => !disabled);
			expect(await specAction(alex, "Push changes").isDisabled()).toBe(true);
			await specAction(alex, "Open PRs →").click();
			const link = alex.locator("[data-pr-link='open']");
			await link.waitFor(T);
			expect(await link.innerText()).toMatch(/atlas #\d+/);
			expect(await link.getAttribute("href")).toContain("/pull/");
			expect(await alex.locator("[data-spec-actions]").innerText()).toContain("PRs open");
			expect((await containerOf(idA)).repos[0]!.pr?.state).toBe("open");
			// The bottom panel's Git rows list the worktree.
			await alex.locator("footer").getByText("Git", { exact: true }).click();
			const gitRow = alex.locator("[data-git-panel]").filter({ hasText: `northport/atlas · ${TITLE_A}` });
			await gitRow.waitFor(T);
			await specAction(alex, "Merge PRs").click();
			await alex.locator("[role='dialog']").getByRole("button", { name: "Merge PRs" }).click();
			await alex.locator("[data-pr-link='merged']").waitFor(T);
			await specAction(alex, "Delete container").waitFor(T);
			await specAction(alex, "View merged PRs").waitFor(T);
			expect((await containerOf(idA)).repos[0]!.pr?.state).toBe("merged");
			// "Delete container worktrees when done": the merge was the moment. The checkout is gone, the container is not.
			await until("the merged checkout is removed", () => containerOf(idA), (c) => c.repos[0]!.worktreeRemoved);
			await until("its row leaves the Git panel", () => gitRow.count(), (n) => n === 0);
			await alex.locator("[data-panel='git'] [aria-label='Close panel']").click();
		}),
		120_000,
	);

	test(
		"Delete container: it leaves the sidebar and the canvas for everyone; its chat log stays with its messages",
		journey("spec-delete", pages, async () => {
			await specAction(alex, "Delete container").click();
			const confirm = alex.locator("[role='dialog']").filter({ hasText: `Delete container "${TITLE_A}"?` });
			await confirm.waitFor(T);
			await confirm.getByRole("button", { name: "Delete container" }).click();
			await alex.waitForURL(new RegExp(`/w/${e2e.seeded.workspace!.slug}$`), T);
			await alex.waitForSelector(CANVAS_READY, T);
			for (const page of pages()) {
				await until("the row goes", () => row(page, slugA).count(), (n) => n === 0);
				await until("the container block goes", () => containerBlock(page, TITLE_A).count(), (n) => n === 0);
			}
			await fit(alex);
			const log = chatLogBlock(alex, TITLE_A);
			await log.waitFor(T);
			const text = await until("the chat log's count and deleted mark", () => log.innerText(), (t) => /[1-9]\d* msgs/.test(t) && t.includes("deleted"));
			expect(text).not.toContain("No messages yet");
			// The block that was linked loses its badge; it is still on the canvas, with the synced edit.
			await until("the badge goes", () => note(alex, "Open questions").first().innerText(), (t) => !t.includes("IN 1 CONTAINER"));
			expect(await note(alex, "Open questions").first().innerText()).toContain(MARK);
			// Its address now says so.
			await hannah.goto(`${wsUrl}/c/${slugA}`, { waitUntil: "domcontentloaded" });
			await hannah.locator("[data-container-state='missing']").filter({ hasText: "This container does not exist (it may have been deleted)" }).waitFor(T);
			await hannah.getByRole("link", { name: "Back to the workspace" }).click();
			await hannah.waitForSelector(CANVAS_READY, T);
			expect((await fetch(`${e2e.apiUrl}/v1/containers/${idA}`, { headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex } })).status).toBe(404);
		}),
		90_000,
	);
});

describe("the other ways a container can go", () => {
	test(
		"Stop while the agent works returns the container to Draft",
		journey("spec-stop", pages, async () => {
			const created = await createContainer("Slow task", "A task that takes a while, to try Stop.");
			idB = created.id;
			slugB = created.slug;
			await until("the second spec draft", () => containerOf(idB), (c) => c.status === "draft");
			await openContainer(alex, slugB);
			await specEditor(alex).locator(".paper-doc h1").waitFor(T);
			await addSpecLine(alex, "@@sleep 20000");
			await specAction(alex, "Start working →").click();
			await alex.waitForSelector("[data-view='container'][data-container-status='ready'][data-container-agent='running']", T);
			await alex.locator("[data-spec-actions]").filter({ hasText: "Agent working" }).waitFor(T);
			expect(await stage(alex)).toContain("Working");
			expect(await row(alex, slugB).innerText()).toContain("WORKING");
			expect(await alex.locator("[data-view='container']").innerText()).toContain("agent running");

			// The bottom panel has a terminal tab for each container next to the workspace's.
			await alex.locator("[data-view='container']").getByRole("button", { name: "Terminal" }).click();
			const tabs = alex.locator("[data-panel='terminal'] [role='tablist'][aria-label='Terminals'] [role='tab']");
			await until("terminal tabs", () => tabs.allInnerTexts(), (names) => names.includes("workspace") && names.includes(slugB));
			expect(await alex.locator("[data-panel='terminal'] [role='tab'][aria-selected='true']").innerText()).toBe(slugB);
			await alex.locator(`[data-terminal='${slugB}'] .xterm-rows`).waitFor(T);
			await alex.locator("[data-panel='terminal'] [aria-label='Close panel']").click();

			// It really is a long turn: still running after all that.
			const midway = await containerOf(idB);
			expect([midway.status, midway.agentState, midway.error]).toEqual(["ready", "running", null]);
			await specAction(alex, "Stop").click();
			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", T);
			await specAction(alex, "Start working →").waitFor(T);
			expect(await stage(alex)).toContain("Draft");
			expect(await row(alex, slugB).innerText()).toContain("DRAFT");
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
			const pane = alex.locator("[data-spec-pane]");
			await pane.filter({ hasText: "The agent has a question" }).waitFor(T);
			expect(await pane.innerText()).toContain("Reply in the chat");
			expect(await alex.locator("[data-view='container']").innerText()).toContain("NEEDS INPUT");
			expect(await row(alex, asking.slug).innerText()).toContain("needs input");
			expect(await pane.getByRole("button", { name: "Start working →" }).count()).toBe(0);

			// The chat beside it is the container's, with the question as a form.
			await alex.waitForSelector(`[data-sidebar='right'][data-chat-id='${asking.chatId}']`, T);
			expect(await alex.locator("[data-chat-scope]").innerText()).toContain("Asking task");
			const card = alex.locator("[data-sidebar='right'] [data-chat-questions='open']");
			await card.waitFor(T);
			expect(await card.innerText()).toContain("Which table holds assets?");
			await card.locator("[role='radio'] >> text=assets").click();
			await card.locator("button:text-is('Submit')").click();
			await alex.waitForSelector("[data-sidebar='right'] [data-chat-message='user'] >> text=**Which table holds assets?**", T);

			// With the answer the agent finishes the draft.
			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", { timeout: 30_000 });
			await specEditor(alex).locator(".paper-doc h1").waitFor(T);
			expect(await specEditor(alex).innerText()).toContain("Acceptance criteria");
			await specAction(alex, "Start working →").waitFor(T);
			await until("the row says DRAFT", () => row(alex, asking.slug).innerText(), (t) => t.includes("DRAFT") && !t.includes("needs input"));
			const answered = await containerOf(asking.id);
			expect(answered.status).toBe("draft");
			expect(answered.agentState).not.toBe("awaiting_input");
			await e2e.api("alex", `/v1/containers/${asking.id}?force=true`, { method: "DELETE" });
			await until("its row goes", () => row(alex, asking.slug).count(), (n) => n === 0);
		}),
		90_000,
	);

	test(
		"a draft that fails says why and can still be started; a run that fails offers Resume and Back to draft",
		journey("spec-failures", pages, async () => {
			const failing = await createContainer("Failing draft", "Draft this.\n@@fail The model is overloaded");
			await until("the failed draft", () => containerOf(failing.id), (c) => c.status === "draft" && c.agentState === "error");
			await openContainer(alex, failing.slug);
			const pane = alex.locator("[data-spec-pane]");
			await pane.filter({ hasText: "The agent stopped before the spec was finished" }).waitFor(T);
			expect(await pane.innerText()).toContain("The model is overloaded");
			await specAction(alex, "Start working →").waitFor(T);

			// A run that fails leaves the container in Working with the error and a way on.
			await specEditor(alex).locator(".ProseMirror").click();
			await alex.keyboard.type("@@fail The tests could not be run");
			await until("spec.md on the runner has the line", specFiles, (files) => files.some((f) => f.includes("@@fail The tests could not be run")), 15_000);
			await specAction(alex, "Start working →").click();
			const stopped = alex.locator("[data-spec-stopped]");
			await stopped.waitFor(T);
			expect(await stopped.innerText()).toContain("The tests could not be run");
			await stopped.getByRole("button", { name: "Resume →" }).waitFor(T);
			await stopped.getByRole("button", { name: "Back to draft" }).click();
			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", T);
			await e2e.api("alex", `/v1/containers/${failing.id}?force=true`, { method: "DELETE" });
			await until("its row goes", () => row(alex, failing.slug).count(), (n) => n === 0);
		}),
		90_000,
	);

	test(
		"deleting a container with work that is not on GitHub is refused first, with Delete anyway",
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
			const block = containerBlock(alex, "Bulk select for assets");
			const at = await boxOf(block);
			await alex.mouse.click(at.x + at.width / 2, at.y + 14);
			await alex.locator("[aria-label='Block actions']").getByRole("button", { name: "Delete…" }).click();
			const confirm = alex.locator("[role='dialog']").filter({ hasText: 'Delete container "Bulk select for assets"?' });
			await confirm.getByRole("button", { name: "Delete container" }).click();
			await confirm.getByRole("button", { name: "Delete anyway" }).waitFor(T);
			expect(await confirm.innerText()).toContain("not on GitHub");
			expect(await row(alex, seeded.slug).count()).toBe(1);
			expect((await containerOf(seeded.id)).status).toBe("done");
			await confirm.getByRole("button", { name: "Delete anyway" }).click();
			await until("the forced delete", () => row(alex, seeded.slug).count(), (n) => n === 0);
			await until("its block goes", () => containerBlock(alex, "Bulk select for assets").count(), (n) => n === 0);
		}),
		120_000,
	);

	test(
		"a viewer sees the container and watches the agent, with no Start, Stop, Delete or rename",
		journey("spec-viewer", pages, async () => {
			await setRole(e2e, "hannah", "viewer");
			await hannah.goto(`${wsUrl}/c/${slugB}`, { waitUntil: "domcontentloaded" });
			await specEditor(hannah).locator(".paper-doc h1").waitFor(T);
			const view = hannah.locator("[data-view='container']");
			const text = await view.innerText();
			expect(text).toContain("Slow task");
			expect(text).toContain("DRAFT");
			expect(await specEditor(hannah).locator(".ProseMirror").getAttribute("contenteditable")).toBe("false");
			for (const label of ["Start working →", "Discard", "Stop", "Delete container", "Push changes", "Continue working"]) expect(await view.getByRole("button", { name: label }).count()).toBe(0);
			expect(await hannah.locator("input[aria-label='Container title']").count()).toBe(0);

			// While the agent works the viewer watches, without a Stop.
			await e2e.api("alex", `/v1/containers/${idB}/start`, { json: {} });
			await hannah.waitForSelector("[data-view='container'][data-container-status='ready']", T);
			await hannah.locator("[data-spec-actions]").filter({ hasText: "Agent working" }).waitFor(T);
			expect(await view.getByRole("button", { name: "Stop" }).count()).toBe(0);
			await e2e.api("alex", `/v1/containers/${idB}/stop`, { json: {} });
			await hannah.waitForSelector("[data-view='container'][data-container-status='draft']", T);

			// On the canvas the container block offers a viewer no Delete, and Create spec is off.
			await backToCanvas(hannah);
			await fit(hannah);
			const block = containerBlock(hannah, "Slow task");
			const at = await boxOf(block);
			await hannah.mouse.click(at.x + at.width / 2, at.y + 14);
			const actions = hannah.locator("[aria-label='Block actions']");
			await actions.waitFor(T);
			expect(await actions.getByRole("button").allInnerTexts()).not.toContain("Delete…");
			expect(await actions.getByRole("button", { name: "Open container" }).count()).toBe(1);
			expect(await hannah.getByRole("button", { name: "Create spec →" }).isDisabled()).toBe(true);
			// The API agrees.
			for (const path of [`/v1/containers/${idB}/start`, `/v1/containers/${idB}/stop`]) {
				const res = await fetch(`${e2e.apiUrl}${path}`, { method: "POST", headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.hannah, "content-type": "application/json" }, body: "{}" });
				expect([403, 404]).toContain(res.status);
			}
		}),
		90_000,
	);
});

describe("a spec from the whole canvas, and the chat that opens when the agent starts", () => {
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
	const chat = (page: Page) => page.locator("[data-sidebar='right']");
	const hideChat = async (page: Page) => {
		await chat(page).locator("[data-chat-header]").getByRole("button", { name: "Hide chat" }).click();
		await chat(page).waitFor({ state: "detached", ...T });
	};
	let slugC = "";
	let created: Ctr;

	test(
		"with nothing selected Create spec takes the whole canvas: every block that can be context is linked, and the chat opens on the new container",
		journey("spec-whole-canvas", pages, async () => {
			await backToCanvas(alex);
			const head = alex.getByText(/^WHOLE CANVAS · \d+ BLOCKS?$/);
			await head.waitFor(T);
			const total = Number((await head.innerText()).match(/\d+/)![0]);
			expect(total).toBeGreaterThan(3);
			// The chat is closed, to see it open by itself.
			await hideChat(alex);

			await alex.getByRole("button", { name: "Create spec →" }).click();
			const dialog = alex.locator("[role='dialog'][aria-label='Create spec']");
			await dialog.locator("[data-spec-context='canvas']").waitFor(T);
			const text = await dialog.innerText();
			expect(text).toContain(`CONTEXT · WHOLE CANVAS · ${total} BLOCKS`);
			expect(text).toContain("every block on the canvas is linked as context");
			expect(await dialog.locator("button[aria-label^='Remove ']").count()).toBe(total);
			await dialog.locator("textarea").fill("Whole canvas task. Use everything on the canvas.");
			await dialog.getByRole("button", { name: "Create container" }).click();
			await alex.waitForURL(/\/c\/whole-canvas-task[^/?]*$/, T);
			slugC = new URL(alex.url()).pathname.split("/").pop()!;
			created = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers/by-slug/${slugC}`);

			// The agent is drafting: the chat came back by itself, on this container's conversation.
			await alex.locator(`[data-sidebar='right'][data-chat-id='${created.chatId}']`).waitFor(T);
			expect(await alex.locator("[data-chat-scope]").innerText()).toContain("container agent");
			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", T);

			// On the runner: everything on the workspace canvas that can be context (a context with what is in it) is in the container.
			const dir = containerDir(slugC);
			const workspace = blocksIn(dirname(dir));
			const contextual = workspace.filter((block) => !block.parent && !["container", "setup", "chatlog"].includes(block.type));
			expect(contextual.length).toBe(total);
			const wanted = [...contextual, ...workspace.filter((block) => block.parent && contextual.some((top) => top.id === block.parent))].map((block) => block.id).sort();
			expect(wanted.length).toBeGreaterThan(total);
			const linked = await until("the container's blocks", () => blocksIn(dir).map((block) => block.id).sort(), (ids) => ids.length >= wanted.length);
			expect(linked).toEqual(wanted);
			// And on its canvas: one card for each.
			await alex.waitForSelector("[data-container-canvas] [data-canvas][data-sync='synced']", T);
			await fit(alex, "[data-container-canvas]");
			await until("a card for every block", () => top(alex, CTR_CANVAS).count(), (n) => n === total);
		}),
		90_000,
	);

	test(
		"Start opens the chat for the person who pressed it, once: closed again it stays closed, it does not open for anyone watching, and a phone shows activity on Show chat instead",
		journey("spec-chat-opens", pages, async () => {
			// Someone else is watching the container with their chat closed.
			await hannah.goto(`${wsUrl}/c/${slugC}`, { waitUntil: "domcontentloaded" });
			await specEditor(hannah).locator(".paper-doc h1").waitFor(T);
			await hideChat(hannah);
			// A turn long enough to look at: the line is written to spec.md the way an agent would, and shows in the editor once it is in the document.
			appendFileSync(join(containerDir(slugC), "spec.md"), "\n@@sleep 20000\n");
			await specEditor(alex).filter({ hasText: "@@sleep 20000" }).waitFor(T);
			await hideChat(alex);

			// From a phone the chat would lie over the spec: it stays closed, and the button that opens it says the agent is working.
			const phone = await e2e.open("alex", `/:org/w/:workspace/c/${slugC}`, { width: 390, height: 844 });
			try {
				await specAction(phone, "Start working →").click();
				await phone.waitForSelector("[data-view='container'][data-container-agent='running']", T);
				await phone.locator("[data-content] [data-sidebar-toggle='right'][data-activity='running']").waitFor(T);
				expect(await chat(phone).count()).toBe(0);
				// Their other window did not press Start: nothing opens there, or for the person watching.
				await alex.waitForSelector("[data-view='container'][data-container-agent='running']", T);
				await alex.locator("[data-content] [data-sidebar-toggle='right'][data-activity='running']").waitFor(T);
				expect(await chat(alex).count()).toBe(0);
				await hannah.waitForSelector("[data-view='container'][data-container-agent='running']", T);
				expect(await chat(hannah).count()).toBe(0);
				// On the phone the button opens the chat over the page, with the turn in it.
				await phone.getByRole("button", { name: "Show chat" }).click();
				await phone.locator(`[data-sidebar='right'][data-chat-id='${created.chatId}'][data-chat-status='running']`).waitFor(T);
			} finally {
				await phone.context().close();
			}
			await specAction(alex, "Stop").click();
			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", T);
			await alex.locator("[data-content] [data-sidebar-toggle='right']:not([data-activity])").waitFor(T);

			// On a wide window Start brings the chat back, showing this container's agent at work.
			await specAction(alex, "Start working →").click();
			await alex.locator(`[data-sidebar='right'][data-chat-id='${created.chatId}']`).waitFor(T);
			await alex.waitForSelector("[data-view='container'][data-container-agent='running']", T);
			// Closed while the agent is still at it, it is not forced open again.
			await hideChat(alex);
			await alex.locator("[data-spec-actions]").filter({ hasText: "Agent working" }).waitFor(T);
			expect((await containerOf(created.id)).agentState).toBe("running");
			expect(await chat(alex).count()).toBe(0);
			expect(await chat(hannah).count()).toBe(0);
			await specAction(alex, "Stop").click();
			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", T);
			expect(await chat(alex).count()).toBe(0);

			// Both get their chat back from the button at the edge of the view.
			for (const page of [alex, hannah]) {
				await page.locator("[data-content]").getByRole("button", { name: "Show chat" }).click();
				await chat(page).waitFor(T);
			}
		}),
		120_000,
	);
});

describe("the spec is a block editor that points at the canvas", () => {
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
			await alex.goto(`${wsUrl}/c/${slug}`, { waitUntil: "domcontentloaded" });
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
		"an image dragged from the canvas into the spec is referenced, not moved; spec.md has the reference and it survives a reload",
		journey("spec-reference-drag", pages, async () => {
			// A picture on the container's canvas.
			await alex.locator("[data-container-canvas] input[data-canvas-upload]").setInputFiles({ name: "grid-sketch.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") });
			const image = top(alex, CTR_CANVAS).filter({ has: alex.locator("img[alt='grid-sketch.png']") });
			await image.waitFor(T);
			await until("the picture is uploaded", () => loaded(image.locator("img")), (width) => width > 0, 15_000);
			await fit(alex, "[data-container-canvas]");
			const blocksBefore = await top(alex, CTR_CANVAS).count();
			const idOfImage = await image.getAttribute("data-bid");
			const placeBefore = await image.evaluate((el) => `${(el as HTMLElement).style.left},${(el as HTMLElement).style.top}`);

			// Dragged over the spec: the drop line shows between two blocks; let go, a reference is there.
			const from = await boxOf(image);
			const target = await boxOf(doc(alex).locator("h2").nth(1));
			const start = { x: from.x + from.width - 30, y: from.y + 14 };
			await alex.mouse.move(start.x, start.y);
			await alex.mouse.down();
			await alex.mouse.move(start.x + 6, start.y + 6, { steps: 2 });
			await alex.mouse.move(target.x + 80, target.y - 4, { steps: 14 });
			await specEditor(alex).locator("[data-drop-line]").waitFor(T);
			await alex.mouse.up();

			const card = doc(alex).locator(":scope > [data-reference='image']");
			await card.waitFor(T);
			expect(await card.getAttribute("data-target")).toMatch(/^uploads\/.*grid-sketch\.png$/);
			await until("the reference shows the picture", () => loaded(card.locator("img")), (width) => width > 0, 15_000);
			const lines = await outline(alex);
			const at = lines.findIndex((line) => line.startsWith("image:"));
			expect(lines[at + 1]).toMatch(/^h2:/);
			expect(await specEditor(alex).locator("[data-drop-line]").count()).toBe(0);
			await toast(alex, "It stays on the canvas").waitFor(T);

			// The block is still on the canvas, where it was.
			expect(await top(alex, CTR_CANVAS).count()).toBe(blocksBefore);
			await until("the block is back in its place", () => alex.locator(`${CTR_CANVAS} > [data-bid="${idOfImage}"]`).evaluate((el) => `${(el as HTMLElement).style.left},${(el as HTMLElement).style.top}`), (place) => place === placeBefore);

			// The agent reads the reference as a line of plain text.
			const path = (await card.getAttribute("data-target"))!;
			const line = `[[image:${path}]](grid-sketch.png)`;
			await until("spec.md on the runner has the reference line", () => specOf(slug), (text) => text.split("\n").includes(line), 15_000);

			// A note is referenced by its id and shows its kind and title; pressing it opens the note.
			const noteBlock = alex.locator(`${CTR_CANVAS} > [data-bid="${briefId}"]`);
			const noteBox = await boxOf(noteBlock);
			const below = await boxOf(card);
			await alex.mouse.move(noteBox.x + noteBox.width - 30, noteBox.y + 14);
			await alex.mouse.down();
			await alex.mouse.move(noteBox.x + noteBox.width - 24, noteBox.y + 20, { steps: 2 });
			await alex.mouse.move(below.x + 80, below.y + below.height + 3, { steps: 14 });
			await specEditor(alex).locator("[data-drop-line]").waitFor(T);
			await alex.mouse.up();
			const noteCard = doc(alex).locator(`:scope > [data-reference='block'][data-target='${briefId}']`);
			await noteCard.waitFor(T);
			expect(await noteCard.innerText()).toContain("Bulk select in the asset library");
			expect(await noteCard.innerText()).toContain("NOTE");
			expect(await noteBlock.count()).toBe(1);
			await until("spec.md has the block reference", () => specOf(slug), (text) => text.includes(`[[block:${briefId}]](Bulk select in the asset library)`), 15_000);
			await noteCard.locator("[data-reference-card]").click();
			await alex.locator("[data-container-canvas]").getByRole("button", { name: /Collapse/ }).first().waitFor(T);
			await alex.keyboard.press("Escape");

			// After a reload both are still references, and the picture still shows.
			await alex.reload({ waitUntil: "domcontentloaded" });
			await doc(alex).locator(":scope > [data-reference='image']").waitFor(T);
			await until("the picture shows after the reload", () => loaded(doc(alex).locator(":scope > [data-reference='image'] img")), (width) => width > 0, 15_000);
			expect(await doc(alex).locator(`:scope > [data-reference='block'][data-target='${briefId}']`).innerText()).toContain("Bulk select in the asset library");
			expect(await alex.locator(`${CTR_CANVAS} > [data-bid="${idOfImage}"]`).count()).toBe(1);
		}),
		120_000,
	);

	test(
		"a repository is mentioned from the slash menu and a block with @; a dropped file is uploaded and referenced; a workspace block is linked when referenced; a reference whose block is gone says so",
		journey("spec-reference-mention", pages, async () => {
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
			const heading = await boxOf(doc(alex).locator("h2").first());
			await alex.evaluate(
				async ({ x, y }) => {
					const data = new DataTransfer();
					data.items.add(new File(["a,b\n1,2\n"], "export.csv", { type: "text/csv" }));
					const target = document.elementFromPoint(x, y)!;
					if (!target.closest("[data-spec-editor]")) throw new Error("the drop point is not on the spec");
					const init = { dataTransfer: data, clientX: x, clientY: y, bubbles: true, cancelable: true };
					target.dispatchEvent(new DragEvent("dragenter", init));
					target.dispatchEvent(new DragEvent("dragover", init));
					await new Promise((r) => requestAnimationFrame(() => r(null)));
					if (!document.querySelector("[data-spec-editor] [data-drop-line]")) throw new Error("no drop line while files are over the spec");
					target.dispatchEvent(new DragEvent("drop", init));
				},
				{ x: heading.x + 40, y: heading.y + 2 },
			);
			const file = doc(alex).locator(":scope > [data-reference='file']");
			await file.waitFor(T);
			expect(await file.getAttribute("data-target")).toMatch(/^uploads\/.*export\.csv$/);
			expect(await file.innerText()).toMatch(/export\.csv[\s\S]*CSV · 8 B/);
			expect((await outline(alex))[1]).toMatch(/^file:export\.csv/);
			await until("spec.md references the uploaded file", () => specOf(slug), (text) => /^\[\[file:uploads\/[^\]]*export\.csv\]\]\(export\.csv\)$/m.test(text), 15_000);
			const uploaded = [...new Glob(`**/${slug}/uploads/*export.csv`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })];
			expect(uploaded.length).toBe(1);

			// A block of the workspace canvas that is not in the container yet is linked when it is referenced.
			const questions = e2e.seeded.blocks!.brief === briefId ? await idOfWorkspaceNote("Open questions") : "";
			expect(await alex.locator(`${CTR_CANVAS} > [data-bid="${questions}"]`).count()).toBe(0);
			const grip = await handleOf(alex, doc(alex).locator("h2").first());
			await alex.mouse.click(grip.x, grip.y);
			await alex.getByRole("menu", { name: "Block options" }).getByRole("menuitem", { name: "Reference a block below…" }).click();
			const blocks = alex.locator("[data-reference-menu='block']");
			await blocks.getByRole("combobox").fill("Open q");
			await blocks.getByRole("option", { name: /Open questions/ }).click();
			const linked = doc(alex).locator(`:scope > [data-reference='block'][data-target='${questions}']`);
			await linked.waitFor(T);
			await alex.locator(`${CTR_CANVAS} > [data-bid="${questions}"]`).waitFor(T);
			await until("the linked note is no longer missing", () => linked.getAttribute("data-missing"), (missing) => missing === null);
			expect(await linked.innerText()).toMatch(/Open questions[\s\S]*NOTE/);
			await until("the runner copied the note into the container", () => [...new Glob(`**/${slug}/canvas/${questions}.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })].length, (count) => count === 1, 15_000);

			// Hannah sees the same chips, live.
			await hannah.goto(`${wsUrl}/c/${slug}`, { waitUntil: "domcontentloaded" });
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

test("the container journey logged no errors", () => {
	// Refused requests (the delete that would lose work, a container that is gone) are logged by the browser as failed resources.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
