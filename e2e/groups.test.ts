import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $, Glob } from "bun";
import type { Locator, Page } from "@playwright/test";
import { openCanvasDoc, type OpenCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, snapshotFailure, startE2E, until, addOnCanvas, blockAction, blockActionNames } from "./harness.ts";
import { blockWith, boxOf, byId, CANVAS_READY, drag, grip, idOf, journey, layout, openCanvas, posOf, projectForm, projectPage, rememberCanvas, selectionOf, setRole, specTab, toast, topCount, viewOf, WIDE, barOf } from "./helpers.ts";

/**
 * Groups, projects without a frame on the canvas (linked into from a block's
 * actions, taken out of on the project's own canvas), the placeholders older
 * canvases still hold, a repo block's branch, and what the canvas does the
 * moment the runner is gone. One journey: each test builds on what the one
 * before left on the canvas.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let workspaceId: string;
/** The workspace canvas document, opened as a third client: for blocks the UI no longer makes. */
let workspaceDoc: OpenCanvasDoc;
/** The seeded project's own canvas document. */
let projectDoc: OpenCanvasDoc;
const ids = { brief: "", questions: "", thread: "", rules: "", repo: "", research: "" };
/** The seeded project ("Bulk select for assets"), and one made in this journey. */
let seededProject: { id: string; slug: string };
const SEEDED_TITLE = "Bulk select for assets";
interface Ctr {
	id: string;
	slug: string;
	title: string;
	status: string;
	agentState: string;
	links: string[];
}

const OFFLINE = "The runner is offline — changes cannot be saved right now";

beforeAll(async () => {
	e2e = await startE2E();
	workspaceId = e2e.seeded.workspace!.id;
	alex = await openCanvas(e2e, "alex", WIDE);
	hannah = await openCanvas(e2e, "hannah", WIDE);
	// This journey puts a dozen blocks on the canvas: Alex works zoomed out, with room to let each go where it covers nothing.
	await makeRoom(alex);
	const open = (docId: string) => openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId });
	workspaceDoc = await open(`ws:${workspaceId}`);
	projectDoc = await open(`ctr:${workspaceId}:${e2e.seeded.container!.slug}`);
}, 120_000);
afterAll(async () => {
	workspaceDoc?.close();
	projectDoc?.close();
	await e2e?.stop();
});

const both = () => [alex, hannah];
/** Blocks on the workspace canvas itself. */
const TOP_BLOCKS = "[data-canvas-layer] > [data-bid]";
const tools = (page: Page) => page.getByRole("toolbar", { name: "Canvas tools" });
/** The blocks on the canvas itself with their places, as `layout` gives them: a frame's blocks are culled with the view, not with it. */
const topLayout = (page: Page) => page.locator(`${TOP_BLOCKS}:not([data-frame-member])`).evaluateAll((els) => els.map((el) => `${el.getAttribute("data-bid")}@${(el as HTMLElement).style.left},${(el as HTMLElement).style.top}`).sort());
/** The blocks drawn in a frame (directly in it). */
const members = (page: Page, frameId: string) => page.locator(`${TOP_BLOCKS}[data-frame-member="${frameId}"]`);
/** A frame's name. */
const titleOfFrame = (page: Page, frameId: string) => byId(page, frameId).locator("[data-group-title]").getAttribute("data-group-title");
/** The id of the frame of that name. */
const frameIdOf = (page: Page, title: string) => page.locator(`${TOP_BLOCKS}:has([data-group-title="${title}"])`).first().getAttribute("data-bid").then((id) => id!);
/** The box around a frame's blocks, on screen. */
const membersBox = async (page: Page, frameId: string) => {
	const boxes = await members(page, frameId).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
	const x = Math.min(...boxes.map((b) => b.x));
	const y = Math.min(...boxes.map((b) => b.y));
	return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
};
/** Every block of a frame lies inside its border (with `margin` screen px to spare, a pixel of rounding allowed). */
const inside = async (page: Page, frameId: string, margin = 0) => {
	const frame = await boxOf(byId(page, frameId));
	const held = await membersBox(page, frameId);
	return held.x >= frame.x + margin - 1 && held.y >= frame.y + margin - 1 && held.x + held.width <= frame.x + frame.width - margin + 1 && held.y + held.height <= frame.y + frame.height - margin + 1;
};
/** A block's `In N projects` badge, or "" when it has none. */
const badge = (page: Page, id: string) => byId(page, id).locator("[data-block-badge]").innerText({ timeout: 500 }).catch(() => "");
/** The projects menu ("Link to project ▾", or a block's badge). */
const projectsMenu = (page: Page) => page.getByRole("menu", { name: "Projects" });
/** A project's row on the Projects page: projects are listed there, not in the sidebar of a board. */
const projectRow = (page: Page, slug: string) => page.locator(`[data-view='projects'] [data-container-row='${slug}']`);
/**
 * What a project was given, on its page: the Context card of the project page, or the "Context" tab of the chat column
 * while the spec is the page (a draft's linked blocks are only drawn while that tab is on).
 */
async function showContext(page: Page) {
	await projectPage(page);
	if ((await projectForm(page)) === "spec") await specTab(page, "context");
}
const containerOf = (id: string) => e2e.api<Ctr>("alex", `/v1/containers/${id}`);
/** The offline pill at the top of a canvas. */
const pill = (page: Page) => page.locator("[data-canvas-offline-pill]");
const cursorOf = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).cursor);
const chip = (page: Page) => page.locator("[data-canvas-status]");
const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const runnerFiles = (pattern: string) => Promise.all([...new Glob(pattern).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })].map((f) => Bun.file(f).text().catch(() => "")));
const runnerBlocks = async () =>
	(await runnerFiles("**/.yard/canvas/*.json")).flatMap((text) => {
		try {
			return [JSON.parse(text) as { id: string; type: string; x: number; y: number; parent?: string; title?: string }];
		} catch {
			return [];
		}
	});

/** A point on a frame that is the frame itself: its name above it, or (selected, when its bar names it) just inside its top edge. */
async function frameGrip(block: Locator): Promise<{ x: number; y: number }> {
	const label = block.locator("[data-frame-label]");
	if (await label.count()) return centre(label);
	const box = await boxOf(block);
	return { x: box.x + 40, y: box.y + 7 };
}

/** Selects a block by its label row (a frame by its top edge), or adds it to the selection. */
async function pick(page: Page, id: string, add = false) {
	const at = (await byId(page, id).locator("[data-group-title]").count()) ? await frameGrip(byId(page, id)) : await grip(byId(page, id));
	if (add) await page.keyboard.down("Shift");
	await page.mouse.click(at.x, at.y);
	if (add) await page.keyboard.up("Shift");
}

/**
 * A point on the canvas where a block let go there (it hangs from the pointer by its label row) covers nothing
 * and is covered by nothing: free for the whole box a block takes, not only under the pointer.
 */
async function emptySpot(page: Page): Promise<{ x: number; y: number }> {
	const { zoom } = await viewOf(page);
	// The largest block this journey lets go of, on screen, with a margin around it.
	const spot = await page.evaluate(
		({ w, h }) => {
			const surface = document.querySelector("[data-canvas-surface]")!;
			const frame = surface.getBoundingClientRect();
			const free = (x: number, y: number) => x > frame.left && x < frame.right && y > frame.top && y < frame.bottom && document.elementFromPoint(x, y) === surface;
			// Clear of the controls along the top and the bottom edge.
			for (let y = frame.top + 100; y < frame.bottom - h - 90; y += 20) {
				for (let x = frame.left + 50; x < frame.right - w - 20; x += 20) {
					let clear = true;
					for (let dx = -40; clear && dx <= w; dx += 20) for (let dy = -30; clear && dy <= h; dy += 20) clear = free(x + dx, y + dy);
					if (clear) return { x, y };
				}
			}
			return null;
		},
		{ w: Math.round(320 * zoom), h: Math.round(260 * zoom) },
	);
	if (!spot) throw new Error("no empty spot on the canvas");
	return spot;
}

/** A place on the canvas (canvas units) where a new block covers nothing. */
async function freePlace(page: Page): Promise<{ x: number; y: number }> {
	const [spot, view, area] = [await emptySpot(page), await viewOf(page), await boxOf(page.locator("[data-canvas-area]"))];
	return { x: Math.round((spot.x - area.x - view.x) / view.zoom), y: Math.round((spot.y - area.y - view.y) / view.zoom) };
}

/** Zooms out until everything on the canvas is on screen, with room to spare around it. */
async function makeRoom(page: Page) {
	await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
	await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Zoom out" }).click();
	await until("zoomed out", () => viewOf(page), (v) => v.zoom < 1);
}

/** Presses on `from`, travels to `to` and holds there: the caller lets go. */
async function carry(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + 8, from.y + 8, { steps: 2 });
	await page.mouse.move(to.x, to.y, { steps: 12 });
}

const centre = async (locator: Locator) => {
	const box = await boxOf(locator);
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

describe("groups, projects without a frame, the old placeholders, a repo's branch and a runner that goes away", () => {
	test(
		"Ctrl+G wraps the selected blocks in a frame where they are, named on the spot; Ctrl+Shift+G takes them out where they are; each is one undo step",
		journey("groups-group-ungroup", both, async () => {
			ids.brief = await idOf(alex, "Teams with big libraries");
			ids.questions = await idOf(alex, "Open questions");
			ids.thread = await idOf(alex, "support.northport.dev");
			ids.rules = await frameIdOf(alex, "UI rules");
			ids.repo = await idOf(alex, "Explore files");
			seededProject = e2e.seeded.container!;
			// The Add menu calls it a frame.
			await tools(alex).locator("[data-tool='add']").click();
			expect((await alex.locator("[data-add-menu] [data-add='group']").innerText()).trim()).toBe("Frame");
			await alex.keyboard.press("Escape");
			// The seeded group, from before frames, is a frame: its name and count above it, no tiles, and its two blocks drawn
			// on the canvas inside it at their own size.
			for (const page of both()) {
				expect(await byId(page, ids.rules).locator("[data-frame-label]").innerText()).toBe("UI rules · 2 blocks");
				expect(await byId(page, ids.rules).locator("[data-context-item], [data-mini-canvas]").count()).toBe(0);
				expect(await members(page, ids.rules).count()).toBe(2);
				expect(await inside(page, ids.rules)).toBe(true);
			}

			const before = { count: await topCount(alex), layout: await layout(alex) };
			const places = { brief: await posOf(alex, ids.brief), questions: await posOf(alex, ids.questions) };
			await pick(alex, ids.brief);
			await pick(alex, ids.questions, true);
			expect(await selectionOf(alex)).toEqual([ids.brief, ids.questions].sort());
			// The selection bar offers it too, in its "More" menu.
			await alex.locator("[data-canvas-selection-bar] [data-selection-more]").click();
			expect(await alex.getByRole("menu", { name: "More for the selection" }).locator("[data-selection-action='frame']").count()).toBe(1);
			await alex.keyboard.press("Escape");

			await alex.keyboard.press("Control+g");
			// The frame is there with its name being typed.
			const name = alex.getByRole("textbox", { name: "Frame name" });
			await name.waitFor({ timeout: 5000 });
			expect(await name.inputValue()).toBe("Frame");
			await until("the name field has focus", () => name.evaluate((el) => el === document.activeElement), Boolean);
			await alex.keyboard.type("Research");
			await alex.keyboard.press("Enter");
			ids.research = (await selectionOf(alex))[0]!;
			for (const page of both()) {
				await until("two blocks went into one frame", () => topCount(page), (n) => n === before.count - 1);
				await until("both are in it", () => members(page, ids.research).count(), (n) => n === 2);
				await until("named", () => titleOfFrame(page, ids.research), (t) => t === "Research");
				// Where they were, at their own size: nothing was laid out again.
				expect(await posOf(page, ids.brief)).toEqual(places.brief);
				expect(await posOf(page, ids.questions)).toEqual(places.questions);
				expect(await inside(page, ids.research)).toBe(true);
			}
			expect(await selectionOf(alex)).toEqual([ids.research]);
			await until("the runner has both inside the frame", runnerBlocks, (blocks) => [ids.brief, ids.questions].every((id) => blocks.some((b) => b.id === id && b.parent === ids.research)), 15_000);

			// Undo: the name first, then the framing as one step. Everything is back exactly where it was.
			await alex.keyboard.press("Control+z");
			await until("undo took the name back", () => titleOfFrame(alex, ids.research), (t) => t === "Frame");
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("undo put the blocks back where they were", () => layout(page), (l) => JSON.stringify(l) === JSON.stringify(before.layout));
			await alex.keyboard.press("Control+y");
			await alex.keyboard.press("Control+y");
			for (const page of both()) await until("redo framed them again", () => members(page, ids.research).count(), (n) => n === 2);
			await until("with its name", () => titleOfFrame(hannah, ids.research), (t) => t === "Research");

			// Its bar: its name and count, Fit to contents, Ungroup, "…" and Make a spec.
			await alex.keyboard.press("Escape");
			await pick(alex, ids.research);
			const bar = barOf(alex, ids.research);
			expect(await bar.locator("[data-action-label]").innerText()).toBe("Research · 2 blocks");
			expect(await bar.locator("button").evaluateAll((els) => els.map((el) => el.getAttribute("data-action")))).toEqual(["fit", "ungroup", "more", "spec"]);
			expect(await blockActionNames(bar)).toEqual(["Fit to contents", "Ungroup", "Make a spec", "Rename", "Ask the agent", "Comment", "Pin", "Link to project", "Delete…"]);
			// Ungroup: the frame goes, its blocks stay where they are, on the canvas, selected.
			await alex.keyboard.press("Control+Shift+G");
			for (const page of both()) {
				await until("the frame is gone", () => byId(page, ids.research).count(), (n) => n === 0);
				await until("its blocks are on the canvas again", () => topCount(page), (n) => n === before.count);
				expect(await posOf(page, ids.brief)).toEqual(places.brief);
				expect(await posOf(page, ids.questions)).toEqual(places.questions);
			}
			expect(await selectionOf(alex)).toEqual([ids.brief, ids.questions].sort());
			await until("the runner has them out of the frame", runnerBlocks, (blocks) => [ids.brief, ids.questions].every((id) => blocks.some((b) => b.id === id && !b.parent)) && !blocks.some((b) => b.id === ids.research), 15_000);
			// One step back: the frame and its two blocks.
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("undo brought the frame back", () => members(page, ids.research).count(), (n) => n === 2);
			await alex.keyboard.press("Escape");
		}),
		90_000,
	);

	test(
		"frames hold frames: Ctrl+G around two frames, and a frame dragged into another, with no question; each is one undo step",
		journey("groups-nested", both, async () => {
			const before = { count: await topCount(alex), layout: await layout(alex) };
			await pick(alex, ids.research);
			await pick(alex, ids.rules, true);
			await alex.keyboard.press("Control+g");
			const name = alex.getByRole("textbox", { name: "Frame name" });
			await name.waitFor({ timeout: 5000 });
			expect(await alex.getByRole("dialog").count()).toBe(0);
			// Escape keeps the name it was given.
			await name.press("Escape");
			await until("the name field closed", () => name.count(), (n) => n === 0);
			const outer = (await selectionOf(alex))[0]!;
			for (const page of both()) {
				await until("the two frames are in one", () => topCount(page), (n) => n === before.count - 1);
				await until("both inside it", () => members(page, outer).count(), (n) => n === 2);
				// Each keeps what it holds, drawn where it was.
				expect(await members(page, ids.research).count()).toBe(2);
				expect(await members(page, ids.rules).count()).toBe(2);
				expect(await inside(page, outer)).toBe(true);
			}
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("undo took the nesting back", () => layout(page), (l) => JSON.stringify(l) === JSON.stringify(before.layout));
			await alex.keyboard.press("Escape");

			// Dragged by its empty top onto another frame: that one says it would take it, and letting go puts it in, without a question.
			const from = await frameGrip(byId(alex, ids.research));
			const [mine, target] = [await boxOf(byId(alex, ids.research)), await boxOf(byId(alex, ids.rules))];
			const to = { x: from.x + (target.x + target.width / 2 - (mine.x + mine.width / 2)), y: from.y + (target.y + target.height / 2 - (mine.y + mine.height / 2)) };
			await carry(alex, from, to);
			await until("the frame says it would take it", () => byId(alex, ids.rules).locator("[data-frame-hint]").innerText().catch(() => ""), (t) => t === "Drop to add to UI rules");
			expect(await byId(alex, ids.rules).locator("[data-frame-drop]").count()).toBe(1);
			await alex.mouse.up();
			expect(await alex.getByRole("dialog").count()).toBe(0);
			for (const page of both()) {
				await until("the frame moved into the other", () => byId(page, ids.research).getAttribute("data-frame-member"), (v) => v === ids.rules);
				expect(await topCount(page)).toBe(before.count - 1);
				await until("the other counts it", () => byId(page, ids.rules).locator("[data-frame-label]").innerText().catch(() => ""), (t) => t === "UI rules · 3 blocks");
				expect(await members(page, ids.research).count()).toBe(2);
				expect(await inside(page, ids.rules)).toBe(true);
			}
			await until("the runner has the frame inside the frame", runnerBlocks, (blocks) => blocks.some((b) => b.id === ids.research && b.parent === ids.rules) && blocks.some((b) => b.id === ids.brief && b.parent === ids.research), 15_000);
			// One step back, one step forward.
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("undo took it out again", () => byId(page, ids.research).getAttribute("data-frame-member"), (v) => v === null);
			await alex.keyboard.press("Control+y");
			for (const page of both()) await until("redo put it in again", () => byId(page, ids.research).getAttribute("data-frame-member"), (v) => v === ids.rules);
			await alex.keyboard.press("Escape");
		}),
		90_000,
	);

	test(
		"a member moves inside its frame, which grows to hold it; dragged out of the frame it is out of it, without a question, as one undo step",
		journey("groups-drag-out", both, async () => {
			const before = await topCount(alex);
			// Moved inside its frame: still in it, and the frame grows to hold it.
			const frame = await boxOf(byId(alex, ids.rules));
			const was = { alex: await posOf(alex, ids.research), hannah: await posOf(hannah, ids.research) };
			const start = await frameGrip(byId(alex, ids.research));
			await drag(alex, start, { x: start.x + 60, y: start.y + 20 });
			for (const page of both()) {
				const from = page === alex ? was.alex : was.hannah;
				await until("it moved", () => posOf(page, ids.research), (p) => p.x > from.x && p.y > from.y);
				expect(await byId(page, ids.research).getAttribute("data-frame-member")).toBe(ids.rules);
				await until("the frame holds it", () => inside(page, ids.rules), Boolean);
			}
			expect((await boxOf(byId(alex, ids.rules))).width).toBeGreaterThan(frame.width);
			await alex.keyboard.press("Control+z");
			await until("undo put it back", () => boxOf(byId(alex, ids.rules)), (b) => Math.abs(b.width - frame.width) < 1);

			// Out: the frame says so while it is held outside, and letting go takes it out, for everyone, with no question.
			const free = await emptySpot(alex);
			const held = await frameGrip(byId(alex, ids.research));
			const box = await boxOf(byId(alex, ids.research));
			// Its top-left corner goes to the free spot.
			await carry(alex, held, { x: free.x + (held.x - box.x), y: free.y + (held.y - box.y) });
			await until("the frame says it would lose it", () => byId(alex, ids.rules).locator("[data-frame-hint]").innerText().catch(() => ""), (t) => t === "Drop to take it out of UI rules");
			await alex.mouse.up();
			expect(await alex.getByRole("dialog").count()).toBe(0);
			for (const page of both()) {
				await until("the frame is on the canvas again", () => topCount(page), (n) => n === before + 1);
				expect(await byId(page, ids.research).getAttribute("data-frame-member")).toBeNull();
				await until("and out of the other frame", () => members(page, ids.rules).count(), (n) => n === 2);
			}
			// It keeps what it holds. (Off screen a block is not drawn, so the document says.)
			expect(workspaceDoc.blocks().filter((b) => b.parent === ids.research).length).toBe(2);
			expect(await selectionOf(alex)).toEqual([ids.research]);
			await until("the runner has it out", runnerBlocks, (blocks) => blocks.some((b) => b.id === ids.research && !b.parent), 15_000);

			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("one undo put it back inside", () => members(page, ids.rules).count(), (n) => n === 3);
			await alex.keyboard.press("Control+y");
			for (const page of both()) await until("one redo took it out again", () => topCount(page), (n) => n === before + 1);
			// A frame does not shrink when a block leaves it: "Fit to contents" does that.
			await alex.keyboard.press("Escape");
			const wide = await boxOf(byId(alex, ids.rules));
			await pick(alex, ids.rules);
			await blockAction(barOf(alex, ids.rules), "Fit to contents");
			await until("the frame fits its two blocks again", () => boxOf(byId(alex, ids.rules)), (b) => b.width < wide.width - 50);
			expect(await inside(alex, ids.rules)).toBe(true);
			await alex.keyboard.press("Escape");
		}),
		90_000,
	);

	test(
		"a project is a row of the Projects page, not a frame on the canvas: blocks go into it from “Link to project” and come out by their badge, and one linked from elsewhere is badged without moving",
		journey("groups-project-links", both, async () => {
			await alex.keyboard.press("Escape");
			const before = { count: await topCount(alex), layout: await topLayout(alex) };
			// Nothing on the canvas is a project. (A chat log names its project; it is the conversation, not the project.)
			const noFrame = async (page: Page) => {
				expect(await page.locator("[data-canvas-layer] [data-project-canvas], [data-canvas-layer] [data-project-item]").count()).toBe(0);
				const canvas = await page.locator("[data-canvas-layer]").innerText();
				for (const gone of ["PROJECT CANVAS", "LINKED FROM THE WORKSPACE", "drop to link"]) expect(canvas).not.toContain(gone);
				expect(await page.locator(TOP_BLOCKS).evaluateAll((els) => els.filter((el) => (el as HTMLElement).innerText.trimStart().startsWith("PROJECT")).length)).toBe(0);
			};
			/** What is on the canvas that was not there at the start of this test, chat logs aside. */
			const added = async (page: Page) => {
				const was = new Set(before.layout);
				const now = (await topLayout(page)).filter((entry) => !was.has(entry)).map((entry) => entry.split("@")[0]!);
				const kinds = await Promise.all(now.map((id) => byId(page, id).innerText()));
				return now.filter((_, i) => !kinds[i]!.includes("Chat log"));
			};
			// The seeded project: listed on the Projects page (a page of its own, so the boards stay open), nothing on the
			// canvas, and the block it links still says so.
			const listing = await e2e.open("hannah", "/:org/w/:workspace/projects", WIDE);
			await projectRow(listing, seededProject.slug).waitFor({ timeout: 20_000 });
			for (const page of both()) {
				await noFrame(page);
				await until("the badge of the block it links", () => badge(page, ids.thread), (t) => t === "In 1 project", 15_000);
			}
			expect(workspaceDoc.blocks().filter((b) => b.type === "container")).toEqual([]);

			// A second project, made now from the same block: still no block for it, for anyone, and the badge counts both.
			const made = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Shift range", instructions: "Shift range. Select a range with the shift key.", blockIds: [ids.thread], repos: [] } });
			await until("the new project's draft", () => containerOf(made.id), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			// It arrives in the other person's list without a reload.
			await projectRow(listing, made.slug).waitFor({ timeout: 15_000 });
			await listing.context().close();
			for (const page of both()) {
				await until("the badge counts both projects", () => badge(page, ids.thread), (t) => t === "In 2 projects", 15_000);
				expect(await byId(page, ids.thread).locator("[data-block-badge]").getAttribute("title")).toBe(`Linked into "${SEEDED_TITLE}", "Shift range"`);
				// Everything is where it was, and nothing was added for the project.
				expect((await topLayout(page)).filter((entry) => before.layout.includes(entry)).length).toBe(before.count);
				expect(await added(page)).toEqual([]);
				await noFrame(page);
			}
			expect(workspaceDoc.blocks().filter((b) => b.type === "container")).toEqual([]);
			expect((await runnerBlocks()).filter((b) => b.type === "container")).toEqual([]);
			expect((await containerOf(made.id)).links).toEqual([ids.thread]);

			// Into a project from the block's action bar. The block stays where it is; the project gets a copy, with what is inside the group.
			await pick(alex, ids.rules);
			const bar = barOf(alex, ids.rules);
			await blockAction(bar, "Link to project");
			await projectsMenu(alex).waitFor({ timeout: 5000 });
			expect(await projectsMenu(alex).innerText()).toContain("Link this block into");
			expect(await projectsMenu(alex).getByRole("menuitem").allInnerTexts()).toEqual([SEEDED_TITLE, "Shift range"]);
			await projectsMenu(alex).getByRole("menuitem", { name: SEEDED_TITLE, exact: true }).click();
			await toast(alex, `Linked to ${SEEDED_TITLE}. Still on the workspace canvas.`).waitFor({ timeout: 15_000 });
			expect(await projectsMenu(alex).count()).toBe(0);
			for (const page of both()) {
				await until("the group carries the project's badge", () => badge(page, ids.rules), (t) => t === "In 1 project", 15_000);
				expect(await byId(page, ids.rules).count()).toBe(1);
				expect(await added(page)).toEqual([]);
			}
			await until("the project links it", () => containerOf(seededProject.id), (c) => c.links.includes(ids.rules), 15_000);
			await until("the project's canvas has the group and its two blocks", async () => projectDoc.blocks(), (blocks) => blocks.some((b) => b.id === ids.rules && b.type === "context") && blocks.filter((b) => b.parent === ids.rules).length === 2, 15_000);

			// The menu now lists where it is linked, to unlink from; the badge opens the same menu.
			await blockAction(bar, "Link to project");
			await projectsMenu(alex).waitFor({ timeout: 5000 });
			expect(await projectsMenu(alex).getByRole("menuitem").allInnerTexts()).toEqual(["Shift range", `Unlink from ${SEEDED_TITLE}`]);
			await alex.keyboard.press("Escape");
			await projectsMenu(alex).waitFor({ state: "detached", timeout: 5000 });
			await byId(alex, ids.rules).locator("button[data-block-badge]").click();
			await projectsMenu(alex).waitFor({ timeout: 5000 });
			// From the badge it lists where the block went, with each project's status, and Unlink below.
			expect(await projectsMenu(alex).innerText()).toContain("In projects");
			expect(await projectsMenu(alex).locator(`[data-project-open='${seededProject.id}']`).count()).toBe(1);
			await projectsMenu(alex).getByRole("menuitem", { name: `Unlink from ${SEEDED_TITLE}`, exact: true }).click();
			await toast(alex, `Unlinked from ${SEEDED_TITLE}. Still on the workspace canvas.`).waitFor({ timeout: 15_000 });
			for (const page of both()) {
				await until("the badge is gone", () => badge(page, ids.rules), (t) => t === "", 15_000);
				// Unlinking is not deleting: the block is still on the workspace canvas, with what is inside it.
				expect(await byId(page, ids.rules).count()).toBe(1);
				expect(await members(page, ids.rules).count()).toBe(2);
			}
			await until("the project let go of it", () => containerOf(seededProject.id), (c) => !c.links.includes(ids.rules), 15_000);
			await until("and of its copy", async () => projectDoc.blocks(), (blocks) => !blocks.some((b) => b.id === ids.rules), 15_000);

			// The selection bar has no linking: with several blocks selected it is not on offer. A group goes in from its own action bar.
			await alex.keyboard.press("Escape");
			await pick(alex, ids.thread);
			await pick(alex, ids.research, true);
			expect(await alex.locator("[data-canvas] [data-selection-action='link']").count()).toBe(0);
			await alex.keyboard.press("Escape");
			await pick(alex, ids.research);
			await blockAction(barOf(alex, ids.research), "Link to project");
			await projectsMenu(alex).waitFor({ timeout: 5000 });
			expect(await projectsMenu(alex).innerText()).toContain("Link this block into");
			expect(await projectsMenu(alex).getByRole("menuitem").allInnerTexts()).toEqual([SEEDED_TITLE, "Shift range"]);
			await projectsMenu(alex).getByRole("menuitem", { name: "Shift range", exact: true }).click();
			await toast(alex, "Linked to Shift range. Still on the workspace canvas.").waitFor({ timeout: 15_000 });
			for (const page of both()) {
				await until("the group is in the project", () => badge(page, ids.research), (t) => t === "In 1 project", 15_000);
				expect(await badge(page, ids.thread)).toBe("In 2 projects");
			}
			expect([...(await containerOf(made.id)).links].sort()).toEqual([ids.thread, ids.research].sort());
			await until("the toast went", () => toast(alex, "Linked to Shift range").count(), (n) => n === 0, 15_000);

			// Dropping a block on a project's row went with the sidebar's rows (projects are on the Projects page, where no
			// board is). Linked from elsewhere instead (the project's page does it with this request): the block is badged
			// for everyone and stays where it is.
			await alex.keyboard.press("Escape");
			const start = await posOf(alex, ids.rules);
			await e2e.api("alex", `/v1/containers/${seededProject.id}/links`, { json: { blockIds: [ids.rules] } });
			for (const page of both()) await until("the block is linked", () => badge(page, ids.rules), (t) => t === "In 1 project", 15_000);
			expect(await posOf(alex, ids.rules)).toEqual(start);
			await until("the project links it again", () => containerOf(seededProject.id), (c) => c.links.includes(ids.rules), 15_000);
			expect(new URL(alex.url()).pathname).not.toContain("/c/");
		}),
		180_000,
	);

	test(
		"a frame moves with everything in it, never gets smaller than what it holds and fits to it; a linked note dropped in says so",
		journey("groups-frame-canvas", both, async () => {
			await alex.keyboard.press("Escape");
			// Everything in view again, with room around it.
			await makeRoom(alex);
			// Dragged by its empty top, the frame takes its blocks along; their places in it do not change.
			const stored = workspaceDoc.blocks().find((b) => b.id === ids.brief)!;
			const [frame, brief] = [await posOf(alex, ids.research), await posOf(alex, ids.brief)];
			const held = await frameGrip(byId(alex, ids.research));
			await drag(alex, held, { x: held.x + 80, y: held.y + 60 });
			const done = await until("the frame moved", () => posOf(alex, ids.research), (p) => p.x !== frame.x);
			for (const page of both()) {
				const moved = await until("the frame is where it was let go", () => posOf(page, ids.research), (p) => p.x === done.x && p.y === done.y);
				const along = await posOf(page, ids.brief);
				expect({ x: Math.round(along.x - brief.x), y: Math.round(along.y - brief.y) }).toEqual({ x: Math.round(moved.x - frame.x), y: Math.round(moved.y - frame.y) });
			}
			await until("the frame's new place is stored", async () => workspaceDoc.blocks().find((b) => b.id === ids.research)!, (b) => b.x !== frame.x, 15_000);
			const after = workspaceDoc.blocks().find((b) => b.id === ids.brief)!;
			expect({ parent: after.parent, x: after.x, y: after.y }).toEqual({ parent: ids.research, x: stored.x, y: stored.y });
			await alex.keyboard.press("Control+z");
			await until("undo moved it back", () => posOf(alex, ids.research), (p) => p.x === frame.x && p.y === frame.y);

			// Its corner grips resize it, but never smaller than what it holds.
			await pick(alex, ids.research);
			expect(await byId(alex, ids.research).locator("[data-frame-handle]").count()).toBe(4);
			const corner = await centre(byId(alex, ids.research).locator("[data-resize='se']"));
			await drag(alex, corner, { x: corner.x - 600, y: corner.y - 600 });
			await until("still holds its blocks", () => inside(alex, ids.research, 0), Boolean);
			const tight = await boxOf(byId(alex, ids.research));
			const grown = await centre(byId(alex, ids.research).locator("[data-resize='se']"));
			await drag(alex, grown, { x: grown.x + 160, y: grown.y + 120 });
			await until("bigger", () => boxOf(byId(alex, ids.research)), (b) => b.width > tight.width + 100);
			// Fit to contents: its blocks and 16px around them.
			await pick(alex, ids.research);
			await blockAction(barOf(alex, ids.research), "Fit to contents");
			const { zoom } = await viewOf(alex);
			const held2 = await membersBox(alex, ids.research);
			await until("fitted", () => boxOf(byId(alex, ids.research)), (b) => Math.abs(b.x - (held2.x - 16 * zoom)) < 2 && Math.abs(b.width - (held2.width + 32 * zoom)) < 2 && Math.abs(b.height - (held2.height + 32 * zoom)) < 2);
			await alex.keyboard.press("Escape");

			// A note on the canvas, linked into one project: "In 1 project" on its block (the reported case).
			const note = { id: workspaceDoc.add({ type: "note", ...(await freePlace(alex)), title: "Keyboard first" }, "Keyboard first\n\nEvery bulk action has a key.") };
			for (const page of both()) await byId(page, note.id).waitFor({ timeout: 10_000 });
			expect(await badge(alex, note.id)).toBe("");
			await e2e.api("alex", `/v1/containers/${seededProject.id}/links`, { json: { blockIds: [note.id] } });
			for (const page of both()) await until("the linked note is badged", () => badge(page, note.id), (t) => t === "In 1 project", 15_000);

			// Dropped into "Research", which "Shift range" links: two projects use it now, and its badge says so.
			const into = await boxOf(byId(alex, ids.research));
			const from = await grip(byId(alex, note.id));
			const box = await boxOf(byId(alex, note.id));
			await carry(alex, from, { x: from.x + (into.x + into.width / 2 - (box.x + box.width / 2)), y: from.y + (into.y + into.height / 2 - (box.y + box.height / 2)) });
			await until("the frame says it would take it", () => byId(alex, ids.research).locator("[data-frame-hint]").innerText().catch(() => ""), (t) => t === "Drop to add to Research");
			await alex.mouse.up();
			for (const page of both()) {
				await until("the note is in the frame", () => byId(page, note.id).getAttribute("data-frame-member"), (v) => v === ids.research);
				await until("badged for both projects", () => badge(page, note.id), (t) => t === "In 2 projects", 15_000);
			}
			await until("the runner has it in the frame", runnerBlocks, (blocks) => blocks.some((b) => b.id === note.id && b.parent === ids.research), 15_000);

			// Dragged out onto the canvas: a block on the canvas again, with its own badge.
			const free = await emptySpot(alex);
			const out = await grip(byId(alex, note.id));
			const outBox = await boxOf(byId(alex, note.id));
			await drag(alex, out, { x: free.x + (out.x - outBox.x), y: free.y + (out.y - outBox.y) });
			for (const page of both()) {
				await until("the note is out of the frame", () => byId(page, note.id).getAttribute("data-frame-member"), (v) => v === null);
				await until("with its own badge", () => badge(page, note.id), (t) => t === "In 1 project", 15_000);
			}

			// Put back as it was: the note unlinked.
			await e2e.api("alex", `/v1/containers/${seededProject.id}/links/${note.id}`, { method: "DELETE" });
			for (const page of both()) await until("the note's badge is gone", () => badge(page, note.id), (t) => t === "", 15_000);
			await alex.keyboard.press("Escape");
		}),
		120_000,
	);

	test(
		"the badge follows a block to its projects; once they are done it says Done in, and Archive puts the block away until the Archived list restores it",
		journey("groups-project-done", both, async () => {
			const { containers } = await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${workspaceId}/containers`);
			const shift = containers.find((c) => c.title === "Shift range")!;
			expect(shift.links).toContain(ids.research);
			const fitView = (page: Page) => page.locator("[data-view='canvas']").getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();

			// On a page of its own (the journey's pages keep their view): the badge's menu lists the projects with their status, and a row opens one.
			const follower = await openCanvas(e2e, "hannah", WIDE);
			try {
				await fitView(follower);
				await byId(follower, ids.thread).locator("button[data-block-badge]").click();
				await projectsMenu(follower).waitFor({ timeout: 5000 });
				expect(await projectsMenu(follower).innerText()).toContain("In projects");
				expect(await projectsMenu(follower).locator("[data-project-open]").allInnerTexts()).toEqual([expect.stringContaining(SEEDED_TITLE), expect.stringContaining("Shift range")]);
				await projectsMenu(follower).locator(`[data-project-open='${shift.id}']`).click();
				await follower.waitForURL(new RegExp(`/c/${shift.slug}$`), { timeout: 15_000 });
			} finally {
				await follower.close();
			}

			// Closed: its blocks keep a badge that says where they went, in the done tone. A block one active project still links counts only that one.
			await e2e.api("alex", `/v1/containers/${shift.id}/close?force=true`, { method: "POST" });
			for (const page of both()) {
				await until("the done badge", () => badge(page, ids.research), (t) => t === 'Done in "Shift range"', 15_000);
				expect(await byId(page, ids.research).locator("[data-block-badge]").getAttribute("data-badge-tone")).toBe("green");
				await until("the other block counts the active project only", () => badge(page, ids.thread), (t) => t === "In 1 project", 15_000);
			}
			await byId(alex, ids.thread).locator("button[data-block-badge]").click();
			await projectsMenu(alex).waitFor({ timeout: 5000 });
			const mixed = await projectsMenu(alex).innerText();
			expect(mixed).toContain("In projects");
			expect(mixed).toContain("Done in");
			expect(mixed).toContain("Closed");
			// Still linked to an active project: nothing to archive yet.
			expect(await projectsMenu(alex).locator("[data-block-archive]").count()).toBe(0);
			await alex.keyboard.press("Escape");
			await projectsMenu(alex).waitFor({ state: "detached", timeout: 5000 });

			// A done project's pull requests are links to GitHub, in a new tab. This project has no repository, so its closed row gets a merged one here.
			const PR = { number: 12, url: "https://github.com/northport/atlas/pull/12", state: "merged", mergeable: "unknown" } as const;
			const withPr = await openCanvas(e2e, "alex", WIDE);
			try {
				await withPr.route(/\/v1\/workspaces\/[^/]+\/containers\?(.*&)?closed=true/, async (route) => {
					const res = await route.fetch();
					const body = (await res.json()) as { containers: Ctr[] };
					for (const c of body.containers) {
						if (c.id !== shift.id) continue;
						Object.assign(c, { repos: [{ repoId: "rep_e2e", slug: "atlas", fullName: "northport/atlas", mode: "worktree", branch: `ctr/${shift.slug}`, base: "main", additions: 0, deletions: 0, commits: 1, dirty: 0, pushed: true, unpushed: 0, aheadBase: 0, behindBase: 0, upstreamBehind: 0, operation: null, conflicted: [], worktreeRemoved: true, pr: PR }] });
					}
					await route.fulfill({ response: res, json: body });
				});
				await withPr.reload({ waitUntil: "domcontentloaded" });
				await withPr.waitForSelector(CANVAS_READY, { timeout: 20_000 });
				await fitView(withPr);
				await until("the done badge", () => badge(withPr, ids.research), (t) => t === 'Done in "Shift range"', 15_000);
				await byId(withPr, ids.research).locator("button[data-block-badge]").click();
				const prLink = projectsMenu(withPr).locator(`a[data-project-pr='${PR.number}']`);
				await prLink.waitFor({ timeout: 5000 });
				expect(await prLink.getAttribute("href")).toBe(PR.url);
				expect(await prLink.getAttribute("target")).toBe("_blank");
				expect(await prLink.innerText()).toContain("PR #12, merged");
			} finally {
				await withPr.close();
			}

			// A viewer follows the block too, but cannot archive or unlink it.
			await setRole(e2e, "hannah", "viewer");
			await hannah.reload({ waitUntil: "domcontentloaded" });
			await hannah.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await fitView(hannah);
			await until("the viewer sees the done badge", () => badge(hannah, ids.research), (t) => t === 'Done in "Shift range"', 15_000);
			await byId(hannah, ids.research).locator("button[data-block-badge]").click();
			await projectsMenu(hannah).waitFor({ timeout: 5000 });
			expect(await projectsMenu(hannah).locator(`[data-project-open='${shift.id}']`).count()).toBe(1);
			expect(await projectsMenu(hannah).locator("[data-block-archive], [data-project-unlink]").count()).toBe(0);
			await hannah.keyboard.press("Escape");

			// Archive: gone from the canvas at once, for everyone, with no dialog; the toast's Undo brings it back.
			const start = await posOf(alex, ids.research);
			await byId(alex, ids.research).locator("button[data-block-badge]").click();
			await projectsMenu(alex).waitFor({ timeout: 5000 });
			await projectsMenu(alex).locator("[data-block-archive]").click();
			for (const page of both()) await until("archived", () => byId(page, ids.research).count(), (n) => n === 0, 15_000);
			expect(await alex.getByRole("dialog").count()).toBe(0);
			await toast(alex, "Archived").getByRole("button", { name: "Undo" }).click();
			for (const page of both()) await until("back", () => byId(page, ids.research).count(), (n) => n === 1, 15_000);

			// Archived again: the toolbar lists it, kept in the document (so a reload keeps it away), and Restore puts it back where it was.
			await byId(alex, ids.research).locator("button[data-block-badge]").click();
			await projectsMenu(alex).waitFor({ timeout: 5000 });
			await projectsMenu(alex).locator("[data-block-archive]").click();
			await until("archived in the document", async () => workspaceDoc.blocks().find((b) => b.id === ids.research) as { archived?: { at: string }; pinned?: boolean } | undefined, (b) => !!b?.archived && !b.pinned, 15_000);
			await hannah.reload({ waitUntil: "domcontentloaded" });
			await hannah.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await fitView(hannah);
			for (const page of both()) {
				await tools(page).locator("[data-tool='archived']", { hasText: "Archived (1)" }).waitFor({ timeout: 15_000 });
				expect(await byId(page, ids.research).count()).toBe(0);
			}
			// The viewer sees the list, without Restore.
			await tools(hannah).locator("[data-tool='archived']").click();
			const viewerList = hannah.locator("[data-archived-list]");
			await viewerList.waitFor({ timeout: 5000 });
			expect(await viewerList.innerText()).toContain("done in Shift range");
			expect(await viewerList.locator("[data-archived-restore]").count()).toBe(0);
			await hannah.keyboard.press("Escape");
			await setRole(e2e, "hannah", "editor");

			await tools(alex).locator("[data-tool='archived']").click();
			const list = alex.locator("[data-archived-list]");
			await list.waitFor({ timeout: 5000 });
			expect(await list.locator(`[data-archived-item='${ids.research}']`).innerText()).toContain("done in Shift range");
			await list.locator(`[data-archived-restore='${ids.research}'] button`).click();
			await toast(alex, "Restored").waitFor({ timeout: 15_000 });
			for (const page of both()) {
				await until("restored", () => byId(page, ids.research).count(), (n) => n === 1, 15_000);
				await until("the tool is gone with nothing archived", () => tools(page).locator("[data-tool='archived']").count(), (n) => n === 0, 15_000);
			}
			expect(await posOf(alex, ids.research)).toEqual(start);
			await hannah.reload({ waitUntil: "domcontentloaded" });
			await hannah.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await fitView(hannah);
		}),
		180_000,
	);

	test(
		// A project has no board of its own: what it holds is listed on its page, and "Take into workspace" is offered there
		// on the rows of blocks made in the project.
		"a project's Context section lists a block made in the project and a group made there as rows, a group once and not its members; a block linked from a board can be unlinked there; Take into workspace on a row made here puts the block, and a group with what is inside it, on the board",
		journey("groups-project-take", both, async () => {
			const project = await e2e.open("alex", `/:org/w/:workspace/c/${seededProject.slug}`, WIDE);
			try {
				// The seeded project's spec is still a draft: its page is the spec, and what it was given is the Context tab beside it.
				await showContext(project);
				const context = project.locator("[data-project-section='context']");
				const row = (id: string) => context.locator(`[data-context-block="${id}"]`);
				// A block linked from the board is a row, with the way to unlink it.
				await row(ids.thread).waitFor({ timeout: 30_000 });
				expect(await row(ids.thread).locator("[data-context-unlink]").getByRole("button").count()).toBe(1);
				expect(await row(ids.thread).locator("[data-project-row-sub]").innerText()).not.toContain("Made in this project");
				const before = await topCount(alex);
				const rows = await context.locator("[data-context-block]").count();
				// Made inside the project (as its agent would).
				const found = projectDoc.add({ type: "note", x: 1000, y: 40, title: "", by: "Agent" }, "## Agent findings\n\nShift-range needs a visible anchor.\n");
				const reviewed = projectDoc.add({ type: "context", x: 1000, y: 420, title: "Review notes", by: "Agent" });
				const focus = projectDoc.add({ type: "note", x: 0, y: 0, title: "", parent: reviewed, by: "Agent" }, "**Check the focus ring**\n\nOn the last selected row.\n");
				await row(found).waitFor({ timeout: 15_000 });
				await row(reviewed).waitFor({ timeout: 15_000 });

				// The note: its kind, its title, and where it is from. It is not linked, so there is nothing to unlink.
				expect(await row(found).locator("[data-project-row-kind]").innerText()).toBe("Note");
				expect(await row(found).locator("[data-project-row-title]").innerText()).toBe("Agent findings");
				expect(await row(found).locator("[data-project-row-sub]").innerText()).toContain("Made in this project");
				expect(await row(found).locator("[data-context-unlink]").count()).toBe(0);
				// The group is one row; the block inside it has none of its own.
				expect(await row(reviewed).locator("[data-project-row-kind]").innerText()).toBe("Group");
				expect(await row(reviewed).locator("[data-project-row-title]").innerText()).toBe("Review notes");
				expect(await row(reviewed).locator("[data-project-row-sub]").innerText()).toContain("Made in this project");
				expect(await row(focus).count()).toBe(0);
				expect(await context.locator("[data-context-block]").count()).toBe(rows + 2);

				// "Take into workspace" is offered on the rows made here, not on the one linked from a board; the board has neither of them yet.
				expect(await row(ids.thread).getByRole("button", { name: "Take into workspace" }).count()).toBe(0);
				expect(await row(found).getByRole("button", { name: "Take into workspace" }).count()).toBe(1);
				expect(await row(reviewed).getByRole("button", { name: "Take into workspace" }).count()).toBe(1);
				expect(await project.locator("[data-view='container'] [data-canvas], [data-container-canvas]").count()).toBe(0);
				expect(await byId(alex, found).count()).toBe(0);
				expect(await byId(alex, reviewed).count()).toBe(0);
				expect(await topCount(alex)).toBe(before);

				// The note opens over the page, with its text.
				await row(found).locator("[data-project-row-open]").click();
				const pane = project.locator("[data-expand-pane]");
				await pane.waitFor({ timeout: 15_000 });
				await until("the note's text", () => pane.innerText(), (t) => t.includes("Shift-range needs a visible anchor."), 15_000);
				await project.keyboard.press("Escape");
				await pane.waitFor({ state: "detached", timeout: 15_000 });

				// Renamed in the project: the row says the new name.
				projectDoc.update(reviewed, { title: "Review notes · round 2" } as never);
				await until("the row shows the new name", () => row(reviewed).locator("[data-project-row-title]").innerText(), (t) => t === "Review notes · round 2", 15_000);
				expect(await topCount(alex)).toBe(before);

				// The note made here: it asks first, and Cancel leaves the workspace alone.
				await row(found).getByRole("button", { name: "Take into workspace" }).click();
				const take = dialog(project, 'Take "Agent findings" into the workspace?');
				await take.waitFor({ timeout: 5000 });
				expect(await take.innerText()).toContain("It is copied onto the workspace canvas, files included, into a free place. This project keeps its own copy.");
				await take.getByRole("button", { name: "Cancel" }).click();
				await take.waitFor({ state: "detached", timeout: 5000 });
				expect(await byId(alex, found).count()).toBe(0);
				await row(found).getByRole("button", { name: "Take into workspace" }).click();
				await take.getByRole("button", { name: "Take into workspace" }).click();
				await take.waitFor({ state: "detached", timeout: 15_000 });
				for (const page of both()) {
					await until("the block is on the board", () => byId(page, found).count(), (n) => n === 1, 15_000);
					expect(await topCount(page)).toBe(before + 1);
				}
				// The project still lists it.
				expect(await row(found).count()).toBe(1);

				// A group comes with what is inside it, still grouped.
				await row(reviewed).getByRole("button", { name: "Take into workspace" }).click();
				const takeGroup = dialog(project, 'Take "Review notes · round 2" into the workspace?');
				await takeGroup.waitFor({ timeout: 5000 });
				expect(await takeGroup.innerText()).toContain("The group and the 1 block inside it are copied onto the workspace canvas");
				await takeGroup.getByRole("button", { name: "Take into workspace" }).click();
				for (const page of both()) {
					await until("the group is on the board", () => byId(page, reviewed).count(), (n) => n === 1, 15_000);
					await until("with its block inside it", () => members(page, reviewed).count(), (n) => n === 1, 15_000);
					expect(await topCount(page)).toBe(before + 2);
				}
			} catch (err) {
				await snapshotFailure("groups-project-take-project", [project]);
				throw err;
			} finally {
				await project.context().close();
			}
		}),
		150_000,
	);

	test(
		"the Frame tool, and Ctrl+G with nothing selected, make an empty frame named in place; a group placeholder from an older canvas is an empty frame too; nothing is offered from other workspaces",
		journey("groups-plain", both, async () => {
			// There is no library of groups: no page may ever ask for one.
			const asked: string[] = [];
			const watch = (request: { url(): string }) => {
				if (/\/contexts(\?|$)/.test(request.url())) asked.push(request.url());
			};
			for (const page of both()) page.on("request", watch);
			await alex.keyboard.press("Escape");
			const before = await topCount(alex);
			const name = alex.getByRole("textbox", { name: "Frame name" });
			const plain = async (page: Page, id: string, title: string) => {
				await until("the empty frame", () => titleOfFrame(page, id).catch(() => ""), (t) => t === title, 15_000);
				// Named and counted above it, or in its bar while it is selected.
				const named = await page.locator(`${TOP_BLOCKS}[data-bid="${id}"] [data-frame-label], [data-frame-bar="${id}"] [data-action-label]`).first().innerText();
				expect(named).toBe(`${title} · 0 blocks`);
				const text = await byId(page, id).innerText();
				for (const gone of ["Add a group", "other workspaces", "New group name", "Loading"]) expect(text).not.toContain(gone);
				expect(await members(page, id).count()).toBe(0);
				// Nothing to pick from and nothing to fill in: no options, no "Create", no "Cancel".
				expect(await byId(page, id).getByRole("button", { name: /^(Create|Cancel)$/ }).count()).toBe(0);
				expect(await byId(page, id).locator("input[placeholder]").count()).toBe(0);
			};

			// The key, with nothing selected.
			await alex.keyboard.press("Control+g");
			await name.waitFor({ timeout: 5000 });
			expect(await name.inputValue()).toBe("Frame");
			await until("the name field has focus", () => name.evaluate((el) => el === document.activeElement), Boolean);
			await alex.keyboard.type("Loose ends");
			await alex.keyboard.press("Enter");
			const keyed = (await selectionOf(alex))[0]!;
			for (const page of both()) {
				await plain(page, keyed, "Loose ends");
				expect(await topCount(page)).toBe(before + 1);
			}

			// The tool: the same, in another free place. Escape keeps the name it was given.
			await alex.keyboard.press("Escape");
			await addOnCanvas(tools(alex), "Frame");
			await name.waitFor({ timeout: 5000 });
			expect(await name.inputValue()).toBe("Frame");
			await name.press("Escape");
			await until("the name field closed", () => name.count(), (n) => n === 0);
			const tooled = (await selectionOf(alex))[0]!;
			expect(tooled).not.toBe(keyed);
			for (const page of both()) {
				await plain(page, tooled, "Frame");
				expect(await topCount(page)).toBe(before + 2);
			}
			const [a, b] = [await boxOf(byId(alex, keyed)), await boxOf(byId(alex, tooled))];
			expect(a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y).toBe(false);
			await until("the runner has both as groups", runnerBlocks, (blocks) => [keyed, tooled].every((id) => blocks.some((block) => block.id === id && block.type === "context" && !block.parent)), 15_000);
			// One undo step made it.
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("undo took the group away", () => byId(page, tooled).count(), (n) => n === 0);
			await alex.keyboard.press("Control+y");
			for (const page of both()) await until("redo brought it back", () => byId(page, tooled).count(), (n) => n === 1);

			// What an older canvas holds where "Add a group" was pressed: it shows as an empty group, never as the old picker.
			const old = workspaceDoc.add({ type: "setup", kind: "context", ...(await freePlace(alex)) });
			for (const page of both()) await plain(page, old, "Group");
			// And it is one: it has a group's actions, takes a name, and the runner stores it as a group from then on.
			await alex.keyboard.press("Escape");
			await pick(alex, old);
			expect(await blockActionNames(barOf(alex, old))).toEqual(["Fit to contents", "Ungroup", "Make a spec", "Rename", "Ask the agent", "Comment", "Pin", "Link to project", "Delete…"]);
			await blockAction(barOf(alex, old), "Rename");
			await name.waitFor({ timeout: 5000 });
			await alex.keyboard.type("From an older canvas");
			await alex.keyboard.press("Enter");
			for (const page of both()) await plain(page, old, "From an older canvas");
			await until("the runner stores it as a group", runnerBlocks, (blocks) => blocks.some((block) => block.id === old && block.type === "context" && block.title === "From an older canvas"), 15_000);
			expect(workspaceDoc.blocks().find((block) => block.id === old)?.type).toBe("context");

			// The three go again; the canvas is as it was.
			for (const id of [keyed, tooled, old]) {
				await alex.keyboard.press("Escape");
				await pick(alex, id);
				await alex.keyboard.press("Delete");
				await alex.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
				for (const page of both()) await until("the group is deleted", () => byId(page, id).count(), (n) => n === 0);
			}
			expect(await topCount(alex)).toBe(before);
			await alex.keyboard.press("Escape");
			for (const page of both()) page.off("request", watch);
			expect(asked).toEqual([]);
		}),
		120_000,
	);

	test(
		"the repo block's branch is a dropdown: it lists the repository's branches, the runner checks the chosen one out while the block says so, and everything that reads the repository follows",
		journey("groups-repo-branch", both, async () => {
			// A second branch on the stand-in GitHub, with a file that main does not have.
			const work = mkdtempSync(join(tmpdir(), "yard-e2e-branch-"));
			await $`git clone -q ${e2e.seeded.remotes!.atlas!} ${work}`.quiet();
			await $`git -C ${work} checkout -q -b release/2.0`.quiet();
			writeFileSync(join(work, "RELEASE.md"), "# Release 2.0\n\nBulk select ships here.\n");
			await $`git -C ${work} add -A`.quiet();
			await $`git -C ${work} -c user.name=Alex -c user.email=alex@northport.dev commit -q -m ${"Release notes"}`.quiet();
			await $`git -C ${work} push -q origin release/2.0`.quiet();

			const atlas = e2e.seeded.repos!.atlas!;
			const branch = (page: Page) => byId(page, ids.repo).locator("[data-repo-branch]");
			const repoFiles = async () => (await e2e.api<{ files: string[] }>("alex", `/v1/workspaces/${workspaceId}/fs/files?scope=repo&repo=${atlas.slug}`)).files;
			const mounted = async () => (await e2e.api<{ repos: { repo: { id: string }; branch: string; status: string }[] }>("alex", `/v1/workspaces/${workspaceId}/repos`)).repos.find((entry) => entry.repo.id === atlas.id);
			const list = alex.getByRole("dialog", { name: "Branch this board reads" });
			// "Branch it reads" in the block's ⋯ menu: the menu gives way to the branch panel.
			const openPanel = async () => {
				await byId(alex, ids.repo).locator("[data-repo-menu]").click();
				await alex.locator("[data-block-menu='branch-reads']").click();
				await list.waitFor({ timeout: 5000 });
			};
			const listed = () => list.locator("[data-branch]").evaluateAll((els) => els.map((el) => el.getAttribute("data-branch")!));

			// The runner lists the branches it knows from its last fetch; this one was pushed since.
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/repos/${atlas.id}/fetch`, { method: "POST" });
			await alex.keyboard.press("Escape");
			for (const page of both()) {
				expect(await branch(page).getAttribute("data-repo-branch")).toBe("main");
				// At rest: what new projects get of it is on offer again (not a clone or a checkout in progress).
				expect(await byId(page, ids.repo).locator("[data-repo-mode]").count()).toBe(1);
			}
			expect(await repoFiles()).not.toContain("RELEASE.md");

			// The menu names the branch the board reads, and where projects merge (information only).
			const placed = await posOf(alex, ids.repo);
			await byId(alex, ids.repo).locator("[data-repo-menu]").click();
			const menu = alex.getByRole("menu", { name: "More block actions" });
			await menu.waitFor({ timeout: 5000 });
			expect(await menu.locator("[data-block-menu-section]").allInnerTexts()).toEqual(["This canvas", "On GitHub"]);
			expect(await menu.locator("[data-block-menu='branch-reads']").innerText()).toContain("main");
			expect(await menu.locator("[data-block-menu='delete']").innerText()).toBe("Remove from canvas…");
			await alex.keyboard.press("Escape");
			// The list is read when the panel opens: both branches, the default one on top, the one checked out marked, and a search.
			await openPanel();
			await until("the branches are listed", listed, (names) => names.length === 2, 20_000);
			expect(await listed()).toEqual(["main", "release/2.0"]);
			expect(await list.locator("[data-branch='main']").getAttribute("aria-selected")).toBe("true");
			expect(await list.locator("[data-branch='release/2.0']").getAttribute("aria-selected")).toBe("false");
			expect(await list.getByRole("textbox").count()).toBe(1);
			expect(await list.innerText()).toContain("Whatever the board reads, projects open their pull requests into main");
			// Pressing the menu button opened it; it did not pick the block up.
			expect(await posOf(alex, ids.repo)).toEqual(placed);

			// Choosing one: the list closes and the block shows the checkout while the runner does it.
			let letThrough!: () => void;
			const held = new Promise<void>((resolve) => (letThrough = resolve));
			await alex.route("**/v1/workspaces/*/repos/*/branch", async (route) => {
				await held;
				await route.continue();
			});
			await list.locator("[data-branch='release/2.0']").click();
			await until("the block shows the checkout", () => byId(alex, ids.repo).locator("[data-repo-switching]").getAttribute("data-repo-switching").catch(() => null), (v) => v === "release/2.0");
			expect(await list.count()).toBe(0);
			expect(await byId(alex, ids.repo).innerText()).toContain("Checking out release/2.0…");
			expect(await byId(alex, ids.repo).locator("[data-repo-switching]").getByRole("status", { name: "Working" }).count()).toBe(1);
			// Until the runner is done nobody's block names the new branch.
			expect(await branch(hannah).getAttribute("data-repo-branch")).toBe("main");
			letThrough();
			await toast(alex, "northport/atlas is on release/2.0 now. New projects start from it.").waitFor({ timeout: 30_000 });
			await alex.unroute("**/v1/workspaces/*/repos/*/branch");
			for (const page of both()) {
				await until("the block names the branch", () => branch(page).getAttribute("data-repo-branch").catch(() => null), (v) => v === "release/2.0", 15_000);
				expect(await byId(page, ids.repo).locator("[data-repo-switching]").count()).toBe(0);
				// At rest: what new projects get of it is on offer again (not a clone or a checkout in progress).
				expect(await byId(page, ids.repo).locator("[data-repo-mode]").count()).toBe(1);
			}
			// The runner has it checked out, the API says so, and the document carries it.
			await until("the runner reads the branch's files", repoFiles, (files) => files.includes("RELEASE.md"), 15_000);
			expect((await mounted())?.branch).toBe("release/2.0");
			await until("the block's branch is in the document", runnerBlocks, (blocks) => blocks.some((b) => b.id === ids.repo && (b as { branch?: string }).branch === "release/2.0"), 15_000);
			// The explorer follows, also on the tab that did not switch: it lists the file only that branch has.
			await byId(hannah, ids.repo).getByRole("button", { name: /Explore/ }).click();
			const explorer = hannah.locator("[data-repo-explorer]");
			await explorer.waitFor({ timeout: 10_000 });
			await until("the explorer lists the branch's file", () => explorer.locator("[data-explorer-tree]").innerText(), (t) => t.includes("RELEASE.md"), 15_000);
			await hannah.keyboard.press("Escape");
			await until("the explorer closed", () => explorer.count(), (n) => n === 0);

			// The board reads another branch: the block says projects still merge into main. The list marks that branch; and back to main again.
			expect(await byId(alex, ids.repo).locator("[data-repo-off-default]").innerText()).toBe("Not the default. Projects merge into main.");
			await alex.keyboard.press("Escape");
			await openPanel();
			await until("the branches are listed again", listed, (names) => names.length === 2, 20_000);
			expect(await listed()).toEqual(["main", "release/2.0"]);
			expect(await list.locator("[data-branch='release/2.0']").getAttribute("aria-selected")).toBe("true");
			await list.locator("[data-branch='main']").click();
			await toast(alex, "northport/atlas is on main now. New projects start from it.").waitFor({ timeout: 30_000 });
			for (const page of both()) await until("the block is on main again", () => branch(page).getAttribute("data-repo-branch").catch(() => null), (v) => v === "main", 15_000);
			expect(await byId(alex, ids.repo).locator("[data-repo-off-default]").count()).toBe(0);
			await until("the runner reads main again", repoFiles, (files) => !files.includes("RELEASE.md"), 15_000);
			expect((await mounted())?.branch).toBe("main");

			// A switch the runner refuses is said, and the block stays on the branch it has.
			await alex.route("**/v1/workspaces/*/repos/*/branch", (route) => route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "The repository has a checkout in progress.", code: "repo_busy" }) }));
			await openPanel();
			await until("the branches are listed a third time", listed, (names) => names.length === 2, 20_000);
			await list.locator("[data-branch='release/2.0']").click();
			await toast(alex, /northport\/atlas could not be switched to release\/2\.0\. The repository has a checkout in progress\./).waitFor({ timeout: 15_000 });
			await alex.unroute("**/v1/workspaces/*/repos/*/branch");
			expect(await branch(alex).getAttribute("data-repo-branch")).toBe("main");
			expect(await byId(alex, ids.repo).locator("[data-repo-switching]").count()).toBe(0);
			await alex.keyboard.press("Escape");
		}),
		150_000,
	);

	test(
		"the repo block lists its open pull requests and branches; a project from a pull request works on its branch, pushes to it, and a second one from it is refused",
		journey("groups-repo-pulls", both, async () => {
			// An open pull request on the stand-in GitHub, from a branch with a commit of its own, and one from a fork.
			const work = mkdtempSync(join(tmpdir(), "yard-e2e-pull-"));
			await $`git clone -q ${e2e.seeded.remotes!.atlas!} ${work}`.quiet();
			await $`git -C ${work} checkout -q -b fix/login-loop`.quiet();
			writeFileSync(join(work, "LOGIN.md"), "# Login loop\n");
			await $`git -C ${work} add -A`.quiet();
			await $`git -C ${work} -c user.name=Hannah -c user.email=hannah@northport.dev commit -q -m ${"Start on the login loop"}`.quiet();
			await $`git -C ${work} push -q origin fix/login-loop`.quiet();
			const { github } = e2e.stack;
			const pullBase = { repo: "northport/atlas", body: "", base: "main", state: "open" as const, mergedAt: null };
			github.pulls.push({ ...pullBase, number: 901, title: "Fix the login loop", head: "fix/login-loop", author: "hannahlee" });
			github.pulls.push({ ...pullBase, number: 902, title: "Typo in the readme", head: "patch-1", author: "outsider", headRepo: "outsider/atlas" });
			const pullsBefore = github.pulls.length;
			const atlas = e2e.seeded.repos!.atlas!;
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/repos/${atlas.id}/fetch`, { method: "POST" });
			// A page of its own: this journey goes into the project it makes and back.
			const page = await openCanvas(e2e, "alex", WIDE);
			await makeRoom(page);
			const canvasUrl = page.url();

			// The block's own buttons, with their counts once known; each opens a window listing them.
			await page.keyboard.press("Escape");
			await until("the Branches button counts them", () => byId(page, ids.repo).locator("[data-repo-action='branches'] [data-repo-count]").count(), (n) => n === 1, 20_000);
			await byId(page, ids.repo).locator("[data-repo-action='branches']").click();
			const branches = page.locator("[data-repo-window='branches']");
			await branches.waitFor({ timeout: 5000 });
			await until("the branches are listed", () => branches.locator("[data-repo-ref]").evaluateAll((els) => els.map((el) => el.getAttribute("data-repo-ref"))), (rows) => rows.includes("branch:fix/login-loop") && rows.includes("branch:main"), 20_000);
			await branches.getByRole("button", { name: "Close" }).click();
			await until("the branches window closed", () => branches.count(), (n) => n === 0);

			const openPulls = async () => {
				await byId(page, ids.repo).locator("[data-repo-action='pulls']").click();
				const win = page.locator("[data-repo-window='pulls']");
				await win.waitFor({ timeout: 5000 });
				await until("the pull requests are listed", () => win.locator("[data-repo-ref]").count(), (n) => n === 2, 20_000);
				return win;
			};
			const pulls = await openPulls();
			const row = pulls.locator("[data-repo-ref='pr:901']");
			expect(await row.innerText()).toContain("Fix the login loop");
			expect(await row.innerText()).toContain("hannahlee");
			// A fork's branch is not in the repository: listed, but no project can start from it.
			const fork = pulls.locator("[data-repo-ref='pr:902']");
			expect(await fork.locator("[data-repo-ref-blocked]").innerText()).toContain("From a fork");
			expect(await fork.getByRole("button", { name: "New project from this" }).isDisabled()).toBe(true);

			// New project from this, to fix its conflicts: the dialog says which branch, and the project works on it.
			await row.getByRole("button", { name: "New project from this" }).click();
			expect(await row.getByRole("group", { name: "What the new project is for" }).getByRole("button").allInnerTexts()).toEqual(["Work on it", "Fix conflicts", "Fix review comments / CI", "Review", "Only check it out"]);
			await row.locator("[data-repo-ref-intent='conflicts']").click();
			const create = page.locator("[data-dialog='create-spec']");
			await create.waitFor({ timeout: 5000 });
			expect(await create.locator("[data-spec-source='pull']").innerText()).toContain("fix/login-loop");
			expect(await create.locator("textarea").first().inputValue()).toContain("merge conflicts of pull request #901");
			await create.locator("[data-spec-idle]").click();
			// Not started, it is set up first (its worktree on the pull request's branch) and then opened.
			await until("the project opened", () => page.url(), (url) => url.includes("/c/"), 45_000);
			const slug = new URL(page.url()).pathname.split("/").pop()!;
			type Made = Ctr & { chatId: string; repos: { slug: string; branch: string; pr: { number: number } | null; mode: string; commits: number }[] };
			const made = await until("its worktree is on the pull request's branch", async () => containerOf((await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers/by-slug/${slug}`)).id) as Promise<Made>, (c) => c.status === "draft" && c.repos[0]?.branch === "fix/login-loop", 60_000);
			expect(made.repos[0]!.pr?.number).toBe(901);
			const commits = made.repos[0]!.commits;

			// A commit there, pushed: the pull request's branch has it, and no second pull request was opened.
			await e2e.api("alex", `/v1/chats/${made.chatId}/messages`, { json: { text: "@@write atlas/LOGIN.md\n# Login loop\n\nFixed.\n@@end\n@@run cd atlas && git add -A && git commit -q -m fixed" } });
			await until("the commit is made", () => containerOf(made.id) as Promise<Made>, (c) => c.agentState !== "running" && c.repos[0]!.commits === commits + 1, 60_000);
			await e2e.api("alex", `/v1/containers/${made.id}/push`, { method: "POST" });
			const log = await github.git("northport/atlas", "log", "--format=%s", "fix/login-loop");
			expect(log.split("\n").slice(0, 2)).toEqual(["fixed", "Start on the login loop"]);
			expect(github.pulls.length).toBe(pullsBefore);
			expect(((await containerOf(made.id)) as Made).repos[0]!.pr?.number).toBe(901);

			// A second project from the same pull request is refused, naming the first.
			await page.goto(canvasUrl);
			await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await makeRoom(page);
			const again = await openPulls();
			await again.locator("[data-repo-ref='pr:901']").getByRole("button", { name: "New project from this" }).click();
			await again.locator("[data-repo-ref='pr:901'] [data-repo-ref-intent='work']").click();
			await create.waitFor({ timeout: 5000 });
			await create.locator("[data-spec-idle]").click();
			await until("refused with the first project's name", () => create.innerText(), (t) => t.includes(`“${made.title}” already works on fix/login-loop`), 20_000);
			await create.getByRole("button", { name: "Cancel" }).click();
			await e2e.api("alex", `/v1/containers/${made.id}?force=true`, { method: "DELETE" });

			// From the branch itself: the dialog works on that existing branch, which its branch button says and can change.
			await byId(page, ids.repo).locator("[data-repo-action='branches']").click();
			await branches.waitFor({ timeout: 5000 });
			const branchRow = branches.locator("[data-repo-ref='branch:fix/login-loop']");
			await branchRow.waitFor({ timeout: 20_000 });
			await branchRow.getByRole("button", { name: "New project from this" }).click();
			await branchRow.locator("[data-repo-ref-intent='review']").click();
			await create.waitFor({ timeout: 5000 });
			const branchButton = create.locator(`[data-repo-branch='${atlas.id}']`);
			expect((await branchButton.innerText()).trim()).toBe("On fix/login-loop");
			await branchButton.click();
			const choice = page.locator("[data-project-branch-choice]");
			await choice.waitFor({ timeout: 5000 });
			expect(await choice.locator("[data-branch-kind]").allInnerTexts()).toEqual([expect.stringContaining("New branch from main"), expect.stringContaining("New branch from…"), expect.stringContaining("Work on existing branch…")]);
			expect(await choice.getAttribute("data-project-branch-choice")).toBe("existing");
			// The list is read from the remote, newest first, each with its last commit; the workspace's own branch is not offered.
			await until("the branches with their last commits", () => choice.locator("[data-branch]").allInnerTexts(), (rows) => rows.some((r) => r.includes("fix/login-loop") && r.includes("· fixed")) && !rows.some((r) => r.startsWith("main")), 20_000);
			// Another kind, and back.
			await choice.locator("[data-branch-kind='from'] input").check();
			await until("the button follows", () => branchButton.innerText(), (t) => t.trim() === "New branch from fix/login-loop");
			await choice.locator("[data-branch-kind='existing'] input").check();
			await page.keyboard.press("Escape");
			await until("back on the existing branch", () => branchButton.innerText(), (t) => t.trim() === "On fix/login-loop");
			// No instructions and not started: an empty project, on the branch as it is, with its commit.
			await create.locator("textarea").first().fill("");
			expect((await create.locator("[data-spec-idle]").innerText()).trim()).toBe("Create empty project");
			await create.locator("[data-spec-idle]").click();
			await until("the empty project opened", () => page.url(), (url) => url.includes("/c/"), 45_000);
			const emptySlug = new URL(page.url()).pathname.split("/").pop()!;
			const onBranch = await until("its worktree is on fix/login-loop", async () => containerOf((await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers/by-slug/${emptySlug}`)).id) as Promise<Made>, (c) => c.status === "draft" && c.repos[0]?.branch === "fix/login-loop", 60_000);
			expect(onBranch.repos[0]!.pr).toBe(null);
			expect((onBranch as Made & { instructions: string }).instructions).toBe("");
			await e2e.api("alex", `/v1/containers/${onBranch.id}?force=true`, { method: "DELETE" });

			// The board's request bar: the repository chip says where a project starts, and an existing branch is picked there.
			await page.goto(canvasUrl);
			await page.waitForSelector("[data-canvas][data-sync='synced'] [data-bid]", { timeout: 20_000 });
			await pick(page, ids.repo);
			const field = page.locator("[data-board-request] [data-request-field='bar']");
			await field.waitFor({ timeout: 5000 });
			const chipBranch = field.locator(`[data-request-chip='${ids.repo}'] [data-request-chip-branch]`);
			await until("the chip starts a new branch from main", () => chipBranch.getAttribute("data-request-chip-branch").catch(() => null), (v) => v === "new from main");
			expect(await field.locator("[data-request-line]").innerText()).toContain("on a new branch from main, merging into main.");
			await chipBranch.click();
			const start = page.locator("[data-request-branch-popover]");
			await start.waitFor({ timeout: 5000 });
			expect(await start.locator("[data-branch-kind]").allInnerTexts()).toEqual([expect.stringContaining("A new branch from main"), expect.stringContaining("An existing branch, as it is")]);
			expect(await start.innerText()).toContain("Either way, the pull request goes into main");
			await start.locator("[data-branch-kind='existing'] input").check();
			await until("the line asks for the branch", () => field.locator("[data-request-line]").innerText(), (t) => t.includes("Pick the branch for atlas"));
			await start.locator("[data-branch='fix/login-loop']").waitFor({ timeout: 20_000 });
			await start.locator("[data-branch='fix/login-loop']").click();
			await start.waitFor({ state: "detached", timeout: 5000 });
			expect(await chipBranch.getAttribute("data-request-chip-branch")).toBe("fix/login-loop");
			expect((await field.locator("[data-request-line]").innerText()).trim()).toBe("An agent works on fix/login-loop as it is, then opens a pull request into main.");
			await field.locator("[data-request-kind='spec']").click();
			await field.locator("[data-request-text]").fill("Check the login loop fix.");
			await field.locator("[data-request-submit] button").click();
			await until("the project opened", () => page.url(), (url) => url.includes("/c/"), 45_000);
			const fromBar = new URL(page.url()).pathname.split("/").pop()!;
			const barMade = await until("its worktree is on fix/login-loop as it is", async () => containerOf((await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers/by-slug/${fromBar}`)).id) as Promise<Made>, (c) => c.repos[0]?.branch === "fix/login-loop", 60_000);
			await e2e.api("alex", `/v1/containers/${barMade.id}?force=true`, { method: "DELETE" });
			await page.context().close();
		}),
		180_000,
	);

	test(
		"a repository placeholder from an older canvas becomes the repo block when a repository is picked, and says why when it cannot",
		journey("groups-legacy-repo", both, async () => {
			// Old canvases hold these; the toolbar no longer makes them.
			const first = workspaceDoc.add({ type: "setup", kind: "repo", ...(await freePlace(alex)) });
			const placeholder = byId(alex, first);
			await placeholder.waitFor({ timeout: 10_000 });
			const options = () => placeholder.getByRole("button", { name: /northport\// }).allInnerTexts();
			await until("the organization's repositories are offered", options, (o) => o.length === 2);
			expect(await placeholder.innerText()).toContain("Add a repository");

			// The request fails: the reason stays on the block. It does not go back to its list as if nothing had been picked.
			await alex.route("**/v1/workspaces/*/repos", (route) =>
				route.request().method() === "POST" ? route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "GitHub refused the clone: the app has no access to this repository.", code: "clone_failed" }) }) : route.continue(),
			);
			await placeholder.getByRole("button", { name: /northport\/design-system/ }).click();
			const problem = placeholder.locator("[data-setup-error]");
			await problem.waitFor({ timeout: 10_000 });
			expect(await problem.innerText()).toContain("northport/design-system could not be added.");
			expect(await problem.innerText()).toContain("GitHub refused the clone: the app has no access to this repository.");
			expect(await placeholder.innerText()).toContain("Add a repository");
			expect((await options()).length).toBe(2);
			await alex.unroute("**/v1/workspaces/*/repos");

			// Picked again, with the API answering: the placeholder is the repo block at once, in the same place, and shows the clone.
			const at = await posOf(alex, first);
			await placeholder.getByRole("button", { name: /northport\/design-system/ }).click();
			for (const page of both()) {
				await until("the placeholder became the repo block", () => byId(page, first).innerText(), (t) => t.includes("Repository") && t.includes("northport/design-system") && !t.includes("Add a repository"), 15_000);
				expect(await posOf(page, first)).toEqual(at);
				await until("the clone finished", () => byId(page, first).locator("[data-repo-mode]").count(), (n) => n === 1, 30_000);
			}
			expect(await selectionOf(alex)).toEqual([first]);
			await until("the runner has it as a repo block", runnerBlocks, (blocks) => blocks.some((b) => b.id === first && b.type === "repo"), 15_000);

			// A clone that fails later shows its error on the block.
			await alex.route("**/v1/workspaces/*/repos", async (route) => {
				if (route.request().method() !== "GET") return route.continue();
				const response = await route.fetch();
				const body = (await response.json()) as { repos: { repo: { fullName: string }; status: string; error: string | null }[] };
				for (const entry of body.repos) if (entry.repo.fullName === "northport/design-system") Object.assign(entry, { status: "error", state: "error", error: "northport/design-system: authentication failed. Reconnect GitHub and try again." });
				await route.fulfill({ response, json: body });
			});
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await until("the block shows why the clone failed", () => byId(alex, first).innerText().catch(() => ""), (t) => t.includes("authentication failed. Reconnect GitHub and try again."), 15_000);
			await alex.unroute("**/v1/workspaces/*/repos");

			// A second placeholder for a repository that is on the canvas already: it goes, and that block is shown.
			// The chat column is put away meanwhile: by now the board has no free place this size beside it.
			const chatHead = alex.locator("[data-chat-window='open'][data-chat-docked] [data-chat-header]");
			const hadChat = (await chatHead.count()) > 0;
			if (hadChat) await chatHead.getByRole("button", { name: "Minimise chat" }).click();
			const second = workspaceDoc.add({ type: "setup", kind: "repo", ...(await freePlace(alex)) });
			await byId(alex, second).waitFor({ timeout: 10_000 });
			if (hadChat) await alex.locator("[data-canvas-dock] [data-chat-bar]").getByRole("button", { name: /^Open chat/ }).click();
			await until("its list loaded", () => byId(alex, second).getByRole("button", { name: /northport\// }).count(), (n) => n === 2);
			await byId(alex, second).getByRole("button", { name: /northport\/design-system/ }).click();
			for (const page of both()) await until("the second placeholder is gone", () => byId(page, second).count(), (n) => n === 0, 15_000);
			expect(await selectionOf(alex)).toEqual([first]);
			await alex.keyboard.press("Escape");
		}),
		120_000,
	);

	test(
		"the moment the runner is gone the canvas is read-only: a drag in progress is put back, edits are refused with one clear message, and it says so",
		journey("groups-offline", both, async () => {
			await alex.keyboard.press("Escape");
			const start = await posOf(alex, ids.thread);
			const from = await grip(byId(alex, ids.thread));
			// Mid-drag: the block is off its place and has not been let go.
			const { zoom } = await viewOf(alex);
			// Alt held: the block goes exactly where the pointer puts it, not to a nearby block's edge.
			await alex.keyboard.down("Alt");
			await carry(alex, from, { x: from.x + 90, y: from.y + 60 });
			await alex.keyboard.up("Alt");
			await until("the block is being dragged", () => posOf(alex, ids.thread), (p) => Math.abs(p.x - (start.x + 90 / zoom)) < 1 && Math.abs(p.y - (start.y + 60 / zoom)) < 1);
			expect(await byId(alex, ids.thread).getAttribute("data-dragging")).toBe("");

			// Before: no pill, and the pointer over the canvas and over a block is the usual one.
			expect(await pill(alex).count()).toBe(0);
			expect(await cursorOf(alex.locator("[data-canvas-surface]"))).not.toBe("not-allowed");

			await e2e.stack.runner.stop();
			await pill(alex).waitFor({ timeout: 20_000 });
			// Exactly this, with a spinner beside it: it is offline and read-only. The rest is the banner's to say.
			const said = (await pill(alex).innerText()).trim();
			expect(said).toBe("Runner offline, read-only");
			expect(await pill(alex).getByRole("status", { name: "Working" }).count()).toBe(1);
			// Red-toned (the chip it replaces was amber): its text is the tokens' danger red.
			const dangerText = await alex.evaluate(() => {
				const probe = document.body.appendChild(document.createElement("span"));
				probe.className = "text-danger-text";
				const color = getComputedStyle(probe).color;
				probe.remove();
				return color;
			});
			expect(await pill(alex).locator("> div").evaluate((el) => getComputedStyle(el).color)).toBe(dangerText);
			// Top centre of the canvas, clear of the controls.
			const canvasBox = await boxOf(alex.locator("[data-canvas-area]"));
			const pillBox = await boxOf(pill(alex));
			expect(Math.abs(pillBox.x + pillBox.width / 2 - (canvasBox.x + canvasBox.width / 2))).toBeLessThanOrEqual(1);
			expect(pillBox.y - canvasBox.y).toBeLessThan(70);
			const controls = await boxOf(alex.getByRole("group", { name: "Zoom" }));
			expect(pillBox.x + pillBox.width <= controls.x || pillBox.y >= controls.y + controls.height).toBe(true);
			// It is the only status on the canvas: the small chip does not say it a second time.
			expect(await chip(alex).count()).toBe(1);
			expect(await chip(alex).getAttribute("data-canvas-status")).toBe("offline");
			// The banner at the top of the page is still there.
			expect(await alex.getByRole("status").filter({ hasText: "offline, so this workspace is read-only" }).count()).toBe(1);
			// The pointer says nothing can be done: over the canvas, over a block, over a block's text and buttons.
			expect(await cursorOf(alex.locator("[data-canvas-surface]"))).toBe("not-allowed");
			expect(await cursorOf(byId(alex, ids.thread))).toBe("not-allowed");
			expect(await cursorOf(byId(alex, ids.repo).getByRole("button", { name: /Explore/ }))).toBe("not-allowed");
			expect(await cursorOf(byId(alex, ids.rules).locator("[data-frame]"))).toBe("not-allowed");
			expect(await cursorOf(members(alex, ids.rules).first())).toBe("not-allowed");
			// The drag was cancelled with the pointer still down: the block is back, and it was said why.
			await until("the block is back where it was", () => posOf(alex, ids.thread), (p) => p.x === start.x && p.y === start.y);
			expect(await byId(alex, ids.thread).getAttribute("data-dragging")).toBeNull();
			await toast(alex, OFFLINE).waitFor({ timeout: 5000 });
			await alex.mouse.move(from.x + 140, from.y + 90, { steps: 4 });
			await alex.mouse.up();
			expect(await posOf(alex, ids.thread)).toEqual(start);
			// What is on screen is still the live canvas (the server's copy), not an older stored one: the pill's tooltip says which.
			expect(await pill(alex).locator("> div").getAttribute("title")).toBe("Changes are not saved until the runner is back.");
			expect(await byId(alex, ids.research).count()).toBe(1);

			// Further edits are refused: keys, a new drag, the tools.
			await until("the toast went", () => toast(alex, OFFLINE).count(), (n) => n === 0, 15_000);
			await alex.keyboard.press("Shift+ArrowRight");
			await toast(alex, OFFLINE).waitFor({ timeout: 5000 });
			// One message for a burst of attempts, not one each.
			await alex.keyboard.press("Shift+ArrowRight");
			await alex.keyboard.press("Delete");
			await drag(alex, from, { x: from.x + 60, y: from.y + 60 });
			expect(await alex.locator("[role='status'], [role='alert']").filter({ hasText: OFFLINE }).count()).toBe(1);
			expect(await posOf(alex, ids.thread)).toEqual(start);
			expect(await byId(alex, ids.thread).count()).toBe(1);
			for (const id of ["add"]) expect(await tools(alex).locator(`[data-tool='${id}']`).isDisabled()).toBe(true);
			expect(await alex.getByRole("button", { name: /^Resize from/ }).count()).toBe(0);
			// Nothing that changes a project is on offer: no "Link to project", the badge's menu only follows the projects, the branch cannot be chosen.
			await pick(alex, ids.thread);
			expect(await blockActionNames(byId(alex, ids.thread).getByRole("toolbar", { name: "Block actions" }))).toEqual(["Expand", "Ask the agent"]);
			expect(await alex.locator("[data-canvas] [data-selection-action='link']").count()).toBe(0);
			expect(await badge(alex, ids.thread)).toBe("In 1 project");
			await byId(alex, ids.thread).locator("button[data-block-badge]").click();
			await projectsMenu(alex).waitFor({ timeout: 5000 });
			expect(await projectsMenu(alex).locator("[data-project-open]").count()).toBeGreaterThan(0);
			expect(await projectsMenu(alex).locator("[data-project-link], [data-project-unlink], [data-block-archive]").count()).toBe(0);
			await alex.keyboard.press("Escape");
			await pick(alex, ids.thread);
			// (The block says the runner is offline where the branch was.)
			expect(await byId(alex, ids.repo).locator("[data-repo-branch]").count()).toBe(0);
			await alex.keyboard.press("Escape");
			// Looking around still works: the wheel pans, and the zoom buttons zoom.
			const viewBefore = await viewOf(alex);
			// Over open canvas: a block with text longer than it scrolls its text instead.
			const middle = await alex.evaluate(() => {
				const surface = document.querySelector("[data-canvas-surface]")!;
				const frame = surface.getBoundingClientRect();
				for (let y = frame.top + frame.height / 2; y < frame.bottom - 40; y += 20) for (let x = frame.left + frame.width / 2; x < frame.right - 40; x += 20) if (document.elementFromPoint(x, y) === surface) return { x, y };
				return { x: frame.left + frame.width / 2, y: frame.top + frame.height / 2 };
			});
			await alex.mouse.move(middle.x, middle.y);
			await alex.mouse.wheel(0, 120);
			// (The view may sit at a fraction of a pixel.)
			const at = (v: { x: number; y: number }, x: number, y: number) => Math.abs(v.x - x) < 0.01 && Math.abs(v.y - y) < 0.01;
			await until("the wheel panned the canvas", () => viewOf(alex), (v) => at(v, viewBefore.x, viewBefore.y - 120));
			await alex.mouse.wheel(0, -120);
			await until("and panned back", () => viewOf(alex), (v) => at(v, viewBefore.x, viewBefore.y));
			await alex.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Zoom in" }).click();
			await until("zoomed in", () => viewOf(alex), (v) => v.zoom > viewBefore.zoom);
			await alex.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Zoom out" }).click();
			await until("zoomed back to where it was", () => viewOf(alex), (v) => v.zoom === viewBefore.zoom && Math.abs(v.x - viewBefore.x) < 1 && Math.abs(v.y - viewBefore.y) < 1);
			// The other person's canvas says the same.
			await pill(hannah).waitFor({ timeout: 20_000 });
			expect((await pill(hannah).innerText()).trim()).toBe("Runner offline, read-only");
			expect(await cursorOf(hannah.locator("[data-canvas-surface]"))).toBe("not-allowed");

			// A project has no board: its page says the runner is offline in a banner over its sections, and nothing can be added to it.
			const project = await e2e.open("alex", `/:org/w/:workspace/c/${seededProject.slug}`, WIDE);
			await project.locator("[data-project-page]").waitFor({ timeout: 20_000 });
			// The seeded project is still a draft, so its page is the spec: the banner names the spec.
			await project.locator("[data-project-page]").getByText("The runner is offline. This is the spec as it was last known; nothing can be started or changed until the runner is back.").waitFor({ timeout: 20_000 });
			expect(await pill(project).count()).toBe(0);
			expect(await project.locator("[data-view='container'] [data-canvas]").count()).toBe(0);
			await project.context().close();

			await e2e.stack.runner.start();
			for (const page of both()) {
				await until("the pill is gone", () => pill(page).count(), (n) => n === 0, 30_000);
				await until("and no chip is left in its place", () => chip(page).count(), (n) => n === 0, 30_000);
				expect(await cursorOf(page.locator("[data-canvas-surface]"))).not.toBe("not-allowed");
				expect(await cursorOf(byId(page, ids.thread))).not.toBe("not-allowed");
				await until("the tools are back", () => tools(page).locator("[data-tool='add']").isDisabled(), (disabled) => !disabled, 30_000);
			}
			expect(await posOf(alex, ids.thread)).toEqual(start);
			await until("the block names its branch again", () => byId(alex, ids.repo).locator("[data-repo-branch]").count(), (n) => n === 1, 30_000);
			// And it can be edited again, for both.
			await pick(alex, ids.thread);
			await alex.keyboard.press("ArrowRight");
			await until("hannah sees the nudge", () => posOf(hannah, ids.thread), (p) => p.x === start.x + 1, 15_000);
			await alex.keyboard.press("ArrowLeft");
			await until("and back", () => posOf(hannah, ids.thread), (p) => p.x === start.x, 15_000);
			await alex.keyboard.press("Escape");
		}),
		150_000,
	);

	test(
		"an edit made before the tab learns the runner is gone is kept: the server holds it, the canvas keeps it on screen, and it reaches the runner when it is back",
		journey("groups-offline-converge", both, async () => {
			// A third tab that learns late that the runner went: the server's word about it is held back on its way in.
			let holding = false;
			const held: (() => void)[] = [];
			const context = await e2e.context("alex", WIDE);
			await rememberCanvas(e2e, context, "alex");
			const late = await context.newPage();
			await late.routeWebSocket(/\/ws$/, (ws) => {
				const server = ws.connectToServer();
				ws.onMessage((message) => server.send(message));
				server.onMessage((message) => {
					if (holding && typeof message === "string" && /runner\.status|workspace\.status/.test(message)) held.push(() => ws.send(message));
					else ws.send(message);
				});
			});
			// The periodic re-read of the workspace would tell it too.
			await late.route(new RegExp(`/v1/workspaces/${workspaceId}$`), async (route) => {
				if (holding && route.request().method() === "GET") return new Promise<void>((resolve) => held.push(() => void route.continue().then(resolve, resolve)));
				await route.continue();
			});
			await late.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`, { waitUntil: "domcontentloaded" });
			await late.waitForSelector(CANVAS_READY, { timeout: 20_000 });

			const start = await posOf(late, ids.thread);
			await pick(late, ids.thread);
			holding = true;
			await e2e.stack.runner.stop();
			await until("the server knows the runner is gone", () => e2e.api<{ runner: { online: boolean } | null }>("alex", `/v1/workspaces/${workspaceId}`), (ws) => ws.runner?.online === false, 20_000);
			await until("alex's canvas knows", () => chip(alex).getAttribute("data-canvas-status").catch(() => null), (s) => s === "offline", 20_000);
			// This tab does not know yet, so it still lets the block move. The server keeps the write for the runner.
			expect(await chip(late).count()).toBe(0);
			await late.keyboard.press("Shift+ArrowRight");
			await late.keyboard.press("Shift+ArrowDown");
			const moved = { x: start.x + 10, y: start.y + 10 };
			await until("the block moved on this tab only", () => posOf(late, ids.thread), (p) => p.x === moved.x && p.y === moved.y);
			console.log(`[offline-converge] unsaved edit on the late tab: ${JSON.stringify(start)} -> ${JSON.stringify(await posOf(late, ids.thread))}`);

			// The others see it at once: the server took it.
			await until("the others see the move", () => posOf(alex, ids.thread), (p) => p.x === moved.x && p.y === moved.y, 15_000);

			// Now it learns. The canvas goes read-only, and the move stays on screen: nothing is read again over it.
			holding = false;
			for (const release of held.splice(0)) release();
			await until("the late tab's chip", () => chip(late).getAttribute("data-canvas-status").catch(() => null), (s) => s === "offline", 20_000);
			await until("the late tab is read-only", () => tools(late).locator("[data-tool='add']").isDisabled(), Boolean, 15_000);
			expect(await posOf(late, ids.thread)).toEqual(moved);
			console.log(`[offline-converge] after learning the runner is offline: ${JSON.stringify(await posOf(late, ids.thread))} (pill: ${(await pill(late).innerText()).trim()})`);

			// The runner is back: the held move is applied, and the page says so with a way back.
			await e2e.stack.runner.start();
			for (const page of [alex, hannah, late]) await until("editable again", () => tools(page).locator("[data-tool='add']").isDisabled(), (disabled) => !disabled, 30_000);
			await toast(late, /Applied \d+ changes? made while the runner was away/).waitFor({ timeout: 30_000 });
			for (const page of [alex, hannah, late]) expect(await posOf(page, ids.thread)).toEqual(moved);
			await until("the runner has the held move", runnerBlocks, (blocks) => blocks.some((b) => b.id === ids.thread && b.x === moved.x && b.y === moved.y), 15_000);
			// The late tab's document is whole again: what it does now reaches the others and the runner.
			await pick(late, ids.thread);
			await late.keyboard.press("Shift+ArrowRight");
			for (const page of [alex, hannah]) await until("the others see the late tab's edit", () => posOf(page, ids.thread), (p) => p.x === moved.x + 10 && p.y === moved.y, 15_000);
			await until("and the runner has it", runnerBlocks, (blocks) => blocks.some((b) => b.id === ids.thread && b.x === moved.x + 10 && !b.parent && b.type === "link"), 15_000);
			console.log(`[offline-converge] after the runner came back, an edit from the late tab reached everyone: ${JSON.stringify(await posOf(hannah, ids.thread))}`);
			await context.close();
		}),
		150_000,
	);
});

test("the canvas logged no errors", () => {
	// Requests the pages handle on purpose (a runner that is offline, a request made to fail) are logged by the browser as failed resources.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
