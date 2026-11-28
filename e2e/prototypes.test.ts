import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { boardRequest, byId, journey, keepShot, modeList, openCanvas, requestFromBoard, selectionOf, toWorkspaceCanvas, WIDE } from "./helpers.ts";

/**
 * A prototype, from a selection to a project: "Prototype" in the board's work composer makes a prototype of the
 * workspace, listed under Prototypes, whose page shows it being made and then its screens (the scripted agent writes a
 * tiny first round and runs `yard-canvas prototype`); its files are in Files; a comment on one screen survives a reload;
 * "Refine" makes round 2, where the comment is history and no longer counted, the other screen is unchanged and round 1
 * can still be looked at; and a project made from it has the pages and the open comments.
 */
let e2e: E2E;
let alex: Page;
let brief = "";
let proto = "";
let protoUrl = "";

type Ctr = { id: string; slug: string; title: string; status: string; links: string[]; instructions: string };
const containers = async () => (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/containers`)).containers;
const T = { timeout: 15_000 };
const DIR = "prototypes/bulk-select-in-the-asset-library";
/** The prototype's page. */
const review = () => alex.locator("[data-prototype-page]");
const file = (path: string, container?: string) => e2e.api<{ content: string }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/fs/file?${container ? `scope=container&container=${container}` : "scope=workspace"}&path=${encodeURIComponent(path)}`);

beforeAll(async () => {
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex", WIDE);
	brief = e2e.seeded.blocks!.brief;
}, 120_000);
afterAll(() => e2e?.stop());

describe("prototypes", () => {
	test(
		"Build prototype on a selection, from the board's work composer: its page opens by itself and shows its round; the files are in Files",
		journey("prototype-make", () => [alex], async () => {
			await byId(alex, brief).locator("[data-note-head]").click();
			await until("one block selected", () => selectionOf(alex), (ids) => ids.length === 1);
			// The board's work composer has the selected block as its context; "Prototype" is one of its modes. No form, no dialog.
			const field = boardRequest(alex);
			await field.waitFor(T);
			expect(await field.locator("[data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")))).toEqual([`block:${brief}`]);
			expect((await modeList(field)).map((item) => item.split(":")[0])).toEqual(["ask", "work", "prototype", "goal"]);
			await requestFromBoard(alex, "prototype", "Bulk select in the asset library");
			expect(await alex.locator("[data-dialog], [data-add-prototype]").count()).toBe(0);

			// The new prototype's page opens by itself instead of leaving you on the list of Prototypes.
			await alex.waitForURL((url) => /\/prototypes\/[^/]+$/.test(url.pathname), { timeout: 30_000 });
			proto = decodeURIComponent(new URL(alex.url()).pathname.split("/").pop()!);
			await review().waitFor(T);
			expect(await review().getAttribute("data-prototype-page")).toBe(proto);
			protoUrl = alex.url();

			// Then its screens: the capture of the page as it is, and two more, as pictures that load.
			await review().locator("[data-screen-card='bulk-bar']").waitFor({ timeout: 90_000 });
			expect(await review().locator("[data-screen-card]").evaluateAll((els) => els.map((el) => el.getAttribute("data-screen-card")))).toEqual(["today", "selecting", "bulk-bar"]);
			await until("the pictures load", () => review().locator("[data-screen-card='bulk-bar'] img").evaluate((el) => (el as HTMLImageElement).naturalWidth).catch(() => 0), (w) => w > 0, 20_000);
			await keepShot(alex, "impl-prototype-working");
			// No verdicts anywhere on it.
			expect(await review().getByRole("button", { name: /approve|reject/i }).count()).toBe(0);

			// The pages and pictures are files of the workspace, under prototypes/<slug>/round-1/.
			expect((await file(`${DIR}/round-1/bulk-bar.html`)).content).toContain("Bulk bar");
			expect((await file(`${DIR}/prototype.json`)).content).toContain('"round": 1');
		}),
		180_000,
	);

	test(
		"a comment on one screen is counted, is still there after a reload, and offers Refine",
		journey("prototype-comment", () => [alex], async () => {
			// The grid of screens, each opens large with its page. No approve or reject.
			expect(await review().locator("[data-screen-card]").count()).toBe(3);
			await review().locator("[data-screen-open='bulk-bar']").click();
			await review().locator("[data-screen-view='bulk-bar']").waitFor(T);
			expect(await review().locator("[data-screen-view] a[title='Open page']").getAttribute("target")).toBe("_blank");
			expect(await review().getByRole("button", { name: /approve|reject/i }).count()).toBe(0);
			// "Compare with today": the capture of the page as it is now, beside the screen, and away again.
			await review().locator("[data-screen-compare='off']").click();
			await review().locator("[data-screen-today] img").waitFor(T);
			await review().locator("[data-screen-compare='on']").click();
			await until("the comparison is closed", () => review().locator("[data-screen-today]").count(), (n) => n === 0);
			// The open screen can be looked into: zoomed and fitted again.
			const zoom = () => review().locator("[data-zoom-image]").getAttribute("data-zoom");
			const fitted = await zoom();
			await review().locator("[data-zoom-in]").click();
			await until("the picture is zoomed", zoom, (percent) => Number(percent) > Number(fitted));
			await review().locator("[data-zoom-out]").click();
			await until("the picture fits again", zoom, (percent) => percent === fitted);
			// A comment on the whole screen, from the field under it.
			await review().locator("[data-screen-comment-box] textarea").fill("Say how many assets are selected, e.g. 3 selected.");
			await review().locator("[data-screen-comment-box]").getByRole("button", { name: "Comment" }).click();
			await until("the comment is counted", () => review().locator("[data-screen-comments-button='bulk-bar']").innerText(), (text) => text.trim() === "1");
			await review().locator("[data-screen-comments-button='bulk-bar']").click();
			await alex.locator("[data-screen-comments] [data-screen-comment]", { hasText: "3 selected" }).waitFor(T);
			await alex.keyboard.press("Escape");
			await review().locator("[data-all-screens]").click();
			await review().locator("[data-prototype-refine]").getByRole("button", { name: "Refine with 1 comment" }).waitFor(T);
			await keepShot(alex, "impl-prototype-review");

			// A reload shows the same.
			await alex.reload();
			await until("the comment after a reload", () => review().locator("[data-screen-comments-button='bulk-bar']").innerText().catch(() => ""), (text) => text.trim() === "1", 20_000);
			await until("Refine after a reload", () => review().locator("[data-prototype-refine]").getByRole("button", { name: "Refine with 1 comment" }).count(), (n) => n === 1);
		}),
		120_000,
	);

	test(
		"Refine sends the open comment and makes round 2: the comment is no longer counted, the other screen is unchanged, and round 1 can still be looked at",
		journey("prototype-refine", () => [alex], async () => {
			await review().locator("[data-prototype-refine]").getByRole("button", { name: "Refine with 1 comment" }).click();
			await until("round 2", () => review().locator("[data-round-switcher] [data-round]").getAttribute("data-round"), (n) => n === "2", 90_000);
			await until("the round is made", () => review().getAttribute("data-making").then((v) => v ?? ""), (v) => v === "", 30_000);
			// Nothing left to refine.
			await until("no Refine", () => review().locator("[data-prototype-refine]").count(), (n) => n === 0, 30_000);
			// The screen without a comment is unchanged (the same page), the commented one was reworked.
			expect((await file(`${DIR}/round-2/selecting.html`)).content).toBe((await file(`${DIR}/round-1/selecting.html`)).content);
			expect((await file(`${DIR}/round-2/bulk-bar.html`)).content).toContain("Reworked for round 2");
			expect(await review().locator("[data-screen-card='bulk-bar']").getAttribute("data-badge")).toBe("Reworked");
			expect((await review().locator("[data-screen-comments-button='bulk-bar']").innerText()).trim()).toBe("No comments");
			await keepShot(alex, "impl-prototype-review-round-2");
			// Round 1, with the comment its round was made from.
			await review().locator("[data-round-switcher] [data-round]").click();
			await alex.getByRole("menu").getByText(/^Round 1/).click();
			await until("round 1", () => review().locator("[data-round-switcher] [data-round]").getAttribute("data-round"), (n) => n === "1");
			await review().locator("[data-screen-comments-button='bulk-bar']").click();
			expect(await alex.locator("[data-screen-comments] [data-screen-comment]").innerText()).toContain("3 selected");
			expect(await alex.locator("[data-screen-comment-field]").count()).toBe(0);
			await alex.keyboard.press("Escape");
			await review().locator("[data-round-switcher] [data-round]").click();
			await alex.getByRole("menu").getByText(/^Round 2/).click();
			await until("round 2 again", () => review().locator("[data-round-switcher] [data-round]").getAttribute("data-round"), (n) => n === "2");
		}),
		180_000,
	);

	test(
		"Write spec makes a project from it: the pages and the open comments go with it, and not the comments used",
		journey("prototype-spec-start", () => [alex], async () => {
			// A comment that is still open when work starts.
			await review().locator("[data-screen-comments-button='selecting']").click();
			await alex.locator("[data-screen-comment-field]").fill("Show the count here too.");
			await alex.keyboard.press("Enter");
			await alex.locator("[data-screen-comments] [data-screen-comment]", { hasText: "Show the count here too." }).waitFor(T);
			await alex.keyboard.press("Escape");

			const before = await containers();
			// Write spec: no dialog; Home's composer, focused, with the prototype in the context and "Create a spec first" on.
			await review().locator("[data-prototype-header]").getByRole("button", { name: "More prototype actions" }).click();
			await alex.getByRole("menuitem", { name: "Write spec" }).click();
			const create = alex.locator("[data-view='home'] [data-overview-composer] [data-composer='start']").first();
			await create.waitFor(T);
			expect(await alex.locator("[role='dialog'][aria-label='Write spec']").count()).toBe(0);
			await create.locator(`[data-composer-chip='prototype:${proto}']`).waitFor(T);
			await create.locator("[data-composer-spec-first='on']").waitFor(T);
			await until("the composer has the focus", () => alex.evaluate(() => !!document.activeElement?.closest("[data-overview-composer]")), (on) => on);
			await alex.locator("[data-sidebar='left'] [data-context-box]").locator(`[data-context-chip='prototype:${proto}']`).waitFor(T);
			await create.locator("[data-composer-text]").fill("Build bulk select as the prototype shows");
			await create.locator("[data-composer-submit]").click();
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
		"the agent asks before the first round: the page says what is asked, Answer opens its chat with the form, and the answer sets it to work again",
		journey("prototype-question", () => [alex], async () => {
			await toWorkspaceCanvas(alex);
			await alex.locator("[data-canvas]").first().focus();
			await alex.keyboard.press("r");
			await requestFromBoard(alex, "prototype", "Share a folder with a client\n@@ask Which page does it start from?|The folder list|The folder itself");
			// Its page opens by itself.
			await alex.waitForURL((url) => /\/prototypes\/[^/]+$/.test(url.pathname) && !url.pathname.endsWith(`/prototypes/${proto}`), { timeout: 30_000 });

			// The question is on the page, not only in its chat: Needs you, what is asked, and Answer.
			await review().locator("[data-prototype-stage='Needs you']").first().waitFor({ timeout: 60_000 });
			await until("the page asks", () => review().innerText(), (text) => text.includes("Which page does it start from?"), 30_000);
			await keepShot(alex, "impl-prototype-asking");
			const form = alex.locator("[data-chat-questions='open']").first();
			await form.waitFor({ timeout: 20_000 });
			expect(await form.locator("[role='radio']").count()).toBe(2);
			await keepShot(alex, "impl-prototype-answer");
			await form.locator("[role='radio'] >> text=The folder itself").click();
			await form.locator("button:text-is('Submit')").click();
			await alex.waitForSelector("[data-chat-message='user'] >> text=**Which page does it start from?**", T);
			// Answered: the page no longer asks.
			await until("no question left on it", () => review().locator("[data-prototype-stage='Needs you']").count(), (n) => n === 0, 30_000);
		}),
		180_000,
	);

	test(
		"Comments too long for one message reach the agent in a file: Refine makes the next round from them",
		journey("prototype-refine-long-comments", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/prototypes")}/${proto}?screen=bulk-bar`);
			const box = review().locator("[data-screen-comment-box]");
			await box.waitFor(T);
			const before = await file(`${DIR}/prototype.json`);
			const round = Math.max(...(JSON.parse(before.content) as { rounds: { round: number }[] }).rounds.map((r) => r.round));
			for (let i = 1; i <= 6; i++) {
				await box.locator("textarea").fill(`Long comment ${i}. ${"Make it calmer. ".repeat(245)}`);
				await box.getByRole("button", { name: "Comment", exact: true }).click();
				await until(`comment ${i} is counted`, () => review().locator("[data-screen-comments-button='bulk-bar']").innerText(), (text) => text.trim() === String(i));
			}
			await review().locator("[data-all-screens]").click();
			await review().locator("[data-prototype-refine]").getByRole("button", { name: /^Refine with \d+ comments$/ }).click();
			await until("the next round", () => review().locator("[data-round-switcher] [data-round]").getAttribute("data-round"), (n) => n === String(round + 1), 90_000);
			await until("the round is made", () => review().getAttribute("data-making").then((v) => v ?? ""), (v) => v === "", 90_000);
			expect((await file(`${DIR}/round-${round + 1}/bulk-bar.html`)).content).toContain(`Reworked for round ${round + 1}`);
		}),
		180_000,
	);

	test(
		"Delete… on a card of the Prototypes list deletes it there, without opening its board; deleted on its own page, the list takes the page's place, so Back does not reopen it",
		journey("prototype-delete", () => [alex], async () => {
			const list = e2e.path("/:org/w/:workspace/prototypes");
			await alex.goto(`${e2e.baseUrl}${list}`);
			const cards = alex.locator("[data-overview-card]");
			await until("both prototypes are listed", () => cards.count(), (n) => n === 2, 20_000);
			const card = alex.locator(`[data-overview-card='${proto}']`);
			// A card has no field to type in: Rename asks in a small dialog.
			await alex.locator(`[data-overview-menu='${proto}']`).click();
			await alex.getByRole("menuitem", { name: "Rename" }).click();
			const renaming = alex.locator("[data-dialog='overview-rename']");
			await renaming.getByRole("textbox").fill("Renamed from its card");
			await renaming.getByRole("textbox").press("Enter");
			await until("the card has its new name", () => card.innerText(), (text) => text.includes("Renamed from its card"), 20_000);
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
			await alex.getByRole("button", { name: "More prototype actions" }).click();
			await alex.getByRole("menuitem", { name: "Delete…" }).click();
			await alex.getByRole("button", { name: "Delete prototype" }).click();
			await alex.waitForURL((url) => url.pathname === list, T);
			await until("the list is empty", () => cards.count(), (n) => n === 0, 20_000);
			await alex.goBack();
			expect(new URL(alex.url()).pathname.endsWith(`/prototypes/${other}`)).toBe(false);
		}),
		120_000,
	);
});
