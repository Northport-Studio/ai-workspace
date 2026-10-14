import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Glob } from "bun";
import type { Locator, Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { boardRequest, byId, journey, openCanvas, openProjectsPage, selectionOf, showProjects, TOP, WIDE } from "./helpers.ts";

/**
 * Home: where a workspace opens for a browser that has not been here, with the request field first.
 *
 * The guide ("Getting started, one of each") is Home while it is open: ten rows in three groups, done from what the
 * workspace holds, only the first open row primary; a row's button opens its thing, an "Ask for something" row brings
 * the request field up over the guide with its kind chosen, and "Hide the guide" leaves the field.
 *
 * The field: the pinned blocks are chips, and one that is removed is left out of the project that is made; each of the
 * four kinds goes straight to its result without a dialog (a working project, a spec to review, a prototype block,
 * an investigation's tab). "Edit context" opens the picker: a click, a dragged box, "Select all", a whole thing, from
 * two tabs and two boards, then "Use N blocks". Under the field: "Needs you" and "In progress", with a running
 * investigation, their actions and their empty states. On a board, a file attached in the field goes with the
 * request and is not put on the board.
 */
let e2e: E2E;
let alex: Page;
let ws = "";
let brief = "";
let thread = "";
let research = "";
let support = { board: "", sheet: "" };
const notes = { research: [] as string[], support: [] as string[] };
const T = { timeout: 20_000 };

type Ctr = { id: string; slug: string; title: string; flow: string; status: string; agentState: string | null; instructions: string; links: string[] };
type Sheet = { id: string | null; name: string; kind: string; investigation: { question: string; state: string } | null };
type Guide = { steps: Record<string, boolean>; done: number; total: number; hiddenAt: string | null };
const containers = async () => (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${ws}/containers`)).containers;
const sheets = async () => (await e2e.api<{ sheets: Sheet[] }>("alex", `/v1/workspaces/${ws}/sheets`)).sheets;
const guide = async () => (await e2e.api<{ quickStart: Guide }>("alex", `/v1/workspaces/${ws}`)).quickStart;
const homeUrl = () => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace/home")}`;
const field = (page: Page) => page.locator("[data-view='home'] [data-request-field='cards']");
/** Picks what should come back: on Home the kinds are cards. */
const kind = (target: Locator, value: string) => target.locator(`[data-request-kind='${value}'] [role='radio']`).click();
const submit = (target: Locator) => target.locator("[data-request-submit] button");
const noDialog = async (page: Page) => expect(await page.locator("[data-dialog], [role='dialog']").count()).toBe(0);
/** The project the page is on. */
const projectOnPage = async (page: Page) => {
	await page.waitForURL(/\/c\/[^/?]+/, { timeout: 30_000 });
	const slug = /\/c\/([^/?]+)/.exec(page.url())![1]!;
	return until("the project exists", async () => (await containers()).find((c) => c.slug === slug) ?? null, (c) => !!c, 20_000) as Promise<Ctr>;
};
/** The pinned blocks a project leaves out, as its own canvas keeps them on the runner. */
const excludedPinsOf = (slug: string): string[] => {
	const file = [...new Glob(`**/${slug}/.yard/canvas/settings.json`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0];
	if (!file) return [];
	try {
		return (JSON.parse(readFileSync(file, "utf8")) as { excludedPins?: string[] }).excludedPins ?? [];
	} catch {
		return [];
	}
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
	// A second tab on the first board and a second board, each with two notes; the brief and the thread are pinned.
	research = (await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/sheets`, { json: { name: "Research" } })).id;
	const made = await e2e.api<{ board: { id: string }; sheet: { id: string } }>("alex", `/v1/workspaces/${ws}/boards`, { json: { name: "Support" } });
	support = { board: made.board.id, sheet: made.sheet.id };
	const open = (docId: string) => openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId });
	const tab = await open(`sheet:${ws}:${research}`);
	notes.research = [tab.add({ type: "note", x: 80, y: 80, title: "" }, "# Interview notes\n\nPeople want bulk actions.\n"), tab.add({ type: "note", x: 480, y: 80, title: "" }, "# Competitors\n\nTwo of three have it.\n")];
	const other = await open(`sheet:${ws}:${support.sheet}`);
	notes.support = [other.add({ type: "note", x: 80, y: 80, title: "" }, "# Thread 4502\n\nRead-only folders.\n"), other.add({ type: "note", x: 480, y: 80, title: "" }, "# Thread 4610\n\nShared folders.\n")];
	const main = await open(`ws:${ws}`);
	main.update(brief, { pinned: true });
	main.update(thread, { pinned: true });
	// Written to the runner before the sockets go.
	await new Promise((r) => setTimeout(r, 1500));
	for (const doc of [tab, other, main]) doc.close();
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
			// The field is not there until it is asked for: Home is the guide.
			expect(await page.locator("[data-view='home'] [data-request-field]").count()).toBe(0);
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
		"a row's button opens its thing: Add an app goes to Apps, Add a check opens the one dialog, and an Ask row brings the field up with its kind chosen",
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
			// "Investigate": the request field over the guide, with that kind chosen and its word on the button.
			await shown.locator("[data-quick-start-row='investigate']").getByRole("button").click();
			const ask = page.locator("[data-view='home'] [data-home-ask] [data-request-field='cards']");
			await ask.waitFor(T);
			expect(await ask.getAttribute("data-request-kind-chosen")).toBe("investigate");
			expect((await submit(ask).innerText()).trim()).toBe("Investigate");
			await shown.waitFor();
			// Another row changes the kind of the same field.
			await shown.locator("[data-quick-start-row='prototype']").getByRole("button").click();
			await until("the kind follows", () => ask.getAttribute("data-request-kind-chosen"), (value) => value === "prototype");
			expect((await submit(ask).innerText()).trim()).toBe("Build prototype");
			// Its close button puts it away again.
			await page.locator("[data-home-ask]").getByRole("button", { name: "Close" }).click();
			await page.locator("[data-home-ask]").waitFor({ state: "detached", ...T });
		}),
		90_000,
	);

	test(
		"Hide the guide leaves Home with the field; the workspace menu brings the guide back",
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
			expect((await alex.locator("[data-view='home'] h1").innerText()).trim()).toBe("What do you want to do?");
			expect(await alex.locator("[data-getting-started]").count()).toBe(0);
			expect(await alex.locator("[data-sidebar='left'] [data-sidebar-nav='home']").first().getAttribute("aria-current")).toBe("page");
			// The kinds are four cards, "Work now" chosen.
			expect(await field(alex).locator("[data-request-kind]").evaluateAll((els) => els.map((el) => el.getAttribute("data-request-kind")))).toEqual(["work", "spec", "prototype", "investigate"]);
			expect(await field(alex).getAttribute("data-request-kind-chosen")).toBe("work");
			expect(await submit(field(alex)).isDisabled()).toBe(true);
			// The place visited last is where the bare address opens next time.
			await openProjectsPage(alex);
			await alex.locator("[data-view='projects'] [data-projects-list]").waitFor(T);
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`);
			await alex.waitForURL(/\/projects$/, T);
			// A board's tab too: the bare address opens the tab that was open.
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
		"the pinned blocks are chips; one that is removed is left out of the project, which is made without a dialog (Work now)",
		journey("home-pins", () => [alex], async () => {
			const chips = field(alex).locator("[data-request-chip]");
			await until("both pins are chips", () => chips.evaluateAll((els) => els.map((el) => el.getAttribute("data-request-chip")).sort()), (ids) => ids.join() === [brief, thread].sort().join(), 20_000);
			expect(await field(alex).locator("[data-request-chip][data-pinned]").count()).toBe(2);
			expect((await field(alex).locator("[data-request-context]").innerText()).replace(/\s+/g, " ")).toContain("Your pinned blocks");
			// The thread is taken out of this request.
			await field(alex).locator(`[data-request-chip='${thread}']`).getByRole("button").click();
			await until("one chip is left", () => chips.evaluateAll((els) => els.map((el) => el.getAttribute("data-request-chip"))), (ids) => ids.join() === brief);
			const had = (await containers()).length;
			// What the agent is given as context is what it says back.
			await field(alex).locator("[data-request-text]").fill("Tidy the asset list\n@@context");
			expect((await submit(field(alex)).innerText()).trim()).toBe("Start work");
			await submit(field(alex)).click();
			const project = await projectOnPage(alex);
			await noDialog(alex);
			expect(project.flow).toBe("direct");
			expect(project.instructions).toContain("Tidy the asset list");
			expect((await containers()).length).toBe(had + 1);
			// The project's own canvas holds the pin that was left out, and only that one.
			await until("the project leaves the thread out", () => excludedPinsOf(project.slug), (ids) => ids.includes(thread), 30_000);
			expect(excludedPinsOf(project.slug)).not.toContain(brief);
			// Home's field starts over: both pins again.
			await toHome(alex);
			await until("both pins are chips again", () => field(alex).locator("[data-request-chip][data-pinned]").count(), (n) => n === 2, 20_000);
		}),
		150_000,
	);

	test(
		"Write spec, Build prototype and Investigate from Home each go straight to their result without a dialog",
		journey("home-kinds", () => [alex], async () => {
			// Write spec: a project with flow `spec`, on its page.
			await kind(field(alex), "spec");
			expect((await submit(field(alex)).innerText()).trim()).toBe("Write spec");
			await field(alex).locator("[data-request-text]").fill("Plan the onboarding flow");
			await submit(field(alex)).click();
			const spec = await projectOnPage(alex);
			await noDialog(alex);
			expect(spec.flow).toBe("spec");
			expect(spec.instructions).toContain("Plan the onboarding flow");

			// Build prototype: a prototype block on the first tab of the first board.
			await toHome(alex);
			await kind(field(alex), "prototype");
			expect((await submit(field(alex)).innerText()).trim()).toBe("Build prototype");
			await field(alex).locator("[data-request-text]").fill("A settings screen for teams");
			await submit(field(alex)).click();
			await alex.locator("[data-view='canvas'][data-sheet='first']").waitFor({ timeout: 30_000 });
			await until("a prototype block is on the tab", () => alex.locator(`${TOP}:has([data-prototype-block])`).count(), (n) => n === 1, 45_000);
			expect(await alex.locator("[data-dialog]").count()).toBe(0);
			await until("the guide counts it", async () => (await guide()).steps.prototype, Boolean, 30_000);

			// Investigate: a new tab, an investigation with the question.
			await toHome(alex);
			await kind(field(alex), "investigate");
			expect((await submit(field(alex)).innerText()).trim()).toBe("Investigate");
			await field(alex).locator("[data-request-text]").fill("Where are assets deleted?");
			await submit(field(alex)).click();
			await alex.waitForURL(/[?&]sheet=/, { timeout: 30_000 });
			const tab = new URL(alex.url()).searchParams.get("sheet")!;
			await alex.locator(`[data-view='canvas'][data-sheet='${tab}'][data-investigation]`).waitFor(T);
			await noDialog(alex);
			const made = (await sheets()).find((sheet) => sheet.id === tab)!;
			expect(made.kind).toBe("investigation");
			expect(made.investigation?.question).toBe("Where are assets deleted?");
			await until("it finishes", () => alex.locator("[data-investigation-bar]").getAttribute("data-investigation-bar").catch(() => null), (state) => state === "finished", 90_000);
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
			const running = await e2e.api<{ sheetId: string }>("alex", `/v1/workspaces/${ws}/investigations`, { json: { question: "Why is the list slow?\n@@sleep 40000" } });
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
			expect(line).toContain("Posts to a tab of the board");
			// The questions come first under "Needs you".
			expect(await needs.locator("[data-home-row]").first().getAttribute("data-home-action")).toBe("answer");

			// "Open" on the investigation goes to its tab; "Answer" to the project.
			await investigation.locator("[data-work-action]").getByRole("link").or(investigation.locator("[data-work-action] button")).first().click();
			await alex.waitForURL(new RegExp(`[?&]sheet=${running.sheetId}`), T);
			await alex.locator(`[data-view='canvas'][data-sheet='${running.sheetId}'][data-investigation]`).waitFor(T);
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
		"Edit context: a click, a dragged box, Select all and a whole thing, from two tabs and two boards, then Use N blocks",
		journey("home-picker", () => [alex], async () => {
			await field(alex).locator("[data-request-edit-context] button").click();
			const picker = alex.locator("[data-dialog='context-picker']");
			await picker.waitFor(T);
			const chosen = () => picker.locator("[data-picker-chosen]").getAttribute("data-picker-chosen").then(Number);
			const chips = () => picker.locator("[data-picker-chosen] [data-picker-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-picker-chip")!));
			// It opens on the first board with the pinned blocks in.
			await until("the pins are in", chips, (ids) => ids.slice().sort().join() === [brief, thread].sort().join(), 20_000);
			await picker.locator(`[data-pick-block='${brief}'][data-picked]`).waitFor(T);
			expect((await picker.locator("[data-picker-confirm] button").innerText()).trim()).toBe("Use 2 blocks");

			// A click takes a pinned block out, and puts it back.
			await picker.locator(`[data-pick-block='${thread}']`).click();
			await until("the thread is out", chosen, (n) => n === 1);
			expect(await picker.locator(`[data-pick-block='${thread}']`).getAttribute("data-picked")).toBeNull();
			await picker.locator(`[data-pick-block='${thread}']`).click();
			await until("the thread is back", chosen, (n) => n === 2);

			// The other tab of this board: a box dragged around both notes picks them.
			await picker.locator("[data-picker-tab]", { hasText: "Research" }).click();
			const [first, second] = [picker.locator(`[data-pick-block='${notes.research[0]}']`), picker.locator(`[data-pick-block='${notes.research[1]}']`)];
			await first.waitFor(T);
			await second.waitFor(T);
			// The small board settles on its blocks before it is dragged on.
			let last = "";
			await until("the tab is laid out", async () => JSON.stringify([await first.boundingBox(), await second.boundingBox()]), (now) => (now === last ? true : ((last = now), false)), 10_000);
			const [a, b] = [(await first.boundingBox())!, (await second.boundingBox())!];
			const from = { x: Math.min(a.x, b.x) - 12, y: Math.min(a.y, b.y) - 12 };
			const to = { x: Math.max(a.x + a.width, b.x + b.width) + 12, y: Math.max(a.y + a.height, b.y + b.height) + 12 };
			await alex.mouse.move(from.x, from.y);
			await alex.mouse.down();
			await alex.mouse.move(from.x + 30, from.y + 30, { steps: 3 });
			await alex.mouse.move(to.x, to.y, { steps: 10 });
			await picker.locator("[data-picker-box]").waitFor({ timeout: 5000 });
			await alex.mouse.up();
			await picker.locator("[data-picker-box]").waitFor({ state: "detached", timeout: 5000 });
			await until("both notes are picked", chosen, (n) => n === 4);
			expect(await first.getAttribute("data-picked")).not.toBeNull();
			expect(await second.getAttribute("data-picked")).not.toBeNull();

			// The other board: "Select all" takes every block of its tab, and the board says how many it has.
			await picker.locator(`[data-picker-board='${support.board}']`).click();
			await picker.locator(`[data-pick-block='${notes.support[0]}']`).waitFor(T);
			expect((await picker.locator("[data-picker-select-all] button").innerText()).trim()).toBe("Select all 2");
			await picker.locator("[data-picker-select-all] button").click();
			await until("the board's notes are picked", chosen, (n) => n === 6);
			expect((await picker.locator(`[data-picker-board='${support.board}'] [data-picker-board-count]`).innerText()).trim()).toBe("2 selected");
			expect((await picker.locator("[data-picker-select-all] button").innerText()).trim()).toBe("Clear these");

			// A whole thing: every repository block of every board, as rows.
			await picker.locator("[data-picker-whole='repositories']").click();
			const rows = picker.locator("[data-picker-whole-list='repositories'] [data-pick-row]");
			await until("the repositories are listed", () => rows.count(), (n) => n > 0, 15_000);
			const repo = (await rows.first().getAttribute("data-pick-row"))!;
			await rows.first().getByRole("checkbox").click();
			await until("the repository is picked", chosen, (n) => n === 7);
			expect(await rows.first().getAttribute("data-picked")).not.toBeNull();
			// The pinned blocks are a whole thing too: both are in.
			await picker.locator("[data-picker-whole='pinned']").click();
			expect(await picker.locator("[data-picker-whole-list='pinned'] [data-pick-row][data-picked]").count()).toBe(2);

			// "Use 7 blocks": the field has them as chips, the pinned ones marked.
			expect((await picker.locator("[data-picker-confirm] button").innerText()).trim()).toBe("Use 7 blocks");
			const all = await chips();
			expect(all.slice().sort()).toEqual([brief, thread, ...notes.research, ...notes.support, repo].sort());
			await picker.locator("[data-picker-confirm] button").click();
			await picker.waitFor({ state: "detached", ...T });
			const fieldChips = field(alex).locator("[data-request-chip]");
			await until("the chips", () => fieldChips.count(), (n) => n === 7);
			expect((await fieldChips.evaluateAll((els) => els.map((el) => el.getAttribute("data-request-chip")!))).sort()).toEqual(all.slice().sort());
			expect(await field(alex).locator("[data-request-chip][data-pinned]").count()).toBe(2);

			// The picker opens again on what the field holds; Cancel changes nothing.
			await field(alex).locator("[data-request-edit-context] button").click();
			await until("it starts from the field's context", chosen, (n) => n === 7, 15_000);
			await picker.getByRole("button", { name: "Cancel" }).click();
			await picker.waitFor({ state: "detached", ...T });
			expect(await fieldChips.count()).toBe(7);

			// The request takes them along: the project links the blocks picked on the other tab and the other board.
			await field(alex).locator("[data-request-text]").fill("Summarise what people ask for");
			await submit(field(alex)).click();
			const project = await projectOnPage(alex);
			await noDialog(alex);
			const linked = await until("the blocks are linked", async () => (await containers()).find((c) => c.id === project.id)?.links ?? [], (links) => links.length >= 4, 30_000);
			expect(linked.length).toBeGreaterThanOrEqual(4);
		}),
		240_000,
	);
});

describe("the request field on a board", () => {
	let page: Page;

	test(
		"a file attached in the field goes with the request and is not added to the board",
		journey("home-attach", () => [page], async () => {
			page = await openCanvas(e2e, "alex", WIDE);
			// A project of an earlier test may finish meanwhile and put its report beside it: that block is not the file's.
			const blocks = () => page.locator(`${TOP}:not(:has([data-report-block]))`).evaluateAll((els) => els.map((el) => el.getAttribute("data-bid")!).sort());
			await byId(page, brief).locator("[data-note-head]").click();
			await until("one block selected", () => selectionOf(page), (ids) => ids.length === 1);
			const bar = boardRequest(page);
			await bar.waitFor(T);
			const before = await blocks();
			// "Attach": the file chooser of the field, not the board's upload.
			await page.locator("[data-board-request] input[type='file']").setInputFiles({ name: "requirements.txt", mimeType: "text/plain", buffer: Buffer.from("Keep the export under two seconds.\n") });
			const attached = page.locator("[data-board-request] [data-request-attachments] [data-request-attachment='requirements.txt']");
			await attached.waitFor(T);
			await until("the upload is done", async () => (await attached.innerText()).includes("%"), (pending) => !pending, 20_000);
			expect(await blocks()).toEqual(before);
			expect(await page.locator(TOP, { hasText: "requirements.txt" }).count()).toBe(0);
			// Removed and attached again: still only in the field.
			await attached.getByRole("button", { name: "Remove requirements.txt" }).click();
			await attached.waitFor({ state: "detached", ...T });
			await page.locator("[data-board-request] input[type='file']").setInputFiles({ name: "requirements.txt", mimeType: "text/plain", buffer: Buffer.from("Keep the export under two seconds.\n") });
			await attached.waitFor(T);
			await until("the upload is done", async () => (await attached.innerText()).includes("%"), (pending) => !pending, 20_000);

			// The request is sent with it: a project, and the board has what it had.
			await bar.locator("[data-request-text]").fill("Make the export faster");
			await bar.locator("[data-request-submit] button").click();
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
		"every row opens its place and is marked there (Projects from the heading of its list); Projects says how many are open and how many need you, Monitors how many fail, and nothing otherwise",
		journey("home-sidebar", () => [alex], async () => {
			await toHome(alex);
			await showProjects(alex, "boards");
			// Each row opens its place, and is the one marked as the page there.
			const places: [string, string][] = [
				["projects", "[data-view='projects'] [data-projects-list]"],
				["monitors", "[data-view='monitors']"],
				["insights", "[data-view='insights']"],
				["apps", "[data-view='apps']"],
				["board", "[data-view='canvas'] [data-canvas]"],
				["home", "[data-view='home']"],
			];
			for (const [id, view] of places) {
				// The Projects row's name goes to their page; its chevron only unfolds them in the tree.
				if (id === "projects") await openProjectsPage(alex);
				else await nav(alex, id).click();
				await alex.locator(view).first().waitFor(T);
				await until(`${id} is marked as the open place`, () => alex.locator("[data-sidebar='left'] [data-sidebar-nav][aria-current='page']").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-sidebar-nav"))), (marked) => marked.length === 1 && marked[0] === id, 15_000);
			}

			// Folded, the Projects row carries the note; unfolded, the note is on its groups instead.
			const expand = alex.locator("[data-sidebar='left'] [data-nav-place-expand='projects']");
			if ((await expand.getAttribute("aria-expanded")) === "true") await expand.click();
			await alex.locator("[data-sidebar='left'] [data-nav-children='projects']").waitFor({ state: "detached", ...T });
			// Nothing waits for an answer: the Projects row says nothing. (What only waits for a review is on Home, not here.)
			const answer = async (id: string) => {
				const { chatId } = await e2e.api<{ chatId: string }>("alex", `/v1/containers/${id}`);
				await e2e.api("alex", `/v1/chats/${chatId}/messages`, { json: { text: "The first one.", provider: "fake" } });
				await until("the question is answered", async () => (await containers()).find((c) => c.id === id)?.agentState ?? null, (state) => state !== "awaiting_input" && state !== "running", 60_000);
			};
			for (const waiting of (await containers()).filter((c) => c.agentState === "awaiting_input")) await answer(waiting.id);
			await note(alex, "projects").waitFor({ state: "detached", ...T });
			// One project asks a question.
			const asks = await e2e.api<Ctr>("alex", `/v1/workspaces/${ws}/containers`, { json: { instructions: "Rename the import\n@@ask Which name? | load | read", start: true, flow: "direct", blockIds: [], repos: [] } });
			await until("the agent asked", async () => (await containers()).find((c) => c.id === asks.id)?.agentState ?? null, (state) => state === "awaiting_input", 90_000);
			await until("the Projects note", () => noteText(alex, "projects"), (text) => text === "1 needs you", 20_000);
			// The Projects row also says how many projects are open, beside the note.
			const open = (await containers()).length;
			await until("the Projects count", async () => (await nav(alex, "projects").locator("[data-nav-count]").innerText()).trim(), (text) => text === String(open), 20_000);
			// Answered, nothing waits any more.
			await answer(asks.id);
			await note(alex, "projects").waitFor({ state: "detached", ...T });

			// No check fails and nothing waits: the Monitors row says nothing.
			expect(await noteText(alex, "monitors")).toBe("");
			// A live flow whose last run failed.
			const flow = await e2e.api<{ id: string; liveAt: string | null }>("alex", `/v1/workspaces/${ws}/monitors/flows`, {
				json: { name: "API is up", active: true, steps: [{ id: "s1", name: "Health", method: "GET", url: "http://127.0.0.1:9/health", timeoutMs: 2000 }] },
			});
			if (!flow.liveAt) await e2e.api("alex", `/v1/monitors/flows/${flow.id}/turn-on`, { json: {} });
			await e2e.api("alex", `/v1/monitors/flows/${flow.id}/run`, { json: {} }).catch(() => {});
			await until("the flow's run failed", async () => (await e2e.api<{ flows: { id: string; lastRun: { status: string } | null }[] }>("alex", `/v1/workspaces/${ws}/monitors/flows`)).flows.find((f) => f.id === flow.id)?.lastRun?.status ?? null, (state) => state === "failed", 30_000);
			await until("the Monitors note", () => noteText(alex, "monitors"), (text) => text === "1 failing", 20_000);
			// Paused, it is not a check that fails any more.
			await e2e.api("alex", `/v1/monitors/flows/${flow.id}`, { method: "PATCH", json: { active: false } });
			await note(alex, "monitors").waitFor({ state: "detached", ...T });
		}),
		240_000,
	);
});

test("Home logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
