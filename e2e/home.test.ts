import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { addContext, navSection, boardRequest, byId, journey, moreItem, openCanvas, openProjectsPage, pickMode, selectionOf, showProjects, TOP, WIDE, workMode } from "./helpers.ts";

/**
 * Home: the workspace overview, where a workspace opens for a browser that has not been here: the workspace's name
 * and the work composer ("What needs doing?") first.
 *
 * The guide ("Getting started, one of each") is Home while it is open: ten rows in three groups, done from what the
 * workspace holds, only the first open row primary; a row's button opens its thing, an "Ask for something" row brings
 * the work composer up over the guide with its mode chosen, and "Hide the guide" leaves the composer.
 *
 * The composer: the person's sidebar pins are bookmarks, never context: it opens with no chip for them and a project
 * made then links none of them, while one added with `@` (offered first, under "Pinned") is a chip and goes with the
 * project; each mode goes straight to its result without a dialog (a working project, a spec to review, a
 * prototype block, an investigation's doc). Its "+" opens "Context for this work", where rows are ticked by category,
 * narrowed to "Selected only" and dropped, and what is confirmed becomes the composer's chips. (The block picker is the
 * project chat's Attach › Blocks, in `project-page.test.ts`.) Under the composer: "Needs you"
 * and "In progress", with a running investigation, their actions and their empty states. On a canvas, a file attached
 * in the composer goes with the request and is not put on the canvas. In the sidebar, every project is a row of the Work
 * section that says where it stands, "Needs input" in the warning colour while it asks a question, and Monitors says
 * how many checks fail ("unconfigured" while no live check has passed).
 */
let e2e: E2E;
let alex: Page;
let ws = "";
let brief = "";
let thread = "";
let research = "";
const T = { timeout: 20_000 };

type Ctr = { id: string; slug: string; title: string; flow: string; status: string; agentState: string | null; instructions: string; links: string[] };
type Sheet = { id: string | null; name: string; kind: string; investigation: { question: string; state: string; docId: string | null } | null };
type Guide = { steps: Record<string, boolean>; done: number; total: number; hiddenAt: string | null };
const containers = async () => (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${ws}/containers`)).containers;
const sheets = async () => (await e2e.api<{ sheets: Sheet[] }>("alex", `/v1/workspaces/${ws}/sheets`)).sheets;
const guide = async () => (await e2e.api<{ quickStart: Guide }>("alex", `/v1/workspaces/${ws}`)).quickStart;
const homePath = () => e2e.path("/:org/w/:workspace");
const atHome = (url: URL) => url.pathname === homePath();
const homeUrl = () => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace?home")}`;
const field = (page: Page) => page.locator("[data-view='home'] [data-composer='start']").first();
/** Picks what should come back: a mode of the composer (a spec is Work with "Create a spec first"). */
const kind = (target: Locator, value: "work" | "spec" | "prototype" | "investigate") => workMode(target, value);
const submit = (target: Locator) => target.locator("[data-composer-submit]");
/** The chosen mode, which the composer's field box carries. */
const modeNow = (target: Locator) => target.locator("[data-composer-mode-now]").getAttribute("data-composer-mode-now");
/** The primary button's label, without its ⌘↵ hint. */
const label = async (target: Locator) => (await submit(target).innerText()).replace(/⌘↵/g, "").trim();
const noDialog = async (page: Page) => expect(await page.locator("[data-dialog], [role='dialog']").count()).toBe(0);
/** The project the page is on. */
const projectOnPage = async (page: Page) => {
	await page.waitForURL(/\/c\/[^/?]+/, { timeout: 30_000 });
	const slug = /\/c\/([^/?]+)/.exec(page.url())![1]!;
	return until("the project exists", async () => (await containers()).find((c) => c.slug === slug) ?? null, (c) => !!c, 20_000) as Promise<Ctr>;
};
const toHome = async (page: Page) => {
	await page.goto(homeUrl());
	await page.locator("[data-view='home']").waitFor(T);
};

beforeAll(async () => {
	e2e = await startE2E();
	ws = e2e.seeded.workspace!.id;
	brief = e2e.seeded.blocks!.brief;
	thread = e2e.seeded.blocks!.thread;
	// Two canvases of the workspace; the brief and the thread are pinned to Alex's sidebar.
	research = (await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/sheets`, { json: { name: "Research" } })).id;
	await e2e.api("alex", `/v1/workspaces/${ws}/sheets`, { json: { name: "Support" } });
	const pin = (id: string, label: string) => ({ kind: "block", id, label, sheetId: null, blockType: "note" });
	await e2e.api("alex", "/v1/auth/me/preferences", { method: "PATCH", json: { pins: { [ws]: [pin(brief, "Brief"), pin(thread, "Thread")] } } });
}, 120_000);
afterAll(() => e2e?.stop());

describe("the guide on Home", () => {
	let page: Page;

	test(
		"a workspace's first run on Home: a machine, an agent and repositories, each done or with its one button; Not now leaves the start box",
		journey("first-run", () => [page], async () => {
			await e2e.api("alex", `/v1/workspaces/${ws}/quick-start`, { method: "PUT", json: { hidden: false } });
			page = await e2e.open("alex", "/:org/w/:workspace", WIDE, { places: true });
			const shown = page.locator("[data-view='home'] [data-first-run]");
			if ((await shown.count()) > 0) {
				for (const row of ["machine", "agent", "repos"]) await shown.locator(`[data-first-run-row='${row}']`).waitFor(T);
				await page.locator("[data-first-run-later] button").click();
				await shown.waitFor({ state: "detached", ...T });
			}
			await page.locator("[data-view='home'] [data-composer='start']").waitFor(T);
			await e2e.api("alex", `/v1/workspaces/${ws}/quick-start`, { method: "PUT", json: { hidden: true } });
			await page.close();
		}),
		90_000,
	);
});

describe("Home", () => {
	test(
		"a browser opens the workspace on Home; the places it visited stay open as tabs",
		journey("home-first-place", () => [alex], async () => {
			alex = await e2e.open("alex", "/:org/w/:workspace", WIDE, { places: true });
			await alex.waitForURL(atHome, T);
			await field(alex).waitFor(T);
			expect((await alex.locator("[data-overview-head] [data-overview-name]").innerText()).trim()).not.toBe("");
			expect(await alex.locator("[data-view='home'] h1").count()).toBe(1);
			expect(await alex.locator("[data-overview-composer] [placeholder='What needs doing? Type @ to add context, / for actions.']").count()).toBeGreaterThan(0);
			expect(await alex.locator("[data-getting-started]").count()).toBe(0);
			// What it starts as and the spec switch are there from the first look.
			expect(await field(alex).locator("[data-composer-modes]").count()).toBe(1);
			expect(await modeNow(field(alex))).toBe("work");
			expect(await field(alex).locator("[data-composer-spec-first]").getAttribute("data-composer-spec-first")).toBe("off");
			expect(await label(field(alex))).toBe("Start");
			expect(await submit(field(alex)).isDisabled()).toBe(true);
			// "Write a spec first" is Project's checkbox in the mode menu: ticked from Ask it picks Project, the menu stays open,
			// and the closed picker says so. Unticked, Project stays. Neither + nor Start's arrow lists it any more.
			await pickMode(field(alex), "ask");
			await field(alex).locator("[data-composer-modes]").click();
			const specItem = alex.locator("[role='menu'] [data-composer-spec-first-item]");
			expect(await specItem.getAttribute("role")).toBe("menuitemcheckbox");
			expect(await specItem.getAttribute("aria-checked")).toBe("false");
			await specItem.click();
			await field(alex).locator("[data-composer-mode-now='work'][data-composer-spec-first='on']").waitFor(T);
			expect(await specItem.getAttribute("aria-checked")).toBe("true");
			expect(await label(field(alex))).toBe("Start with a spec");
			await alex.keyboard.press("Escape");
			await specItem.waitFor({ state: "detached", ...T });
			expect(await field(alex).locator("[data-composer-modes]").getAttribute("aria-label")).toBe("What it starts: Project, with a spec first");
			expect((await field(alex).locator("[data-composer-modes] [data-composer-picker-detail]").innerText()).trim()).toBe("with spec");
			await field(alex).locator("[data-composer-modes]").click();
			await specItem.click();
			await field(alex).locator("[data-composer-mode-now='work'][data-composer-spec-first='off']").waitFor(T);
			await alex.keyboard.press("Escape");
			expect(await field(alex).locator("[data-composer-modes] [data-composer-picker-detail]").count()).toBe(0);
			for (const opener of ["[data-composer-attach]", "[data-composer-start-menu]"]) {
				await field(alex).locator(opener).click();
				await alex.locator("[role='menu']").first().waitFor(T);
				expect(await alex.locator("[data-composer-spec-first-item]").count()).toBe(0);
				expect(await alex.locator("[role='menu']", { hasText: "Before the agent starts" }).count()).toBe(0);
				if (opener === "[data-composer-attach]") expect(await alex.locator("[role='menu'] [data-composer-empty]").count()).toBe(1);
				await alex.keyboard.press("Escape");
			}
			// The bare address is Home each time; the place visited is its tab, still open, and it reopens there.
			const tab = (name: string) => alex.locator("[data-tab-strip] [data-tab]", { hasText: name }).first();
			await openProjectsPage(alex);
			await alex.locator("[data-view='projects'] [data-projects-list]").waitFor(T);
			await alex.goto(`${e2e.baseUrl}${homePath()}`);
			await field(alex).waitFor(T);
			await tab("Projects").click();
			await alex.waitForURL(/\/projects$/, T);
			// A canvas too: its tab stays open and opens it.
			await alex.goto(`${e2e.baseUrl}${homePath()}?sheet=${research}`);
			await alex.locator(`[data-view='canvas'][data-sheet='${research}']`).waitFor(T);
			await alex.goto(`${e2e.baseUrl}${homePath()}`);
			await field(alex).waitFor(T);
			await tab("Research").click();
			await alex.locator(`[data-view='canvas'][data-sheet='${research}']`).waitFor(T);
			// "New project" on the Projects page goes to Home.
			await openProjectsPage(alex);
			await alex.locator("[data-view='projects'] [data-new-project] button").click();
			await alex.waitForURL(atHome, T);
		}),
		90_000,
	);

	test(
		"sidebar pins are not context: the composer opens without them; a pin added with @ is a chip and goes with the project, the other pin does not (Start work)",
		journey("home-pins", () => [alex], async () => {
			const chips = () => field(alex).locator("[data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")!));
			// Two pins (More counts them; they are on the Pinned page), and not one chip for them.
			await until("More counts the two pins", async () => Number((await (await moreItem(alex, "pinned")).innerText()).replace(/\D+/g, "") || "0"), (n) => n >= 2);
			await alex.keyboard.press("Escape");
			await field(alex).locator("[data-composer-text]").waitFor(T);
			expect(await chips()).toEqual([]);

			// Added on purpose: `@` offers the pin first, and it is an ordinary chip, removable like any other.
			const text = field(alex).locator("[data-composer-text]");
			await text.click();
			await text.pressSequentially("Tidy the asset list @Brief");
			await alex.keyboard.press("Enter");
			const briefChip = field(alex).locator(`[data-composer-chip^='block:${brief}']`);
			await briefChip.waitFor(T);
			expect((await chips()).length).toBe(1);
			expect(await briefChip.locator("button[aria-label^='Remove ']").count()).toBe(1);
			// What the agent is given as context is what it says back.
			await text.fill("Tidy the asset list\n@@context");
			const had = (await containers()).length;
			expect(await label(field(alex))).toBe("Start");
			await submit(field(alex)).click();
			const project = await projectOnPage(alex);
			await noDialog(alex);
			expect(project.flow).toBe("direct");
			expect(project.instructions).toContain("Tidy the asset list");
			expect((await containers()).length).toBe(had + 1);
			// The added pin goes with it; the other pin, never added, does not.
			const linked = await until("the project links the added pin", async () => (await containers()).find((c) => c.id === project.id)?.links ?? [], (links) => links.includes(brief), 30_000);
			expect(linked).not.toContain(thread);

			// Home's composer starts over: empty, still with no pin chip.
			await toHome(alex);
			expect(await chips()).toEqual([]);
			expect(await field(alex).locator("[data-composer-text]").inputValue()).toBe("");
		}),
		150_000,
	);

	test(
		"Start with a spec, Build prototype and Investigate from Home each go straight to their result without a dialog",
		journey("home-kinds", () => [alex], async () => {
			// Start with a spec (Work with "Create a spec first"): a project with flow `spec`, on its page.
			await kind(field(alex), "spec");
			expect(await label(field(alex))).toBe("Start with a spec");
			await field(alex).locator("[data-composer-text]").fill("Plan the onboarding flow");
			await submit(field(alex)).click();
			const spec = await projectOnPage(alex);
			await noDialog(alex);
			expect(spec.flow).toBe("spec");
			expect(spec.instructions).toContain("Plan the onboarding flow");

			// Build prototype: made in the prototype library, never on a canvas; the Prototypes page opens and lists it.
			// It is given the brief (with `@`), so it has something to build from rather than questions to ask.
			await toHome(alex);
			await kind(field(alex), "prototype");
			expect(await label(field(alex))).toBe("Build prototype");
			await field(alex).locator("[data-composer-text]").click();
			await field(alex).locator("[data-composer-text]").pressSequentially("@Brief");
			await alex.keyboard.press("Enter");
			await field(alex).locator(`[data-composer-chip^='block:${brief}']`).waitFor(T);
			await field(alex).locator("[data-composer-text]").fill("A settings screen for teams");
			const listed = async () => (await e2e.api<{ prototypes: unknown[] }>("alex", `/v1/workspaces/${ws}/library`)).prototypes.length;
			const before = await listed();
			await submit(field(alex)).click();
			// The Prototypes page holds the request, then opens the one prototype's page once the library lists it.
			await alex.waitForURL(/\/prototypes\/[^/?]+/, { timeout: 60_000 });
			await alex.getByRole("heading", { name: "A settings screen for teams" }).first().waitFor(T);
			expect(await listed()).toBe(before + 1);
			expect(await alex.locator("[data-dialog]").count()).toBe(0);
			await until("the guide counts it", async () => (await guide()).steps.prototype, Boolean, 30_000);

			// Investigate: a new doc, an investigation with the question that answers in it.
			await toHome(alex);
			await kind(field(alex), "investigate");
			expect(await label(field(alex))).toBe("Research project");
			await field(alex).locator("[data-composer-text]").fill("Where are assets deleted?");
			await submit(field(alex)).click();
			await alex.waitForURL(/\/docs\/doc_/, { timeout: 30_000 });
			const docId = /\/docs\/(doc_[^/?]+)/.exec(alex.url())![1]!;
			await noDialog(alex);
			const made = (await until("its record", sheets, (list) => list.some((sheet) => sheet.investigation?.docId === docId))).find((sheet) => sheet.investigation?.docId === docId)!;
			expect(made.kind).toBe("investigation");
			expect(made.investigation?.question).toBe("Where are assets deleted?");
			// (This browser shows boards as their old canvas: the doc and its bar are the investigations journey's.)
			await until("it finishes", async () => (await sheets()).find((sheet) => sheet.id === made.id)?.investigation?.state, (state) => state === "finished", 90_000);
		}),
		300_000,
	);

	test(
		"Pick up and the sidebar's groups: a question to answer, work to review, a working project and a running investigation, each opening its place; then nothing running",
		journey("home-rows", () => [alex], async () => {
			const start = (instructions: string) => e2e.api<Ctr>("alex", `/v1/workspaces/${ws}/containers`, { json: { instructions, start: true, flow: "direct", blockIds: [], repos: [] } });
			const asks = await start("Rename the export\n@@ask Which format? | CSV | JSON");
			await until("the agent asked", async () => (await containers()).find((c) => c.id === asks.id)?.agentState ?? null, (state) => state === "awaiting_input", 90_000);
			// What the scripted agent does with these two: it works for a while.
			const works = await start("Speed up the list\n@@sleep 40000");
			const running = await e2e.api<{ sheetId: string; docId: string }>("alex", `/v1/workspaces/${ws}/investigations`, { json: { question: "Why is the list slow?\n@@sleep 40000" } });
			await until("the project's agent is at work", async () => (await containers()).find((c) => c.id === works.id)?.agentState ?? null, (state) => state === "running", 90_000);
			await toHome(alex);
			// Home's Needs you lists what waits; the sidebar's one list of projects says it: needs you in the warning colour, working with a turning icon.
			const pickUp = alex.locator("[data-home-section='needs-you']");
			const tree = await navSection(alex, "projects");
			const inGroup = (group: "needs_you" | "working", id: string) => tree.locator(`[data-nav-doc='${id}'][data-nav-kind='project']:has(${group === "needs_you" ? "[data-nav-status='warn']" : "[data-nav-status] .animate-spin"})`);
			// The agent's question.
			const answer = pickUp.locator(`[data-home-row='${asks.slug}']`);
			await answer.waitFor(T);
			expect((await answer.locator("[data-home-list-state]").innerText()).trim()).toBe("Asks a question");
			expect((await answer.getByRole("button").innerText()).trim()).toBe("Answer");
			await inGroup("needs_you", asks.id).waitFor(T);
			expect((await inGroup("needs_you", asks.id).locator("[data-nav-note]").innerText()).trim()).toBe("asks");
			// Finished work waits for a review: the project made from Home earlier.
			await until("something to review", () => pickUp.locator("[data-home-list-state]").allInnerTexts(), (notes) => notes.some((note) => note.trim() === "Ready to review"));
			// The questions come first.
			expect((await pickUp.locator("[data-home-list-state]").first().innerText()).trim()).toBe("Asks a question");
			// What is under way: the project.
			await inGroup("working", works.id).waitFor(T);
			// The running investigation is a doc of its own, which opens.
			const made = (await sheets()).find((sheet) => sheet.investigation?.docId === running.docId)!;
			expect(made.investigation?.question).toContain("Why is the list slow?");
			expect(made.investigation?.state).toBe("running");
			// Its row goes to the project.
			await answer.locator("a").first().click();
			await alex.waitForURL(new RegExp(`/c/${asks.slug}`), T);

			// Once nothing runs any more the icon stops turning; what needs you is still listed.
			await toHome(alex);
			await inGroup("working", works.id).waitFor({ state: "detached", timeout: 120_000 });
			await answer.waitFor();
		}),
		300_000,
	);

	test(
		"\"+\" in the composer opens Context for this work: rows ticked by category, narrowed to Selected, one dropped, and what is confirmed lands as chips",
		journey("home-context", () => [alex], async () => {
			await toHome(alex);
			const chips = () => field(alex).locator("[data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")!));
			await until("no chips", chips, (ids) => ids.length === 0, 20_000);
			await addContext(field(alex));
			const dialog = alex.locator("[data-dialog='context-selector']");
			await dialog.waitFor(T);
			const category = (id: string) => dialog.locator(`[data-selector-category='${id}']`);
			const rows = dialog.locator("[data-selector-list] [data-selector-row]");
			const row = (id: string) => dialog.locator(`[data-selector-list] [data-selector-row='${id}']`);
			const listed = () => rows.evaluateAll((els) => els.map((el) => el.getAttribute("data-selector-row")!));
			const picked = () => rows.evaluateAll((els) => els.filter((el) => el.hasAttribute("data-picked")).map((el) => el.getAttribute("data-selector-row")!));
			const foot = () => dialog.locator("[data-picker-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-picker-chip")!));
			const confirm = dialog.locator("[data-selector-confirm] button");
			const confirmText = async () => (await confirm.innerText()).trim();
			// It opens on Everything with nothing chosen.
			expect(await category("all").getAttribute("aria-current")).toBe("true");
			expect(await confirmText()).toBe("Use 0 items");
			await dialog.locator("[data-picker-none]").waitFor(T);

			// Work lists the projects: two are ticked, one by its box and one by its row.
			await category("projects").click();
			await until("Work is the category", () => category("projects").getAttribute("aria-current"), (value) => value === "true");
			await until("the projects are listed", listed, (ids) => ids.length >= 2, 20_000);
			const [one, two] = (await listed()) as [string, string];
			const title = (await row(one).getByRole("checkbox").getAttribute("aria-label"))!;
			await row(one).getByRole("checkbox").click();
			await row(two).locator("span").filter({ hasText: /\S/ }).first().click();
			await until("both are ticked", picked, (ids) => ids.length === 2 && ids.includes(one) && ids.includes(two));
			expect(await confirmText()).toBe("Use 2 items");

			// Repositories lists only them: one is ticked, and the projects stay chosen.
			await category("repositories").click();
			await until("the projects are not listed", listed, (ids) => ids.length > 0 && !ids.includes(one) && !ids.includes(two), 20_000);
			const repo = (await listed())[0]!;
			await row(repo).getByRole("checkbox").click();
			await until("the repository is ticked", picked, (ids) => ids.length === 1 && ids[0] === repo);
			expect(await foot()).toEqual([`project:${one}`, `project:${two}`, `repo:${repo}`]);
			expect(await confirmText()).toBe("Use 3 items");

			// "Selected only" with Everything: the three chosen rows and nothing else.
			const only = dialog.locator("[data-picker-only-selected]");
			expect((await only.innerText()).trim()).toBe("Selected only (3)");
			await only.getByRole("checkbox", { name: "Selected only" }).click();
			await category("all").click();
			await until("only what is chosen", async () => (await listed()).sort(), (ids) => ids.join() === [one, two, repo].sort().join());
			// Dropping a row there takes it out of the list, the foot and the count.
			await row(two).getByRole("checkbox").click();
			await row(two).waitFor({ state: "detached", ...T });
			expect((await listed()).sort()).toEqual([one, repo].sort());
			expect(await foot()).toEqual([`project:${one}`, `repo:${repo}`]);
			expect((await only.innerText()).trim()).toBe("Selected only (2)");
			expect(await confirmText()).toBe("Use 2 items");

			// Confirmed: the dialog goes, and the composer has the two as chips, in the order they were chosen.
			await confirm.click();
			await dialog.waitFor({ state: "detached", ...T });
			await until("the chips", chips, (ids) => ids.join() === [`project:${one}`, `repo:${repo}`].join());
			expect(await field(alex).locator(`[data-composer-chip='project:${one}']`).innerText()).toContain(title);

			// Opened again, it starts from what the composer has; Cancel changes nothing.
			await addContext(field(alex));
			await dialog.waitFor(T);
			expect(await foot()).toEqual([`project:${one}`, `repo:${repo}`]);
			await dialog.getByRole("button", { name: "Cancel" }).click();
			await dialog.waitFor({ state: "detached", ...T });
			expect(await chips()).toEqual([`project:${one}`, `repo:${repo}`]);

			// Removed again, for the journeys that follow.
			for (const key of [`project:${one}`, `repo:${repo}`]) await field(alex).locator(`[data-composer-chip='${key}'] button[aria-label^='Remove ']`).click();
			await until("no chips again", chips, (ids) => ids.length === 0);
		}),
		120_000,
	);

	test(
		"a doc dragged from Home's Recent files onto Context for this work lands as a chip in its foot",
		journey("home-context-drag", () => [alex], async () => {
			await toHome(alex);
			const docRow = alex.locator("[data-home-section='recent'] [data-home-row]", { hasText: "Doc" }).first();
			await docRow.waitFor(T);
			const docId = (await docRow.getAttribute("data-home-row"))!;
			await addContext(field(alex));
			const dialog = alex.locator("[data-dialog='context-selector']");
			await dialog.waitFor(T);
			const dataTransfer = await alex.evaluateHandle(() => new DataTransfer());
			await docRow.dispatchEvent("dragstart", { dataTransfer });
			await dialog.dispatchEvent("dragover", { dataTransfer });
			await dialog.dispatchEvent("drop", { dataTransfer });
			await alex.evaluate(() => window.dispatchEvent(new DragEvent("dragend")));
			await until("the doc is a chip in the foot", () => dialog.locator("[data-picker-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-picker-chip")!)), (keys) => keys.join() === `doc:${docId}`);
			await alex.keyboard.press("Escape");
			await dialog.waitFor({ state: "hidden", ...T });
		}),
		120_000,
	);

	test(
		"a right-click on a row of Home opens the thing's rich menu: what it is, Open in new tab, and Attach to… with your context, projects and docs",
		journey("home-row-menu", () => [alex], async () => {
			await toHome(alex);
			const docRow = alex.locator("[data-home-section='recent'] [data-home-row]", { hasText: "Doc" }).first();
			await docRow.waitFor(T);
			const docId = (await docRow.getAttribute("data-home-row"))!;
			const title = (await docRow.locator("[data-home-list-name]").innerText()).trim();
			await docRow.locator("[data-home-list-name]").click({ button: "right" });
			// The sidebar row's menu, not the bare list of "Attach to" targets.
			const menu = alex.locator("[data-nav-item-menu='doc']");
			await menu.waitFor(T);
			expect(await menu.getAttribute("aria-label")).toBe(`Doc ${title}`);
			expect(await menu.locator("[data-nav-item-meta]").innerText()).toContain("Doc");
			const newTab = menu.locator("[data-doc-command='open-new-tab']");
			expect(await newTab.getAttribute("target")).toBe("_blank");
			expect(await newTab.getAttribute("href")).toContain(`/docs/${docId}`);
			// Attach to… lists your context first, then the projects and docs, and attaches with no question asked.
			await menu.locator("[data-nav-item-attach]").click();
			const targets = alex.locator("[data-nav-item-targets]");
			await targets.waitFor(T);
			expect(await targets.locator("[data-attach-target]").first().getAttribute("data-attach-target")).toBe("context");
			expect(await targets.locator(`[data-attach-target='${docId}']`).count()).toBe(0);
			await targets.locator("[data-attach-target='context']").click();
			await menu.waitFor({ state: "detached", ...T });
			const chip = field(alex).locator(`[data-composer-chip='doc:${docId}']`);
			await chip.waitFor(T);
			await chip.locator("button[aria-label^='Remove ']").click();
			await chip.waitFor({ state: "detached", ...T });
		}),
		120_000,
	);

	test(
		"a canvas is picked whole in Context for this work, from Canvases or from its own view, and lands as one chip",
		journey("home-context-canvas", () => [alex], async () => {
			const canvas = { id: (await e2e.api<Sheet>("alex", `/v1/workspaces/${ws}/sheets`, { method: "POST", json: { name: "Salon moodboard", kind: "canvas" } })).id! };
			await toHome(alex);
			const chips = () => field(alex).locator("[data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")!));
			await until("no chips", chips, (ids) => ids.length === 0, 20_000);
			await addContext(field(alex));
			const dialog = alex.locator("[data-dialog='context-selector']");
			await dialog.waitFor(T);
			const row = dialog.locator(`[data-selector-list] [data-selector-row='${canvas.id}']`);
			const foot = () => dialog.locator("[data-picker-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-picker-chip")!));

			// Canvases lists it beside the docs; ticked, it is one item in the foot.
			await dialog.locator("[data-selector-category='canvases']").click();
			await row.waitFor(T);
			expect(await row.innerText()).toContain("Salon moodboard");
			await row.getByRole("checkbox").click();
			await until("the canvas is chosen", foot, (keys) => keys.join() === `canvas:${canvas.id}`);
			expect((await dialog.locator("[data-selector-confirm] button").innerText()).trim()).toBe("Use 1 item");

			// Its own view under Blocks says it is given whole, and unticking it there takes it out.
			await dialog.locator("[data-selector-category='blocks']").click();
			await dialog.locator(`[data-picker-canvas='${canvas.id}']`).click();
			const whole = dialog.locator(`[data-pick-canvas='${canvas.id}']`);
			await whole.waitFor(T);
			expect(await whole.getAttribute("data-picked")).toBe("true");
			await whole.getByRole("checkbox").click();
			await until("the canvas is out", foot, (keys) => keys.length === 0);
			await whole.getByRole("checkbox").click();
			await until("the canvas is back", foot, (keys) => keys.join() === `canvas:${canvas.id}`);

			// Confirmed: the composer has it as a chip, sent as a canvas thing that the API reads block by block.
			await dialog.locator("[data-selector-confirm] button").click();
			await dialog.waitFor({ state: "detached", ...T });
			await until("the canvas chip", chips, (ids) => ids.join() === `canvas:${canvas.id}`);
			await field(alex).locator(`[data-composer-chip='canvas:${canvas.id}'] button[aria-label^='Remove ']`).click();
			await until("no chips again", chips, (ids) => ids.length === 0);
		}),
		120_000,
	);
});

describe("the work composer on a board", () => {
	let page: Page;

	test(
		"a file attached in the composer goes with the request and is not added to the board",
		journey("home-attach", () => [page], async () => {
			page = await openCanvas(e2e, "alex", WIDE);
			// A project of an earlier test may finish meanwhile and put its report beside it: that block is not the file's.
			const blocks = () => page.locator(`${TOP}:not(:has([data-report-block]))`).evaluateAll((els) => els.map((el) => el.getAttribute("data-bid")!).sort());
			await byId(page, brief).locator("[data-note-head]").click();
			await until("one block selected", () => selectionOf(page), (ids) => ids.length === 1);
			const bar = boardRequest(page);
			await bar.waitFor(T);
			const before = await blocks();
			// "Attach": the file chooser of the composer, not the board's upload.
			const chooser = page.locator("[data-board-request] [data-composer-picker]");
			await chooser.setInputFiles({ name: "requirements.txt", mimeType: "text/plain", buffer: Buffer.from("Keep the export under two seconds.\n") });
			const attached = page.locator("[data-board-request] [data-composer-attachments] [data-attachment='requirements.txt']");
			await attached.waitFor(T);
			await page.locator("[data-board-request] [data-attachment='requirements.txt'][data-attachment-state='ready']").waitFor(T);
			expect(await blocks()).toEqual(before);
			expect(await page.locator(TOP, { hasText: "requirements.txt" }).count()).toBe(0);
			// Removed and attached again: still only in the composer.
			await attached.getByRole("button", { name: "Remove requirements.txt" }).click();
			await attached.waitFor({ state: "detached", ...T });
			await chooser.setInputFiles({ name: "requirements.txt", mimeType: "text/plain", buffer: Buffer.from("Keep the export under two seconds.\n") });
			await attached.waitFor(T);
			await page.locator("[data-board-request] [data-attachment='requirements.txt'][data-attachment-state='ready']").waitFor(T);

			// The request is sent with it: a project, and the board has what it had.
			await kind(bar, "work");
			await bar.locator("[data-composer-text]").fill("Make the export faster");
			await submit(bar).click();
			const project = await projectOnPage(page);
			expect(project.flow).toBe("direct");
			await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`);
			await page.waitForSelector("[data-view='canvas'][data-sheet='first'] [data-canvas][data-sync='synced'] [data-bid]", T);
			const after = await blocks();
			expect(after.filter((id) => !before.includes(id)).length).toBeLessThanOrEqual(1);
			expect(await page.locator(`${TOP}:has([data-file-block], [data-image-block])`, { hasText: "requirements.txt" }).count()).toBe(0);
			expect(await page.locator(TOP, { hasText: "requirements.txt" }).count()).toBe(0);
		}),
		180_000,
	);
});

describe("the sidebar", () => {
	const closeMore = (page: Page) => page.keyboard.press("Escape");
	/** More's row of monitors: what it says beside its name. */
	const monitorsNote = async (page: Page) => {
		const text = (await (await moreItem(page, "monitors")).innerText()).replace(/\s+/g, " ").trim();
		await closeMore(page);
		return text;
	};

	test(
		"every place under More opens its page and is marked there; a project that asks is under Needs you in the sidebar, and Monitors says while a monitor fails",
		journey("home-sidebar", () => [alex], async () => {
			await toHome(alex);
			await showProjects(alex, "sidebar");
			// More holds the places; each opens its page and is the one marked there.
			for (const [id, view] of [["monitors", "[data-view='monitors']"], ["insights", "[data-view='insights']"], ["apps", "[data-view='apps']"], ["feedback", "[data-view='feedback']"]] as const) {
				await (await moreItem(alex, id)).click();
				await alex.locator(view).first().waitFor(T);
				await until(`${id} is marked as the open place`, async () => (await moreItem(alex, id)).getAttribute("data-current"), (current) => current === "");
				await closeMore(alex);
			}
			await toHome(alex);

			// A project is a row of Work's list, under the group of what it waits for.
			const tree = await navSection(alex, "projects");
			const projectRow = (id: string) => tree.locator(`[data-nav-doc='${id}'][data-nav-kind='project']`);
			// Needs you: the rows in the warning colour, first in Projects' one list.
			// (A draft whose spec waits for review is warn too, as on Home; only the rows that ask count here.)
			const needsYou = tree.locator("[data-nav-kind='project']:has([data-nav-status='warn'])").filter({ has: alex.locator("[data-nav-note]", { hasText: /^(asks|failed)$/ }) });
			const answer = async (id: string) => {
				const { chatId } = await e2e.api<{ chatId: string }>("alex", `/v1/containers/${id}`);
				await e2e.api("alex", `/v1/chats/${chatId}/messages`, { json: { text: "The first one.", provider: "fake" } });
				await until("the question is answered", async () => (await containers()).find((c) => c.id === id)?.agentState ?? null, (state) => state !== "awaiting_input" && state !== "running", 60_000);
			};
			for (const waiting of (await containers()).filter((c) => c.agentState === "awaiting_input")) await answer(waiting.id);
			await until("no project needs you", () => needsYou.count(), (n) => n === 0, 20_000);
			// One project asks a question: it comes first in Active, its word says it asks, and Home's badge counts it.
			const asks = await e2e.api<Ctr>("alex", `/v1/workspaces/${ws}/containers`, { json: { instructions: "Rename the import\n@@ask Which name? | load | read", start: true, flow: "direct", blockIds: [], repos: [] } });
			await projectRow(asks.id).waitFor(T);
			await until("the agent asked", async () => (await containers()).find((c) => c.id === asks.id)?.agentState ?? null, (state) => state === "awaiting_input", 90_000);
			await tree.locator(`[data-nav-doc='${asks.id}'] [data-nav-status='warn']`).waitFor(T);
			expect(await tree.locator("[data-nav-doc]").first().getAttribute("data-nav-doc")).toBe(asks.id);
			expect((await projectRow(asks.id).locator("[data-nav-note]").innerText()).trim()).toBe("asks");
			// Answered, nothing waits any more.
			await answer(asks.id);
			await until("the row no longer asks", () => needsYou.count(), (n) => n === 0, 20_000);

			// No check is live yet: Monitors does not say failing.
			expect(await monitorsNote(alex)).not.toContain("failing");
			// A live flow whose last run failed.
			const flow = await e2e.api<{ id: string; liveAt: string | null }>("alex", `/v1/workspaces/${ws}/monitors/flows`, {
				json: { name: "API is up", active: true, steps: [{ id: "s1", name: "Health", method: "GET", url: "http://127.0.0.1:9/health", timeoutMs: 2000 }] },
			});
			if (!flow.liveAt) await e2e.api("alex", `/v1/monitors/flows/${flow.id}/turn-on`, { json: {} });
			await e2e.api("alex", `/v1/monitors/flows/${flow.id}/run`, { json: {} }).catch(() => {});
			await until("the flow's run failed", async () => (await e2e.api<{ flows: { id: string; lastRun: { status: string } | null }[] }>("alex", `/v1/workspaces/${ws}/monitors/flows`)).flows.find((f) => f.id === flow.id)?.lastRun?.status ?? null, (state) => state === "failed", 30_000);
			await alex.goto(`${e2e.baseUrl}${homePath()}/monitors`);
			await alex.locator("[data-view='monitors']").waitFor(T);
			await until("More says it fails", () => monitorsNote(alex), (text) => text.includes("1 failing"), 20_000);
			// Paused, it is not a check that fails any more.
			await e2e.api("alex", `/v1/monitors/flows/${flow.id}`, { method: "PATCH", json: { active: false } });
			await until("More no longer says so", () => monitorsNote(alex), (text) => !text.includes("failing"), 20_000);
		}),
		240_000,
	);
});

test("Home logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
