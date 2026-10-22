import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { boardRequest, byId, dock, journey, keepShot, openCanvas, requestFromBoard, selectionOf, toWorkspaceCanvas, TOP, WIDE } from "./helpers.ts";

/**
 * A prototype, from a selection to a project: "Prototype" on a selected block puts a prototype block on the tab that
 * shows Working and then a gallery of screens (the scripted agent writes a tiny first round and runs
 * `yard-canvas prototype`); its files are in Files; a comment on one screen survives a reload; "Refine" makes round 2,
 * where the comment is history and no longer counted, the other screen is unchanged and round 1 can still be looked
 * at; the primary button is then "Create spec", which makes a spec that shows the screens; and "Start work" gives a
 * project the pages.
 */
let e2e: E2E;
let alex: Page;
let brief = "";
let proto = "";

type Ctr = { id: string; slug: string; title: string; status: string; links: string[]; instructions: string };
const containers = async () => (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/containers`)).containers;
const T = { timeout: 15_000 };
const DIR = "prototypes/bulk-select-in-the-asset-library";
const block = () => byId(alex, proto).locator("[data-prototype-block]");
const review = () => alex.locator("[data-prototype-review]");
const state = () => block().getAttribute("data-prototype-state");
const loaded = (img: ReturnType<Page["locator"]>) => img.evaluate((el) => (el as HTMLImageElement).naturalWidth).catch(() => 0);
const file = (path: string, container?: string) => e2e.api<{ content: string }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/fs/file?${container ? `scope=container&container=${container}` : "scope=workspace"}&path=${encodeURIComponent(path)}`);

beforeAll(async () => {
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex", WIDE);
	brief = e2e.seeded.blocks!.brief;
}, 120_000);
afterAll(() => e2e?.stop());

describe("prototypes", () => {
	test(
		"Build prototype on a selection, from the board's work composer: the block appears at once, working, joined to the selected block by a thin line; then it shows the gallery, and the files are in Files",
		journey("prototype-make", () => [alex], async () => {
			await byId(alex, brief).locator("[data-note-head]").click();
			await until("one block selected", () => selectionOf(alex), (ids) => ids.length === 1);
			const before = await alex.locator(TOP).count();
			// The board's work composer has the selected block as its context; "Prototype" is one of its four modes. No form, no dialog.
			const field = boardRequest(alex);
			await field.waitFor(T);
			expect(await field.locator("[data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")))).toEqual([`block:${brief}`]);
			expect(await field.locator("[data-composer-mode]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-mode")))).toEqual(["ask", "work", "goal", "prototype", "investigate"]);
			await requestFromBoard(alex, "prototype", "Bulk select in the asset library");
			expect(await alex.locator("[data-dialog], [data-add-prototype]").count()).toBe(0);

			await until("the prototype block is on the board", () => alex.locator(TOP).count(), (n) => n === before + 1);
			proto = (await alex.locator(`${TOP}:has([data-prototype-block])`).getAttribute("data-bid"))!;
			// At once: Working, with what was asked for, its log, and a thin line to the block it is made from.
			await until("the block is working", state, (s) => s === "working");
			expect(await block().locator("[data-prototype-request]").innerText()).toContain("Bulk select in the asset library");
			expect(await block().locator("[data-prototype-log]").count()).toBe(1);
			expect(await block().locator("[data-prototype-actions]").count()).toBe(0);
			await until("a thin line to the note", () => alex.locator("[data-edge='thin']").count(), (n) => n >= 1);
			await keepShot(alex, "impl-prototype-working");

			// Then the gallery: the capture of the page as it is, and two screens, as pictures that load.
			await until("the gallery", state, (s) => s === "ready", 90_000);
			expect(await block().getAttribute("data-prototype-round")).toBe("1");
			expect(await block().locator("[data-prototype-screen]").evaluateAll((els) => els.map((el) => el.getAttribute("data-prototype-screen")))).toEqual(["today", "selecting", "bulk-bar"]);
			await until("the pictures load", () => loaded(block().locator("[data-prototype-screen='bulk-bar'] img")), (w) => w > 0, 20_000);
			expect((await block().locator("[data-prototype-folder]").innerText()).replace(/\s+/g, " ")).toContain(`${DIR}/round-1`);
			// No comment yet: the one primary button is Create spec, Start work is beside it, and there is no Refine.
			const actions = block().locator("[data-prototype-actions] button");
			expect(await actions.evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()))).toEqual(["Start work", "Create spec"]);
			// No verdicts anywhere on it.
			expect(await block().getByRole("button", { name: /approve|reject/i }).count()).toBe(0);

			// The pages and pictures are files of the workspace, under prototypes/<slug>/round-1/, and Files shows them.
			expect((await file(`${DIR}/round-1/bulk-bar.html`)).content).toContain("Bulk bar");
			expect((await file(`${DIR}/prototype.json`)).content).toContain('"round": 1');
			await block().locator("[data-prototype-folder-open]").click();
			await alex.waitForURL(/\/files\?/, T);
			await alex.locator(`[data-workbench-tree] [data-file-row="${DIR}/round-1/bulk-bar.html"]`).waitFor({ timeout: 20_000 });
			await alex.locator(`[data-workbench-tree] [data-file-row="${DIR}/round-1/shots"]`).waitFor(T);
			await alex.goBack();
			await byId(alex, proto).waitFor(T);
		}),
		180_000,
	);

	test(
		"a comment on one screen is counted on the block, is still there after a reload, and makes Refine the primary button; its log opens as the chat, about this prototype",
		journey("prototype-comment", () => [alex], async () => {
			await until("the gallery again", state, (s) => s === "ready", 30_000);
			await block().locator("[data-prototype-open]").click();
			await review().waitFor(T);
			// The list of screens, the open one large with its page, and a field to comment. No approve or reject.
			expect(await review().locator("[data-prototype-review-list] [data-prototype-review-screen]").count()).toBe(3);
			await review().locator("[data-prototype-review-screen='bulk-bar']").click();
			await until("the open screen", () => review().locator("[data-prototype-screen-title]").innerText(), (text) => text.trim() === "Bulk bar");
			expect((await review().locator("[data-prototype-page]").innerText()).trim()).toBe(`${DIR}/round-1/bulk-bar.html`);
			expect(await review().locator("[data-prototype-page-open]").getAttribute("target")).toBe("_blank");
			expect(await review().getByRole("button", { name: /approve|reject/i }).count()).toBe(0);
			// The open screen can be looked into: zoomed, moved, and fitted again.
			const zoom = () => review().locator("[data-zoom-image]").getAttribute("data-zoom");
			expect(await zoom()).toBe("100");
			await review().locator("[data-zoom-in]").click();
			await until("the picture is zoomed", zoom, (percent) => percent === "150");
			await review().locator("[data-zoom-frame]").dblclick();
			await until("the picture fits again", zoom, (percent) => percent === "100");
			await review().locator("[data-prototype-add] textarea").fill("Say how many assets are selected.");
			await review().locator("[data-prototype-add]").getByRole("button", { name: "Comment" }).click();
			await until("the comment is listed", () => review().locator("[data-prototype-comments] [data-prototype-comment]").count(), (n) => n === 1);
			expect((await review().locator("[data-prototype-comment] [data-prototype-comment-text]").innerText()).trim()).toBe("Say how many assets are selected.");
			// The author can edit their own.
			await review().locator("[data-prototype-comment-edit]").click();
			await review().locator("[data-prototype-comment] textarea").fill("Say how many assets are selected, e.g. 3 selected.");
			await review().locator("[data-prototype-comment]").getByRole("button", { name: "Save" }).click();
			await until("the edit", () => review().locator("[data-prototype-comment-text]").innerText(), (text) => text.includes("3 selected"));
			expect(await review().locator("[data-prototype-review-screen='bulk-bar'] [data-prototype-review-count]").getAttribute("data-prototype-review-count")).toBe("1");
			expect(await review().locator("[data-prototype-actions]").getByRole("button", { name: "Refine with 1 comment" }).count()).toBe(1);
			await keepShot(alex, "impl-prototype-review");
			await review().locator("[data-prototype-review-close]").click();
			await review().waitFor({ state: "detached", ...T });

			// On the block: the count on the screen, the start of the comment, and Refine as the one primary button.
			expect(await block().locator("[data-prototype-screen='bulk-bar'] [data-prototype-screen-comments]").getAttribute("data-prototype-screen-comments")).toBe("1");
			expect(await block().locator("[data-prototype-screen='bulk-bar'] [data-prototype-screen-newest]").innerText()).toContain("Say how many assets");
			expect(await block().locator("[data-prototype-actions] button").evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()))).toEqual(["Create spec", "Start work", "Refine with 1 comment"]);
			await keepShot(alex, "impl-prototype-gallery");

			// Comments are on the block: a reload shows the same.
			await alex.reload();
			await byId(alex, proto).waitFor(T);
			await until("the comment after a reload", () => block().locator("[data-prototype-screen='bulk-bar'] [data-prototype-screen-comments]").getAttribute("data-prototype-screen-comments").catch(() => null), (n) => n === "1", 20_000);
			await until("Refine after a reload", () => block().locator("[data-prototype-actions]").getByRole("button", { name: "Refine with 1 comment" }).count(), (n) => n === 1);

			// "Open its log": the block's own chat in the chat panel, with what was asked and what the agent did; its context line says so.
			await block().locator("[data-prototype-log]").click();
			await until("the log", () => alex.locator("[data-sidebar='right']").innerText().catch(() => ""), (text) => text.includes("Make a prototype: Bulk select in the asset library") && text.includes("Round 1 is in"), 20_000);
			expect(await alex.locator("[data-sidebar='right']").innerText()).toContain("Context: this prototype");
		}),
		120_000,
	);

	test(
		"Refine sends the open comment and makes round 2: the comment is history under Used for round 2 and no longer counted, the other screen is unchanged, round 1 can still be looked at, and the primary button is Create spec",
		journey("prototype-refine", () => [alex], async () => {
			await block().locator("[data-prototype-actions]").getByRole("button", { name: "Refine with 1 comment" }).click();
			// Working meanwhile; the round it has stays on the block until the new one is in.
			await until("working on the refine", state, (s) => s === "working");
			expect(await block().locator("[data-prototype-screen]").count()).toBe(3);
			expect(await block().locator("[data-prototype-actions]").count()).toBe(0);
			await until("round 2", () => block().getAttribute("data-prototype-round"), (n) => n === "2", 90_000);
			await until("the agent is done", state, (s) => s === "ready", 30_000);
			// One message went to the agent, with the comment under its screen and page.
			await until("the refine message in the log", () => alex.locator("[data-sidebar='right']").innerText().catch(() => ""), (text) => text.includes("Refine the prototype") && text.includes("Say how many assets are selected"), 20_000);

			// The comment was used: not counted on the block, and nothing left to refine.
			expect(await block().locator("[data-prototype-screen-comments]").count()).toBe(0);
			expect(await block().locator("[data-prototype-actions] button").evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()))).toEqual(["Start work", "Create spec"]);
			expect((await block().locator("[data-prototype-folder]").innerText()).replace(/\s+/g, " ")).toContain(`${DIR}/round-2`);
			// The screen without a comment is unchanged (the same page), the commented one was reworked.
			expect((await file(`${DIR}/round-2/selecting.html`)).content).toBe((await file(`${DIR}/round-1/selecting.html`)).content);
			expect((await file(`${DIR}/round-2/bulk-bar.html`)).content).toContain("Reworked for round 2");

			// In the review: the comment is history on its screen, folded under "Used for round 2".
			await block().locator("[data-prototype-open]").click();
			await review().waitFor(T);
			await review().locator("[data-prototype-review-screen='bulk-bar']").click();
			await until("its history", () => review().locator("[data-prototype-used='2']").count(), (n) => n === 1);
			expect(await review().locator("[data-prototype-open-count]").getAttribute("data-prototype-open-count")).toBe("0");
			expect((await review().locator("[data-prototype-used='2'] summary").innerText()).replace(/\s+/g, " ")).toContain("Used for round 2");
			await review().locator("[data-prototype-used='2'] summary").click();
			expect(await review().locator("[data-prototype-used='2'] [data-comment-state='used']").innerText()).toContain("3 selected");
			await keepShot(alex, "impl-prototype-review-round-2");
			if (process.env.YARD_E2E_SHOTS) {
				// The same review on a phone: one column.
				await alex.setViewportSize({ width: 390, height: 844 });
				await alex.locator("[data-prototype-review='narrow']").waitFor(T);
				await keepShot(alex, "impl-prototype-review-phone");
				await alex.setViewportSize(WIDE);
				await alex.locator("[data-prototype-review='wide']").waitFor(T);
			}
			// Round 1 is still there, read-only, with its own pages.
			await review().locator("[data-prototype-rail-round='1']").click();
			await until("round 1", () => review().getAttribute("data-prototype-review-round"), (n) => n === "1");
			expect((await review().locator("[data-prototype-page]").innerText()).trim()).toBe(`${DIR}/round-1/bulk-bar.html`);
			expect(await review().locator("[data-prototype-readonly]").count()).toBe(1);
			expect(await review().locator("[data-prototype-add]").count()).toBe(0);
			await until("round 1's picture", () => loaded(review().locator("[data-prototype-review-body] img").first()), (w) => w > 0, 20_000);
			await review().getByRole("button", { name: "Back to round 2" }).click();
			await until("round 2 again", () => review().getAttribute("data-prototype-review-round"), (n) => n === "2");
		}),
		180_000,
	);

	test(
		"Create spec makes a spec block joined to the prototype that shows the screens of the round and names the folder; Start work gives a project the pages and the open comments",
		journey("prototype-spec-start", () => [alex], async () => {
			// A comment that is still open when work starts.
			await review().locator("[data-prototype-review-screen='selecting']").click();
			await review().locator("[data-prototype-add] textarea").fill("Show the count here too.");
			await review().locator("[data-prototype-add]").getByRole("button", { name: "Comment" }).click();
			await until("the comment", () => review().locator("[data-prototype-comments] [data-prototype-comment]").count(), (n) => n === 1);

			const specs = await alex.locator("[data-spec-block]").count();
			await review().locator("[data-prototype-actions]").getByRole("button", { name: "Create spec" }).click();
			const panel = alex.locator("[data-spec-panel]");
			await panel.waitFor(T);
			await until("a spec block", () => alex.locator("[data-spec-block]").count(), (n) => n === specs + 1);
			expect(await review().count()).toBe(0);
			// It is about the prototype and what the prototype was made from.
			await until("its links", () => panel.locator("[data-spec-link]").count(), (n) => n === 2);
			expect(await panel.locator(`[data-spec-link='${proto}']`).count()).toBe(1);
			expect(await panel.locator(`[data-spec-link='${brief}']`).count()).toBe(1);
			// Its text starts with the screens of round 2 as pictures, each with its open comments, and names the folder.
			const editor = panel.locator("[data-spec-editor] .ProseMirror");
			await until("the spec's text", () => editor.innerText().catch(() => ""), (text) => text.includes(`${DIR}/round-2/`) && text.includes("Show the count here too."), 20_000);
			expect(await editor.locator("img").count()).toBe(3);
			await until("a screen in the spec", () => loaded(editor.locator("img").nth(2)), (w) => w > 0, 20_000);
			await keepShot(alex, "impl-prototype-spec");
			await panel.locator("[data-spec-close]").click();
			await panel.waitFor({ state: "detached", ...T });

			// "Start work" on the prototype: the work composer opens with the prototype as a chip, and the project has the pages.
			const before = await containers();
			await byId(alex, proto).locator("[data-prototype-actions]").getByRole("button", { name: "Start work" }).click();
			const composer = dock(alex);
			await composer.waitFor(T);
			expect(await alex.locator("[data-dialog='create-spec']").count()).toBe(0);
			await composer.locator(`[data-composer-chip='prototype:${proto}']`).waitFor(T);
			await composer.locator("[data-composer-spec-first='off']").waitFor(T);
			await composer.locator("[data-composer-text]").fill("Build bulk select as the prototype shows");
			await composer.locator("[data-composer-submit]").click();
			const made = (await until("the project", containers, (list) => list.length === before.length + 1, 30_000)).find((c) => !before.some((b) => b.id === c.id))!;
			expect(made.links).toContain(proto);
			// Its first instructions: what was written, where the pages are, and the open comment under its screen. The used one is not sent.
			expect(made.instructions).toContain("Build bulk select as the prototype shows");
			expect(made.instructions).toContain(`${DIR}/round-2/`);
			expect(made.instructions).toContain("Selecting");
			expect(made.instructions).toContain("Show the count here too.");
			expect(made.instructions).not.toContain("3 selected");
			await until("the project is set up", containers, (list) => list.find((c) => c.id === made.id)?.status !== "creating", 90_000);
			// The round's pages, assets, pictures and the manifest are in the project's directory, at the same path.
			expect((await file(`${DIR}/round-2/bulk-bar.html`, made.slug)).content).toContain("Reworked for round 2");
			expect((await file(`${DIR}/round-2/assets/app.css`, made.slug)).content).toContain("--accent");
			expect((await file(`${DIR}/prototype.json`, made.slug)).content).toContain('"round": 2');
		}),
		240_000,
	);

	test(
		"the agent asks before the first round: the block says Needs your answers with the question, Answer opens its chat with the form, and the answer sets it to work again",
		journey("prototype-question", () => [alex], async () => {
			// "Start work" left the project open: back to the board.
			await toWorkspaceCanvas(alex);
			const known = await alex.locator(`${TOP}:has([data-prototype-block])`).evaluateAll((els) => els.map((el) => el.getAttribute("data-bid")));
			await alex.locator("[aria-label='Canvas tools'] [data-tool='add']").click();
			await alex.locator("[data-add-menu] [data-add='prototype']").click();
			const form = alex.locator("[data-add-prototype] [data-prototype-form]");
			await form.waitFor(T);
			await form.locator("[data-prototype-form-what] textarea").fill("Share a folder with a client\n@@ask Which page does it start from?|The folder list|The folder itself");
			await form.getByRole("button", { name: "Make the prototype" }).click();
			const id = await until("the second prototype block", () => alex.locator(`${TOP}:has([data-prototype-block])`).evaluateAll((els) => els.map((el) => el.getAttribute("data-bid"))), (ids) => ids.some((bid) => !known.includes(bid)), 20_000).then((ids) => ids.find((bid) => !known.includes(bid))!);
			const asked = byId(alex, id).locator("[data-prototype-block]");

			// The question is on the block, not only in its chat: Needs you, what is asked, and Answer as the one button.
			await until("the block asks", () => asked.getAttribute("data-prototype-state"), (s) => s === "asking", 60_000);
			expect(await asked.innerText()).toContain("Needs your answers");
			expect((await asked.locator("[data-prototype-asking] [data-prototype-question]").innerText()).trim()).toBe("Which page does it start from?");
			expect(await asked.locator("[data-prototype-empty]").count()).toBe(0);
			expect(await asked.locator("[data-prototype-actions] button").evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()))).toEqual(["Answer"]);
			await keepShot(alex, "impl-prototype-asking");

			// Answer: the block's chat in the chat panel, with the question as a form.
			await asked.locator("[data-prototype-actions]").getByRole("button", { name: "Answer" }).click();
			const card = alex.locator("[data-sidebar='right'] [data-chat-questions='open']");
			await card.waitFor({ timeout: 20_000 });
			expect(await card.locator("[role='radio']").count()).toBe(2);
			await keepShot(alex, "impl-prototype-answer");
			await card.locator("[role='radio'] >> text=The folder itself").click();
			await card.locator("button:text-is('Submit')").click();
			await alex.waitForSelector("[data-sidebar='right'] [data-chat-message='user'] >> text=**Which page does it start from?**", T);
			// Answered: the block no longer asks.
			await until("the block stops asking", () => asked.getAttribute("data-prototype-state"), (s) => s !== "asking", 30_000);
			await until("no question left on it", () => asked.locator("[data-prototype-asking]").count(), (n) => n === 0, 30_000);
		}),
		180_000,
	);

	test(
		"Delete… on a card of the Prototypes list deletes it there, without opening its board; deleted on its own page, the list takes the page's place, so Back does not reopen it",
		journey("prototype-delete", () => [alex], async () => {
			const base = new URL(alex.url()).pathname.replace(/\/$/, "");
			const list = `${base}/prototypes`;
			await alex.goto(list);
			const cards = alex.locator("[data-overview-card]");
			await until("both prototypes are listed", () => cards.count(), (n) => n === 2, 20_000);
			const card = alex.locator(`[data-overview-card='${proto}']`);
			await alex.locator(`[data-overview-menu='${proto}']`).click();
			await alex.getByRole("menuitem", { name: "Delete…" }).click();
			await alex.getByRole("button", { name: "Delete prototype" }).click();
			await until("the card is gone", () => card.count(), (n) => n === 0, 20_000);
			expect(new URL(alex.url()).pathname).toBe(list);
			await alex.reload();
			await until("the list is read again", () => cards.count(), (n) => n === 1, 20_000);
			expect(await card.count()).toBe(0);

			// The other one, from its own page: back on the list, and Back goes to where the person was before it.
			const other = (await cards.first().getAttribute("data-overview-card"))!;
			await cards.first().locator("a").click();
			await alex.waitForURL((url) => url.pathname.endsWith(`/prototypes/${other}`), T);
			await alex.getByRole("button", { name: "Delete", exact: true }).click();
			await alex.getByRole("button", { name: "Delete prototype" }).click();
			await alex.waitForURL((url) => url.pathname === list, T);
			await until("the list is empty", () => cards.count(), (n) => n === 0, 20_000);
			await alex.goBack();
			await until("Back leaves the list", () => new URL(alex.url()).pathname, (path) => path !== list, 20_000);
			expect(new URL(alex.url()).pathname.endsWith(`/prototypes/${other}`)).toBe(false);
		}),
		120_000,
	);
});
