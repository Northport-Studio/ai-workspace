import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import type { Locator, Page } from "@playwright/test";
import { openCanvasDoc, type OpenCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { blockWith, boxOf, byId, CANVAS_READY, drag, grip, idOf, journey, layout, openCanvas, posOf, selectionOf, toast, topCount, viewOf, WIDE } from "./helpers.ts";

/**
 * Groups, a project's frame showing that project's own canvas, the
 * repository placeholder older canvases still hold, and what the canvas does
 * the moment the runner is gone. One journey: each test builds on what the
 * one before left on the canvas.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let workspaceId: string;
/** The workspace canvas document, opened as a third client: for blocks the UI no longer makes. */
let workspaceDoc: OpenCanvasDoc;
/** The seeded project's own canvas document. */
let projectDoc: OpenCanvasDoc;
const ids = { brief: "", questions: "", thread: "", rules: "", container: "", research: "" };

const OFFLINE = "The runner is offline — changes cannot be saved right now";
const NESTING = "Groups inside groups are harder to follow";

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
const tools = (page: Page) => page.getByRole("toolbar", { name: "Canvas tools" });
const tiles = (page: Page, id: string) => byId(page, id).locator("[data-context-item]").allInnerTexts();
const tile = (page: Page, groupId: string, text: string) => byId(page, groupId).locator("[data-context-item]", { hasText: text }).first();
const projectTile = (page: Page, blockId: string) => byId(page, ids.container).locator(`[data-project-item="${blockId}"]`);
const groupButton = (page: Page) => page.locator("[data-canvas]").getByTitle(/^Group the selected blocks/);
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

/** Selects a block by its label row, or adds it to the selection. */
async function pick(page: Page, id: string, add = false) {
	const at = await grip(byId(page, id));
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
	const [spot, view, area] = [await emptySpot(page), await viewOf(page), await boxOf(page.locator("[data-canvas]"))];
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

describe("groups, project frames, the old repository placeholder and a runner that goes away", () => {
	test(
		"Ctrl+G puts the selected blocks in a new group, named on the spot; Ctrl+Shift+G takes them out where the group was; each is one undo step",
		journey("groups-group-ungroup", both, async () => {
			ids.brief = await idOf(alex, "Teams with big libraries");
			ids.questions = await idOf(alex, "Open questions");
			ids.thread = await idOf(alex, "support.northport.dev");
			ids.rules = await idOf(alex, "UI rules");
			ids.container = await idOf(alex, "drop to link");
			// The toolbar and the badge call it a group.
			expect(await tools(alex).getByRole("button", { name: "Group" }).count()).toBe(1);
			expect(await tools(alex).getByRole("button", { name: "Context" }).count()).toBe(0);
			expect(await byId(alex, ids.rules).innerText()).toContain("GROUP");
			expect(await byId(alex, ids.rules).innerText()).not.toContain("CONTEXT");

			const before = { count: await topCount(alex), layout: await layout(alex) };
			await pick(alex, ids.brief);
			// One block is not a group yet: no button, and the key says why.
			expect(await groupButton(alex).count()).toBe(0);
			await pick(alex, ids.questions, true);
			expect(await selectionOf(alex)).toEqual([ids.brief, ids.questions].sort());
			await groupButton(alex).waitFor({ timeout: 5000 });

			await alex.keyboard.press("Control+g");
			// The group is there with its name being typed.
			const name = alex.getByRole("textbox", { name: "Group name" });
			await name.waitFor({ timeout: 5000 });
			expect(await name.inputValue()).toBe("Group");
			await until("the name field has focus", () => name.evaluate((el) => el === document.activeElement), Boolean);
			await alex.keyboard.type("Research");
			await alex.keyboard.press("Enter");
			await blockWith(alex, "Research").waitFor({ timeout: 5000 });
			ids.research = await idOf(alex, "Research");
			for (const page of both()) {
				await until("two blocks became one group", () => topCount(page), (n) => n === before.count - 1);
				await until("the group shows both as tiles", () => tiles(page, ids.research), (t) => t.length === 2 && t.some((x) => x.includes("Bulk select")) && t.some((x) => x.includes("Open questions")));
				expect(await byId(page, ids.research).innerText()).toContain("GROUP");
				expect(await byId(page, ids.brief).count()).toBe(0);
			}
			// It took the place of the top-left block and is the selection.
			expect(await posOf(alex, ids.research)).toEqual({ x: 40, y: 60 });
			expect(await selectionOf(alex)).toEqual([ids.research]);
			await until("the runner has both inside the group", runnerBlocks, (blocks) => [ids.brief, ids.questions].every((id) => blocks.some((b) => b.id === id && b.parent === ids.research)), 15_000);

			// Undo: the name first, then the grouping as one step. Everything is back exactly where it was.
			await alex.keyboard.press("Control+z");
			await until("undo took the name back", () => byId(alex, ids.research).locator("[data-group-title]").innerText(), (t) => t === "Group");
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("undo put the blocks back where they were", () => layout(page), (l) => JSON.stringify(l) === JSON.stringify(before.layout));
			await alex.keyboard.press("Control+y");
			await alex.keyboard.press("Control+y");
			for (const page of both()) await until("redo grouped them again", () => tiles(page, ids.research).catch(() => []), (t) => t.length === 2);
			await until("with its name", () => byId(hannah, ids.research).locator("[data-group-title]").innerText(), (t) => t === "Research");

			// Ungroup: the group goes, its blocks are on the canvas from where the group was, and selected.
			await alex.keyboard.press("Escape");
			await pick(alex, ids.research);
			expect(await byId(alex, ids.research).getByRole("toolbar", { name: "Block actions" }).getByRole("button").allInnerTexts()).toEqual(["Expand", "Ask AI", "Rename", "Ungroup", "Delete"]);
			const group = await posOf(alex, ids.research);
			await alex.keyboard.press("Control+Shift+G");
			for (const page of both()) {
				await until("the group is gone", () => byId(page, ids.research).count(), (n) => n === 0);
				await until("its blocks are on the canvas again", () => topCount(page), (n) => n === before.count);
				expect(await posOf(page, ids.brief)).toEqual(group);
				const beside = await posOf(page, ids.questions);
				expect(beside.y).toBe(group.y);
				expect(beside.x).toBeGreaterThan(group.x + 200);
			}
			expect(await selectionOf(alex)).toEqual([ids.brief, ids.questions].sort());
			await until("the runner has them out of the group", runnerBlocks, (blocks) => [ids.brief, ids.questions].every((id) => blocks.some((b) => b.id === id && !b.parent)) && !blocks.some((b) => b.id === ids.research), 15_000);
			// One step back: the group and its two blocks.
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("undo brought the group back", () => tiles(page, ids.research).catch(() => []), (t) => t.length === 2);
			await alex.keyboard.press("Escape");
		}),
		90_000,
	);

	test(
		"a group can go inside a group, after a warning: from the Group button, and by dragging one onto another",
		journey("groups-nested", both, async () => {
			const before = await topCount(alex);
			await pick(alex, ids.research);
			await pick(alex, ids.rules, true);
			await groupButton(alex).click();
			const warning = dialog(alex, "Put 2 groups inside a new group?");
			await warning.waitFor({ timeout: 5000 });
			expect(await warning.innerText()).toContain(NESTING);
			// Cancel: nothing happened.
			await warning.getByRole("button", { name: "Cancel" }).click();
			await warning.waitFor({ state: "detached", timeout: 5000 });
			expect(await topCount(alex)).toBe(before);

			await alex.keyboard.press("Control+g");
			await warning.waitFor({ timeout: 5000 });
			await warning.getByRole("button", { name: "Nest anyway" }).click();
			const name = alex.getByRole("textbox", { name: "Group name" });
			await name.waitFor({ timeout: 5000 });
			// Escape keeps the name it was given.
			await name.press("Escape");
			await until("the name field closed", () => name.count(), (n) => n === 0);
			const outer = (await selectionOf(alex))[0]!;
			for (const page of both()) {
				await until("the two groups are one block now", () => topCount(page), (n) => n === before - 1);
				// Each inner group is one tile that says what it is and how much it holds.
				const inner = await until("the outer group shows the inner ones as tiles", () => tiles(page, outer), (t) => t.length === 2);
				expect(inner.every((t) => t.includes("GROUP") && t.includes("2 blocks"))).toBe(true);
				expect(inner.some((t) => t.includes("Research")) && inner.some((t) => t.includes("UI rules"))).toBe(true);
			}
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("undo took the nesting back", () => topCount(page), (n) => n === before);
			await alex.keyboard.press("Escape");

			// Dragging a group onto a group warns too, in place of the usual question.
			const from = await grip(byId(alex, ids.research));
			const target = await boxOf(byId(alex, ids.rules));
			await carry(alex, from, { x: target.x + target.width / 2, y: target.y + target.height - 40 });
			await until("the group shows its drop state", () => byId(alex, ids.rules).locator("> div").first().getAttribute("class"), (c) => !!c && /(^|\s)border-accent(\s|$)/.test(c));
			await alex.mouse.up();
			const nest = dialog(alex, 'Put the group "Research" inside "UI rules"?');
			await nest.waitFor({ timeout: 5000 });
			expect(await nest.innerText()).toContain(NESTING);
			expect(await topCount(hannah)).toBe(before);
			await nest.getByRole("button", { name: "Nest anyway" }).click();
			for (const page of both()) {
				await until("the group moved into the other", () => topCount(page), (n) => n === before - 1);
				const inside = await until("it is a tile there", () => tiles(page, ids.rules), (t) => t.length === 3);
				expect(inside.some((t) => t.includes("GROUP") && t.includes("Research") && t.includes("2 blocks"))).toBe(true);
				expect(await byId(page, ids.rules).innerText()).toContain("3 blocks");
			}
			await until("the runner has the group inside the group", runnerBlocks, (blocks) => blocks.some((b) => b.id === ids.research && b.parent === ids.rules) && blocks.some((b) => b.id === ids.brief && b.parent === ids.research), 15_000);

			// Its tile opens the outer group on it, with what the inner group holds listed.
			await tile(alex, ids.rules, "Research").click();
			const overlay = alex.locator("[data-canvas] [role='dialog']");
			await overlay.waitFor({ timeout: 5000 });
			expect(await overlay.getAttribute("aria-label")).toStartWith("GROUP · UI rules");
			const nested = await until("the inner group's blocks are listed", () => overlay.locator(`[data-nested-group="${ids.research}"] > span`).allInnerTexts(), (t) => t.length === 2);
			expect(nested.some((t) => t.includes("Bulk select")) && nested.some((t) => t.includes("Open questions"))).toBe(true);
			await alex.keyboard.press("Escape");
			await until("the overlay closed", () => overlay.count(), (n) => n === 0);
			await alex.keyboard.press("Escape");
		}),
		90_000,
	);

	test(
		"dragging a block out of its group asks first: Cancel keeps it in, Take out puts it on the canvas, as one undo step",
		journey("groups-drag-out", both, async () => {
			const before = await topCount(alex);
			const research = tile(alex, ids.rules, "Research");
			const leave = dialog(alex, 'Take "Research" out of "UI rules"?');

			// Let go over its own group: no question, nothing changes.
			const start = await centre(research);
			const home = await boxOf(byId(alex, ids.rules));
			await drag(alex, start, { x: home.x + home.width / 2, y: home.y + home.height - 24 });
			expect(await leave.count()).toBe(0);
			expect((await tiles(alex, ids.rules)).length).toBe(3);
			expect(await alex.locator("[data-canvas] [role='dialog']").count()).toBe(0);

			// Outside: a ghost says what letting go does, and then it asks.
			const free = await emptySpot(alex);
			await carry(alex, await centre(research), free);
			await until("the ghost says it would leave", () => alex.locator("[data-drop-ghost]").innerText().catch(() => ""), (t) => t.includes("Research") && t.includes("Release to take it out onto the canvas"));
			await alex.mouse.up();
			await leave.waitFor({ timeout: 5000 });
			// Until it is answered nothing has moved, for anyone.
			expect(await topCount(alex)).toBe(before);
			expect(await topCount(hannah)).toBe(before);
			await leave.getByRole("button", { name: "Cancel" }).click();
			await leave.waitFor({ state: "detached", timeout: 5000 });
			expect((await tiles(alex, ids.rules)).length).toBe(3);
			expect(await topCount(alex)).toBe(before);
			expect((await runnerBlocks()).some((b) => b.id === ids.research && b.parent === ids.rules)).toBe(true);

			// Again, and this time it leaves.
			await carry(alex, await centre(research), free);
			await alex.mouse.up();
			await leave.waitFor({ timeout: 5000 });
			await leave.getByRole("button", { name: "Take out" }).click();
			for (const page of both()) {
				await until("the group is on the canvas again", () => topCount(page), (n) => n === before + 1);
				await until("and out of the other group", () => tiles(page, ids.rules), (t) => t.length === 2);
				expect((await tiles(page, ids.research)).length).toBe(2);
			}
			const view = await viewOf(alex);
			const area = await boxOf(alex.locator("[data-canvas]"));
			expect(await posOf(alex, ids.research)).toEqual({ x: Math.round((free.x - area.x - view.x) / view.zoom - 24), y: Math.round((free.y - area.y - view.y) / view.zoom - 16) });
			expect(await selectionOf(alex)).toEqual([ids.research]);
			await until("the runner has it out", runnerBlocks, (blocks) => blocks.some((b) => b.id === ids.research && !b.parent), 15_000);

			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("one undo put it back inside", () => tiles(page, ids.rules), (t) => t.length === 3);
			await alex.keyboard.press("Control+y");
			for (const page of both()) await until("one redo took it out again", () => topCount(page), (n) => n === before + 1);
			await alex.keyboard.press("Escape");
		}),
		90_000,
	);

	test(
		"a project's frame shows that project's own canvas, live; a tile dragged out comes into the workspace, and a workspace block dropped on the frame is linked in",
		journey("groups-project-frame", both, async () => {
			const frame = (page: Page) => byId(page, ids.container);
			for (const page of both()) {
				const text = await until("the frame shows the project's canvas", () => frame(page).innerText(), (t) => t.includes("PROJECT CANVAS · 2 BLOCKS"));
				expect(text).toContain("PROJECT");
				expect(text).not.toContain("CONTAINER");
				expect(await frame(page).locator("[data-project-canvas]").getAttribute("data-project-canvas")).toBe("live");
				// The two blocks the project was made from, marked as linked.
				expect(await frame(page).locator("[data-project-item] [data-linked]").count()).toBe(2);
			}

			// Something made inside the project (as its agent would): it shows in the frame at once, and is not marked.
			const found = projectDoc.add({ type: "note", x: 300, y: 320, title: "", by: "Agent" }, "## Agent findings\n\nShift-range needs a visible anchor.\n");
			const reviewed = projectDoc.add({ type: "context", x: 600, y: 320, title: "Review notes", by: "Agent" });
			const focus = projectDoc.add({ type: "note", x: 0, y: 0, title: "", parent: reviewed, by: "Agent" }, "**Check the focus ring**\n\nOn the last selected row.\n");
			for (const page of both()) {
				await until("the frame follows the project's canvas", () => frame(page).innerText(), (t) => t.includes("PROJECT CANVAS · 4 BLOCKS"));
				const made = await projectTile(page, found).innerText();
				expect(made).toContain("Agent findings");
				expect(made).toContain("Shift-range needs a visible anchor.");
				expect(await projectTile(page, found).locator("[data-linked]").count()).toBe(0);
				const group = await projectTile(page, reviewed).innerText();
				expect(group).toContain("GROUP");
				expect(group).toContain("1 block");
			}
			expect(await byId(alex, found).count()).toBe(0);

			// Dragged out onto the workspace canvas: it asks, and Cancel leaves the workspace alone.
			const before = await topCount(alex);
			const free = await emptySpot(alex);
			await carry(alex, await centre(projectTile(alex, found)), free);
			await until("the ghost says where it would go", () => alex.locator("[data-drop-ghost]").innerText().catch(() => ""), (t) => t.includes("Agent findings") && t.includes("Release to take it into the workspace"));
			await alex.mouse.up();
			const take = dialog(alex, 'Take "Agent findings" into the workspace?');
			await take.waitFor({ timeout: 5000 });
			await take.getByRole("button", { name: "Cancel" }).click();
			await take.waitFor({ state: "detached", timeout: 5000 });
			expect(await topCount(alex)).toBe(before);
			// The frame did not move, and nothing was selected away from it.
			expect(await selectionOf(alex)).toEqual([ids.container]);

			await carry(alex, await centre(projectTile(alex, found)), free);
			// Where the canvas is when it is let go: the block is brought fully into view afterwards.
			const view = await viewOf(alex);
			await alex.mouse.up();
			await take.waitFor({ timeout: 5000 });
			await take.getByRole("button", { name: "Take into workspace" }).click();
			await take.waitFor({ state: "detached", timeout: 15_000 });
			for (const page of both()) {
				await until("the block is on the workspace canvas", () => byId(page, found).count(), (n) => n === 1, 15_000);
				await until("with its text", () => byId(page, found).innerText(), (t) => t.includes("Agent findings") && t.includes("Shift-range needs a visible anchor."));
				// It is still on the project's canvas, now marked as being in the workspace too.
				await until("the tile is marked", () => projectTile(page, found).locator("[data-linked]").count(), (n) => n === 1);
			}
			const area = await boxOf(alex.locator("[data-canvas]"));
			await until("it is where it was let go", () => posOf(alex, found), (p) => p.x === Math.round((free.x - area.x - view.x) / view.zoom - 24) && p.y === Math.round((free.y - area.y - view.y) / view.zoom - 16));
			expect(await selectionOf(alex)).toEqual([found]);
			// The runner holds it in both places: the workspace's canvas and the project's.
			await until("the runner has the note in the workspace and in the project", () => runnerFiles("**/canvas/*.md"), (all) => all.filter((c) => c.includes("Agent findings")).length === 2, 15_000);

			// A group made in the project comes out with what is inside it.
			const spot = await emptySpot(alex);
			await carry(alex, await centre(projectTile(alex, reviewed)), spot);
			await alex.mouse.up();
			const takeGroup = dialog(alex, 'Take "Review notes" into the workspace?');
			await takeGroup.waitFor({ timeout: 5000 });
			expect(await takeGroup.innerText()).toContain("The group and the 1 block inside it");
			await takeGroup.getByRole("button", { name: "Take into workspace" }).click();
			for (const page of both()) {
				await until("the group is on the workspace canvas", () => byId(page, reviewed).count(), (n) => n === 1, 15_000);
				await until("with its block inside", () => tiles(page, reviewed), (t) => t.length === 1 && t[0]!.includes("Check the focus ring"));
				expect(await byId(page, focus).count()).toBe(0);
			}

			// A block linked from the workspace and changed in the project: dragging it out syncs it back.
			projectDoc.update(ids.thread, { title: "Support thread #4471 · triaged" } as never);
			await until("the frame shows the project's version", () => projectTile(alex, ids.thread).innerText(), (t) => t.includes("triaged"));
			expect(await byId(alex, ids.thread).innerText()).not.toContain("triaged");
			const at = await posOf(alex, ids.thread);
			await carry(alex, await centre(projectTile(alex, ids.thread)), await emptySpot(alex));
			await alex.mouse.up();
			const sync = dialog(alex, 'Sync "Support thread #4471 · triaged" back to the workspace?');
			await sync.waitFor({ timeout: 5000 });
			await sync.getByRole("button", { name: "Sync back" }).click();
			for (const page of both()) await until("the workspace block has the project's version", () => byId(page, ids.thread).innerText(), (t) => t.includes("Support thread #4471 · triaged"), 15_000);
			// It stays where it was on the workspace canvas.
			expect(await posOf(alex, ids.thread)).toEqual(at);
			await toast(alex, 'Synced "Support thread #4471 · triaged" back to the workspace.').waitFor({ timeout: 5000 });

			// The other way still works: a workspace block dropped on the frame is linked into the project.
			await alex.keyboard.press("Escape");
			const box = await boxOf(frame(alex));
			await carry(alex, await grip(byId(alex, ids.research)), { x: box.x + box.width / 2, y: box.y + box.height - 60 });
			await until("the frame shows its drop state", () => frame(alex).innerText(), (t) => t.includes("release to link"));
			await alex.mouse.up();
			await toast(alex, "Linked to Bulk select for assets").waitFor({ timeout: 15_000 });
			for (const page of both()) {
				const linked = await until("the group shows in the frame", () => projectTile(page, ids.research).innerText().catch(() => ""), (t) => t.includes("Research"), 15_000);
				expect(linked).toContain("GROUP");
				expect(await projectTile(page, ids.research).locator("[data-linked]").count()).toBe(1);
				// It stayed on the workspace canvas.
				expect(await byId(page, ids.research).count()).toBe(1);
			}
			await alex.keyboard.press("Escape");
		}),
		150_000,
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
				await until("the placeholder became the repo block", () => byId(page, first).innerText(), (t) => t.includes("REPO") && t.includes("northport/design-system") && !t.includes("Add a repository"), 15_000);
				expect(await posOf(page, first)).toEqual(at);
				await until("the clone finished", () => byId(page, first).innerText(), (t) => t.includes("read-only on the workspace"), 30_000);
			}
			expect(await selectionOf(alex)).toEqual([first]);
			await until("the runner has it as a repo block", runnerBlocks, (blocks) => blocks.some((b) => b.id === first && b.type === "repo"), 15_000);

			// A clone that fails later shows its error on the block.
			await alex.route("**/v1/workspaces/*/repos", async (route) => {
				if (route.request().method() !== "GET") return route.continue();
				const response = await route.fetch();
				const body = (await response.json()) as { repos: { repo: { fullName: string }; status: string; error: string | null }[] };
				for (const entry of body.repos) if (entry.repo.fullName === "northport/design-system") Object.assign(entry, { status: "error", error: "northport/design-system: authentication failed. Reconnect GitHub and try again." });
				await route.fulfill({ response, json: body });
			});
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await until("the block shows why the clone failed", () => byId(alex, first).innerText().catch(() => ""), (t) => t.includes("authentication failed. Reconnect GitHub and try again."), 15_000);
			await alex.unroute("**/v1/workspaces/*/repos");

			// A second placeholder for a repository that is on the canvas already: it goes, and that block is shown.
			const second = workspaceDoc.add({ type: "setup", kind: "repo", ...(await freePlace(alex)) });
			await byId(alex, second).waitFor({ timeout: 10_000 });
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
			await carry(alex, from, { x: from.x + 90, y: from.y + 60 });
			await until("the block is being dragged", () => posOf(alex, ids.thread), (p) => Math.abs(p.x - (start.x + 90 / zoom)) < 1 && Math.abs(p.y - (start.y + 60 / zoom)) < 1);
			expect(await byId(alex, ids.thread).getAttribute("data-dragging")).toBe("");

			await e2e.stack.runner.stop();
			await until("the chip says the runner is offline", () => chip(alex).getAttribute("data-canvas-status").catch(() => null), (s) => s === "offline", 20_000);
			const said = await chip(alex).innerText();
			expect(said).toContain("Runner offline");
			expect(said).toContain("Read-only");
			// The drag was cancelled with the pointer still down: the block is back, and it was said why.
			await until("the block is back where it was", () => posOf(alex, ids.thread), (p) => p.x === start.x && p.y === start.y);
			expect(await byId(alex, ids.thread).getAttribute("data-dragging")).toBeNull();
			await toast(alex, OFFLINE).waitFor({ timeout: 5000 });
			await alex.mouse.move(from.x + 140, from.y + 90, { steps: 4 });
			await alex.mouse.up();
			expect(await posOf(alex, ids.thread)).toEqual(start);
			// What is on screen is still the live canvas (the server's copy), not an older stored one.
			expect(said).toContain("changes are not saved");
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
			for (const name of ["+ Block", "Upload", "Link", "Repo", "Group"]) expect(await tools(alex).getByRole("button", { name }).isDisabled()).toBe(true);
			expect(await alex.getByRole("button", { name: /^Resize from/ }).count()).toBe(0);
			// The project's frame falls back to what is linked, and says why.
			await until("the frame lists what is linked", () => byId(alex, ids.container).innerText(), (t) => t.includes("LINKED FROM THE WORKSPACE") && t.includes("the runner is offline"));
			// The other person's canvas says the same.
			await until("hannah's chip", () => chip(hannah).getAttribute("data-canvas-status").catch(() => null), (s) => s === "offline", 20_000);

			await e2e.stack.runner.start();
			for (const page of both()) {
				await until("the chip is gone", () => chip(page).count(), (n) => n === 0, 30_000);
				await until("the tools are back", () => tools(page).getByRole("button", { name: "+ Block" }).isDisabled(), (disabled) => !disabled, 30_000);
			}
			expect(await posOf(alex, ids.thread)).toEqual(start);
			await until("the frame shows the project's canvas again", () => byId(alex, ids.container).innerText(), (t) => t.includes("PROJECT CANVAS"), 30_000);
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
		"an edit the server never took does not stay on screen: once the canvas learns the runner is offline it shows what the server has",
		journey("groups-offline-converge", both, async () => {
			// A third tab that learns late that the runner went: the server's word about it is held back on its way in.
			let holding = false;
			const held: (() => void)[] = [];
			const context = await e2e.context("alex", WIDE);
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
			// This tab does not know yet, so it still lets the block move. The server drops the write.
			expect(await chip(late).count()).toBe(0);
			await late.keyboard.press("Shift+ArrowRight");
			await late.keyboard.press("Shift+ArrowDown");
			const moved = { x: start.x + 10, y: start.y + 10 };
			await until("the block moved on this tab only", () => posOf(late, ids.thread), (p) => p.x === moved.x && p.y === moved.y);
			console.log(`[offline-converge] unsaved edit on the late tab: ${JSON.stringify(start)} -> ${JSON.stringify(await posOf(late, ids.thread))}`);

			// Now it learns. The canvas reads the document again: the move the server never took is gone.
			holding = false;
			for (const release of held.splice(0)) release();
			await until("the late tab's chip", () => chip(late).getAttribute("data-canvas-status").catch(() => null), (s) => s === "offline", 20_000);
			await until("the unsaved move is not left on screen", () => posOf(late, ids.thread), (p) => p.x === start.x && p.y === start.y, 15_000);
			console.log(`[offline-converge] after learning the runner is offline: ${JSON.stringify(await posOf(late, ids.thread))} (chip: ${await chip(late).innerText()})`);
			// Nobody else ever saw it.
			expect(await posOf(alex, ids.thread)).toEqual(start);

			await e2e.stack.runner.start();
			for (const page of [alex, hannah, late]) await until("editable again", () => tools(page).getByRole("button", { name: "+ Block" }).isDisabled(), (disabled) => !disabled, 30_000);
			for (const page of [alex, hannah, late]) expect(await posOf(page, ids.thread)).toEqual(start);
			expect((await runnerBlocks()).filter((b) => b.id === ids.thread && b.x === moved.x).length).toBe(0);
			// The late tab's document is whole again: what it does now reaches the others and the runner.
			await pick(late, ids.thread);
			await late.keyboard.press("Shift+ArrowRight");
			for (const page of [alex, hannah]) await until("the others see the late tab's edit", () => posOf(page, ids.thread), (p) => p.x === start.x + 10 && p.y === start.y, 15_000);
			await until("and the runner has it", runnerBlocks, (blocks) => blocks.some((b) => b.id === ids.thread && b.x === start.x + 10 && !b.parent && b.type === "link"), 15_000);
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
