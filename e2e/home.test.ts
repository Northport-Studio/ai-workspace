import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { navSection, boardRequest, byId, journey, openCanvas, openProjectsPage, selectionOf, showProjects, TOP, WIDE, workMode } from "./helpers.ts";

/**
 * Home: where a workspace opens for a browser that has not been here, with the work composer first
 * ("What do you want to work on?").
 *
 * The guide ("Getting started, one of each") is Home while it is open: ten rows in three groups, done from what the
 * workspace holds, only the first open row primary; a row's button opens its thing, an "Ask for something" row brings
 * the work composer up over the guide with its mode chosen, and "Hide the guide" leaves the composer.
 *
 * The composer: the person's sidebar pins are one chip ("2 Pinned") that lists them, and every one of them goes with
 * the project that is made; each mode goes straight to its result without a dialog (a working project, a spec to review, a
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
const homeUrl = () => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace/home")}`;
const field = (page: Page) => page.locator("[data-view='home'] [data-composer='work']").first();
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
		"while the guide is open Home is the guide: ten rows in three groups, N of 10, done rows without a button and only the first open row primary",
		journey("home-guide", () => [page], async () => {
			await e2e.api("alex", `/v1/workspaces/${ws}/quick-start`, { method: "PUT", json: { hidden: false } });
			// The guide's old address leads to Home.
			page = await e2e.open("alex", "/:org/w/:workspace/start", WIDE);
			await page.waitForURL(/\/home$/, T);
			const shown = page.locator("[data-view='home'] [data-getting-started]");
			await shown.waitFor(T);
			// The composer is not there until it is asked for: Home is the guide.
			expect(await page.locator("[data-view='home'] [data-composer]").count()).toBe(0);
			expect(await page.locator("[data-home-section]").count()).toBe(0);
			const rows = shown.locator("[data-quick-start-row]");
			await until("ten rows", () => rows.count(), (n) => n === 10, 20_000);
			expect(await rows.evaluateAll((els) => els.map((el) => el.getAttribute("data-quick-start-row")))).toEqual(["repo", "context", "invite", "work", "spec", "prototype", "investigate", "monitor", "numbers", "app"]);
			const groups = await shown.locator("[data-quick-start-group]").evaluateAll((els) => els.map((el) => ({ id: el.getAttribute("data-quick-start-group"), rows: [...el.querySelectorAll("[data-quick-start-row]")].map((row) => row.getAttribute("data-quick-start-row")) })));
			expect(groups).toEqual([
				{ id: "bring", rows: ["repo", "context", "invite"] },
				{ id: "ask", rows: ["work", "spec", "prototype", "investigate"] },
				{ id: "keep", rows: ["monitor", "numbers", "app"] },
			]);
			// What is done is what the workspace holds, as the API counts it.
			const now = await guide();
			expect(now.total).toBe(10);
			expect(now.steps.repo).toBe(true);
			expect(now.steps.context).toBe(true);
			expect(now.steps.investigate).toBe(false);
			await until("the count", () => shown.getAttribute("data-quick-start"), (value) => value === `${now.done}/10`, 15_000);
			expect((await shown.locator("[data-quick-start-count]").innerText()).trim()).toBe(`${now.done} of 10 done`);
			const state = await rows.evaluateAll((els) => els.map((el) => ({ step: el.getAttribute("data-quick-start-row")!, done: el.hasAttribute("data-done"), primary: el.hasAttribute("data-primary"), buttons: el.querySelectorAll("button, a[href]").length })));
			for (const row of state) expect({ step: row.step, done: row.done, buttons: row.buttons }).toEqual({ step: row.step, done: !!now.steps[row.step], buttons: now.steps[row.step] ? 0 : 1 });
			// One primary button: the first row that is still open.
			const firstOpen = state.find((row) => !row.done)!.step;
			expect(state.filter((row) => row.primary).map((row) => row.step)).toEqual([firstOpen]);
			expect(await page.getByRole("dialog").count()).toBe(0);
		}),
		90_000,
	);

	test(
		"a row's button opens its thing: Add an app goes to Apps, Add a check opens the one dialog, and an Ask row brings the composer up with its mode chosen",
		journey("home-guide-rows", () => [page], async () => {
			const shown = page.locator("[data-view='home'] [data-getting-started]");
			// "Host an app": the Apps page.
			await shown.locator("[data-quick-start-row='app']").getByRole("button").click();
			await page.waitForURL(/\/apps$/, T);
			await page.goBack();
			await shown.waitFor(T);
			// "Add a monitor": the dialog that writes a check by hand, over the guide.
			await shown.locator("[data-quick-start-row='monitor']").getByRole("button").click();
			await page.locator("[data-monitor-dialog='hand']").waitFor(T);
			await page.locator("[data-monitor-dialog='hand']").getByRole("button", { name: "Cancel" }).click();
			await page.locator("[data-monitor-dialog='hand']").waitFor({ state: "detached", ...T });
			// "Investigate": the work composer over the guide, with that mode chosen and its word on the button.
			await shown.locator("[data-quick-start-row='investigate']").getByRole("button").click();
			const ask = page.locator("[data-view='home'] [data-home-ask] [data-composer='work']");
			await ask.waitFor(T);
			expect(await modeNow(ask)).toBe("investigate");
			expect(await label(ask)).toBe("Investigate");
			await shown.waitFor();
			// Another row changes the mode of the same composer.
			await shown.locator("[data-quick-start-row='prototype']").getByRole("button").click();
			await until("the mode follows", () => modeNow(ask), (value) => value === "prototype");
			expect(await label(ask)).toBe("Build prototype");
			// Escape in it puts it away again.
			await ask.locator("[data-composer-text]").focus();
			await page.keyboard.press("Escape");
			await page.locator("[data-home-ask]").waitFor({ state: "detached", ...T });
		}),
		90_000,
	);

	test(
		"Hide the guide leaves Home with the composer; the workspace menu brings the guide back",
		journey("home-guide-hide", () => [page], async () => {
			await page.locator("[data-quick-start-hide] button").click();
			await page.locator("[data-getting-started]").waitFor({ state: "detached", ...T });
			await field(page).waitFor(T);
			expect(await page.locator("[data-home-ask]").count()).toBe(0);
			expect(new URL(page.url()).pathname.endsWith("/home")).toBe(true);
			expect((await guide()).hiddenAt).not.toBeNull();
			// "Show the quick start" in the switcher, under the workspaces.
			await page.locator("[data-context-switcher]").click();
			await page.locator("[data-nav-panel='context'] [data-nav-action='quick-start']").click();
			await page.locator("[data-view='home'] [data-getting-started]").waitFor(T);
			await until("the guide is shown again", async () => (await guide()).hiddenAt, (at) => at === null);
			// Hidden for the journeys that follow.
			await e2e.api("alex", `/v1/workspaces/${ws}/quick-start`, { method: "PUT", json: { hidden: true } });
			await page.close();
		}),
		90_000,
	);
});

describe("Home", () => {
	test(
		"a browser that has not been here opens the workspace on Home, and later on the place it was last",
		journey("home-first-place", () => [alex], async () => {
			alex = await e2e.open("alex", "/:org/w/:workspace", WIDE, { places: true });
			await alex.waitForURL(/\/home$/, T);
			await field(alex).waitFor(T);
			expect((await alex.locator("[data-view='home'] h1").innerText()).trim()).toBe("What do you want to work on?");
			expect(await alex.locator("[data-getting-started]").count()).toBe(0);
			expect(await alex.locator("[data-sidebar='left'] [data-sidebar-nav='home']").first().getAttribute("aria-current")).toBe("page");
			// The modes are Ask, Work, Goal, Prototype and Investigate, Work chosen with "Create a spec first" off.
			expect(await field(alex).locator("[data-composer-mode]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-mode")))).toEqual(["ask", "work", "goal", "prototype", "investigate"]);
			expect(await modeNow(field(alex))).toBe("work");
			expect(await field(alex).locator("[data-composer-spec-first]").getAttribute("data-composer-spec-first")).toBe("off");
			expect(await label(field(alex))).toBe("Start work");
			expect(await submit(field(alex)).isDisabled()).toBe(true);
			// The place visited last is where the bare address opens next time.
			await openProjectsPage(alex);
			await alex.locator("[data-view='projects'] [data-projects-list]").waitFor(T);
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`);
			await alex.waitForURL(/\/projects$/, T);
			// A canvas too: the bare address opens the canvas that was open.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}?sheet=${research}`);
			await alex.locator(`[data-view='canvas'][data-sheet='${research}']`).waitFor(T);
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`);
			await alex.locator(`[data-view='canvas'][data-sheet='${research}']`).waitFor(T);
			// "New project" on the Projects page goes to Home.
			await openProjectsPage(alex);
			await alex.locator("[data-view='projects'] [data-new-project] button").click();
			await alex.waitForURL(/\/home$/, T);
		}),
		90_000,
	);

	test(
		"the sidebar pins are one chip, \"2 Pinned\", that lists them, and both go with the project, which is made without a dialog (Start work)",
		journey("home-pins", () => [alex], async () => {
			// The pins are one chip that stands for both; a click lists them, each with its own remove button.
			const pins = field(alex).locator("[data-composer-chip='pinned']");
			const pinsText = async () => ((await pins.count()) ? (await pins.innerText()).trim() : "");
			await until("the pins are one chip", pinsText, (text) => text === "2 Pinned", 20_000);
			expect(await field(alex).locator("[data-composer-chip]").count()).toBe(1);
			await pins.getByRole("button", { name: "2 Pinned" }).click();
			await until("it lists both", () => pins.locator("[data-composer-group-item]").count(), (n) => n === 2);
			await pins.getByRole("button", { name: "2 Pinned" }).click();
			await pins.locator("[data-composer-group-list]").waitFor({ state: "detached", ...T });
			const had = (await containers()).length;
			// What the agent is given as context is what it says back.
			await field(alex).locator("[data-composer-text]").fill("Tidy the asset list\n@@context");
			expect(await label(field(alex))).toBe("Start work");
			await submit(field(alex)).click();
			const project = await projectOnPage(alex);
			await noDialog(alex);
			expect(project.flow).toBe("direct");
			expect(project.instructions).toContain("Tidy the asset list");
			expect((await containers()).length).toBe(had + 1);
			// Both pins go with it: it links them.
			const linked = await until("the project links both pins", async () => (await containers()).find((c) => c.id === project.id)?.links ?? [], (links) => links.includes(brief) && links.includes(thread), 30_000);
			expect(linked).toContain(brief);
			// Home's composer starts over: empty, and the pins still the one chip.
			await toHome(alex);
			await until("the pins are the chip again", pinsText, (text) => text === "2 Pinned", 20_000);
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
			await toHome(alex);
			await kind(field(alex), "prototype");
			expect(await label(field(alex))).toBe("Build prototype");
			await field(alex).locator("[data-composer-text]").fill("A settings screen for teams");
			const protos = alex.locator("[data-section-overview='prototypes'] [data-overview-card]");
			const listed = async () => (await e2e.api<{ prototypes: unknown[] }>("alex", `/v1/workspaces/${ws}/library`)).prototypes.length;
			const before = await listed();
			await submit(field(alex)).click();
			await alex.waitForURL(/\/prototypes(\?|$)/, { timeout: 30_000 });
			await until("the prototype is listed under Prototypes", () => protos.count(), (n) => n === before + 1, 45_000);
			expect(await listed()).toBe(before + 1);
			expect(await alex.locator("[data-dialog]").count()).toBe(0);
			await until("the guide counts it", async () => (await guide()).steps.prototype, Boolean, 30_000);

			// Investigate: a new doc, an investigation with the question that answers in it.
			await toHome(alex);
			await kind(field(alex), "investigate");
			expect(await label(field(alex))).toBe("Investigate");
			await field(alex).locator("[data-composer-text]").fill("Where are assets deleted?");
			await submit(field(alex)).click();
			await alex.waitForURL(/[?&]doc=doc_/, { timeout: 30_000 });
			const docId = new URL(alex.url()).searchParams.get("doc")!;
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
		"Needs you and In progress: a question to answer, work to review, a working project and a running investigation, each with its action; then nothing running",
		journey("home-rows", () => [alex], async () => {
			const start = (instructions: string) => e2e.api<Ctr>("alex", `/v1/workspaces/${ws}/containers`, { json: { instructions, start: true, flow: "direct", blockIds: [], repos: [] } });
			const asks = await start("Rename the export\n@@ask Which format? | CSV | JSON");
			await until("the agent asked", async () => (await containers()).find((c) => c.id === asks.id)?.agentState ?? null, (state) => state === "awaiting_input", 90_000);
			// What the scripted agent does with these two: it works for a while.
			const works = await start("Speed up the list\n@@sleep 40000");
			const running = await e2e.api<{ sheetId: string; docId: string }>("alex", `/v1/workspaces/${ws}/investigations`, { json: { question: "Why is the list slow?\n@@sleep 40000" } });
			await until("the project's agent is at work", async () => (await containers()).find((c) => c.id === works.id)?.agentState ?? null, (state) => state === "running", 90_000);
			await toHome(alex);
			const needs = alex.locator("[data-home-section='needs-you']");
			const progress = alex.locator("[data-home-section='in-progress']");
			// The agent's question, with "Answer".
			const answer = needs.locator(`[data-home-row='${asks.slug}']`);
			await answer.waitFor(T);
			expect(await answer.getAttribute("data-home-action")).toBe("answer");
			expect((await answer.locator("[data-work-action]").innerText()).trim()).toBe("Answer");
			expect((await answer.locator("[data-work-detail]").innerText()).trim()).toBe("The agent asks a question");
			// Finished work waits for a review: the project made from Home earlier.
			const review = needs.locator("[data-home-row][data-home-action='review']").first();
			await review.waitFor(T);
			expect((await review.locator("[data-work-action]").innerText()).trim()).toBe("Review");
			expect(Number(await needs.locator("[data-home-count]").innerText())).toBe(await needs.locator("[data-home-row]").count());
			// What is under way: the project, and the investigation with the board it posts to.
			const open = progress.locator(`[data-home-row='${works.slug}']`);
			await open.waitFor(T);
			expect(await open.getAttribute("data-home-action")).toBe("open");
			expect((await open.locator("[data-work-action]").innerText()).trim()).toBe("Open");
			const investigation = progress.locator(`[data-home-investigation='${running.sheetId}']`);
			await investigation.waitFor(T);
			const line = (await investigation.innerText()).replace(/\s+/g, " ");
			expect(line).toContain("Why is the list slow?");
			expect(line).toContain("Investigating");
			expect(line).toContain("Answers in its own doc");
			// The questions come first under "Needs you".
			expect(await needs.locator("[data-home-row]").first().getAttribute("data-home-action")).toBe("answer");

			// "Open" on the investigation goes to its doc; "Answer" to the project.
			await investigation.locator("[data-work-action]").getByRole("link").or(investigation.locator("[data-work-action] button")).first().click();
			await alex.waitForURL(new RegExp(`[?&]doc=${running.docId}`), T);
			await toHome(alex);
			await answer.locator("[data-work-action]").getByRole("link").or(answer.locator("[data-work-action] button")).first().click();
			await alex.waitForURL(new RegExp(`/c/${asks.slug}`), T);

			// Once nothing runs any more, "In progress" says so; what needs you is still listed.
			await toHome(alex);
			await progress.locator("[data-home-state='empty']").waitFor({ timeout: 120_000 });
			expect((await progress.locator("[data-home-state='empty']").innerText()).trim()).toBe("Nothing is running right now.");
			expect(await progress.locator("[data-home-row], [data-home-investigation]").count()).toBe(0);
			await answer.waitFor();
		}),
		300_000,
	);

	test(
		"\"+\" in the composer opens Context for this work: rows ticked by category, narrowed to Selected, one dropped, and what is confirmed lands as chips beside the pins",
		journey("home-context", () => [alex], async () => {
			await toHome(alex);
			const chips = () => field(alex).locator("[data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")!));
			await until("only the pins", chips, (ids) => ids.length === 1 && ids[0] === "pinned", 20_000);
			await field(alex).locator("[data-composer-chip-add]").click();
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

			// Confirmed: the dialog goes, and the composer has the two as chips after the pins, in the order they were chosen.
			await confirm.click();
			await dialog.waitFor({ state: "detached", ...T });
			await until("the chips", chips, (ids) => ids.join() === ["pinned", `project:${one}`, `repo:${repo}`].join());
			expect(await field(alex).locator(`[data-composer-chip='project:${one}']`).innerText()).toContain(title);

			// Opened again, it starts from what the composer has; Cancel changes nothing.
			await field(alex).locator("[data-composer-chip-add]").click();
			await dialog.waitFor(T);
			expect(await foot()).toEqual([`project:${one}`, `repo:${repo}`]);
			await dialog.getByRole("button", { name: "Cancel" }).click();
			await dialog.waitFor({ state: "detached", ...T });
			expect(await chips()).toEqual(["pinned", `project:${one}`, `repo:${repo}`]);

			// Removed again, for the journeys that follow.
			for (const key of [`project:${one}`, `repo:${repo}`]) await field(alex).locator(`[data-composer-chip='${key}'] button[aria-label^='Remove ']`).click();
			await until("only the pins again", chips, (ids) => ids.join() === "pinned");
		}),
		120_000,
	);

	test(
		"a canvas is picked whole in Context for this work, from Canvases or from its own view, and lands as one chip",
		journey("home-context-canvas", () => [alex], async () => {
			const canvas = { id: (await e2e.api<Sheet>("alex", `/v1/workspaces/${ws}/sheets`, { method: "POST", json: { name: "Salon moodboard", kind: "canvas" } })).id! };
			await toHome(alex);
			const chips = () => field(alex).locator("[data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")!));
			await until("only the pins", chips, (ids) => ids.join() === "pinned", 20_000);
			await field(alex).locator("[data-composer-chip-add]").click();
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
			await until("the canvas chip", chips, (ids) => ids.join() === ["pinned", `canvas:${canvas.id}`].join());
			await field(alex).locator(`[data-composer-chip='canvas:${canvas.id}'] button[aria-label^='Remove ']`).click();
			await until("only the pins again", chips, (ids) => ids.join() === "pinned");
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
	const nav = (page: Page, id: string) => page.locator(`[data-sidebar='left'] [data-sidebar-nav='${id}']`).first();
	const note = (page: Page, id: string) => nav(page, id).locator("[data-nav-note]");
	const noteText = (page: Page, id: string) => until(`the note of ${id}`, async () => ((await note(page, id).count()) ? (await note(page, id).innerText()).trim() : ""), () => true);

	test(
		"every row opens its place and is marked there; a project that asks is \"Needs input\" in the warning colour under Work, Monitors says how many fail, and unconfigured otherwise",
		journey("home-sidebar", () => [alex], async () => {
			await toHome(alex);
			await showProjects(alex, "sidebar");
			// Projects and Pinned have no row any more: the sidebar's places are Home and Files at the top, then Monitors,
			// Insights, Apps and Feedback below them.
			expect(await alex.locator("[data-sidebar='left'] [data-sidebar-nav='projects'], [data-sidebar='left'] [data-sidebar-nav='pinned']").count()).toBe(0);
			await nav(alex, "files").waitFor(T);
			// Each row opens its place, and is the one marked as the page there.
			const places: [string, string][] = [
				["monitors", "[data-view='monitors']"],
				["insights", "[data-view='insights']"],
				["apps", "[data-view='apps']"],
				["home", "[data-view='home']"],
			];
			for (const [id, view] of places) {
				await nav(alex, id).click();
				await alex.locator(view).first().waitFor(T);
				await until(`${id} is marked as the open place`, () => alex.locator("[data-sidebar='left'] [data-sidebar-nav][aria-current='page']").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-sidebar-nav"))), (marked) => marked.length === 1 && marked[0] === id, 15_000);
			}
			// The Projects page is still there, from the palette.
			await openProjectsPage(alex);
			await alex.locator("[data-view='projects'] [data-projects-list]").waitFor(T);
			await toHome(alex);

			// A project is a row of the Work section, with where it stands as its note: "Needs input" while it waits for an answer.
			const tree = await navSection(alex, "projects");
			const projectRow = (id: string) => tree.locator(`[data-nav-doc='${id}'][data-nav-kind='project']`);
			const needsYou = tree.locator("[data-nav-kind='project'] [data-nav-note]").filter({ hasText: /^Needs input$/ });
			// Nothing waits for an answer: no project row asks for input.
			const answer = async (id: string) => {
				const { chatId } = await e2e.api<{ chatId: string }>("alex", `/v1/containers/${id}`);
				await e2e.api("alex", `/v1/chats/${chatId}/messages`, { json: { text: "The first one.", provider: "fake" } });
				await until("the question is answered", async () => (await containers()).find((c) => c.id === id)?.agentState ?? null, (state) => state !== "awaiting_input" && state !== "running", 60_000);
			};
			for (const waiting of (await containers()).filter((c) => c.agentState === "awaiting_input")) await answer(waiting.id);
			await until("no project needs you", () => needsYou.count(), (n) => n === 0, 20_000);
			// One project asks a question.
			const asks = await e2e.api<Ctr>("alex", `/v1/workspaces/${ws}/containers`, { json: { instructions: "Rename the import\n@@ask Which name? | load | read", start: true, flow: "direct", blockIds: [], repos: [] } });
			await projectRow(asks.id).waitFor(T);
			await until("the agent asked", async () => (await containers()).find((c) => c.id === asks.id)?.agentState ?? null, (state) => state === "awaiting_input", 90_000);
			const asking = projectRow(asks.id).locator("[data-nav-note]");
			await until("the row's note", async () => ((await asking.count()) ? (await asking.innerText()).trim() : ""), (text) => text === "Needs input", 20_000);
			// In the warning colour, and the only project that says so.
			expect(await asking.getAttribute("class")).toContain("text-warn-text");
			expect(await needsYou.count()).toBe(1);
			// Answered, nothing waits any more.
			await answer(asks.id);
			await until("the row no longer asks", () => needsYou.count(), (n) => n === 0, 20_000);

			// No check is live yet: the Monitors row says so.
			await until("the Monitors note", () => noteText(alex, "monitors"), (text) => text === "unconfigured", 20_000);
			// A live flow whose last run failed.
			const flow = await e2e.api<{ id: string; liveAt: string | null }>("alex", `/v1/workspaces/${ws}/monitors/flows`, {
				json: { name: "API is up", active: true, steps: [{ id: "s1", name: "Health", method: "GET", url: "http://127.0.0.1:9/health", timeoutMs: 2000 }] },
			});
			if (!flow.liveAt) await e2e.api("alex", `/v1/monitors/flows/${flow.id}/turn-on`, { json: {} });
			await e2e.api("alex", `/v1/monitors/flows/${flow.id}/run`, { json: {} }).catch(() => {});
			await until("the flow's run failed", async () => (await e2e.api<{ flows: { id: string; lastRun: { status: string } | null }[] }>("alex", `/v1/workspaces/${ws}/monitors/flows`)).flows.find((f) => f.id === flow.id)?.lastRun?.status ?? null, (state) => state === "failed", 30_000);
			await until("the Monitors note", () => noteText(alex, "monitors"), (text) => text === "1 failing", 20_000);
			// Paused, it is not a check that fails any more: no live check has passed, so it is unconfigured again.
			await e2e.api("alex", `/v1/monitors/flows/${flow.id}`, { method: "PATCH", json: { active: false } });
			await until("the Monitors note", () => noteText(alex, "monitors"), (text) => text === "unconfigured", 20_000);
		}),
		240_000,
	);
});

test("Home logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
