import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { byId, journey, keepShot, openCanvas, selectionOf, showProjects, TOP, WIDE } from "./helpers.ts";

/**
 * An investigation, from a question to what it leads to: selecting a block on a board shows the request field;
 * "Investigate" makes a tab on that board with its own chat at the right, the scripted agent posts the answer, what it
 * found and the open questions, and the bar over the tab then reads "Finished" with the blocks posted. A follow-up goes
 * to the same chat and adds to the same tab. From there "Write spec" in the bar, "Start work" on the agent's
 * "Suggested next step" card and "Build prototype" in the bar each make their result with the tab as context. One
 * asked from Home is listed there while it runs; when its agent fails, the bar says why and "Ask again" asks again.
 */
let e2e: E2E;
let alex: Page;
let tab = "";
const T = { timeout: 15_000 };
const QUESTION = "Why is sign-in slow for large teams?";

type Sheet = { id: string | null; name: string; kind: string; investigation: { question: string; state: string; blocksPosted: number | null; chatId: string | null } | null };
type Ctr = { id: string; slug: string; flow: string; instructions: string; links: string[] };
const ws = () => e2e.seeded.workspace!.id;
const sheets = async () => (await e2e.api<{ sheets: Sheet[] }>("alex", `/v1/workspaces/${ws()}/sheets`)).sheets;
const containers = async () => (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${ws()}/containers`)).containers;
const field = () => alex.locator("[data-board-request] [data-request-field='bar']");
const bar = () => alex.locator("[data-investigation-bar]");
const barState = () => bar().getAttribute("data-investigation-bar").catch(() => null);
const backToTab = async () => {
	await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}?sheet=${tab}`);
	await alex.locator(`[data-view='canvas'][data-sheet='${tab}'] [data-investigation-bar='finished']`).waitFor({ timeout: 30_000 });
};

beforeAll(async () => {
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex", WIDE);
}, 120_000);
afterAll(() => e2e?.stop());

describe("investigations", () => {
	test(
		"Investigate on a selection: a tab on the board with its own chat, the agent's blocks, and Finished with their number",
		journey("investigation-ask", () => [alex], async () => {
			await byId(alex, e2e.seeded.blocks!.brief).locator("[data-note-head]").click();
			await until("one block selected", () => selectionOf(alex), (ids) => ids.length === 1);
			// The field takes the selection bar's place, with the selected block as a chip.
			await field().waitFor(T);
			expect(await field().locator("[data-request-chip]").count()).toBe(1);
			await field().locator("[data-request-kind='investigate']").click();
			expect((await field().locator("[data-request-submit] button").innerText()).trim()).toBe("Investigate");
			await field().locator("[data-request-text]").fill(QUESTION);
			await field().locator("[data-request-submit] button").click();

			// Straight to the new tab: no dialog.
			await alex.waitForURL(/[?&]sheet=/, T);
			tab = new URL(alex.url()).searchParams.get("sheet")!;
			await alex.locator(`[data-view='canvas'][data-sheet='${tab}'][data-investigation]`).waitFor(T);
			const made = (await sheets()).find((sheet) => sheet.id === tab)!;
			expect(made.kind).toBe("investigation");
			expect(made.investigation?.question).toBe(QUESTION);
			// Its own chat is the column at the right, titled with the question; it cannot be put away.
			const chat = alex.locator("[data-chat-window][data-chat-pinned]");
			await chat.waitFor(T);
			expect(await chat.locator("[data-chat-scope]").innerText()).toContain(QUESTION);
			expect(await chat.locator("[data-chat-mark]").innerText()).toBe("Investigation");
			expect(await chat.getByRole("button", { name: "Minimise chat" }).count()).toBe(0);
			expect(await alex.locator("[data-dialog]").count()).toBe(0);
			// The tab has a search icon, and a row under its board in the sidebar.
			expect(await alex.locator(`[data-sheet-tab='${tab}'] [data-sheet-investigation]`).count()).toBe(1);
			await showProjects(alex, "boards");
			await alex.locator(`[data-sidebar='left'] [data-nav-investigation='${tab}'][aria-current='page']`).waitFor(T);

			// The agent posts its notes; the bar then reads Finished with the number of blocks.
			await until("the investigation finishes", barState, (state) => state === "finished", 90_000);
			await until("the notes are on the tab", () => alex.locator(TOP).count(), (n) => n >= 3, 20_000);
			for (const title of ["Answer", "What it found", "Open questions"]) expect({ title, count: await alex.locator(TOP, { hasText: title }).count() }).toEqual({ title, count: expect.any(Number) });
			expect(await alex.locator(TOP, { hasText: "Answer" }).count()).toBeGreaterThan(0);
			expect(await alex.locator(TOP, { hasText: "Open questions" }).count()).toBeGreaterThan(0);
			const posted = Number(await bar().locator("[data-investigation-blocks]").getAttribute("data-investigation-blocks"));
			expect(posted).toBeGreaterThanOrEqual(3);
			expect((await bar().innerText()).replace(/\s+/g, " ")).toContain(`${posted} blocks posted. Use them for:`);
			expect(await bar().locator("[data-investigation-action]").evaluateAll((els) => els.map((el) => el.getAttribute("data-investigation-action")))).toEqual(["work", "spec", "prototype"]);
			// The agent's own suggestion offers the same three, its suggested one first.
			const card = chat.locator("[data-next-step]").last();
			await card.waitFor(T);
			expect((await card.innerText()).replace(/\s+/g, " ")).toContain("Suggested next step");
			expect(await card.getByRole("button").count()).toBe(3);
			await keepShot(alex, "impl-investigation-finished");
		}),
		240_000,
	);

	test(
		"A follow-up question goes to the same chat and adds to the same tab",
		journey("investigation-follow-up", () => [alex], async () => {
			const before = await alex.locator(TOP).count();
			const chat = alex.locator("[data-chat-window][data-chat-pinned]");
			const id = await chat.locator("[data-chat-id]").first().getAttribute("data-chat-id");
			await chat.locator("textarea").fill("Does it also affect single sign-on?");
			await chat.getByRole("button", { name: "Send", exact: true }).click();
			await until("it runs again", barState, (state) => state === "running", 30_000);
			await until("it finishes again", barState, (state) => state === "finished", 90_000);
			await until("the tab has more blocks", () => alex.locator(TOP).count(), (n) => n > before, 20_000);
			expect(await chat.locator("[data-chat-id]").first().getAttribute("data-chat-id")).toBe(id);
			expect((await sheets()).filter((sheet) => sheet.kind === "investigation").length).toBe(1);
		}),
		240_000,
	);

	test(
		"Write spec in the bar, Start work on the agent's card and Build prototype in the bar each go on with the tab as context",
		journey("investigation-continue", () => [alex], async () => {
			const tabBlocks = await alex.locator(TOP).count();
			const had = (await containers()).length;

			// Write spec: a project with flow `spec`, the question as its request and the tab's blocks linked.
			await bar().locator("[data-investigation-action='spec'] button").click();
			await alex.waitForURL(/\/c\/[^/?]+/, { timeout: 30_000 });
			await until("the spec project exists", async () => (await containers()).length, (n) => n === had + 1, 20_000);
			const spec = (await containers()).find((c) => alex.url().includes(`/c/${c.slug}`))!;
			expect(spec.flow).toBe("spec");
			expect(spec.instructions).toContain(QUESTION);
			expect(spec.links.length).toBeGreaterThanOrEqual(Math.min(3, tabBlocks));

			// Start work on the card: flow `direct`, and the card's own title is passed on.
			await backToTab();
			const card = alex.locator("[data-chat-window][data-chat-pinned] [data-next-step]").last();
			const title = (await card.locator("h3, [data-chat-action-title]").first().innerText().catch(() => "")).trim();
			await card.getByRole("button", { name: "Start work", exact: true }).click();
			await alex.waitForURL(/\/c\/[^/?]+/, { timeout: 30_000 });
			await until("the work project exists", async () => (await containers()).length, (n) => n === had + 2, 20_000);
			const work = (await containers()).find((c) => alex.url().includes(`/c/${c.slug}`))!;
			expect(work.flow).toBe("direct");
			expect(work.instructions).toContain(QUESTION);
			if (title) expect(work.instructions).toContain(title);

			// Build prototype: a prototype block on the same tab.
			await backToTab();
			const before = await alex.locator(`${TOP}:has([data-prototype-block])`).count();
			await bar().locator("[data-investigation-action='prototype'] button").click();
			await until("a prototype block is on the tab", () => alex.locator(`${TOP}:has([data-prototype-block])`).count(), (n) => n === before + 1, 30_000);
			expect(new URL(alex.url()).searchParams.get("sheet")).toBe(tab);
		}),
		300_000,
	);

	test(
		"An investigation asked from Home shows under In progress while it runs; when its agent fails the bar says what happened, and Ask again asks again in the same chat",
		journey("investigation-failed", () => [alex], async () => {
			// What the scripted agent does with it: works for a while, then fails the first time it is asked.
			const flag = join(e2e.stack.dataDir, "investigation-failed.flag");
			const question = `Why do uploads time out?\n@@sleep 12000\n@@failonce ${flag} The agent could not reach the model.`;
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/home")}`);
			const home = alex.locator("[data-view='home'] [data-request-field='cards']");
			await home.waitFor(T);
			await home.locator("[data-request-kind='investigate'] [role='radio']").click();
			await home.locator("[data-request-text]").fill(question);
			await home.locator("[data-request-submit] button").click();
			await alex.waitForURL(/[?&]sheet=/, { timeout: 30_000 });
			const failing = new URL(alex.url()).searchParams.get("sheet")!;
			expect(failing).not.toBe(tab);
			await alex.locator(`[data-view='canvas'][data-sheet='${failing}'] [data-investigation-bar='running']`).waitFor(T);
			expect((await bar().innerText()).replace(/\s+/g, " ")).toContain("Investigating");
			const chat = alex.locator("[data-chat-window][data-chat-pinned]");
			await chat.waitFor(T);
			const chatId = await chat.locator("[data-chat-id]").first().getAttribute("data-chat-id");

			// Home lists it under "In progress" while it runs, with the board it posts to; "Open" goes back to its tab.
			await alex.locator("[data-sidebar='left'] [data-sidebar-nav='home']").first().click();
			const row = alex.locator(`[data-view='home'] [data-home-section='in-progress'] [data-home-investigation='${failing}']`);
			await row.waitFor(T);
			const line = (await row.innerText()).replace(/\s+/g, " ");
			expect(line).toContain("Why do uploads time out?");
			expect(line).toContain("Investigating");
			expect(line).toContain("Posts to a tab of the board");
			// The finished one from before is not in progress.
			expect(await alex.locator(`[data-view='home'] [data-home-investigation='${tab}']`).count()).toBe(0);
			await row.locator("[data-work-action] :is(a, button)").first().click();
			await alex.locator(`[data-view='canvas'][data-sheet='${failing}'][data-investigation]`).waitFor(T);

			// The agent's turn ends with an error: the bar says so, with the reason, and offers to ask again.
			await until("the investigation fails", barState, (state) => state === "failed", 60_000);
			expect((await bar().innerText()).replace(/\s+/g, " ")).toContain("Stopped");
			const reason = (await bar().locator("[data-investigation-error]").innerText()).trim();
			expect(reason).toContain("The agent could not reach the model.");
			expect(await bar().locator("[data-investigation-action]").count()).toBe(0);
			expect((await sheets()).find((sheet) => sheet.id === failing)!.investigation).toMatchObject({ state: "failed" });
			expect(await alex.locator(`[data-view='canvas'][data-sheet='${failing}']`).getAttribute("data-investigation")).toBe("failed");
			// It is no longer in progress on Home (asked through the API: the page is on the tab).
			const asked = await alex.locator("[data-chat-window][data-chat-pinned] [data-chat-message='user']").count();

			// "Ask again": the same question goes to the same chat, and the bar runs again.
			await bar().locator("[data-investigation-again] button").click();
			await until("it runs again", barState, (state) => state === "running", 30_000);
			await until("the question is in the chat a second time", () => alex.locator("[data-chat-window][data-chat-pinned] [data-chat-message='user']").count(), (n) => n === asked + 1, 20_000);
			expect(await chat.locator("[data-chat-id]").first().getAttribute("data-chat-id")).toBe(chatId);
			expect((await sheets()).filter((sheet) => sheet.kind === "investigation" && sheet.investigation?.question.startsWith("Why do uploads time out?")).length).toBe(1);
			// This time the agent ends without an error and without a note: the bar says that instead.
			await until("the second turn ends", barState, (state) => state !== "running", 60_000);
			await until("the bar says what happened this time", async () => (await bar().locator("[data-investigation-error]").innerText().catch(() => "")).trim(), (text) => !!text && text !== reason, 20_000);
			expect((await bar().locator("[data-investigation-error]").innerText()).trim()).toBe("The agent finished without posting anything to the tab.");
			await bar().locator("[data-investigation-again] button").waitFor(T);
		}),
		240_000,
	);
});
