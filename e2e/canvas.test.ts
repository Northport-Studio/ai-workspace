import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { PREVIEW_FIXTURE, servePreviewFixture } from "../apps/web/scripts/preview-fixture.ts";
import { type E2E, startE2E, until, addOnCanvas, blockAction, blockActionNames } from "./harness.ts";
import { blockWith, boxOf, byId, CANVAS_READY, caretToEnd, drag, drag as dragOver, grip, idOf, journey, layout, openCanvas, posOf, selectionOf, setRole, TOP, topCount, viewOf, WIDE } from "./helpers.ts";

/**
 * The workspace canvas with two people on it. The tests are one journey:
 * each builds on what the one before left on the canvas.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
/** The canvas area on screen, under the toolbar row (the same for both: same window, same panels). */
let area: { x: number; y: number; width: number; height: number };
const ids = { brief: "", questions: "", thread: "", rules: "", repo: "", code: "" };
/** How many blocks are on the canvas itself by now. The seed puts six there: the seeded project has no block of its own (it is a row of the Projects page). A project made by an API that adds a chat-log block makes it seven. */
let onCanvas = 6;
/** Requests either page made for groups of other workspaces. There is no such library: none may ever be made. */
const libraryRequests: string[] = [];
/** A web page for link blocks to read: the runner (in this process) and the browsers can both reach it. */
let site: ReturnType<typeof servePreviewFixture>;
/** An address on that page's server as a link block shows it: without the scheme. */
const shown = (path: string) => `${site.url.replace("http://", "")}${path}`;

beforeAll(async () => {
	site = servePreviewFixture();
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex", WIDE);
	hannah = await openCanvas(e2e, "hannah", WIDE);
	area = await boxOf(alex.locator("[data-canvas-area]"));
	for (const page of [alex, hannah]) {
		page.on("request", (request) => {
			if (/\/contexts(\?|$)/.test(request.url())) libraryRequests.push(request.url());
		});
	}
}, 120_000);
afterAll(async () => {
	await e2e?.stop();
	await site?.stop();
});

const both = () => [alex, hannah];
const tools = (page: Page) => page.getByRole("toolbar", { name: "Canvas tools" });
/** What the board's bar says of the selection ("2 selected"); empty when nothing is selected. */
const selectionBar = (page: Page) => page.locator("[data-board-request] [data-selection-count]").innerText().then((text) => text.trim()).catch(() => "");
/** The blocks the board's work composer has as chips, by their titles. */
const requestChips = (page: Page) => page.locator("[data-board-request] [data-composer='work'] [data-composer-chip]").allInnerTexts();
const editable = (page: Page, id: string) => byId(page, id).locator(".ProseMirror").getAttribute("contenteditable");
/** The expanded block's pane beside the canvas: where a note is written. */
const pane = (page: Page) => page.locator("[data-expand-pane] [role='dialog']");
/** The blocks drawn in a frame (directly in it). */
const members = (page: Page, frameId: string) => page.locator(`${TOP}[data-frame-member="${frameId}"]`);
/** The size a block's frame is held at, as written on it: `auto` while its content decides the height. */
const frameOf = (page: Page, id: string) => byId(page, id).evaluate((el) => ({ w: (el as HTMLElement).style.width, h: (el as HTMLElement).style.height }));
const gripOf = async (page: Page, id: string, where: string) => {
	const box = await boxOf(byId(page, id).getByRole("button", { name: `Resize from the ${where}` }));
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
/**
 * A point on the code block's label row, near its right end: the link block beside it has a long action bar
 * (Expand, Show page, Refresh preview, …) that lies over the left part of that row while the link is selected.
 */
const CODE_LABEL = { x: 260, y: 12 };
const repoMenu = (page: Page) => page.getByRole("dialog", { name: "Add a repository" });
/** The repo block of a repository (a code block can mention the same name in its text). */
const repoBlockOf = (page: Page, name: string) => page.locator(TOP, { hasText: "Repository" }).filter({ hasText: name }).first();
/** A point on the canvas with nothing on it or over it, wherever blocks have ended up. */
async function emptySpot(page: Page): Promise<{ x: number; y: number }> {
	const spot = await page.evaluate(() => {
		const surface = document.querySelector("[data-canvas-surface]")!;
		const frame = surface.getBoundingClientRect();
		for (let y = frame.bottom - 120; y > frame.top + 80; y -= 40) {
			for (let x = frame.right - 40; x > frame.left + 40; x -= 40) {
				// Free with some room around it, so a click is not on a block's edge or grip.
				if ([[0, 0], [-24, -24], [24, -24], [-24, 24], [24, 24]].every(([dx, dy]) => document.elementFromPoint(x + dx!, y + dy!) === surface)) return { x, y };
			}
		}
		return null;
	});
	if (!spot) throw new Error("no empty spot on the canvas");
	return spot;
}
/** Where a point on one person's screen is on the canvas, and where that is on another's screen. */
const toCanvas = (at: { x: number; y: number }, view: { x: number; y: number; zoom: number }) => ({ x: (at.x - area.x - view.x) / view.zoom, y: (at.y - area.y - view.y) / view.zoom });
const toScreen = (at: { x: number; y: number }, view: { x: number; y: number; zoom: number }) => ({ x: area.x + view.x + at.x * view.zoom, y: area.y + view.y + at.y * view.zoom });

/** Natural width of an image block's picture: above zero once it has loaded. */
const decoded = (page: Page, name: string) => page.locator(`${TOP} img[alt="${name}"]`).evaluate((el) => (el as HTMLImageElement).naturalWidth).catch(() => 0);
/** What the runner has on disk for the workspace. */
const runnerFiles = (pattern: string) => Promise.all([...new Glob(pattern).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })].map((f) => Bun.file(f).text().catch(() => "")));
interface StoredBlock {
	id: string;
	type: string;
	x: number;
	y: number;
	w?: number;
	h?: number;
	parent?: string;
	title?: string;
	file?: string;
	uploading?: boolean;
}
const runnerBlocks = async () =>
	(await runnerFiles("**/.yard/canvas/*.json")).flatMap((text) => {
		try {
			return [JSON.parse(text) as StoredBlock];
		} catch {
			return [];
		}
	});

const UPLOADS = ["chosen.png", "dropped.png"];
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFUlEQVR4nGP8z8Dwn4EIwESMolGFAGzbAhHVVrBXAAAAAElFTkSuQmCC";

describe("the workspace canvas, shared by two people", () => {
	test(
		"both see the seeded blocks, each kind drawn as itself",
		journey("canvas-seeded", both, async () => {
			await until("the seeded blocks are on the canvas", () => topCount(alex), (n) => n >= 6);
			onCanvas = 6 + (await blockWith(alex, "Chat log").count());
			for (const page of both()) {
				await until("the seeded blocks on the canvas", () => topCount(page), (n) => n === onCanvas);
				for (const text of ["Bulk select in the asset library", "Open questions", "Support thread #4471", "UI rules"]) expect(await blockWith(page, text).isVisible()).toBe(true);
			}
			ids.brief = await idOf(alex, "Teams with big libraries");
			ids.questions = await idOf(alex, "Open questions");
			ids.thread = await idOf(alex, "support.northport.dev");
			ids.rules = await idOf(alex, "UI rules");
			ids.repo = await idOf(alex, "Explore files");
			ids.code = (await alex.locator(`${TOP}[data-kind="code"]`).first().getAttribute("data-bid"))!;
			expect(new Set(Object.values(ids)).size).toBe(6);
			expect(ids.brief).toBe(e2e.seeded.blocks!.brief);
			expect(ids.thread).toBe(e2e.seeded.blocks!.thread);

			for (const page of both()) {
				// The group from before frames is a frame, with its two notes drawn in it.
				const inContext = await members(page, ids.rules).allInnerTexts();
				expect(inContext.length).toBe(2);
				expect(inContext.some((t) => t.includes("Tokens only")) && inContext.some((t) => t.includes("Undo"))).toBe(true);

				const repo = await byId(page, ids.repo).innerText();
				for (const part of ["Repository", "northport/atlas", "main", "New project", "Explore files"]) expect(repo).toContain(part);
				// Cloned and ready: its branch line says what new projects get of it (a worktree; "Mark as read-only" in its menu changes that), its head and its projects.
				expect(await byId(page, ids.repo).locator("[data-repo-mode='worktree']").count()).toBe(1);
				expect(await byId(page, ids.repo).locator("[data-repo-head]").count()).toBe(1);
				expect(await byId(page, ids.repo).locator("[data-repo-action='explore']").count()).toBe(1);
				expect(await byId(page, ids.repo).locator("[data-repo-menu]").count()).toBe(1);
				const code = await byId(page, ids.code).innerText();
				for (const part of ["File", "Read-only", "apps/web/src/users/BulkActionBar.tsx", ":1–14", "From northport/atlas"]) expect(code).toContain(part);
				// The seeded project is on the Projects page (reached from the palette: the sidebar has no "Projects" row) and nothing on the canvas: no frame, no tiles, no "drop to link".
				await page.locator("[data-sidebar='left'] [data-sidebar-nav='home']").first().waitFor({ timeout: 10_000 });
				expect(await page.locator("[data-sidebar='left'] [data-sidebar-nav='projects']").count()).toBe(0);
				expect(await page.locator("[data-sidebar='left'] :is([data-container-row], [data-rail-project])").count()).toBe(0);
				const canvas = await page.locator("[data-canvas-layer]").innerText();
				for (const gone of ["PROJECT CANVAS", "LINKED FROM THE WORKSPACE", "drop to link", "worktrees\nBulk select", "DRAFT"]) expect(canvas).not.toContain(gone);
				// No block is the project: every block on the canvas is one of the kinds that were put there (a chat log names its project, and is not it).
				expect(await page.locator(TOP).evaluateAll((els) => els.filter((el) => (el as HTMLElement).innerText.trimStart().startsWith("PROJECT")).length)).toBe(0);
				expect(await page.locator("[data-canvas-layer] [data-project-item], [data-canvas-layer] [data-project-canvas]").count()).toBe(0);
				// The two blocks the project was made from carry its badge, counted from the project's links; nothing else does.
				await until("the badges", () => page.locator(`${TOP} [data-block-badge]`).allInnerTexts(), (b) => b.length === 2 && b.every((t) => t === "In 1 project"), 15_000);
				// The repo → file edge is drawn.
				expect(await page.locator("[data-canvas-layer] > svg path").count()).toBeGreaterThanOrEqual(1);
				// Groups sit under ordinary blocks.
				const z = (id: string) => byId(page, id).evaluate((el) => (el as HTMLElement).style.zIndex);
				expect([await z(ids.rules), await z(ids.brief)]).toEqual(["1", "3"]);
			}
			// The document holds no frame either: the runner's copy of the workspace canvas has no block of that type.
			const stored = (await runnerBlocks()).filter((b) => Object.values(ids).includes(b.id) || b.type === "container");
			expect(stored.filter((b) => b.type === "container")).toEqual([]);
		}),
		60_000,
	);

	test(
		"while one person drags blocks the other sees them move before the drop, and they stay where they were dropped",
		journey("canvas-live-drag", both, async () => {
			const start = await posOf(hannah, ids.questions);
			const from = await grip(byId(alex, ids.questions));
			await alex.mouse.move(from.x, from.y);
			await alex.mouse.down();
			await alex.mouse.move(from.x + 6, from.y + 6, { steps: 2 });
			await alex.mouse.move(from.x + 140, from.y + 70, { steps: 10 });
			// Still held: Hannah already sees it on its way.
			await until("hannah sees the block move during the drag", () => posOf(hannah, ids.questions), (p) => p.x > start.x + 60 && p.y > start.y + 30);

			// Across the drop it only ever moves toward where it was put: it never jumps back to where it started.
			const frames = hannah.evaluate(
				(id) =>
					new Promise<number[]>((resolve) => {
						const seen: number[] = [];
						const sample = () => {
							const el = document.querySelector(`[data-canvas-layer] > [data-bid="${id}"]`) as HTMLElement | null;
							if (el) seen.push(parseFloat(el.style.left));
							if (seen.length < 45) requestAnimationFrame(sample);
							else resolve(seen);
						};
						requestAnimationFrame(sample);
					}),
				ids.questions,
			);
			await alex.mouse.up();
			const path = await frames;
			const dropped = await posOf(alex, ids.questions);
			expect(dropped.x).toBeGreaterThan(start.x + 100);
			for (let i = 1; i < path.length; i++) expect(path[i]!).toBeGreaterThanOrEqual(path[i - 1]! - 0.01);
			await until("hannah has it where alex dropped it", () => posOf(hannah, ids.questions), (p) => p.x === dropped.x && p.y === dropped.y);

			// A tab that closes in the middle of a drag leaves the block where it is stored.
			const other = await openCanvas(e2e, "alex", WIDE);
			try {
				// On its label, left of where the dropped note now lies under the repository block.
				const box = await boxOf(byId(other, ids.questions));
				const grab = { x: box.x + 60, y: box.y + 14 };
				await other.mouse.move(grab.x, grab.y);
				await other.mouse.down();
				await other.mouse.move(grab.x + 6, grab.y + 6, { steps: 2 });
				await other.mouse.move(grab.x + 200, grab.y + 40, { steps: 10 });
				await until("hannah sees the second drag", () => posOf(hannah, ids.questions), (p) => p.x > dropped.x + 80);
			} finally {
				await other.close();
			}
			await until("the block went back to its stored place", () => posOf(hannah, ids.questions), (p) => p.x === dropped.x && p.y === dropped.y);
			expect(await posOf(alex, ids.questions)).toEqual(dropped);
			// Undo puts it back where it started, for the journeys after this one.
			await alex.keyboard.press("Escape");
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("the block back at the start", () => posOf(page, ids.questions), (p) => p.x === start.x && p.y === start.y);
		}),
		60_000,
	);

	test(
		"on a canvas several people made, each block shows its maker in their colour, and the toggle hides it",
		journey("canvas-owners", both, async () => {
			// The seeded blocks only kept a first name: each is matched to the one member who has it.
			const dot = (page: Page, id: string) => byId(page, id).locator(":scope > [data-owner]");
			for (const page of both()) {
				await until("markers on the seeded blocks", () => dot(page, ids.questions).count(), (n) => n === 1);
				expect(await dot(page, ids.questions).getAttribute("data-owner")).toBe("Hannah");
				expect(await dot(page, ids.brief).getAttribute("data-owner")).toBe("Alex");
			}
			// The same colour as Alex's cursor on Hannah's screen.
			await alex.mouse.move(area.x + 700, area.y + 500);
			const label = hannah.locator("[data-presence-cursor='Alex'] span").last();
			await label.waitFor({ timeout: 5000 });
			const background = (el: Element) => getComputedStyle(el).backgroundColor;
			expect(await dot(hannah, ids.brief).evaluate(background)).toBe(await label.evaluate(background));

			// At rest a dot; hovered, the name and a full outline.
			expect(await dot(alex, ids.questions).innerText()).toBe("");
			const box = await boxOf(byId(alex, ids.questions));
			await alex.mouse.move(box.x + 40, box.y + box.height / 2);
			await until("the name shows on hover", () => dot(alex, ids.questions).innerText(), (text) => text === "Hannah");
			const outline = byId(alex, ids.questions).locator(":scope > [data-owner-outline]");
			await until("the outline is full on hover", () => outline.evaluate((el) => getComputedStyle(el).opacity), (o) => o === "1");

			// "Show who made what" turns every marker off, and on again.
			await alex.locator("[data-tool='owners']").click();
			await until("markers hidden", () => alex.locator(`${TOP} > [data-owner]`).count(), (n) => n === 0);
			expect(await alex.locator("[data-tool='owners']").getAttribute("aria-pressed")).toBe("false");
			expect(await dot(hannah, ids.questions).count()).toBe(1);
			await alex.locator("[data-tool='owners']").click();
			await until("markers back", () => alex.locator(`${TOP} > [data-owner]`).count(), (n) => n > 3);
			await alex.mouse.move(area.x + 700, area.y + 500);
		}),
		60_000,
	);

	test(
		"a note dragged by one person moves by the same amount for the other",
		journey("canvas-drag", both, async () => {
			const before = await posOf(hannah, ids.questions);
			expect(before).toEqual(await posOf(alex, ids.questions));
			const from = await grip(byId(alex, ids.questions));
			// To a place nothing else is: right of the seeded blocks, below the chat log the seeded project put on the canvas.
			const delta = { x: 640, y: 400 };
			// Alt: exactly where the pointer goes, not onto the edge of a block in line.
			await alex.keyboard.down("Alt");
			await drag(alex, from, { x: from.x + delta.x, y: from.y + delta.y });
			await alex.keyboard.up("Alt");
			const moved = { x: before.x + delta.x, y: before.y + delta.y };
			expect(await posOf(alex, ids.questions)).toEqual(moved);
			await until("hannah sees the move", () => posOf(hannah, ids.questions), (p) => p.x === moved.x && p.y === moved.y);

			// A wiggle below the drag threshold is a click, not a move.
			const again = await grip(byId(alex, ids.questions));
			await alex.mouse.move(again.x, again.y);
			await alex.mouse.down();
			await alex.mouse.move(again.x + 1, again.y + 1);
			await alex.mouse.up();
			expect(await posOf(alex, ids.questions)).toEqual(moved);
			expect(await selectionOf(alex)).toEqual([ids.questions]);
			await alex.keyboard.press("Escape");
		}),
		60_000,
	);

	test(
		"typing in a note shows for the other person, both ways, with the other's caret",
		journey("canvas-typing", both, async () => {
			// A note is written in the pane a double-click opens beside the canvas; on the canvas it is only shown.
			await byId(alex, ids.brief).locator("p", { hasText: "Teams with big libraries" }).dblclick();
			await pane(alex).waitFor({ timeout: 5000 });
			expect(await byId(alex, ids.brief).locator("[contenteditable='true']").count()).toBe(0);
			await caretToEnd(alex, pane(alex).locator(".ProseMirror"));
			await alex.keyboard.type(" ALEX-WAS-HERE");
			await until("hannah sees alex's text", () => byId(hannah, ids.brief).innerText(), (t) => t.includes("ALEX-WAS-HERE"));
			await until("hannah sees alex's caret", () => byId(hannah, ids.brief).locator(".collab-caret-label").allInnerTexts(), (l) => l.includes("Alex"));
			// Alex's own canvas shows the note as it is being written beside it.
			await until("alex's canvas copy follows the pane", () => byId(alex, ids.brief).innerText(), (t) => t.includes("ALEX-WAS-HERE"));
			await alex.keyboard.press("Escape");
			await until("alex closed the pane", () => pane(alex).count(), (n) => n === 0);
			// The expand button in the block's corner, shown on hover, opens it as the double-click did.
			const expand = byId(alex, ids.brief).locator("[data-block-expand]");
			expect(await expand.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
			await byId(alex, ids.brief).hover();
			await until("the expand button shows on hover", () => expand.evaluate((el) => getComputedStyle(el).opacity), (o) => o === "1");
			await expand.click();
			await pane(alex).waitFor({ timeout: 5000 });
			await alex.keyboard.press("Escape");
			await until("alex closed the pane again", () => pane(alex).count(), (n) => n === 0);

			await byId(hannah, ids.brief).locator("h2").dblclick();
			await pane(hannah).waitFor({ timeout: 5000 });
			await caretToEnd(hannah, pane(hannah).locator("h2"));
			await hannah.keyboard.type(" HANNAH-TOO");
			await until("alex sees hannah's text", () => byId(alex, ids.brief).locator("h2").innerText(), (t) => t.includes("HANNAH-TOO"));
			await until("alex sees hannah's caret", () => byId(alex, ids.brief).locator(".collab-caret-label").allInnerTexts(), (l) => l.includes("Hannah"));
			expect(await byId(hannah, ids.brief).innerText()).toContain("ALEX-WAS-HERE");

			// Keys typed into a note never reach the canvas: the "H" above did not switch to the hand.
			expect(await hannah.locator("[data-canvas]").getAttribute("data-mode")).toBe("select");
			await hannah.keyboard.press("Escape");
			await until("hannah closed the pane", () => pane(hannah).count(), (n) => n === 0);
			await until("hannah's caret is gone from alex's copy", () => byId(alex, ids.brief).locator(".collab-caret").count(), (n) => n === 0);
			expect((await byId(alex, ids.brief).locator("h2").innerText()).trim()).toBe("Bulk select in the asset library HANNAH-TOO");
			await alex.keyboard.press("Escape");
			await hannah.keyboard.press("Escape");
		}),
		60_000,
	);

	test(
		"+ Block adds a note, Delete removes it, undo brings it back; one person's undo leaves the other's work alone",
		journey("canvas-add-delete-undo", both, async () => {
			const before = await topCount(alex);
			const known = new Set((await layout(alex)).map((entry) => entry.split("@")[0]!));
			await addOnCanvas(tools(alex), "Note");
			await until("alex has a new block", () => topCount(alex), (n) => n === before + 1);
			await until("hannah has a new block", () => topCount(hannah), (n) => n === before + 1);
			const added = (await layout(alex)).map((entry) => entry.split("@")[0]!).find((id) => !known.has(id))!;
			expect(await selectionOf(alex)).toEqual([added]);
			// It opens to be written in, the caret in its empty title; "Title" and "Write something…" stand in the empty lines, in the pane and on the block.
			await pane(alex).waitFor({ timeout: 5000 });
			const placeholders = (page: Page, root: string) => page.locator(`${root} :is(.node-placeholder, .node-placeholder-line)`).evaluateAll((els) => els.map((el) => el.getAttribute("data-placeholder")));
			await until("the pane's placeholders", () => placeholders(alex, "[data-expand-pane] [role='dialog']"), (p) => JSON.stringify(p) === JSON.stringify(["Title", "Write something…"]));
			const caretInTitle = () =>
				alex.evaluate(() => {
					const node = document.getSelection()?.anchorNode;
					const el = node instanceof Element ? node : (node?.parentElement ?? null);
					return !!el?.closest("[data-expand-pane] :is(h1, h2, h3)");
				});
			await until("the caret is in the title", caretInTitle, (v) => v);
			expect(await byId(hannah, added).locator("[data-note-placeholders], .node-placeholder").count()).toBeGreaterThan(0);
			expect(await byId(hannah, added).innerText()).not.toContain("Empty note");
			await alex.keyboard.press("Escape");
			await until("the pane closed", () => pane(alex).count(), (n) => n === 0);
			await until("the block shows the placeholders", () => placeholders(alex, `${TOP}[data-bid='${added}']`), (p) => p.length === 2);

			await alex.keyboard.press("Delete");
			await alex.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
			await until("alex: block deleted", () => topCount(alex), (n) => n === before);
			await until("hannah: block deleted", () => topCount(hannah), (n) => n === before);
			await alex.keyboard.press("Control+z");
			await until("alex: block is back", () => byId(alex, added).count(), (n) => n === 1);
			await until("hannah: block is back", () => byId(hannah, added).count(), (n) => n === 1);
			onCanvas += 1;

			// Hannah's undo is her own history: it takes back her step, not Alex's block or his nudge.
			const at = await posOf(alex, ids.thread);
			await byId(alex, ids.thread).click({ position: { x: 100, y: 12 } });
			await alex.keyboard.press("ArrowRight");
			await until("hannah sees the nudge", () => posOf(hannah, ids.thread), (p) => p.x === at.x + 1);
			// A step of her own, newer than every saved change: with none, Undo would go on into the saved history (`timeline.ts`).
			const hers = await posOf(hannah, ids.questions);
			const handle = await grip(byId(hannah, ids.questions));
			await hannah.mouse.click(handle.x, handle.y);
			await hannah.keyboard.press("ArrowDown");
			await until("alex sees hannah's nudge", () => posOf(alex, ids.questions), (p) => p.y === hers.y + 1);
			const free = await emptySpot(hannah);
			await hannah.mouse.click(free.x, free.y);
			await hannah.keyboard.press("Control+z");
			await until("hannah's own step is undone", () => posOf(alex, ids.questions), (p) => p.x === hers.x && p.y === hers.y);
			// Something only Alex can have done after her undo: by the time it arrives, the undo has been applied everywhere.
			await alex.keyboard.press("Shift+ArrowDown");
			await until("hannah sees the second nudge", () => posOf(hannah, ids.thread), (p) => p.y === at.y + 10);
			expect(await posOf(alex, ids.thread)).toEqual({ x: at.x + 1, y: at.y + 10 });
			expect(await byId(alex, added).count()).toBe(1);
			await alex.keyboard.press("ArrowLeft");
			await alex.keyboard.press("Shift+ArrowUp");
			await until("nudged back", () => posOf(hannah, ids.thread), (p) => p.x === at.x && p.y === at.y);
			await alex.keyboard.press("Escape");
		}),
		60_000,
	);

	test(
		"click, shift-click, select all and a marquee select blocks; the bar counts what can be context",
		journey("canvas-selection", both, async () => {
			await byId(alex, ids.thread).click({ position: { x: 100, y: 12 } });
			expect(await selectionOf(alex)).toEqual([ids.thread]);
			expect(await byId(alex, ids.thread).getByRole("toolbar", { name: "Block actions" }).count()).toBe(1);
			// The other person sees an outline around it.
			await until("hannah sees what alex selected", () => hannah.locator("[data-canvas-area] > span.border-2").count(), (n) => n === 1);

			await until("the bar counts one", () => selectionBar(alex), (text) => text === "1 selected");
			expect((await requestChips(alex)).length).toBe(1);
			await byId(alex, ids.code).click({ modifiers: ["Shift"], position: CODE_LABEL });
			expect(await selectionOf(alex)).toEqual([ids.thread, ids.code].sort());
			// No action bar for more than one block; the bar counts both.
			expect(await alex.getByRole("toolbar", { name: "Block actions" }).count()).toBe(0);
			await until("the bar counts two", () => selectionBar(alex), (text) => text === "2 selected");
			await byId(alex, ids.code).click({ modifiers: ["Shift"], position: CODE_LABEL });
			expect(await selectionOf(alex)).toEqual([ids.thread]);

			await alex.keyboard.press("Control+a");
			const all = await topCount(alex);
			await until("everything selected", () => selectionOf(alex), (s) => s.length === all);
			await alex.keyboard.press("Escape");
			await until("selection cleared", () => selectionOf(alex), (s) => s.length === 0);
			// With nothing selected, no work composer floats over the board.
			expect(await alex.locator("[data-canvas-selection-bar]").count()).toBe(0);

			// A marquee from empty canvas over the brief and the frame below it, from above the brief's right end (the
			// frame reaches a little further right, under the questions; a marquee takes what it crosses).
			const brief = await boxOf(byId(alex, ids.brief));
			const rules = await boxOf(byId(alex, ids.rules));
			const start = { x: brief.x + brief.width - 10, y: brief.y - 20 };
			const end = { x: Math.min(brief.x, rules.x) - 10, y: rules.y + rules.height + 10 };
			await alex.mouse.move(start.x, start.y);
			await alex.mouse.down();
			await alex.mouse.move(start.x - 100, start.y + 200, { steps: 6 });
			expect(await alex.locator("[data-canvas-area] > .pointer-events-none.border-focus").count()).toBe(1);
			await alex.mouse.move(end.x, end.y, { steps: 6 });
			await alex.mouse.up();
			await until("the marquee's selection", () => selectionOf(alex), (s) => JSON.stringify(s) === JSON.stringify([ids.brief, ids.rules].sort()));
			expect(await alex.locator("[data-canvas-area] > .pointer-events-none.border-focus").count()).toBe(0);
			await until("the bar counts two", () => selectionBar(alex), (text) => text === "2 selected");
			// What is selected is named: each block is a chip of the work composer.
			expect((await requestChips(alex)).join(" | ")).toContain("UI rules");
			await alex.keyboard.press("Escape");

			// A right-click on a block selects it and opens the same menu as its "…", at the pointer; on empty canvas, the canvas menu.
			const thread = await boxOf(byId(alex, ids.thread));
			await alex.mouse.click(thread.x + 100, thread.y + 12, { button: "right" });
			const blockMenu = alex.getByRole("menu", { name: "More block actions" });
			await blockMenu.waitFor({ timeout: 5000 });
			expect(await selectionOf(alex)).toEqual([ids.thread]);
			expect(await alex.getByRole("menu", { name: "Canvas" }).count()).toBe(0);
			const fromRightClick = (await blockMenu.getByRole("menuitem").allInnerTexts()).map((t) => t.trim());
			await alex.keyboard.press("Escape");
			await blockMenu.waitFor({ state: "detached", timeout: 5000 });
			expect(fromRightClick).toEqual(await blockActionNames(byId(alex, ids.thread).getByRole("toolbar", { name: "Block actions" })));
			expect(fromRightClick.slice(0, 2)).toEqual(["Expand", "Ask the agent"]);
			expect(fromRightClick.at(-1)).toBe("Delete…");
			const free = await emptySpot(alex);
			await alex.mouse.click(free.x, free.y, { button: "right" });
			await alex.getByRole("menu", { name: "Canvas" }).waitFor({ timeout: 5000 });
			expect(await blockMenu.count()).toBe(0);
			await alex.keyboard.press("Escape");
			await alex.keyboard.press("Escape");
		}),
		60_000,
	);

	test(
		"dragging a selection moves all of it; undo and redo are one step each",
		journey("canvas-group-drag", both, async () => {
			await byId(alex, ids.thread).click({ position: { x: 100, y: 12 } });
			await byId(alex, ids.code).click({ modifiers: ["Shift"], position: CODE_LABEL });
			const a0 = await posOf(alex, ids.thread);
			const b0 = await posOf(alex, ids.code);
			const box = await boxOf(byId(alex, ids.thread));
			// With Alt the blocks move by exactly what the pointer did: no snapping to whatever neighbour happens to be in line.
			await alex.keyboard.down("Alt");
			await drag(alex, { x: box.x + 100, y: box.y + 12 }, { x: box.x + 130, y: box.y + 72 });
			await alex.keyboard.up("Alt");
			const a1 = { x: a0.x + 30, y: a0.y + 60 };
			const b1 = { x: b0.x + 30, y: b0.y + 60 };
			const at = (page: Page) => Promise.all([posOf(page, ids.thread), posOf(page, ids.code)]);
			const same = (want: { x: number; y: number }[]) => (got: { x: number; y: number }[]) => JSON.stringify(got) === JSON.stringify(want);
			for (const page of both()) await until("both blocks moved", () => at(page), same([a1, b1]));
			expect((await selectionOf(alex)).length).toBe(2);
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("undo put both back", () => at(page), same([a0, b0]));
			await alex.keyboard.press("Control+y");
			await until("ctrl+Y redid", () => at(hannah), same([a1, b1]));
			await alex.keyboard.press("Control+z");
			await until("undone again", () => at(hannah), same([a0, b0]));
			await alex.keyboard.press("Control+Shift+z");
			await until("ctrl+shift+Z redid", () => at(hannah), same([a1, b1]));
			await alex.keyboard.press("Control+z");
			await until("back at the start", () => at(hannah), same([a0, b0]));
			await alex.keyboard.press("Escape");
		}),
		60_000,
	);

	test(
		"dropping a note on a frame puts it in, without asking, for both; one undo step takes it out again",
		journey("canvas-drop-on-context", both, async () => {
			const before = await topCount(alex);
			const start = await posOf(alex, ids.questions);
			const from = await grip(byId(alex, ids.questions));
			const [note, target] = [await boxOf(byId(alex, ids.questions)), await boxOf(byId(alex, ids.rules))];
			// Let go with its centre in the frame.
			const to = { x: from.x + (target.x + target.width / 2 - (note.x + note.width / 2)), y: from.y + (target.y + target.height / 2 - (note.y + note.height / 2)) };
			await alex.mouse.move(from.x, from.y);
			await alex.mouse.down();
			await alex.mouse.move(from.x - 20, from.y + 20, { steps: 3 });
			await alex.mouse.move(to.x, to.y, { steps: 14 });
			await until("the frame says it would take it", () => byId(alex, ids.rules).locator("[data-frame-hint]").innerText().catch(() => ""), (t) => t === "Drop to add to UI rules");
			expect(await byId(alex, ids.rules).locator("[data-frame-drop]").count()).toBe(1);
			await alex.mouse.up();
			expect(await alex.getByRole("dialog").count()).toBe(0);
			for (const page of both()) {
				await until("the note is in the frame", () => byId(page, ids.questions).getAttribute("data-frame-member"), (v) => v === ids.rules);
				await until("one block fewer on the canvas itself", () => topCount(page), (n) => n === before - 1);
				expect(await members(page, ids.rules).count()).toBe(3);
			}
			await alex.keyboard.press("Escape");
			await until("the frame counts it", () => byId(alex, ids.rules).locator("[data-frame-label]").innerText(), (t) => t === "UI rules · 3 blocks");
			// One undo step, one redo step.
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("undo took it out", () => posOf(page, ids.questions), (p) => p.x === start.x && p.y === start.y);
			expect(await byId(alex, ids.questions).getAttribute("data-frame-member")).toBeNull();
			await alex.keyboard.press("Control+y");
			for (const page of both()) await until("redo put it in", () => byId(page, ids.questions).getAttribute("data-frame-member"), (v) => v === ids.rules);
			onCanvas -= 1;
		}),
		60_000,
	);

	test(
		"a block is grabbed by its text, its buttons and its placeholder state, in one gesture; a selected note is never edited on the canvas and still moves by its text",
		journey("canvas-grab-anywhere", both, async () => {
			await alex.keyboard.press("Escape");
			// By the text of a note that is not selected and not being edited.
			const brief = await posOf(alex, ids.brief);
			const text = await boxOf(byId(alex, ids.brief).locator("p", { hasText: "Teams with big libraries" }));
			await drag(alex, { x: text.x + 60, y: text.y + 10 }, { x: text.x + 60, y: text.y + 50 });
			expect(await posOf(alex, ids.brief)).toEqual({ x: brief.x, y: brief.y + 40 });
			await until("hannah sees the note moved by its text", () => posOf(hannah, ids.brief), (p) => p.y === brief.y + 40);
			expect(await editable(alex, ids.brief)).toBe("false");
			expect(await alex.evaluate(() => getSelection()?.toString() ?? "")).toBe("");

			// By a button: the block moves and the button is not pressed.
			const repo = await posOf(alex, ids.repo);
			const explore = await boxOf(byId(alex, ids.repo).getByRole("button", { name: /Explore/ }));
			// Alt held: the block moves by exactly what the pointer did, not to the edge of a neighbour in line.
			await alex.keyboard.down("Alt");
			await drag(alex, { x: explore.x + 30, y: explore.y + 10 }, { x: explore.x + 30, y: explore.y - 20 });
			await alex.keyboard.up("Alt");
			expect(await posOf(alex, ids.repo)).toEqual({ x: repo.x, y: repo.y - 30 });
			expect(await alex.locator("[data-repo-explorer]").count()).toBe(0);

			// The Frame tool makes a plain frame, named in place: no placeholder, nothing to pick from, nothing from other workspaces.
			const groupsBefore = await alex.locator(`${TOP}:has([data-group-title], input[aria-label='Frame name'])`).count();
			await addOnCanvas(tools(alex), "Frame");
			const naming = alex.locator(`${TOP} input[aria-label='Frame name']`);
			await naming.waitFor({ timeout: 5000 });
			const groupId = (await alex.locator(`${TOP}:has(input[aria-label='Frame name'])`).getAttribute("data-bid"))!;
			expect(await selectionOf(alex)).toEqual([groupId]);
			// Its name is selected, ready to be typed over.
			expect(await naming.inputValue()).toBe("Frame");
			expect(await naming.evaluate((el) => document.activeElement === el && (el as HTMLInputElement).selectionEnd === (el as HTMLInputElement).value.length && (el as HTMLInputElement).selectionStart === 0)).toBe(true);
			const fresh = await byId(alex, groupId).innerText();
			for (const gone of ["Add a group", "other workspaces", "Create", "Loading"]) expect(fresh).not.toContain(gone);
			expect(await byId(alex, groupId).getByRole("button", { name: "Cancel" }).count()).toBe(0);
			await alex.keyboard.type("Sketches");
			await alex.keyboard.press("Enter");
			for (const page of both()) {
				await until("the frame, with its name and nothing inside", () => byId(page, groupId).locator("[data-group-title]").getAttribute("data-group-title").catch(() => ""), (t) => t === "Sketches");
				expect(await members(page, groupId).count()).toBe(0);
			}
			expect(await alex.locator(`${TOP}:has([data-group-title])`).count()).toBe(groupsBefore + 1);
			// It covers nothing: it went to a free place.
			const groupBox = await boxOf(byId(alex, groupId));
			for (const other of (await alex.locator(TOP).evaluateAll((els) => els.map((el) => el.getAttribute("data-bid")!))).filter((id) => id !== groupId)) {
				const box = await boxOf(byId(alex, other));
				expect(groupBox.x < box.x + box.width && groupBox.x + groupBox.width > box.x && groupBox.y < box.y + box.height && groupBox.y + groupBox.height > box.y).toBe(false);
			}
			await until("the runner has it as a group", runnerBlocks, (blocks) => blocks.some((b) => b.id === groupId && b.type === "context" && b.title === "Sketches"), 15_000);
			// It moves like any block, by its label row.
			const placed = await posOf(alex, groupId);
			const label = await grip(byId(alex, groupId));
			await alex.keyboard.down("Alt");
			await drag(alex, label, { x: label.x + 30, y: label.y + 20 });
			await alex.keyboard.up("Alt");
			expect(await posOf(alex, groupId)).toEqual({ x: placed.x + 30, y: placed.y + 20 });
			await until("hannah sees the group where it was left", () => posOf(hannah, groupId).catch(() => null), (p) => !!p && p.x === placed.x + 30 && p.y === placed.y + 20);
			// Each of those was one undo step (the move, the name, the group itself): undone, it is gone, for both.
			await alex.keyboard.press("Escape");
			await alex.locator("[data-canvas]").focus();
			await alex.keyboard.press("Control+z");
			await alex.keyboard.press("Control+z");
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("the group is gone", () => byId(page, groupId).count(), (n) => n === 0);
			// Nothing ever asked for the groups of other workspaces.
			expect(libraryRequests).toEqual([]);

			// A selected note clicked again stays as it is: it is written in the pane beside the canvas, never on it.
			// Its text is still a handle: dragged by it, the note moves and no text is selected.
			await byId(alex, ids.brief).locator("p", { hasText: "Teams with big libraries" }).click();
			expect(await editable(alex, ids.brief)).toBe("false");
			await alex.waitForTimeout(700);
			await byId(alex, ids.brief).locator("p", { hasText: "Teams with big libraries" }).click();
			expect(await editable(alex, ids.brief)).toBe("false");
			expect(await pane(alex).count()).toBe(0);
			const resting = await posOf(alex, ids.brief);
			const line = await boxOf(byId(alex, ids.brief).locator("p", { hasText: "Teams with big libraries" }));
			await drag(alex, { x: line.x + 4, y: line.y + 10 }, { x: line.x + 4, y: line.y - 30 });
			expect(await posOf(alex, ids.brief)).toEqual({ x: resting.x, y: resting.y - 40 });
			expect(await editable(alex, ids.brief)).toBe("false");
			expect(await alex.evaluate(() => getSelection()?.toString() ?? "")).toBe("");
			await until("hannah sees the note back where it started", () => posOf(hannah, ids.brief), (p) => p.x === brief.x && p.y === brief.y);
			await alex.keyboard.press("Escape");
		}),
		60_000,
	);

	test(
		"a finger pans the board from a block, and drags the selected block by its text too",
		journey("canvas-touch-drag", both, async () => {
			// A touch screen: the browser would take a finger on scrolling text for itself unless every part of a block says it may not.
			const context = await e2e.browser.newContext({ viewport: WIDE, deviceScaleFactor: 1, hasTouch: true });
			try {
				const [name, value] = e2e.seeded.cookies.alex.split("=");
				await context.addCookies([{ name: name!, value: value!, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
				// The board's old canvas, as the harness's own pages have it.
				await context.addInitScript(() => {
					try {
						localStorage.setItem("yard:board-canvas", "1");
					} catch {}
				});
				const phone = await context.newPage();
				// The bare address opens Home: the board's canvas is asked for, as the harness's own pages do.
				await phone.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace?canvas=1")}`, { waitUntil: "domcontentloaded" });
				await phone.waitForSelector(CANVAS_READY, { timeout: 20_000 });
				const cdp = await context.newCDPSession(phone);
				// With Alt held (modifier 1) the note moves by exactly what the finger did: no snapping to a neighbour in line.
				const finger = async (from: { x: number; y: number }, by: { x: number; y: number }) => {
					await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from], modifiers: 1 });
					for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + (by.x * i) / 8, y: from.y + (by.y * i) / 8 }], modifiers: 1 });
					await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], modifiers: 1 });
				};
				const start = await posOf(phone, ids.brief);
				const text = await boxOf(byId(phone, ids.brief).locator("p", { hasText: "Teams with big libraries" }));
				// A finger on a block that is not selected pans the board; a tap selects it, and then a drag moves it.
				const view = await viewOf(phone);
				await finger({ x: text.x + 80, y: text.y + 10 }, { x: 40, y: 80 });
				await until("the board panned", () => viewOf(phone), (v) => Math.round(v.x - view.x) === 40 && Math.round(v.y - view.y) === 80);
				expect(await posOf(phone, ids.brief)).toEqual(start);
				const moved = await boxOf(byId(phone, ids.brief).locator("p", { hasText: "Teams with big libraries" }));
				await phone.touchscreen.tap(moved.x + 80, moved.y + 10);
				await until("selected", () => selectionOf(phone), (ids) => ids.length === 1);
				await finger({ x: moved.x + 80, y: moved.y + 10 }, { x: 40, y: 80 });
				await until("the note followed the finger", () => posOf(phone, ids.brief), (p) => p.x === start.x + 40 && p.y === start.y + 80);
				await until("alex sees it moved", () => posOf(alex, ids.brief), (p) => p.x === start.x + 40 && p.y === start.y + 80);
				// And back, by its label row.
				const label = await grip(byId(phone, ids.brief));
				await finger(label, { x: -40, y: -80 });
				await until("alex sees it back", () => posOf(alex, ids.brief), (p) => p.x === start.x && p.y === start.y);
			} finally {
				await context.close();
			}
		}),
		60_000,
	);

	test(
		"a block resizes from its corners and edges, never below its minimum, for both; a double-click on a grip gives the height back to the content",
		journey("canvas-resize", both, async () => {
			// Alt held: a frame goes exactly where its grip is let go, not to the edge of a neighbour in line.
			const drag = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }) => {
				await page.keyboard.down("Alt");
				try {
					await dragOver(page, from, to);
				} finally {
					await page.keyboard.up("Alt");
				}
			};
			await byId(alex, ids.thread).click({ position: { x: 100, y: 12 } });
			expect(await frameOf(alex, ids.thread)).toEqual({ w: "230px", h: "auto" });
			// Far past the minimum: the corner stops at the smallest a link block can be.
			let corner = await gripOf(alex, ids.thread, "bottom right corner");
			await drag(alex, corner, { x: corner.x - 600, y: corner.y - 400 });
			for (const page of both()) await until("the block stopped at its minimum size", () => frameOf(page, ids.thread), (f) => f.w === "180px" && f.h === "80px");
			const at = await posOf(alex, ids.thread);
			corner = await gripOf(alex, ids.thread, "bottom right corner");
			await drag(alex, corner, { x: corner.x + 100, y: corner.y + 60 });
			for (const page of both()) await until("the block grew", () => frameOf(page, ids.thread), (f) => f.w === "280px" && f.h === "140px");
			// The content fills the frame it was given.
			expect(await byId(alex, ids.thread).locator("> div").last().evaluate((el) => (el as HTMLElement).offsetHeight)).toBe(140);
			// The top-left corner moves the block's origin and keeps the opposite corner where it is.
			corner = await gripOf(alex, ids.thread, "top left corner");
			await drag(alex, corner, { x: corner.x - 20, y: corner.y - 10 });
			for (const page of both()) await until("the block grew to the top left", () => frameOf(page, ids.thread), (f) => f.w === "300px" && f.h === "150px");
			expect(await posOf(alex, ids.thread)).toEqual({ x: at.x - 20, y: at.y - 10 });
			await until("the runner's metadata has the new size", runnerBlocks, (blocks) => blocks.some((b) => b.id === ids.thread && b.w === 300 && b.h === 150 && b.x === at.x - 20), 15_000);

			// A press on a grip that does not travel changes nothing; a double-click hands the height back to the content.
			corner = await gripOf(alex, ids.thread, "bottom right corner");
			await alex.mouse.dblclick(corner.x, corner.y);
			for (const page of both()) await until("the height follows the content again", () => frameOf(page, ids.thread), (f) => f.w === "300px" && f.h === "auto");

			// An edge on the side changes the width only: a block that sizes itself to its content keeps doing so.
			await byId(alex, ids.code).click({ position: CODE_LABEL });
			const edge = await gripOf(alex, ids.code, "right edge");
			await drag(alex, edge, { x: edge.x + 60, y: edge.y + 30 });
			for (const page of both()) await until("the code block is wider, as tall as its content", () => frameOf(page, ids.code), (f) => f.w === "350px" && f.h === "auto");
			// One undo step per resize.
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("undo took the width back", () => frameOf(page, ids.code), (f) => f.w === "290px" && f.h === "auto");
			await alex.keyboard.press("Escape");
		}),
		60_000,
	);

	test(
		"the Repo tool opens a searchable menu; picking or creating a repository puts its block straight on the canvas",
		journey("canvas-repo-menu", both, async () => {
			const before = await topCount(alex);
			await addOnCanvas(tools(alex), "Repository");
			const menu = repoMenu(alex);
			await menu.waitFor({ timeout: 5000 });
			const search = menu.getByRole("combobox", { name: "Search repositories" });
			await until("the search field has focus", () => search.evaluate((el) => el === document.activeElement), Boolean);
			const options = () => menu.getByRole("option").allInnerTexts();
			const listed = await until("the organization's repositories are listed", options, (o) => o.length === 2);
			// Each row says what it is; the one that has a block already is marked.
			expect(listed[0]).toContain("northport/atlas");
			expect(listed[0]).toContain("On the board");
			expect(listed[0]).toContain("Private");
			expect(listed[1]).toContain("northport/design-system");
			expect(listed[1]).not.toContain("On the board");
			// No placeholder block: the canvas is untouched until something is picked.
			expect(await topCount(alex)).toBe(before);

			// Search narrows the list; the arrow keys and Enter pick.
			await search.fill("design");
			await until("the search narrowed the list", options, (o) => o.length === 1 && o[0]!.includes("northport/design-system"));
			await search.press("ArrowDown");
			await search.press("ArrowUp");
			expect(await menu.getByRole("option", { selected: true }).innerText()).toContain("northport/design-system");
			await search.press("Enter");
			await menu.waitFor({ state: "detached", timeout: 10_000 });
			for (const page of both()) await repoBlockOf(page, "northport/design-system").waitFor({ timeout: 10_000 });
			onCanvas += 1;
			const added = (await repoBlockOf(alex, "northport/design-system").getAttribute("data-bid"))!;
			expect(await selectionOf(alex)).toEqual([added]);
			// The block is there while the runner clones, and says when it is done.
			for (const page of both()) await until("the clone finished", () => byId(page, added).locator("[data-repo-mode]").count(), (n) => n === 1, 30_000);
			// It took a free place: it covers no other block.
			const mine = await boxOf(byId(alex, added));
			const others = await alex.locator(`${TOP}:not([data-bid="${added}"])`).evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })));
			expect(others.filter((o) => o.x < mine.x + mine.width && o.x + o.width > mine.x && o.y < mine.y + mine.height && o.y + o.height > mine.y)).toEqual([]);

			// A repository that is on the canvas already is shown, not added twice.
			await addOnCanvas(tools(alex), "Repository");
			await menu.waitFor({ timeout: 5000 });
			await until("both are marked as on the canvas", options, (o) => o.length === 2 && o.every((text) => text.includes("On the board")));
			await menu.getByRole("option", { name: /northport\/atlas/ }).click();
			await menu.waitFor({ state: "detached", timeout: 5000 });
			expect(await selectionOf(alex)).toEqual([ids.repo]);
			expect(await topCount(alex)).toBe(before + 1);

			// A search that finds nothing offers to create it; the name field starts from what was typed.
			await addOnCanvas(tools(alex), "Repository");
			await menu.waitFor({ timeout: 5000 });
			await menu.getByRole("combobox", { name: "Search repositories" }).fill("canvas made");
			await until("nothing matches", options, (o) => o.length === 0);
			await menu.getByRole("combobox", { name: "Search repositories" }).press("Enter");
			const name = menu.getByRole("textbox", { name: "Name of the new repository" });
			await name.waitFor({ timeout: 5000 });
			expect(await name.inputValue()).toBe("canvas-made");
			await name.press("Enter");
			await menu.waitFor({ state: "detached", timeout: 15_000 });
			for (const page of both()) await repoBlockOf(page, "/canvas-made").waitFor({ timeout: 10_000 });
			onCanvas += 1;
			const created = (await repoBlockOf(alex, "/canvas-made").getAttribute("data-bid"))!;
			for (const page of both()) await until("the new repository is cloned", () => byId(page, created).locator("[data-repo-mode]").count(), (n) => n === 1, 30_000);
			// Never a setup block for a repository.
			expect(await blockWith(alex, "Add a repository").count()).toBe(0);
			await alex.keyboard.press("Escape");
		}),
		120_000,
	);

	test(
		"a block dragged out of a frame is a block on the canvas again, for both, without a question; it is drawn and opened on the canvas like any other",
		journey("canvas-drag-out-of-context", both, async () => {
			await alex.keyboard.press("Escape");
			// The repositories added before brought the right of the board into view: the frame comes back into view.
			const group = await boxOf(byId(alex, ids.rules));
			if (group.x < 160) {
				const area = await boxOf(alex.locator("[data-canvas-surface]"));
				await alex.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
				await alex.mouse.wheel(group.x - 160, 0);
				await until("the frame is in view", () => boxOf(byId(alex, ids.rules)), (box) => box.x >= 150);
			}
			const before = await topCount(alex);
			const member = members(alex, ids.rules).filter({ hasText: "Tokens only" });
			const child = (await member.getAttribute("data-bid"))!;
			// It is the note itself, drawn on the canvas: its title and its text, at its own size.
			expect(await member.innerText()).toContain("Never raw hex");
			// A double-click opens it as it opens any note.
			const held = await grip(member);
			await alex.mouse.dblclick(held.x, held.y);
			await alex.locator("[data-expand-pane]").first().waitFor({ timeout: 5000 });
			await alex.keyboard.press("Escape");
			await until("closed", () => alex.locator("[data-expand-pane]").count(), (n) => n === 0);
			await alex.keyboard.press("Escape");

			// Moved inside its frame: still in it.
			const place = await posOf(alex, child);
			await drag(alex, held, { x: held.x + 10, y: held.y + 10 });
			await until("moved inside", () => posOf(alex, child), (p) => p.x !== place.x);
			expect(await byId(alex, child).getAttribute("data-frame-member")).toBe(ids.rules);
			expect(await topCount(alex)).toBe(before);

			// Pulled outside: the frame says what letting go does, and letting go puts it there.
			const free = await emptySpot(alex);
			const from = await grip(byId(alex, child));
			const held2 = await boxOf(byId(alex, child));
			await alex.mouse.move(from.x, from.y);
			await alex.mouse.down();
			await alex.mouse.move(from.x + 10, from.y + 10, { steps: 2 });
			await alex.mouse.move(free.x, free.y, { steps: 12 });
			await until("the frame says it would lose it", () => byId(alex, ids.rules).locator("[data-frame-hint]").innerText().catch(() => ""), (t) => t === "Drop to take it out of UI rules");
			await alex.mouse.up();
			expect(await alex.getByRole("dialog").count()).toBe(0);
			for (const page of both()) {
				await until("the note is on the canvas again", () => topCount(page), (n) => n === before + 1);
				expect(await byId(page, child).getAttribute("data-frame-member")).toBeNull();
				await until("the frame holds one fewer", () => members(page, ids.rules).count(), (n) => n === 2);
			}
			onCanvas += 1;
			// It landed under the pointer, held where it was grabbed (or lined up with a neighbour a few pixels off), and is the selection.
			const box = await boxOf(byId(alex, child));
			expect(Math.abs(box.x + (from.x - held2.x) - free.x)).toBeLessThan(10);
			expect(Math.abs(box.y + (from.y - held2.y) - free.y)).toBeLessThan(10);
			expect(await selectionOf(alex)).toEqual([child]);
			await until("the runner's metadata has it out of the frame", runnerBlocks, (blocks) => blocks.some((b) => b.id === child && !b.parent), 15_000);
			// One step to undo, one to redo.
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("undo put it back inside", () => members(page, ids.rules).count(), (n) => n === 3);
			await alex.keyboard.press("Control+y");
			for (const page of both()) await until("redo took it out again", () => topCount(page), (n) => n === before + 1);
			await alex.keyboard.press("Escape");
		}),
		60_000,
	);

	test(
		"the link tool, pasted markdown and a pasted address become blocks for both",
		journey("canvas-adding", both, async () => {
			await addOnCanvas(tools(alex), "Link");
			await alex.locator("input[name='link-url']").fill(`${site.url}/article?design`);
			await alex.locator("input[name='link-title']").fill("Design doc");
			await alex.getByRole("button", { name: "Add link" }).click();
			for (const page of both()) {
				await blockWith(page, "Design doc").waitFor({ timeout: 5000 });
				expect(await blockWith(page, "Design doc").innerText()).toContain(shown("/article?design"));
			}

			// Paste: the canvas has focus, no field does.
			const paste = async (text: string) => {
				const free = await emptySpot(alex);
				await alex.mouse.click(free.x, free.y);
				await alex.evaluate((value) => {
					const data = new DataTransfer();
					data.setData("text/plain", value);
					window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
				}, text);
			};
			await paste("## Pasted heading\n\nPasted body with **bold** text.\n\n- one\n- two\n");
			for (const page of both()) {
				const note = blockWith(page, "Pasted heading");
				await note.waitFor({ timeout: 5000 });
				await until("the pasted markdown is parsed", async () => [await note.locator("h2").allInnerTexts(), await note.locator("strong").allInnerTexts(), await note.locator("li").count()], (v) => JSON.stringify(v) === JSON.stringify([["Pasted heading"], ["bold"], 2]));
			}
			await paste(`${site.url}/article?pasted`);
			for (const page of both()) {
				const link = blockWith(page, shown("/article?pasted"));
				await link.waitFor({ timeout: 5000 });
				expect(await link.innerText()).toContain("Link");
			}
			// The link, the pasted note and the pasted address.
			onCanvas += 3;

		}),
		90_000,
	);

	test(
		"a link block picks up its page's preview: a typed title stays, one Undo takes a new link away, and it can be read again",
		journey("canvas-link-preview", both, async () => {
			const card = (page: Page, text: string) => {
				const block = blockWith(page, text);
				return Promise.all([block.locator("[data-link-site]").innerText(), block.locator("[data-link-title]").innerText(), block.locator("[data-link-description]").innerText()]).catch(() => null);
			};
			// The link made with a title of its own keeps it; the pasted address had none and takes the page's.
			for (const page of both()) {
				await until("the titled link shows its page", () => card(page, shown("/article?design")), (v) => JSON.stringify(v) === JSON.stringify([PREVIEW_FIXTURE.site, "Design doc", PREVIEW_FIXTURE.description]));
				await until("the pasted link shows its page", () => card(page, shown("/article?pasted")), (v) => JSON.stringify(v) === JSON.stringify([PREVIEW_FIXTURE.site, PREVIEW_FIXTURE.title, PREVIEW_FIXTURE.description]));
			}
			// The picture comes from the page's own server: asked for late, without a referrer. At the default size the card stays compact and shows none.
			const cover = blockWith(alex, shown("/article?pasted")).locator("[data-link-cover] img");
			expect(await cover.evaluate((img) => [img.getAttribute("src"), img.getAttribute("referrerpolicy"), img.getAttribute("loading")])).toEqual([`${site.url}/cover.png`, "no-referrer", "lazy"]);
			expect(await cover.isVisible()).toBe(false);
			// Made wider, the block has room for it.
			const pasted = await idOf(alex, shown("/article?pasted"));
			const east = await gripOf(alex, pasted, "right edge");
			await drag(alex, east, { x: east.x + 140, y: east.y });
			for (const page of both()) await until("the cover shows", () => byId(page, pasted).locator("[data-link-cover] img").evaluate((img) => (img as HTMLImageElement).naturalWidth > 0 && img.getBoundingClientRect().height > 60), Boolean, 10_000);
			// Back to the size it had (the taller card would lie over its neighbour for the rest of the journey).
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("the card is compact again", () => byId(page, pasted).locator("[data-link-cover] img").isVisible(), (visible) => !visible);

			// An address dragged in from another window becomes a link block where it is let go, and reads its page too.
			const free = await emptySpot(alex);
			await alex.evaluate(
				({ url, x, y }) => {
					const data = new DataTransfer();
					data.setData("text/uri-list", `# dragged from elsewhere\r\n${url}`);
					data.setData("text/plain", url);
					const root = document.querySelector("[data-canvas]")!;
					const init = { dataTransfer: data, clientX: x, clientY: y, bubbles: true, cancelable: true };
					if (root.dispatchEvent(new DragEvent("dragover", init))) throw new Error("the canvas does not take a dragged address");
					root.dispatchEvent(new DragEvent("drop", init));
				},
				{ url: `${site.url}/article?undone`, ...free },
			);
			for (const page of both()) await until("the dropped link shows its page", () => card(page, shown("/article?undone")), (v) => v?.[1] === PREVIEW_FIXTURE.title);
			const dropped = await boxOf(blockWith(alex, shown("/article?undone")));
			expect(Math.abs(dropped.x - free.x)).toBeLessThan(40);
			expect(Math.abs(dropped.y - free.y)).toBeLessThan(40);
			// A new link and its preview are one step: Undo once and the block is gone, for both.
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("the third link is gone", () => page.locator(TOP, { hasText: shown("/article?undone") }).count(), (n) => n === 0);

			// The page changed: "Refresh preview" reads it again. The title that was typed still stays.
			site.page.description = "Rewritten after launch: what changed and why.";
			try {
				const design = await idOf(alex, "Design doc");
				await byId(alex, design).click({ position: { x: 100, y: 12 } });
				await blockAction(byId(alex, design).getByRole("toolbar", { name: "Block actions" }), "Refresh preview");
				for (const page of both()) await until("the refreshed link", () => card(page, shown("/article?design")), (v) => JSON.stringify(v) === JSON.stringify([PREVIEW_FIXTURE.site, "Design doc", "Rewritten after launch: what changed and why."]));
			} finally {
				site.page.description = PREVIEW_FIXTURE.description;
			}
			expect(await topCount(alex)).toBe(onCanvas);
		}),
		90_000,
	);

	test(
		"a file chosen with the Upload tool becomes an image block for both",
		journey("canvas-upload-picker", both, async () => {
			await alex.locator("[data-canvas-upload]").setInputFiles({ name: "chosen.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") });
			for (const page of both()) await until("the chosen image shows", () => decoded(page, "chosen.png"), (w) => w > 0, 20_000);
			onCanvas += 1;
		}),
		60_000,
	);

	test(
		"a file dropped on the canvas becomes an image block where it was dropped",
		journey("canvas-upload-drop", both, async () => {
			const point = { x: area.x + area.width - 300, y: area.y + 620 };
			await alex.evaluate(
				async ({ png, x, y }) => {
					const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
					const data = new DataTransfer();
					data.items.add(new File([bytes], "dropped.png", { type: "image/png" }));
					const root = document.querySelector("[data-canvas]")!;
					const init = { dataTransfer: data, clientX: x, clientY: y, bubbles: true, cancelable: true };
					root.dispatchEvent(new DragEvent("dragenter", init));
					root.dispatchEvent(new DragEvent("dragover", init));
					await new Promise((r) => requestAnimationFrame(() => r(null)));
					if (!document.querySelector("[data-canvas] [role='status']")?.textContent?.includes("Drop to add")) throw new Error("no dropzone while dragging files over");
					root.dispatchEvent(new DragEvent("drop", init));
				},
				{ png: PNG, ...point },
			);
			for (const page of both()) await until("the dropped image shows", () => decoded(page, "dropped.png"), (w) => w > 0, 20_000);
			onCanvas += 1;
			const dropped = await boxOf(alex.locator(TOP, { has: alex.locator('img[alt="dropped.png"]') }));
			expect(Math.abs(dropped.x - point.x)).toBeLessThan(40);
			expect(Math.abs(dropped.y - point.y)).toBeLessThan(40);
			expect(await alex.locator("[data-canvas] [role='status']", { hasText: "Drop to add" }).count()).toBe(0);
		}),
		60_000,
	);

	test(
		"each sees the other's cursor where it is",
		journey("canvas-presence", both, async () => {
			// Each is drawn at the same place on the canvas, whatever the other's pan and zoom.
			const shown = async (from: Page, to: Page, at: { x: number; y: number }) => toScreen(toCanvas(at, await viewOf(from)), await viewOf(to));
			const at = { x: area.x + 820, y: area.y + 240 };
			await alex.mouse.move(at.x - 40, at.y - 40);
			await alex.mouse.move(at.x, at.y, { steps: 5 });
			const cursor = hannah.locator("[data-presence-cursor='Alex']");
			await cursor.waitFor({ state: "attached", timeout: 5000 });
			const his = await shown(alex, hannah, at);
			await until("alex's cursor on hannah's screen", () => cursor.locator("svg").boundingBox(), (b) => !!b && Math.abs(b.x - his.x) < 4 && Math.abs(b.y - his.y) < 4);
			expect(await cursor.innerText()).toContain("Alex");

			const hers = { x: area.x + 500, y: area.y + 600 };
			await hannah.mouse.move(hers.x, hers.y, { steps: 3 });
			const other = alex.locator("[data-presence-cursor='Hannah']");
			await other.waitFor({ state: "attached", timeout: 5000 });
			const seen = await shown(hannah, alex, hers);
			await until("hannah's cursor on alex's screen", () => other.locator("svg").boundingBox(), (b) => !!b && Math.abs(b.x - seen.x) < 4 && Math.abs(b.y - seen.y) < 4);
			expect(await other.innerText()).toContain("Hannah");

			// A jump glides over several frames instead of stepping, and comes to rest exactly where the pointer stopped.
			const frames = hannah.evaluate(
				() =>
					new Promise<{ x: number; y: number }[]>((resolve) => {
						const seen: { x: number; y: number }[] = [];
						const sample = () => {
							const box = document.querySelector("[data-presence-cursor='Alex'] svg")?.getBoundingClientRect();
							if (box) seen.push({ x: box.x, y: box.y });
							if (seen.length < 60) requestAnimationFrame(sample);
							else resolve(seen);
						};
						requestAnimationFrame(sample);
					}),
			);
			const target = { x: at.x - 260, y: at.y + 140 };
			await alex.mouse.move(target.x, target.y);
			const path = await frames;
			const end = await shown(alex, hannah, target);
			const start = path[0]!;
			const between = path.filter((p) => Math.abs(p.x - start.x) > 2 && Math.abs(p.x - end.x) > 2);
			expect(between.length).toBeGreaterThan(2);
			await until("alex's cursor at rest", () => cursor.locator("svg").boundingBox(), (b) => !!b && Math.abs(b.x - end.x) < 1 && Math.abs(b.y - end.y) < 1);

			// Panning here moves the remote cursor along with the canvas in the same frame, with no easing.
			const before = await viewOf(hannah);
			await hannah.mouse.wheel(0, 120);
			const panned = await until("hannah panned", () => viewOf(hannah), (v) => v.x !== before.x || v.y !== before.y);
			const now = await hannah.evaluate(
				() =>
					new Promise<{ x: number; y: number }>((resolve) =>
						requestAnimationFrame(() => {
							const box = document.querySelector("[data-presence-cursor='Alex'] svg")!.getBoundingClientRect();
							resolve({ x: box.x, y: box.y });
						}),
					),
			);
			const expected = toScreen(toCanvas(target, await viewOf(alex)), panned);
			expect(Math.abs(now.x - expected.x)).toBeLessThan(1);
			expect(Math.abs(now.y - expected.y)).toBeLessThan(1);
		}),
		60_000,
	);

	test(
		"the hand pans without moving blocks, ctrl+wheel zooms about the cursor, Fit brings everything into view",
		journey("canvas-pan-zoom", both, async () => {
			const free = await emptySpot(alex);
			await alex.mouse.click(free.x, free.y);
			await alex.getByRole("group", { name: "Zoom" }).getByTitle("Reset to 100%").click();
			const start = await until("alex at 100%", () => viewOf(alex), (v) => v.zoom === 1);
			const hers = await viewOf(hannah);
			await alex.keyboard.press("h");
			await until("hand mode", () => alex.locator("[data-canvas]").getAttribute("data-mode"), (m) => m === "hand");
			const placed = await layout(alex);
			// Starting on a block: with the hand that pans, it does not move the block.
			const from = await grip(byId(alex, ids.brief));
			await drag(alex, from, { x: from.x + 120, y: from.y + 80 });
			await until("panned by the drag", () => viewOf(alex), (v) => v.x === start.x + 120 && v.y === start.y + 80 && v.zoom === 1);
			// Blocks far off screen are not mounted, and the pan moved what is in view: compare each block both
			// layouts have. The block the drag started on is in all of them.
			const brief = placed.find((entry) => entry.startsWith(`${ids.brief}@`))!;
			for (const page of [alex, hannah]) {
				const after = await layout(page);
				expect(after).toContain(brief);
				const mounted = new Set(after.map((entry) => entry.split("@")[0]));
				expect(after.filter((entry) => placed.some((was) => was.startsWith(`${entry.split("@")[0]}@`)))).toEqual(placed.filter((entry) => mounted.has(entry.split("@")[0])));
			}
			// No action bar with the hand.
			expect(await alex.getByRole("toolbar", { name: "Block actions" }).count()).toBe(0);
			await alex.keyboard.press("v");
			await until("select mode", () => alex.locator("[data-canvas]").getAttribute("data-mode"), (m) => m === "select");

			// Zoom about the cursor: the canvas point under it stays put.
			const pivot = { x: 400, y: 300 };
			const panned = await viewOf(alex);
			await alex.mouse.move(area.x + pivot.x, area.y + pivot.y);
			await alex.keyboard.down("Control");
			await alex.mouse.wheel(0, -40);
			await alex.keyboard.up("Control");
			const zoomed = await until("zoomed in", () => viewOf(alex), (v) => v.zoom !== 1);
			expect(zoomed.zoom).toBeGreaterThan(1);
			// One wheel event zooms by at most 15%, however large its delta.
			expect(zoomed.zoom).toBeLessThanOrEqual(1.151);
			const under = (v: { x: number; y: number; zoom: number }) => ({ x: (pivot.x - v.x) / v.zoom, y: (pivot.y - v.y) / v.zoom });
			expect(Math.abs(under(panned).x - under(zoomed).x)).toBeLessThan(0.5);
			expect(Math.abs(under(panned).y - under(zoomed).y)).toBeLessThan(0.5);
			// Clamped at both ends.
			await alex.keyboard.down("Control");
			for (let i = 0; i < 12; i++) await alex.mouse.wheel(0, -400);
			await until("clamped at 200%", () => viewOf(alex), (v) => v.zoom === 2);
			for (let i = 0; i < 20; i++) await alex.mouse.wheel(0, 400);
			await until("clamped at 25%", () => viewOf(alex), (v) => v.zoom === 0.25);
			await alex.keyboard.up("Control");
			// A plain wheel pans.
			const small = await viewOf(alex);
			await alex.mouse.wheel(30, 50);
			await until("the wheel panned", () => viewOf(alex), (v) => v.x === small.x - 30 && v.y === small.y - 50 && v.zoom === 0.25);
			await alex.getByRole("group", { name: "Zoom" }).getByTitle("Reset to 100%").click();
			await until("back at 100%", () => viewOf(alex), (v) => v.zoom === 1);
			// Hannah's view is her own.
			expect(await viewOf(hannah)).toEqual(hers);

			await alex.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			await until(
				"Fit shows every block inside the canvas",
				() =>
					// The blocks on the canvas itself (a frame's blocks are inside it).
					alex.locator(`${TOP}:not([data-frame-member])`).evaluateAll((els) => {
						const frame = document.querySelector("[data-canvas-area]")!.getBoundingClientRect();
						return els.filter((el) => {
							const r = el.getBoundingClientRect();
							return r.left >= frame.left && r.top >= frame.top && r.right <= frame.right && r.bottom <= frame.bottom;
						}).length;
					}),
				(inside) => inside === onCanvas,
			);
			expect(await topCount(alex)).toBe(onCanvas);
		}),
		60_000,
	);

	test(
		"Edit opens the same live note in the pane beside the canvas; Esc closes it, Esc again clears the selection",
		journey("canvas-expand", both, async () => {
			await byId(alex, ids.brief).locator("h2").click();
			const bar = byId(alex, ids.brief).getByRole("toolbar", { name: "Block actions" });
			await bar.waitFor({ timeout: 5000 });
			expect(await blockActionNames(bar)).toEqual(["Edit", "Ask the agent", "Comment", "Pin", "Link to project", "Delete…"]);
			await bar.getByRole("button", { name: "Edit" }).click();
			const overlay = pane(alex);
			await overlay.waitFor({ timeout: 5000 });
			expect(await overlay.getAttribute("aria-label")).toStartWith("Note: Bulk select");
			expect(await overlay.locator(".ProseMirror").innerText()).toContain("ALEX-WAS-HERE");
			// It is the same text: typing here reaches hannah's canvas.
			await overlay.getByRole("button", { name: "Add to-do" }).click();
			// The new to-do takes the caret a frame later; typing waits for it.
			await until(
				"the caret is in the new to-do",
				() =>
					overlay.locator(".ProseMirror").evaluate((el) => {
						const item = el.querySelector("ul[data-type='taskList'] li:last-child");
						return document.activeElement === el && !!item && item.contains(getSelection()?.focusNode ?? null);
					}),
				Boolean,
			);
			await alex.keyboard.type("EXPANDED-TODO");
			await until("hannah sees what was typed in Expand", () => byId(hannah, ids.brief).innerText(), (t) => t.includes("EXPANDED-TODO"));
			await alex.keyboard.press("Escape");
			await until("Esc closed Expand", () => overlay.count(), (n) => n === 0);
			await alex.keyboard.press("Escape");
			await until("selection cleared", () => alex.locator("[data-canvas-selection-bar]").count(), (n) => n === 0);
		}),
		60_000,
	);

	test(
		"after everyone leaves and comes back the canvas is the same, and the runner holds it as files",
		journey("canvas-reload", both, async () => {
			// A block's byline says how long ago it was made ("Alex, just now", "Alex, 1m ago"): that moves on with the clock, the rest may not.
			// So does when a repository was last fetched; how many pull requests it has is read from GitHub again on each page.
			const texts = async (page: Page) =>
				(await page.locator(TOP).allInnerTexts())
					.map((t) =>
						t
							.replace(/\s+/g, " ")
							.replace(/(,|fetched) (just now|\d+\s?[a-z]+ ago)\b/g, "$1")
							// The repo block's counts come once they are read, a moment after the page.
							.replace(/\b(Pull requests|Branches)( \d+)?\b/g, "")
							.trim(),
					)
					.sort();
			await alex.getByRole("group", { name: "Zoom" }).getByTitle("Reset to 100%").click();
			await alex.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			// Fit mounts every block; the canvas only keeps what is near the view in the page.
			await until("every block is in the page", () => topCount(alex), (n) => n === onCanvas);
			const before = { layout: await layout(alex), texts: await texts(alex) };

			// The runner holds it: notes are markdown files in the workspace home, the blocks are in its metadata.
			// (A to-do list that follows a bullet list is written with the other list marker, so either is right here.)
			await until("the edited note is a file on the runner", () => runnerFiles("**/canvas/*.md"), (all) => all.some((c) => c.includes("ALEX-WAS-HERE") && c.includes("HANNAH-TOO") && /^[-*] \[ \] EXPANDED-TODO$/m.test(c)), 15_000);
			expect((await runnerFiles("**/canvas/*.md")).some((c) => c.includes("## Pasted heading"))).toBe(true);
			const moved = await posOf(alex, ids.code);
			await until(
				"the runner's metadata has the note inside its context and the block where it was left",
				runnerBlocks,
				(blocks) => blocks.some((b) => b.id === ids.questions && b.parent === ids.rules) && blocks.some((b) => b.id === ids.code && b.x === moved.x && b.y === moved.y) && blocks.some((b) => b.type === "link" && b.title === "Design doc"),
				15_000,
			);
			// Both uploads are finished image blocks there, and their bytes are files in the workspace.
			for (const name of UPLOADS) {
				const stored = (await until(`the runner's metadata has ${name}`, runnerBlocks, (blocks) => blocks.some((b) => b.type === "image" && b.title === name && !!b.file && !b.uploading), 15_000)).find((b) => b.type === "image" && b.title === name)!;
				const onDisk = [...new Glob(`**/${stored.file}`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })];
				expect(onDisk.length).toBe(1);
				expect(Buffer.from(await Bun.file(onDisk[0]!).arrayBuffer()).toString("base64")).toBe(PNG);
			}

			await hannah.goto("about:blank");
			await alex.goto("about:blank");
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector("[data-canvas][data-sync='synced'] [data-bid]", { timeout: 20_000 });
			await alex.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			await until("the same blocks at the same places", () => layout(alex), (l) => JSON.stringify(l) === JSON.stringify(before.layout));
			await until("the same text", () => texts(alex), (t) => JSON.stringify(t) === JSON.stringify(before.texts));
			for (const name of UPLOADS) await until(`${name} still loads`, () => decoded(alex, name), (w) => w > 0, 20_000);
			await hannah.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`, { waitUntil: "domcontentloaded" });
			await hannah.waitForSelector("[data-canvas][data-sync='synced'] [data-bid]", { timeout: 20_000 });
		}),
		90_000,
	);

	test(
		"a viewer's canvas is read-only and still follows along",
		journey("canvas-viewer", both, async () => {
			await setRole(e2e, "hannah", "viewer");
			await hannah.reload({ waitUntil: "domcontentloaded" });
			await hannah.waitForSelector("[data-canvas][data-sync='synced'] [data-bid]", { timeout: 20_000 });
			await until("the read-only pill", () => hannah.locator("[data-canvas-status]").innerText().catch(() => ""), (t) => t.includes("Read-only"));
			for (const tool of ["add"]) expect(await tools(hannah).locator(`[data-tool='${tool}']`).isDisabled()).toBe(true);
			// A viewer has no "New project" in the sidebar.
			expect(await hannah.locator("[aria-label='New project']").count()).toBe(0);
			// The canvas menu's Add entries are off too.
			const free = await emptySpot(hannah);
			await hannah.mouse.click(free.x, free.y, { button: "right" });
			const menu = hannah.getByRole("menu", { name: "Canvas" });
			await menu.waitFor({ timeout: 5000 });
			const entry = (command: string) => menu.getByRole("menuitem").filter({ has: hannah.locator(`[data-canvas-command='${command}']`) });
			for (const command of ["add-note", "add-link", "add-repo", "add-group", "add-tree", "upload"]) expect(await entry(command).isDisabled()).toBe(true);
			// The other commands are as before: Organize… is off, Select all and Fit to screen still work.
			expect(await entry("organize").isDisabled()).toBe(true);
			for (const command of ["select-all", "fit"]) expect(await entry(command).isDisabled()).toBe(false);
			await hannah.keyboard.press("Escape");

			// She can select and look, not move, delete, edit or resize.
			const start = await posOf(hannah, ids.thread);
			const box = await boxOf(byId(hannah, ids.thread));
			await drag(hannah, { x: box.x + 100, y: box.y + 12 }, { x: box.x + 200, y: box.y + 100 });
			expect(await posOf(hannah, ids.thread)).toEqual(start);
			expect(await selectionOf(hannah)).toEqual([ids.thread]);
			expect(await blockActionNames(byId(hannah, ids.thread).getByRole("toolbar", { name: "Block actions" }))).toEqual(["Expand", "Ask the agent"]);
			const count = await topCount(hannah);
			await hannah.keyboard.press("Delete");
			// The two clicks that would start editing a note.
			await byId(hannah, ids.brief).locator("h2").click();
			await byId(hannah, ids.brief).locator("h2").click();
			expect(await hannah.getByRole("button", { name: /^Resize from/ }).count()).toBe(0);

			// Still live: what Alex does arrives. By then her Delete and double-click would have had their effect too.
			await byId(alex, ids.thread).click({ position: { x: 100, y: 12 } });
			await alex.keyboard.press("Shift+ArrowRight");
			await until("the viewer follows", () => posOf(hannah, ids.thread), (p) => p.x === start.x + 10);
			expect(await editable(hannah, ids.brief)).toBe("false");
			expect(await topCount(hannah)).toBe(count);
			expect(await byId(alex, ids.thread).count()).toBe(1);
			expect(await posOf(alex, ids.thread)).toEqual({ x: start.x + 10, y: start.y });

			// Editor again: the tools come back.
			await setRole(e2e, "hannah", "editor");
			await hannah.reload({ waitUntil: "domcontentloaded" });
			await hannah.waitForSelector("[data-canvas][data-sync='synced'] [data-bid]", { timeout: 20_000 });
			await until("tools enabled again", () => tools(hannah).locator("[data-tool='add']").isDisabled(), (disabled) => !disabled);
			expect(await hannah.locator("[data-canvas-status]").count()).toBe(0);
		}),
		90_000,
	);
});

test("no page asked for groups of other workspaces", () => {
	expect(libraryRequests).toEqual([]);
});

test("the canvas logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
