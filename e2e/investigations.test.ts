import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, startFrom, WIDE } from "./helpers.ts";

/**
 * An investigation, from a question to what it leads to: "Investigate" in the work composer adds a doc to the board
 * and opens it, with the investigation's chat beside it; the scripted agent fills the doc's Answer, What it found and
 * Open questions, and the bar under the doc's header then reads "Finished". No canvas tab is made: the sidebar lists
 * the investigation and its doc. A follow-up goes to the same chat and adds to the same doc. Asked "with a canvas",
 * the agent makes a canvas and it is embedded in the doc. From the doc "Write spec" makes a project with the doc as
 * context and "Build prototype" places a prototype in the doc. One whose agent fails says why, and "Ask again" asks
 * again; one that ends with an empty Answer fails and says that.
 */
let e2e: E2E;
let alex: Page;
let first: Made = { sheetId: "", docId: "" };
const T = { timeout: 15_000 };
const QUESTION = "Why is sign-in slow for large teams?";
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";

type Made = { sheetId: string; docId: string };
type Sheet = { id: string | null; name: string; kind: string; investigation: { question: string; state: string; blocksPosted: number | null; chatId: string | null; docId: string | null; answer: string | null } | null };
type Ctr = { id: string; slug: string; flow: string; instructions: string; linkedItems?: { kind: string; id: string }[] };
const ws = () => e2e.seeded.workspace!.id;
const sheets = async () => (await e2e.api<{ sheets: Sheet[] }>("alex", `/v1/workspaces/${ws()}/sheets`)).sheets;
const containers = async () => (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${ws()}/containers`)).containers;
const file = (path: string) => e2e.api<{ content: string }>("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`).then((f) => f.content);
/** The doc's file, found by the page's id in the board's index. */
const docText = async (docId: string) => {
	const index = JSON.parse(await file(".yard/docs.json")) as { id: string; file: string }[];
	const entry = index.find((d) => d.id === docId);
	return entry ? file(entry.file) : "";
};
const bar = () => alex.locator("[data-doc-page] [data-investigation-bar]");
const barState = () => bar().getAttribute("data-investigation-bar").catch(() => null);
const chat = () => alex.locator("[data-doc-chats]");

/** Asks from Home: the investigation's doc opens. */
async function investigate(question: string): Promise<Made> {
	await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/home")}`);
	await startFrom(alex.locator("[data-view='home'] [data-composer='work']").first(), "investigate", question);
	await alex.waitForURL(/[?&]doc=doc_/, { timeout: 30_000 });
	const docId = new URL(alex.url()).searchParams.get("doc")!;
	await alex.locator(`[data-doc-page='${docId}']`).waitFor(T);
	const sheet = await until("its record", sheets, (list) => list.some((s) => s.investigation?.docId === docId));
	return { sheetId: sheet.find((s) => s.investigation?.docId === docId)!.id!, docId };
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace/home", WIDE, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
}, 120_000);
afterAll(() => e2e?.stop());

describe("investigations", () => {
	test(
		"Investigate: a doc on the board with the answer, what it found and the open questions, its chat beside it, Finished, and no canvas tab",
		journey("investigation-ask", () => [alex], async () => {
			const canvasesBefore = (await sheets()).filter((s) => s.kind === "canvas").length;
			first = await investigate(QUESTION);
			const made = (await sheets()).find((s) => s.id === first.sheetId)!;
			expect(made.kind).toBe("investigation");
			expect(made.investigation).toMatchObject({ question: QUESTION, docId: first.docId });
			// The doc starts with the question and the sections to fill.
			await until("the question in the doc", () => alex.locator(DOC_READY).innerText(), (text) => text.includes(QUESTION) && text.includes("What it found"), 20_000);

			// The agent fills the doc; the bar then reads Finished, and the answer is in the doc and in the list.
			await until("the investigation finishes", barState, (state) => state === "finished", 90_000);
			await until("the answer is in the doc", () => alex.locator(DOC_READY).innerText(), (text) => text.includes("The code does this in one place"), 20_000);
			const page = await docText(first.docId);
			expect(page).toMatch(/## Answer\n\nWhy is sign-in slow for large teams\?/);
			expect(page).toContain("## What it found\n\n- ");
			expect(page).toContain("- [ ] Should it also happen for archived items?");
			expect(page).not.toContain("[[canvas:");
			expect((await bar().innerText()).replace(/\s+/g, " ")).toContain("Answered in this doc. Use it for:");
			expect(await bar().locator("[data-investigation-action]").evaluateAll((els) => els.map((el) => el.getAttribute("data-investigation-action")))).toEqual(["work", "spec", "prototype"]);
			const done = (await sheets()).find((s) => s.id === first.sheetId)!.investigation!;
			expect(done).toMatchObject({ state: "finished", blocksPosted: null });
			expect(done.answer).toContain(QUESTION);

			// Its chat is the doc's: the question and the agent's suggested next step are in the column beside it.
			await until("the question in the doc's chat", () => chat().innerText(), (text) => text.includes(QUESTION), 20_000);
			const card = chat().locator("[data-next-step]").last();
			await card.waitFor(T);
			expect((await card.innerText()).replace(/\s+/g, " ")).toContain("Suggested next step");

			// No canvas and no tab: the sidebar lists the investigation, which opens its doc.
			expect((await sheets()).filter((s) => s.kind === "canvas").length).toBe(canvasesBefore);
			expect(await alex.locator(`[data-sheet-tab='${first.sheetId}']`).count()).toBe(0);
			const row = alex.locator(`[data-sidebar='left'] [data-nav-doc='${first.sheetId}'][data-nav-kind='research']`).first();
			await row.waitFor(T);
			expect(await row.locator("a").first().getAttribute("href")).toContain(`doc=${first.docId}`);
			await keepShot(alex, "impl-investigation-finished");

			// The list of investigations opens the doc too.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/investigate")}`);
			await alex.locator(`a[href*='doc=${first.docId}']`).first().click(T);
			await alex.locator(`[data-doc-page='${first.docId}'] [data-investigation-bar='finished']`).waitFor({ timeout: 30_000 });
		}),
		240_000,
	);

	test(
		"A follow-up in the doc's chat goes to the same chat and adds to the same doc",
		journey("investigation-follow-up", () => [alex], async () => {
			const chatId = (await sheets()).find((s) => s.id === first.sheetId)!.investigation!.chatId!;
			const asked = async () => (await e2e.api<{ messages: { role: string }[] }>("alex", `/v1/chats/${chatId}`)).messages.filter((m) => m.role === "user").length;
			const before = await asked();
			await chat().locator("[data-composer-text]").fill("Does it also affect single sign-on?");
			await chat().locator("[data-composer-send]").click();
			await until("the follow-up is in the same chat", asked, (n) => n === before + 1, 20_000);
			await until("it finishes again", async () => (await sheets()).find((s) => s.id === first.sheetId)!.investigation!.state, (state) => state === "finished", 90_000);
			await until("the follow-up is in the doc", () => docText(first.docId), (text) => text.includes("Does it also affect single sign-on?: nothing in the code contradicts the answer."), 20_000);
			expect((await sheets()).filter((s) => s.kind === "investigation").length).toBe(1);
		}),
		240_000,
	);

	test(
		"Asked with a canvas: the agent makes a canvas for the evidence and it is embedded in the investigation's doc",
		journey("investigation-canvas", () => [alex], async () => {
			const made = await investigate("Where are thumbnails rebuilt? Map it with a canvas.");
			await until("the investigation finishes", barState, (state) => state === "finished", 90_000);
			const canvas = await until("a canvas on the board", sheets, (list) => list.some((s) => s.kind === "canvas" && s.name === "Evidence"));
			const canvasId = canvas.find((s) => s.kind === "canvas" && s.name === "Evidence")!.id!;
			await until("it is embedded in the doc's file", () => docText(made.docId), (text) => text.includes(`[[canvas:${canvasId}]](Evidence)`), 20_000);
			const embed = alex.locator(`${DOC_READY} [data-reference='canvas'][data-target='${canvasId}']`);
			await embed.locator("[data-doc-embed='canvas']").waitFor({ timeout: 20_000 });
			await until("the row counts its blocks", () => embed.innerText(), (text) => /2 blocks/.test(text), 30_000);
			await until("the investigation counts the canvas's blocks", async () => (await sheets()).find((s) => s.id === made.sheetId)!.investigation!.blocksPosted, (n) => n === 2, 20_000);
			await embed.scrollIntoViewIfNeeded();
			await keepShot(alex, "impl-investigation-canvas");
		}),
		240_000,
	);

	test(
		"Write spec and Build prototype in the bar go on with the doc as context",
		journey("investigation-continue", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}?doc=${first.docId}`);
			await bar().locator("[data-investigation-action='spec'] button").waitFor({ timeout: 30_000 });
			const had = (await containers()).length;

			// Write spec: a project with flow `spec`, the question as its request and the doc linked.
			await bar().locator("[data-investigation-action='spec'] button").click();
			await alex.waitForURL(/\/c\/[^/?]+/, { timeout: 30_000 });
			await until("the spec project exists", async () => (await containers()).length, (n) => n === had + 1, 20_000);
			const spec = (await containers()).find((c) => alex.url().includes(`/c/${c.slug}`))!;
			expect(spec.flow).toBe("spec");
			expect(spec.instructions).toContain(QUESTION);
			expect(spec.linkedItems?.some((item) => item.kind === "doc" && item.id === first.docId)).toBe(true);

			// Build prototype: placed at the end of the doc.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}?doc=${first.docId}`);
			await bar().locator("[data-investigation-action='prototype'] button").waitFor({ timeout: 30_000 });
			const before = await alex.locator(`${DOC_READY} [data-doc-embed='prototype']`).count();
			await bar().locator("[data-investigation-action='prototype'] button").click();
			await until("a prototype in the doc", () => alex.locator(`${DOC_READY} [data-doc-embed='prototype']`).count(), (n) => n === before + 1, 30_000);
			expect(new URL(alex.url()).searchParams.get("doc")).toBe(first.docId);
		}),
		300_000,
	);

	test(
		"One asked from Home shows under In progress while it runs; when its agent fails the bar says what happened, Ask again asks again in the same chat, and an empty Answer fails it",
		journey("investigation-failed", () => [alex], async () => {
			// What the scripted agent does with it: works for a while, then fails the first time it is asked.
			const flag = join(e2e.stack.dataDir, "investigation-failed.flag");
			const question = `Why do uploads time out?\n@@sleep 12000\n@@failonce ${flag} The agent could not reach the model.`;
			const failing = await investigate(question);
			expect(failing.docId).not.toBe(first.docId);
			await alex.locator(`[data-doc-page='${failing.docId}'] [data-investigation-bar='running']`).waitFor(T);
			expect((await bar().innerText()).replace(/\s+/g, " ")).toContain("Investigating");
			const chatId = (await sheets()).find((s) => s.id === failing.sheetId)!.investigation!.chatId!;

			// Home lists it under "In progress" while it runs, with the board it answers on; "Open" goes back to its doc.
			await alex.locator("[data-sidebar='left'] [data-sidebar-nav='home']").first().click();
			const row = alex.locator(`[data-view='home'] [data-home-section='in-progress'] [data-home-investigation='${failing.sheetId}']`);
			await row.waitFor(T);
			const line = (await row.innerText()).replace(/\s+/g, " ");
			expect(line).toContain("Why do uploads time out?");
			expect(line).toContain("Investigating");
			expect(line).toContain("Answers in a doc of the board");
			expect(await alex.locator(`[data-view='home'] [data-home-investigation='${first.sheetId}']`).count()).toBe(0);
			await row.locator("[data-work-action] :is(a, button)").first().click();
			await alex.locator(`[data-doc-page='${failing.docId}'] [data-investigation-bar]`).waitFor(T);

			// The agent's turn ends with an error: the bar says so, with the reason, and offers to ask again.
			await until("the investigation fails", barState, (state) => state === "failed", 60_000);
			expect((await bar().innerText()).replace(/\s+/g, " ")).toContain("Stopped");
			const reason = (await bar().locator("[data-investigation-error]").innerText()).trim();
			expect(reason).toContain("The agent could not reach the model.");
			expect(await bar().locator("[data-investigation-action]").count()).toBe(0);
			const asked = async () => (await e2e.api<{ messages: { role: string }[] }>("alex", `/v1/chats/${chatId}`)).messages.filter((m) => m.role === "user").length;
			const before = await asked();

			// "Ask again": the same question goes to the same chat, and the bar runs again.
			await bar().locator("[data-investigation-again] button").click();
			await until("it runs again", barState, (state) => state === "running", 30_000);
			await until("the question is in the chat a second time", asked, (n) => n === before + 1, 20_000);
			expect((await sheets()).filter((sheet) => sheet.kind === "investigation" && sheet.investigation?.question.startsWith("Why do uploads time out?")).length).toBe(1);
			// This time the agent ends without an error, but writes no answer: the bar says that instead.
			await until("the second turn ends", barState, (state) => state !== "running", 60_000);
			await until("the bar says what happened this time", async () => (await bar().locator("[data-investigation-error]").innerText().catch(() => "")).trim(), (text) => !!text && text !== reason, 20_000);
			expect((await bar().locator("[data-investigation-error]").innerText()).trim()).toBe("No answer was written in the doc's Answer section.");
			await bar().locator("[data-investigation-again] button").waitFor(T);
		}),
		240_000,
	);
});
