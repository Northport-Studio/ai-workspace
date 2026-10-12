import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { organize, organizeSummary, type OrganizeItem } from "../packages/shared/src/canvas/index.ts";
import { servePreviewFixture } from "../apps/web/scripts/preview-fixture.ts";
import { type E2E, startE2E, until, addOnCanvas, blockAction } from "./harness.ts";
import { boxOf, byId, caretToEnd, drag, grip, journey, layout, newProject, openCanvas, posOf, selectionOf, toFirstBoard, TOP, topCount, viewOf, WIDE } from "./helpers.ts";

/**
 * The canvas's own tools, with two people on it: a note is written in the pane beside the canvas (never on the
 * canvas), the pane resizes and goes full screen on a narrow window, the selection bar never moves the tools,
 * "Organize…" by type and by proximity, Undo / Redo for every step, and pins.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let brief = "";
let thread = "";
// Links read their preview from this page, not the network.
let site: ReturnType<typeof servePreviewFixture>;

beforeAll(async () => {
	site = servePreviewFixture();
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex", WIDE);
	hannah = await openCanvas(e2e, "hannah", WIDE);
	brief = e2e.seeded.blocks!.brief;
	thread = e2e.seeded.blocks!.thread;
}, 120_000);
afterAll(async () => {
	await e2e?.stop();
	await site?.stop();
});

const both = () => [alex, hannah];
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFUlEQVR4nGP8z8Dwn4EIwESMolGFAGzbAhHVVrBXAAAAAElFTkSuQmCC";
const tools = (page: Page) => page.getByRole("toolbar", { name: "Canvas tools" });
const tool = (page: Page, id: string) => page.locator(`[aria-label='Canvas tools'] [data-tool='${id}']`);
const pane = (page: Page) => page.locator("[data-expand-pane] [role='dialog']");
const canvasDoc = (page: Page, id: string) => byId(page, id).locator(".ProseMirror");
const paneDoc = (page: Page) => pane(page).locator(".ProseMirror");
/** A tool's tooltip (what it would do, then its keys). */
const titleOf = (page: Page, id: string) => tool(page, id).getAttribute("data-tip");

/** The blocks on the canvas itself as "Organize…" sees them: where they are, how big they are drawn. */
async function itemsOf(page: Page): Promise<OrganizeItem[]> {
	const repos = new Map<string, string>();
	for (const file of new Glob("**/.yard/canvas/*.json").scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })) {
		try {
			const block = JSON.parse(await Bun.file(file).text()) as { id: string; type: string; repoBlockId?: string };
			if (block.type === "code" && block.repoBlockId) repos.set(block.id, block.repoBlockId);
		} catch {
			// Being written.
		}
	}
	// The blocks on the canvas itself: a frame's members move with it.
	const boxes = await page.locator(`${TOP}:not([data-frame-member])`).evaluateAll((els) =>
		els.map((el) => {
			const html = el as HTMLElement;
			return { id: html.dataset.bid!, type: html.dataset.kind!, x: parseFloat(html.style.left), y: parseFloat(html.style.top), w: parseFloat(html.style.width), h: html.offsetHeight };
		}),
	);
	return boxes.map((box) => ({ ...box, type: box.type as OrganizeItem["type"], repoBlockId: repos.get(box.id) }));
}

/** The blocks on the canvas itself with their places (a frame's blocks go where the frame goes). */
const topLayout = (page: Page) => page.locator(`${TOP}:not([data-frame-member])`).evaluateAll((els) => els.map((el) => `${el.getAttribute("data-bid")}@${(el as HTMLElement).style.left},${(el as HTMLElement).style.top}`).sort());

/** A point on the open canvas with nothing on it or near it. */
async function emptySpot(page: Page): Promise<{ x: number; y: number }> {
	const spot = await page.evaluate(() => {
		const surface = document.querySelector("[data-canvas-surface]")!;
		const frame = surface.getBoundingClientRect();
		for (let y = frame.bottom - 140; y > frame.top + 80; y -= 40) {
			for (let x = frame.right - 60; x > frame.left + 60; x -= 40) {
				if ([[0, 0], [-24, -24], [24, -24], [-24, 24], [24, 24]].every(([dx, dy]) => document.elementFromPoint(x + dx!, y + dy!) === surface)) return { x, y };
			}
		}
		return null;
	});
	if (!spot) throw new Error("no empty spot on the canvas");
	return spot;
}

/** A point on screen (as the mouse sees it) in canvas px, the way the canvas places blocks. */
const canvasPoint = (page: Page, at: { x: number; y: number }) =>
	page.evaluate(({ x, y }) => {
		const surface = document.querySelector("[data-canvas-surface]")!.getBoundingClientRect();
		const view = new DOMMatrix(getComputedStyle(document.querySelector("[data-canvas-layer]")!).transform);
		return { x: (x - surface.left - view.e) / view.a, y: (y - surface.top - view.f) / view.a };
	}, at);

const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1;

async function settle(page: Page) {
	await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

const lostPill = (page: Page) => page.locator("[data-canvas-lost]");

/** Pans the view far away from every block with the wheel, over an empty part of the canvas. */
async function panAway(page: Page) {
	const spot = await emptySpot(page);
	await page.mouse.move(spot.x, spot.y);
	await page.mouse.wheel(0, 40_000);
}

/** How many blocks are inside the canvas area on screen. */
const onScreen = (page: Page) =>
	page.evaluate((top) => {
		const area = document.querySelector("[data-canvas-area]")!.getBoundingClientRect();
		return [...document.querySelectorAll(top)].filter((el) => {
			const r = el.getBoundingClientRect();
			return r.right > area.left && r.left < area.right && r.bottom > area.top && r.top < area.bottom;
		}).length;
	}, TOP);

describe("canvas tools", () => {
	test(
		"a note is not edited on the canvas: a second click only selects, a double-click opens it in a window over the canvas, which stays open while the canvas is used and Esc and Close put away",
		journey("tools-note-pane", both, async () => {
			const heading = canvasDoc(alex, brief).locator("h2");
			await heading.click();
			expect(await selectionOf(alex)).toEqual([brief]);
			// Longer than a double-click apart: a second click, not a double-click.
			await alex.waitForTimeout(700);
			await heading.click();
			await settle(alex);
			expect(await canvasDoc(alex, brief).getAttribute("contenteditable")).toBe("false");
			expect(await pane(alex).count()).toBe(0);
			// The action bar says where a note is written.
			const bar = byId(alex, brief).getByRole("toolbar", { name: "Block actions" });
			expect(await bar.getByRole("button").first().getAttribute("aria-label")).toBe("Edit");

			// A double-click opens it in a panel over the canvas, which keeps its width.
			const canvasBox = await boxOf(alex.locator("[data-canvas-area]"));
			await heading.dblclick();
			await pane(alex).waitFor({ timeout: 5000 });
			expect(await alex.locator("[data-canvas]").getAttribute("data-expanded")).toBe("overlay");
			expect(await pane(alex).getAttribute("aria-label")).toStartWith("Note: Bulk select");
			expect(await boxOf(alex.locator("[data-canvas-area]"))).toEqual(canvasBox);
			const paneBox = await boxOf(pane(alex));
			// Inset from the canvas's edges, centred in the window (it is a window, fixed to the page), and no wider than 1100px.
			expect(paneBox.x).toBeGreaterThan(canvasBox.x);
			expect(paneBox.y).toBeGreaterThan(canvasBox.y);
			expect(paneBox.x + paneBox.width).toBeLessThan(canvasBox.x + canvasBox.width);
			expect(paneBox.y + paneBox.height).toBeLessThan(canvasBox.y + canvasBox.height);
			expect(paneBox.width).toBeLessThanOrEqual(1100);
			const viewport = alex.viewportSize()!;
			expect(Math.abs(paneBox.x + paneBox.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(2);
			// There is nothing to resize: it is not a pane beside the canvas.
			expect(await alex.getByRole("separator", { name: "Resize the expanded block" }).count()).toBe(0);
			expect(await byId(alex, brief).locator("[contenteditable='true']").count()).toBe(0);

			// Written there, it reaches the other person's canvas; the note's own Undo takes the typing back.
			await caretToEnd(alex, paneDoc(alex).locator("h2"));
			await alex.keyboard.type(" PANE-TEXT");
			await until("hannah sees what was typed in the pane", () => canvasDoc(hannah, brief).innerText(), (t) => t.includes("PANE-TEXT"));
			// Keys typed in the pane never reach the canvas: the "H" did not switch to the hand.
			expect(await alex.locator("[data-canvas]").getAttribute("data-mode")).toBe("select");
			await alex.keyboard.press("Control+z");
			await until("the note's own undo took the typing back", () => canvasDoc(hannah, brief).innerText(), (t) => !t.includes("PANE-TEXT"));
			// Nothing of it reached the canvas's own history: its Undo still names no text.
			expect(await titleOf(alex, "undo")).not.toContain("note");

			// It is a window, not modal: a press on the canvas beside it reaches the canvas and leaves the window open.
			await alex.mouse.click(canvasBox.x + 4, canvasBox.y + canvasBox.height / 2);
			await until("the press reached the canvas", () => selectionOf(alex), (ids) => ids.length === 0);
			expect(await pane(alex).count()).toBe(1);
			expect(await boxOf(alex.locator("[data-canvas-area]"))).toEqual(canvasBox);
			await pane(alex).locator("[data-expand-close]").click();
			await until("Close closed it", () => pane(alex).count(), (n) => n === 0);

			// Esc closes it too.
			await heading.dblclick();
			await pane(alex).waitFor({ timeout: 5000 });
			await alex.keyboard.press("Escape");
			await until("Esc closed it", () => pane(alex).count(), (n) => n === 0);

			// Enter on a selected note opens it as well; Close closes it.
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.waitForSelector("[data-canvas][data-sync='synced'] [data-bid]", { timeout: 20_000 });
			await byId(alex, brief).click({ position: { x: 200, y: 12 } });
			await alex.keyboard.press("Enter");
			await pane(alex).waitFor({ timeout: 5000 });
			expect(await alex.locator("[data-canvas]").getAttribute("data-expanded")).toBe("overlay");
			await pane(alex).getByRole("button", { name: "Close" }).click();
			await until("Close closed it", () => pane(alex).count(), (n) => n === 0);
		}),
		90_000,
	);

	test(
		"an expanded note and the repository explorer are windows: dragged by the header, resized from edges and corners, kept half on screen, left alone by panning, and centred again when reopened",
		journey("tools-windows", both, async () => {
			await alex.keyboard.press("Escape");
			const viewport = alex.viewportSize()!;
			const drag = async (from: { x: number; y: number }, by: { x: number; y: number }) => {
				await alex.mouse.move(from.x, from.y);
				await alex.mouse.down();
				await alex.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 4 });
				await alex.mouse.move(from.x + by.x, from.y + by.y, { steps: 4 });
				await alex.mouse.up();
			};
			const windows = [
				{ name: "the expanded note", open: () => canvasDoc(alex, brief).locator("h2").dblclick() },
				{ name: "the repository explorer", open: () => alex.locator(TOP, { hasText: "Explore & extract files" }).getByRole("button", { name: /Explore & extract files/ }).click() },
			];
			for (const { name, open } of windows) {
				await open();
				const win = pane(alex);
				await win.waitFor({ timeout: 10_000 });
				await settle(alex);
				const first = await boxOf(win);
				expect({ name, centred: Math.abs(first.x + first.width / 2 - viewport.width / 2) <= 2 }).toEqual({ name, centred: true });

				// Dragged by the header: it moves with the pointer and keeps its size.
				const handle = await boxOf(win.locator("[data-window-handle]").first());
				await drag({ x: handle.x + handle.width * 0.35, y: handle.y + handle.height / 2 }, { x: -140, y: 50 });
				const moved = await boxOf(win);
				expect({ name, moved }).toEqual({ name, moved: { ...first, x: first.x - 140, y: first.y + 50 } });

				// Resized from the bottom-right corner and from the left edge.
				const corner = await boxOf(win.locator("[data-window-edge='se']"));
				await drag({ x: corner.x + corner.width / 2, y: corner.y + corner.height / 2 }, { x: -200, y: -120 });
				const smaller = await boxOf(win);
				expect({ name, smaller }).toEqual({ name, smaller: { ...moved, width: moved.width - 200, height: moved.height - 120 } });
				const left = await boxOf(win.locator("[data-window-edge='w']"));
				await drag({ x: left.x + left.width / 2, y: left.y + left.height / 2 }, { x: 60, y: 0 });
				const narrower = await boxOf(win);
				expect({ name, narrower }).toEqual({ name, narrower: { ...smaller, x: smaller.x + 60, width: smaller.width - 60 } });

				// Panning the canvas leaves it where it is.
				const area = await boxOf(alex.locator("[data-canvas-area]"));
				await alex.mouse.move(area.x + 30, area.y + area.height - 30);
				await alex.mouse.wheel(0, 300);
				await alex.mouse.wheel(250, 0);
				await settle(alex);
				expect({ name, panned: await boxOf(win) }).toEqual({ name, panned: narrower });
				// And back, so what opened it is on screen again.
				await alex.mouse.wheel(-250, 0);
				await alex.mouse.wheel(0, -300);
				await settle(alex);

				// Thrown far off to the right and down: at least half of it stays on screen.
				const again = await boxOf(win.locator("[data-window-handle]").first());
				await drag({ x: again.x + again.width * 0.35, y: again.y + again.height / 2 }, { x: 3000, y: 2000 });
				const off = await boxOf(win);
				expect(off.x + off.width / 2).toBeLessThanOrEqual(viewport.width + 1);
				expect(off.y).toBeLessThanOrEqual(viewport.height);
				expect(Math.min(viewport.width, off.x + off.width) - off.x).toBeGreaterThanOrEqual(off.width / 2 - 1);

				// Closed and opened again: centred, at its first size.
				await alex.keyboard.press("Escape");
				await until(`${name} closed`, () => win.count(), (n) => n === 0);
				await open();
				await win.waitFor({ timeout: 10_000 });
				await settle(alex);
				expect({ name, reopened: await boxOf(win) }).toEqual({ name, reopened: first });
				await alex.keyboard.press("Escape");
				await until(`${name} closed`, () => win.count(), (n) => n === 0);
			}
			await alex.keyboard.press("Escape");
		}),
		90_000,
	);

	test(
		"the request field takes the selection bar's place: centred at the bottom, clear of the tools, the chat and the sidebar, never moving the tools, with the selection as chips, four kinds and one primary; Pin and Frame are in More, and R opens it with nothing selected",
		journey("tools-selection-bar", both, async () => {
			await alex.keyboard.press("Escape");
			const at = await boxOf(tools(alex));
			await byId(alex, thread).click({ position: { x: 100, y: 12 } });
			await byId(alex, brief).click({ position: { x: 200, y: 12 }, modifiers: ["Shift"] });
			await until("two blocks selected", () => selectionOf(alex), (ids) => ids.length === 2);
			await until("the field counts them", () => alex.locator("[data-canvas-selection-bar] [data-selection-count]").innerText().catch(() => ""), (t) => t.trim() === "2 selected");
			expect(await boxOf(tools(alex))).toEqual(at);
			// At the bottom of the canvas, centred in the room the chat and the projects panel leave, over neither of them.
			const area = await boxOf(alex.locator("[data-canvas-area]"));
			const room = await boxOf(alex.locator("[data-canvas-selection-bar]"));
			const centred = await boxOf(alex.locator("[data-canvas-selection-bar] > div"));
			expect(Math.abs(centred.x + centred.width / 2 - (room.x + room.width / 2))).toBeLessThanOrEqual(2);
			expect(area.y + area.height - (centred.y + centred.height)).toBeLessThan(40);
			const apart = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
			for (const beside of ["[data-chat-window]", "[data-sidebar='left']"]) expect({ beside, apart: apart(centred, await boxOf(alex.locator(beside).first())) }).toEqual({ beside, apart: true });
			// The field: the two blocks as chips, the four kinds with "Work now" chosen, and the one primary, whose word follows the kind.
			const field = alex.locator("[data-board-request] [data-request-field='bar']");
			expect((await field.locator("[data-request-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-request-chip")!))).sort()).toEqual([brief, thread].sort());
			expect(await field.locator("[data-request-kind]").evaluateAll((els) => els.map((el) => `${el.getAttribute("data-request-kind")}:${el.getAttribute("aria-checked")}`))).toEqual(["work:true", "spec:false", "prototype:false", "investigate:false", "chat:false"]);
			expect((await field.locator("[data-request-submit] button").innerText()).trim()).toBe("Start work");
			for (const [kind, word] of [["spec", "Write spec"], ["prototype", "Build prototype"], ["investigate", "Investigate"], ["work", "Start work"]] as const) {
				await field.locator(`[data-request-kind='${kind}']`).click();
				await until(`the button says ${word}`, async () => (await field.locator("[data-request-submit] button").innerText()).trim(), (t) => t === word);
			}
			// Nothing is sent without words.
			expect(await field.locator("[data-request-submit] button").isDisabled()).toBe(true);
			await field.locator("[data-request-edit-context] button").waitFor();
			// A chip's × takes its block out of the selection.
			await field.locator(`[data-request-chip='${thread}']`).getByRole("button").click();
			await until("the thread is not selected any more", () => selectionOf(alex), (ids) => ids.join() === brief);
			await byId(alex, thread).click({ position: { x: 100, y: 12 }, modifiers: ["Shift"] });
			await until("two blocks selected again", () => selectionOf(alex), (ids) => ids.length === 2);
			// Pin, and putting several blocks in a frame (as Ctrl+G does), are in the "More" menu over the field.
			await alex.locator("[data-canvas-selection-bar] [data-selection-more]").click();
			const more = alex.getByRole("menu", { name: "More for the selection" });
			await more.waitFor({ timeout: 5000 });
			const entries = await more.locator("[data-selection-action]").evaluateAll((els) => els.map((el) => el.getAttribute("data-selection-action")));
			expect(entries[0]).toBe("pin");
			expect(entries).toContain("frame");
			expect(await alex.locator("[data-canvas-selection-bar]").getByRole("button", { name: /^(Pin|Create spec|Prototype)$/ }).count()).toBe(0);
			await alex.keyboard.press("Escape");
			await more.waitFor({ state: "detached", timeout: 5000 });
			// The toolbar row above the canvas: cursor mode at its left, zoom at its right.
			const modeBox = await boxOf(alex.getByRole("radiogroup", { name: "Cursor mode" }));
			expect(modeBox.x + modeBox.width / 2).toBeLessThan(area.x + area.width / 2);
			expect(modeBox.y + modeBox.height).toBeLessThanOrEqual(area.y);
			const zoomBox = await boxOf(alex.locator("[data-canvas-zoom]"));
			expect(zoomBox.x + zoomBox.width).toBeGreaterThan(area.x + area.width - 20);
			expect(zoomBox.y + zoomBox.height).toBeLessThanOrEqual(area.y);
			// "Ask in chat" with no words: the board chat opens with the two blocks as its context and the focus in its composer.
			await field.locator("[data-request-kind='chat']").click();
			await until("the button says Ask in chat", async () => (await field.locator("[data-request-submit] button").innerText()).trim(), (t) => t === "Ask in chat");
			await field.locator("[data-request-submit] button").click();
			const chat = alex.locator("[data-chat-window='open']");
			await until("the chat has both blocks as context", () => chat.locator("[data-context-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-context-chip")!).sort().join()), (ids) => ids === [brief, thread].sort().join());
			await until("the composer has the focus", () => alex.evaluate(() => document.activeElement?.getAttribute("aria-label")), (label) => label === "Message");
			expect((await selectionOf(alex)).length).toBe(2);
			await alex.locator("[data-canvas]").first().focus();
			await alex.keyboard.press("Escape");
			await until("nothing selected", () => selectionOf(alex), (ids) => ids.length === 0);
			await alex.locator("[data-canvas-selection-bar]").waitFor({ state: "detached", timeout: 5000 });
			// "R" opens the field with nothing selected: no chips, and a way to put it away again.
			await alex.keyboard.press("r");
			await field.waitFor({ timeout: 5000 });
			expect(await field.locator("[data-request-chip]").count()).toBe(0);
			expect(await alex.locator("[data-canvas-selection-bar] [data-selection-more]").count()).toBe(0);
			await until("the text has the focus", () => field.locator("[data-request-text]").evaluate((el) => el === document.activeElement), Boolean, 5000);
			await field.getByRole("button", { name: "Close" }).click();
			await alex.locator("[data-canvas-selection-bar]").waitFor({ state: "detached", timeout: 5000 });

			// On a narrow window it is still inside the board's width, under the toolbar row; the tools stay where they are.
			const narrow = await openCanvas(e2e, "alex", { width: 560, height: 860 });
			try {
				// The chat would float over most of so narrow a board: minimised (a small window starts so), as a person would.
				const narrowChat = narrow.locator("[data-chat-window='open']");
				if (await narrowChat.count()) await narrowChat.getByRole("button", { name: "Minimise chat" }).click();
				const corner = await boxOf(tools(narrow));
				await byId(narrow, brief).click({ position: { x: 200, y: 12 } });
				await until("selected", () => selectionOf(narrow), (ids) => ids.length === 1);
				// Under 640px it is one line under the board (the count, "More", "Ask for something"), which opens the field.
				const bar = narrow.locator("[data-canvas-selection-bar='docked'][data-board-request='closed']");
				await bar.waitFor({ timeout: 5000 });
				await bar.locator("[data-request-open]").waitFor();
				expect(await boxOf(tools(narrow))).toEqual(corner);
				const box = await boxOf(bar);
				const narrowArea = await boxOf(narrow.locator("[data-canvas-area]"));
				expect(box.y).toBeGreaterThanOrEqual(corner.y + corner.height);
				expect(box.x).toBeGreaterThanOrEqual(narrowArea.x);
				expect(box.x + box.width).toBeLessThanOrEqual(narrowArea.x + narrowArea.width);
				await narrow.keyboard.press("Escape");
				expect(await boxOf(tools(narrow))).toEqual(corner);
			} finally {
				await narrow.context().close();
			}
		}),
		90_000,
	);

	test(
		"Organize… by type puts each kind in a grid of its own, for both people, and one Undo puts everything back",
		journey("tools-organize-type", both, async () => {
			await alex.keyboard.press("Escape");
			const before = await topLayout(alex);
			const items = await itemsOf(alex);
			const plan = organize(items, { mode: "type" });
			expect(plan.moves.length).toBeGreaterThan(0);

			await tool(alex, "organize").click();
			const dialog = alex.locator("[data-dialog='organize']");
			await dialog.waitFor({ timeout: 5000 });
			expect(await dialog.getByRole("radio", { name: /By type/ }).getAttribute("aria-checked")).toBe("true");
			expect(await dialog.locator("[data-organize-summary]").innerText()).toBe(organizeSummary(plan, "type"));
			expect(await dialog.locator("[data-organize-preview='after'] rect").count()).toBe(items.length);
			// Cancel moves nothing.
			await dialog.getByRole("button", { name: "Cancel" }).click();
			await dialog.waitFor({ state: "detached", timeout: 5000 });
			expect(await topLayout(alex)).toEqual(before);

			await tool(alex, "organize").click();
			await dialog.getByRole("button", { name: `Organize ${plan.moves.length} blocks` }).click();
			const want = plan.after.map((rect) => `${rect.id}@${rect.x}px,${rect.y}px`).sort();
			for (const page of both()) await until("every block where the plan put it", () => topLayout(page), (got) => JSON.stringify(got) === JSON.stringify(want));
			// Blocks inside the frame stayed inside it, and moved with it.
			expect(await alex.locator("[data-frame-member]").count()).toBeGreaterThan(0);
			expect(await titleOf(alex, "undo")).toStartWith("Undo organize");

			await tool(alex, "undo").click();
			for (const page of both()) await until("one undo put everything back", () => topLayout(page), (got) => JSON.stringify(got) === JSON.stringify(before));
			expect(await titleOf(alex, "redo")).toStartWith("Redo organize");
			await tool(alex, "redo").click();
			for (const page of both()) await until("redo organized again", () => topLayout(page), (got) => JSON.stringify(got) === JSON.stringify(want));
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("and back once more", () => topLayout(page), (got) => JSON.stringify(got) === JSON.stringify(before));
		}),
		90_000,
	);

	test(
		"Organize… by proximity from the canvas menu tidies each island where it is and collects the loose blocks",
		journey("tools-organize-proximity", both, async () => {
			// Two blocks pulled far away from everything: one of them alone, loose.
			const start = await posOf(alex, thread);
			const handle = await grip(byId(alex, thread));
			const spot = await emptySpot(alex);
			await drag(alex, handle, { x: spot.x, y: spot.y });
			await until("moved off on its own", () => posOf(alex, thread), (p) => p.x !== start.x || p.y !== start.y);
			const before = await topLayout(alex);
			const items = await itemsOf(alex);
			const plan = organize(items, { mode: "proximity", distance: 120 });
			expect(plan.loose).toBeGreaterThan(0);

			const free = await emptySpot(alex);
			await alex.mouse.click(free.x, free.y, { button: "right" });
			const menu = alex.getByRole("menu", { name: "Canvas" });
			await menu.waitFor({ timeout: 5000 });
			// The same Add entries as the toolbar's Add menu, in the same order.
			expect(await menu.getByRole("menuitem").evaluateAll((items) => items.map((item) => (item.querySelector("[data-canvas-command]")?.firstChild?.textContent ?? item.textContent ?? "").trim()))).toEqual(["Note", "Upload files…", "Link…", "Repository…", "Frame", "Tree", "Spec", "Flow…", "Cron monitor…", "Insight…", "Environment…", "Organize…", expect.stringMatching(/^Undo move/), expect.stringMatching(/^Redo/), "Select all", "Fit to screen"]);
			await menu.getByRole("menuitem", { name: "Organize…" }).click();
			const dialog = alex.locator("[data-dialog='organize']");
			await dialog.getByRole("radio", { name: /By proximity/ }).click();
			await until("the summary counts the islands", () => dialog.locator("[data-organize-summary]").innerText(), (t) => t === organizeSummary(plan, "proximity"));
			expect(await dialog.locator("[data-organize-distance]").count()).toBe(1);
			await dialog.getByRole("button", { name: /^Organize \d+ blocks?$/ }).click();
			const want = plan.after.map((rect) => `${rect.id}@${rect.x}px,${rect.y}px`).sort();
			for (const page of both()) await until("islands tidied in place, loose blocks collected", () => topLayout(page), (got) => JSON.stringify(got) === JSON.stringify(want));

			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("one undo put everything back", () => topLayout(page), (got) => JSON.stringify(got) === JSON.stringify(before));
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("and the move before it", () => posOf(page, thread), (p) => p.x === start.x && p.y === start.y);
		}),
		90_000,
	);

	test(
		"the canvas menu adds a note and uploads a file where it was opened, and the toolbar still picks a free place",
		journey("tools-menu-add-here", both, async () => {
			await alex.keyboard.press("Escape");
			const menu = alex.getByRole("menu", { name: "Canvas" });

			// A note, its top-left corner where the right-click was.
			const count = await topCount(alex);
			const first = await emptySpot(alex);
			const wantNote = await canvasPoint(alex, first);
			await alex.mouse.click(first.x, first.y, { button: "right" });
			await menu.waitFor({ timeout: 5000 });
			await menu.locator("[data-canvas-command='add-note']").click();
			await until("a new note", () => topCount(hannah), (n) => n === count + 1);
			const note = (await selectionOf(alex))[0]!;
			expect(near(await posOf(alex, note), wantNote)).toBe(true);
			await until("hannah sees it there", () => posOf(hannah, note), (p) => near(p, wantNote));
			await alex.keyboard.press("Escape");
			await alex.locator("[data-canvas]").focus();

			// A file, chosen through the menu: the image block starts at that point.
			const second = await emptySpot(alex);
			const wantImage = await canvasPoint(alex, second);
			await alex.mouse.click(second.x, second.y, { button: "right" });
			await menu.waitFor({ timeout: 5000 });
			const chooser = alex.waitForEvent("filechooser");
			await menu.locator("[data-canvas-command='upload']").click();
			await (await chooser).setFiles({ name: "here.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") });
			const image = alex.locator(TOP, { has: alex.locator('img[alt="here.png"]') });
			await until("the image block", () => image.count(), (n) => n === 1, 20_000);
			const imageId = (await image.getAttribute("data-bid"))!;
			expect(near(await posOf(alex, imageId), wantImage)).toBe(true);
			expect(await titleOf(alex, "undo")).toStartWith("Undo upload");

			// The toolbar is unchanged: its note goes to a free place in view, not where the menu was.
			await addOnCanvas(tools(alex), "Note");
			await until("the toolbar's note", () => topCount(alex), (n) => n === count + 3);
			const toolbarNote = (await selectionOf(alex))[0]!;
			const at = await posOf(alex, toolbarNote);
			expect(near(at, wantImage) || near(at, wantNote)).toBe(false);
			await alex.keyboard.press("Escape");

			// Back as it was.
			await alex.locator("[data-canvas]").focus();
			for (let i = 0; i < 3; i++) await alex.keyboard.press("Control+z");
			for (const page of both()) await until("all three undone", () => topCount(page), (n) => n === count);
		}),
		90_000,
	);

	test(
		"the canvas menu's group, link, repository and files land where it was opened, also after a zoom; a cancel adds nothing and leaves the toolbar as it was",
		journey("tools-menu-add-flows", both, async () => {
			await alex.keyboard.press("Escape");
			const menu = alex.getByRole("menu", { name: "Canvas" });
			const count = await topCount(alex);
			const openMenu = async (at: { x: number; y: number }) => {
				await alex.mouse.click(at.x, at.y, { button: "right" });
				await menu.waitFor({ timeout: 5000 });
			};

			// A frame, at the point and straight into its name. Its name field keeps the browser's own menu.
			const g = await emptySpot(alex);
			const wantGroup = await canvasPoint(alex, g);
			await openMenu(g);
			await menu.locator("[data-canvas-command='add-group']").click();
			const name = alex.getByRole("textbox", { name: "Frame name" });
			await name.waitFor({ timeout: 5000 });
			const group = (await selectionOf(alex))[0]!;
			expect(near(await posOf(alex, group), wantGroup)).toBe(true);
			// (By its left end: the open chat may lie over the rest of it.)
			await name.click({ button: "right", position: { x: 12, y: 8 } });
			await settle(alex);
			expect(await menu.count()).toBe(0);
			await name.press("Escape");
			await until("the name field closed", () => name.count(), (n) => n === 0);
			await alex.keyboard.press("Escape");

			// A note right beside a block's corner (20px off) is nudged in 28px steps until no corner is within 24px: twice. (Adding the group
			// brought it into view, so the point is worked out from where it is now.)
			const corner = await posOf(alex, group);
			const beside = await alex.evaluate(({ x, y }) => {
				const surface = document.querySelector("[data-canvas-surface]")!.getBoundingClientRect();
				const view = new DOMMatrix(getComputedStyle(document.querySelector("[data-canvas-layer]")!).transform);
				return { x: Math.round(surface.left + view.e + x * view.a), y: Math.round(surface.top + view.f + y * view.a) };
			}, { x: corner.x - 20, y: corner.y - 20 });
			const wantBeside = await canvasPoint(alex, beside);
			expect(await alex.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.matches("[data-canvas-surface]"), beside)).toBe(true);
			await openMenu(beside);
			await menu.locator("[data-canvas-command='add-note']").click();
			await until("the nudged note", () => topCount(alex), (n) => n === count + 2);
			const nudged = (await selectionOf(alex))[0]!;
			expect(near(await posOf(alex, nudged), { x: wantBeside.x + 56, y: wantBeside.y + 56 })).toBe(true);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-canvas]").focus();

			// A link: Cancel adds nothing, and the toolbar's next block goes to a free place, not to that point.
			const l = await emptySpot(alex);
			const wantLink = await canvasPoint(alex, l);
			await openMenu(l);
			await menu.locator("[data-canvas-command='add-link']").click();
			const dialog = alex.getByRole("dialog", { name: "Add a link" });
			await dialog.waitFor({ timeout: 5000 });
			await dialog.getByRole("button", { name: "Cancel" }).click();
			await dialog.waitFor({ state: "detached", timeout: 5000 });
			expect(await topCount(alex)).toBe(count + 2);
			await addOnCanvas(tools(alex), "Link");
			await dialog.waitFor({ timeout: 5000 });
			await alex.locator("input[name='link-url']").fill(`${site.url}/article?toolbar`);
			await dialog.getByRole("button", { name: "Add link" }).click();
			await until("the toolbar's link", () => topCount(alex), (n) => n === count + 3);
			expect(near(await posOf(alex, (await selectionOf(alex))[0]!), wantLink)).toBe(false);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-canvas]").focus();
			// Submitted, it is at the point.
			await openMenu(l);
			await menu.locator("[data-canvas-command='add-link']").click();
			await dialog.waitFor({ timeout: 5000 });
			await alex.locator("input[name='link-url']").fill(`${site.url}/article?here`);
			await dialog.getByRole("button", { name: "Add link" }).click();
			await until("the menu's link", () => topCount(alex), (n) => n === count + 4);
			expect(near(await posOf(alex, (await selectionOf(alex))[0]!), wantLink)).toBe(true);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-canvas]").focus();

			// A repository: the picker opens at the point, and the block goes there.
			const r = await emptySpot(alex);
			const wantRepo = await canvasPoint(alex, r);
			await openMenu(r);
			await menu.locator("[data-canvas-command='add-repo']").click();
			const picker = alex.getByRole("dialog", { name: "Add a repository" });
			await picker.waitFor({ timeout: 5000 });
			const box = await boxOf(picker);
			// From the point, or as near it as the window's right edge lets it be.
			const right = alex.viewportSize()!.width;
			expect(Math.abs(box.x - r.x) < 40 || (box.x < r.x && box.x + box.width > right - 24)).toBe(true);
			// Below the point, or above it where there is no room below.
			expect(Math.min(Math.abs(box.y - r.y), Math.abs(box.y + box.height - r.y))).toBeLessThan(40);
			const free = picker.getByRole("option").filter({ hasNotText: "On the board" }).first();
			await free.waitFor({ timeout: 10_000 });
			const slug = (await free.innerText()).match(/[\w-]+\/[\w-]+/)![0];
			await free.click();
			await picker.waitFor({ state: "detached", timeout: 10_000 });
			const repoBlock = alex.locator(TOP, { hasText: "Repository" }).filter({ hasText: slug }).first();
			await repoBlock.waitFor({ timeout: 10_000 });
			const repoId = (await repoBlock.getAttribute("data-bid"))!;
			expect(near(await posOf(alex, repoId), wantRepo)).toBe(true);
			expect(await topCount(alex)).toBe(count + 5);
			await alex.keyboard.press("Escape");
			// Asked for again from the menu, it is shown, not added twice.
			await openMenu(await emptySpot(alex));
			await menu.locator("[data-canvas-command='add-repo']").click();
			await picker.waitFor({ timeout: 5000 });
			await picker.getByRole("option", { name: new RegExp(slug) }).click();
			await picker.waitFor({ state: "detached", timeout: 5000 });
			expect(await selectionOf(alex)).toEqual([repoId]);
			expect(await topCount(alex)).toBe(count + 5);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-canvas]").focus();

			// Two files, and a zoom while the file chooser is open: they still start at the right-clicked point, 28px apart.
			const f = await emptySpot(alex);
			const wantFiles = await canvasPoint(alex, f);
			await openMenu(f);
			const chooser = alex.waitForEvent("filechooser");
			await menu.locator("[data-canvas-command='upload']").click();
			const picked = await chooser;
			const before = await viewOf(alex);
			await alex.mouse.move(f.x - 300, f.y - 200);
			await alex.keyboard.down("Control");
			await alex.mouse.wheel(0, -40);
			await alex.keyboard.up("Control");
			await until("zoomed", () => viewOf(alex), (v) => v.zoom !== before.zoom);
			await picked.setFiles([
				{ name: "one.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") },
				{ name: "two.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") },
			]);
			const imageOf = (file: string) => alex.locator(TOP, { has: alex.locator(`img[alt="${file}"]`) });
			for (const file of ["one.png", "two.png"]) await until(file, () => imageOf(file).count(), (n) => n === 1, 20_000);
			const one = (await imageOf("one.png").getAttribute("data-bid"))!;
			const two = (await imageOf("two.png").getAttribute("data-bid"))!;
			expect(near(await posOf(alex, one), wantFiles)).toBe(true);
			expect(near(await posOf(alex, two), { x: wantFiles.x + 28, y: wantFiles.y + 28 })).toBe(true);
			for (const page of both()) await until("both images for both", () => topCount(page), (n) => n === count + 7);
			// One Undo takes both.
			expect(await titleOf(alex, "undo")).toStartWith("Undo upload");
			await alex.locator("[data-canvas]").focus();
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("one undo took both images", () => topCount(page), (n) => n === count + 5);
			await alex.getByRole("group", { name: "Zoom" }).getByTitle("Reset to 100%").click();

			// Back as it was: the repository, two links, the note and the group.
			await alex.locator("[data-canvas]").focus();
			for (let i = 0; i < 5; i++) await alex.keyboard.press("Control+z");
			for (const page of both()) await until("all undone", () => topCount(page), (n) => n === count);
		}),
		120_000,
	);

	test(
		"Undo and Redo, by the toolbar's buttons and by the keys: a move, an add, a delete and an upload",
		journey("tools-undo-redo", both, async () => {
			await alex.keyboard.press("Escape");
			// The repository the last test added (and took away) brought another part of the board into view: everything in view again.
			await alex.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			// A move: the buttons name it.
			const start = await posOf(alex, thread);
			const handle = await grip(byId(alex, thread));
			await drag(alex, handle, { x: handle.x + 60, y: handle.y + 30 });
			// In canvas units: Organize… zoomed the view to fit.
			const moved = await until("moved", () => posOf(alex, thread), (p) => p.x > start.x && p.y > start.y);
			await until("hannah sees the move", () => posOf(hannah, thread), (p) => p.x === moved.x && p.y === moved.y);
			expect(await titleOf(alex, "undo")).toStartWith("Undo move");
			await tool(alex, "undo").click();
			for (const page of both()) await until("undone", () => posOf(page, thread), (p) => p.x === start.x && p.y === start.y);
			expect(await titleOf(alex, "redo")).toStartWith("Redo move");
			await tool(alex, "redo").click();
			for (const page of both()) await until("redone", () => posOf(page, thread), (p) => p.x === moved.x && p.y === moved.y);
			expect(await tool(alex, "redo").isDisabled()).toBe(true);
			await alex.locator("[data-canvas]").focus();
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("Ctrl+Z", () => posOf(page, thread), (p) => p.x === start.x && p.y === start.y);
			await alex.keyboard.press("Control+y");
			for (const page of both()) await until("Ctrl+Y", () => posOf(page, thread), (p) => p.x === moved.x && p.y === moved.y);

			// An add, then a delete.
			const count = await topCount(alex);
			await addOnCanvas(tools(alex), "Note");
			await until("a new note", () => topCount(hannah), (n) => n === count + 1);
			const added = (await selectionOf(alex))[0]!;
			expect(await titleOf(alex, "undo")).toStartWith("Undo add note");
			// A new note opens to be written in: Escape closes it, and leaves it selected.
			await pane(alex).waitFor({ timeout: 5000 });
			await alex.keyboard.press("Escape");
			await until("the pane closed", () => pane(alex).count(), (n) => n === 0);
			await alex.keyboard.press("Delete");
			await alex.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
			await until("deleted", () => topCount(hannah), (n) => n === count);
			expect(await titleOf(alex, "undo")).toStartWith("Undo delete");
			await tool(alex, "undo").click();
			for (const page of both()) await until("the delete undone", () => byId(page, added).count(), (n) => n === 1);
			await tool(alex, "undo").click();
			for (const page of both()) await until("the add undone", () => topCount(page), (n) => n === count);
			await alex.locator("[data-canvas]").focus();
			await alex.keyboard.press("Control+Shift+z");
			for (const page of both()) await until("the add redone, the same block", () => byId(page, added).count(), (n) => n === 1);
			await alex.keyboard.press("Control+Shift+z");
			for (const page of both()) await until("the delete redone", () => byId(page, added).count(), (n) => n === 0);

			// An upload: Undo takes the block away (the file stays on disk), Redo brings it back with its picture.
			const chooser = alex.waitForEvent("filechooser");
			await addOnCanvas(tools(alex), "Upload");
			await (await chooser).setFiles({ name: "undone.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") });
			const image = (page: Page) => page.locator(`${TOP} img[alt="undone.png"]`);
			const loaded = (page: Page) => image(page).evaluate((el) => (el as HTMLImageElement).naturalWidth).catch(() => 0);
			for (const page of both()) await until("the picture shows", () => loaded(page), (w) => w > 0, 20_000);
			expect(await titleOf(alex, "undo")).toStartWith("Undo upload");
			await tool(alex, "undo").click();
			for (const page of both()) await until("the upload undone", () => image(page).count(), (n) => n === 0);
			const onDisk = [...new Glob("**/uploads/*undone*.png").scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })];
			expect(onDisk.length).toBe(1);
			await tool(alex, "redo").click();
			for (const page of both()) await until("the upload redone, picture and all", () => loaded(page), (w) => w > 0, 20_000);
			await tool(alex, "undo").click();
			for (const page of both()) await until("and undone again", () => image(page).count(), (n) => n === 0);
		}),
		120_000,
	);

	test(
		"a pinned block shows its pin for everyone, counts in the chat's context, survives a reload, and Unpin is undoable",
		journey("tools-pin", both, async () => {
			await alex.keyboard.press("Escape");
			await byId(alex, thread).click({ position: { x: 100, y: 12 } });
			const bar = byId(alex, thread).getByRole("toolbar", { name: "Block actions" });
			await blockAction(bar, "Pin");
			for (const page of both()) await until("the pin shows", () => byId(page, thread).locator("[data-pin-marker]").count(), (n) => n === 1);
			expect(await titleOf(alex, "undo")).toStartWith("Undo pin");
			// The frame itself says so, selected or not: a striped border around it. The selection's "More" menu now offers to unpin it.
			for (const page of both()) expect(await byId(page, thread).locator("[data-pin-border]").count()).toBe(1);
			await alex.locator("[data-canvas-selection-bar] [data-selection-more]").click();
			expect((await alex.locator("[data-selection-action='pin']").innerText()).trim()).toBe("Unpin");
			await alex.keyboard.press("Escape");
			await alex.locator("[data-selection-action='pin']").waitFor({ state: "detached", timeout: 5000 });
			await alex.locator("[data-canvas]").first().focus();
			await alex.keyboard.press("Escape");
			// The chat gets out of the way of what has focus under it (an earlier journey's): open again, it shows its context.
			const chat = alex.locator("[data-chat-window]");
			if ((await chat.getAttribute("data-chat-window")) === "minimised") await chat.getByRole("button", { name: "Open chat" }).click();
			await until("the chat's context counts it", () => alex.locator("[data-context-empty]").innerText().catch(() => ""), (t) => t.includes("1 pinned. Select blocks to add more."));

			await hannah.reload({ waitUntil: "domcontentloaded" });
			await hannah.waitForSelector("[data-canvas][data-sync='synced'] [data-bid]", { timeout: 20_000 });
			await until("still pinned after a reload", () => byId(hannah, thread).locator("[data-pin-marker]").count(), (n) => n === 1);
			await until("and on the runner", async () => {
				for (const file of new Glob("**/.yard/canvas/*.json").scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })) {
					const text = await Bun.file(file).text().catch(() => "");
					try {
						const block = JSON.parse(text) as { id?: string; pinned?: boolean };
						if (block.id === thread && block.pinned === true) return true;
					} catch {
						// Being written.
					}
				}
				return false;
			}, Boolean, 15_000);

			// A new project starts on Home, whose request field has what is always included as a chip.
			await newProject(alex);
			await until("the field names the pinned block", () => alex.locator("[data-view='home'] [data-request-field] [data-request-chip][data-pinned]").allInnerTexts(), (chips) => chips.length === 1 && chips[0]!.includes("Support thread"), 15_000);
			await toFirstBoard(alex);

			await byId(alex, thread).click({ position: { x: 100, y: 12 } });
			await blockAction(byId(alex, thread).getByRole("toolbar", { name: "Block actions" }), "Unpin");
			for (const page of both()) await until("unpinned", () => byId(page, thread).locator("[data-pin-marker]").count(), (n) => n === 0);
			await tool(alex, "undo").click();
			for (const page of both()) await until("undo pinned it again", () => byId(page, thread).locator("[data-pin-marker]").count(), (n) => n === 1);
			await tool(alex, "redo").click();
			for (const page of both()) await until("and redo unpinned it", () => byId(page, thread).locator("[data-pin-marker]").count(), (n) => n === 0);
			await alex.keyboard.press("Escape");
		}),
		90_000,
	);

	test(
		"the tools are a row above the canvas, each tooltip names its keys, and the keys work on the canvas but not while typing",
		journey("tools-hotkeys", both, async () => {
			await alex.keyboard.press("Escape");
			// A row, in this order, every tooltip of a tool that has keys naming them.
			const ids = await tools(alex).locator("[data-tool]").evaluateAll((els) => els.map((el) => el.getAttribute("data-tool")));
			// "Show who made what" is there because the seeded canvas has blocks from several people.
			expect(ids).toEqual(["add", "undo", "redo", "organize", "owners", "settings"]);
			expect(await tools(alex).getAttribute("aria-orientation")).toBeNull();
			const first = await boxOf(tool(alex, "add"));
			const last = await boxOf(tool(alex, "settings"));
			expect(Math.abs(first.y - last.y)).toBeLessThanOrEqual(1);
			expect(last.x).toBeGreaterThan(first.x);
			const area = await boxOf(alex.locator("[data-canvas-area]"));
			expect(last.y + last.height).toBeLessThanOrEqual(area.y);
			expect(area.y - (first.y + first.height)).toBeLessThan(40);
			for (const id of ids) expect({ id, tip: await titleOf(alex, id!) }).toEqual({ id, tip: expect.stringMatching(/ \(.+\)$/) });
			expect(await titleOf(alex, "add")).toEndWith("(Shift A)");
			await tool(alex, "add").hover();
			await until("the Add tooltip shows", () => alex.locator("#yard-tooltip").evaluate((el) => ((el as HTMLElement).hidden ? "" : (el.textContent ?? ""))), (t) => t.includes("Add a note"), 5000);
			await alex.mouse.move(area.x + area.width / 2, area.y + 20);

			// The Add menu: one tile per kind of thing a board holds, each with a sentence, and the smaller ways in under them.
			await tool(alex, "add").click();
			const addMenu = alex.locator("[data-add-menu]");
			await addMenu.waitFor({ timeout: 5000 });
			const tiles = await addMenu.locator("[data-add-tile]").evaluateAll((els) => els.map((el) => ({ kind: el.getAttribute("data-add-tile"), words: (el.textContent ?? "").trim().split(/\s+/).length })));
			expect(tiles.map((tile) => tile.kind)).toEqual(expect.arrayContaining(["note", "repo", "spec", "monitor"]));
			expect(tiles.map((tile) => tile.kind).indexOf("note")).toBe(0);
			// Every tile says what it is: a name and a sentence.
			for (const tile of tiles) expect({ kind: tile.kind, said: tile.words > 6 }).toEqual({ kind: tile.kind, said: true });
			expect(await addMenu.locator("[data-add]").evaluateAll((els) => els.map((el) => el.getAttribute("data-add")))).toEqual(expect.arrayContaining(["note", "upload", "link", "repo", "spec", "flow", "cron", "environment", "group", "tree"]));
			// Upload files… opens the file chooser; Link… the link dialog.
			const chooser = alex.waitForEvent("filechooser", { timeout: 5000 });
			await addMenu.locator("[data-add='upload']").click();
			await chooser;
			await addOnCanvas(tools(alex), "Link");
			const linkDialog = alex.getByRole("dialog", { name: "Add a link" });
			await linkDialog.waitFor({ timeout: 5000 });
			await linkDialog.getByRole("button", { name: "Cancel" }).click();
			await linkDialog.waitFor({ state: "detached", timeout: 5000 });

			const free = await emptySpot(alex);
			await alex.mouse.click(free.x, free.y);
			// Shift+A: the Add menu.
			await alex.keyboard.press("Shift+A");
			const add = alex.locator("[data-add-menu]");
			await add.waitFor({ timeout: 5000 });
			await alex.keyboard.press("Escape");
			await add.waitFor({ state: "detached", timeout: 5000 });
			// Shift+R: the repository picker.
			await alex.mouse.click(free.x, free.y);
			await alex.keyboard.press("Shift+R");
			const repos = alex.getByRole("dialog", { name: "Add a repository" });
			await repos.waitFor({ timeout: 5000 });
			await alex.keyboard.press("Escape");
			await repos.waitFor({ state: "detached", timeout: 5000 });
			// ?: the shortcut sheet, listing what the canvas has.
			await alex.mouse.click(free.x, free.y);
			await alex.keyboard.press("?");
			const sheet = alex.locator("[data-dialog='shortcuts']");
			await sheet.waitFor({ timeout: 5000 });
			expect(await sheet.innerText()).toContain("Add a note");
			await alex.keyboard.press("Escape");
			await sheet.waitFor({ state: "detached", timeout: 5000 });
			// N: a new note, for both people; one Undo takes it away.
			await alex.mouse.click(free.x, free.y);
			const count = await topCount(alex);
			await alex.keyboard.press("n");
			for (const page of both()) await until("a new note", () => topCount(page), (n) => n === count + 1);
			await tool(alex, "undo").click();
			for (const page of both()) await until("undone", () => topCount(page), (n) => n === count);

			// While typing in a note none of them does anything. (N panned to the note it made: Fit brings the brief back.)
			await alex.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			await canvasDoc(alex, brief).locator("h2").dblclick();
			await pane(alex).waitFor({ timeout: 5000 });
			await caretToEnd(alex, paneDoc(alex).locator("h2"));
			await alex.keyboard.type("N?");
			await alex.keyboard.press("Shift+A");
			await alex.keyboard.press("Shift+R");
			await until("typed into the note", () => paneDoc(alex).locator("h2").innerText(), (t) => t.endsWith("N?AR"));
			expect(await topCount(alex)).toBe(count);
			expect(await sheet.count()).toBe(0);
			expect(await add.count()).toBe(0);
			expect(await repos.count()).toBe(0);
			for (let i = 0; i < 4; i++) await alex.keyboard.press("Backspace");
			await until("the typing is gone again", () => canvasDoc(hannah, brief).locator("h2").innerText(), (t) => !t.includes("N?AR"));
			await alex.keyboard.press("Escape");
			await until("the pane closed", () => pane(alex).count(), (n) => n === 0);
		}),
		90_000,
	);

	test(
		"canvas settings: the grid can be hidden, and the choice follows the account to a reload",
		journey("tools-settings", both, async () => {
			await alex.keyboard.press("Escape");
			const surface = alex.locator("[data-canvas-surface]");
			const dotted = () => surface.evaluate((el) => el.classList.contains("canvas-dots"));
			expect(await dotted()).toBe(true);
			await tool(alex, "settings").click();
			const settings = alex.locator("[data-canvas-settings]");
			await settings.waitFor({ timeout: 5000 });
			expect(await settings.getByRole("switch", { name: "Snap to blocks" }).getAttribute("aria-checked")).toBe("true");
			await settings.getByRole("switch", { name: "Grid", exact: true }).click();
			await until("the grid is gone", dotted, (on) => !on);
			await alex.keyboard.press("Escape");
			// Saved with the account: a reload keeps it.
			await until("saved", async () => {
				await alex.reload({ waitUntil: "domcontentloaded" });
				await alex.waitForSelector("[data-canvas][data-sync='synced'] [data-bid]", { timeout: 20_000 });
				return dotted();
			}, (on) => !on, 20_000);
			await tool(alex, "settings").click();
			await settings.getByRole("switch", { name: "Grid", exact: true }).click();
			await until("the grid is back", dotted, Boolean);
			await alex.keyboard.press("Escape");
		}),
		90_000,
	);

	test(
		"a dragged block snaps to another block's edge and shows a guide; with Alt held it goes where the pointer puts it",
		journey("tools-snap", both, async () => {
			await alex.keyboard.press("Escape");
			const { zoom } = await viewOf(alex);
			// The questions note has open canvas below it (the brief's column ends at the tools).
			const questions = (await alex.locator("[data-canvas-layer] > [data-bid]", { hasText: "Open questions" }).getAttribute("data-bid"))!;
			const other = await posOf(alex, questions);
			// A place for the thread with its left edge 3px (on screen) left of the questions note's, clear of every other block.
			// Left, not right: the thread is narrower, so 3px right would bring the two centres closer than the edges.
			const plan = await alex.evaluate(
				({ moving, target }) => {
					const area = document.querySelector("[data-canvas-surface]")!.getBoundingClientRect();
					const box = (el: Element) => el.getBoundingClientRect();
					const self = box(document.querySelector(`[data-canvas-layer] > [data-bid="${moving}"]`)!);
					const line = box(document.querySelector(`[data-canvas-layer] > [data-bid="${target}"]`)!).left;
					const others = [...document.querySelectorAll(`[data-canvas-layer] > [data-bid]:not([data-bid="${moving}"]), [data-canvas-toolbar], [data-canvas-zoom], [data-chat-window], [data-sidebar='left']`)].map(box);
					const left = line - 3;
					for (let top = area.top + 60; top + self.height < area.bottom - 20; top += 10) {
						const clear = others.every((r) => left + self.width + 16 < r.left || left - 16 > r.right || top + self.height + 16 < r.top || top - 16 > r.bottom);
						if (clear) return { from: { x: self.right - 30, y: self.top + 14 }, to: { x: left + self.width - 30, y: top + 14 } };
					}
					return null;
				},
				{ moving: thread, target: questions },
			);
			if (!plan) throw new Error("no room below the questions note for the thread");
			const start = await posOf(alex, thread);
			const guide = alex.locator("[data-snap-guide='x']");

			await alex.mouse.move(plan.from.x, plan.from.y);
			await alex.mouse.down();
			await alex.mouse.move(plan.from.x + 8, plan.from.y + 8, { steps: 2 });
			await alex.mouse.move(plan.to.x, plan.to.y, { steps: 12 });
			await until("a guide at the questions note's left edge", () => guide.count(), (n) => n >= 1);
			await alex.mouse.up();
			await until("the guide is gone", () => guide.count(), (n) => n === 0);
			for (const page of both()) await until("lined up with the questions note", () => posOf(page, thread), (p) => p.x === other.x);
			await tool(alex, "undo").click();
			for (const page of both()) await until("undone", () => posOf(page, thread), (p) => p.x === start.x && p.y === start.y);

			// Alt: no guide, no snap.
			await alex.keyboard.down("Alt");
			try {
				await alex.mouse.move(plan.from.x, plan.from.y);
				await alex.mouse.down();
				await alex.mouse.move(plan.from.x + 8, plan.from.y + 8, { steps: 2 });
				await alex.mouse.move(plan.to.x, plan.to.y, { steps: 12 });
				await settle(alex);
				expect(await guide.count()).toBe(0);
				await alex.mouse.up();
			} finally {
				await alex.keyboard.up("Alt");
			}
			const free = await until("moved", () => posOf(alex, thread), (p) => p.x !== start.x || p.y !== start.y);
			expect(Math.abs(free.x - (other.x - 3 / zoom))).toBeLessThanOrEqual(1);
			await tool(alex, "undo").click();
			for (const page of both()) await until("undone again", () => posOf(page, thread), (p) => p.x === start.x && p.y === start.y);
		}),
		90_000,
	);

	test(
		"with every block off screen a pill at the top brings them back: the nearest block, or all of them, by its buttons or Shift+2 / Shift+1; never mid-pan, never on an empty canvas",
		journey("tools-lost-view", both, async () => {
			await alex.keyboard.press("Escape");
			const before = await layout(alex);
			const undo = await titleOf(alex, "undo");
			expect(await lostPill(alex).count()).toBe(0);

			// Go to nearest block: back at the same zoom, the pill gone.
			const zoom = (await viewOf(alex)).zoom;
			await panAway(alex);
			await lostPill(alex).waitFor({ timeout: 5000 });
			const pill = await boxOf(lostPill(alex));
			const area = await boxOf(alex.locator("[data-canvas-area]"));
			expect(Math.abs(pill.x + pill.width / 2 - (area.x + area.width / 2))).toBeLessThan(2);
			await lostPill(alex).getByRole("button", { name: "Go to nearest block" }).click();
			await until("the pill goes", () => lostPill(alex).count(), (n) => n === 0);
			expect(await onScreen(alex)).toBeGreaterThan(0);
			expect((await viewOf(alex)).zoom).toBe(zoom);

			// Not while the view is being dragged: it comes back when the press ends.
			await panAway(alex);
			await lostPill(alex).waitFor({ timeout: 5000 });
			const spot = await emptySpot(alex);
			await alex.keyboard.press("h");
			await alex.mouse.move(spot.x, spot.y);
			await alex.mouse.down();
			await alex.mouse.move(spot.x - 40, spot.y - 40, { steps: 4 });
			await until("hidden mid-pan", () => lostPill(alex).count(), (n) => n === 0);
			await alex.mouse.up();
			await alex.keyboard.press("v");
			await lostPill(alex).waitFor({ timeout: 5000 });

			// Fit all is the zoom control's Fit.
			await lostPill(alex).getByRole("button", { name: "Fit all" }).click();
			await until("the pill goes", () => lostPill(alex).count(), (n) => n === 0);
			const fitted = await viewOf(alex);
			await panAway(alex);
			await lostPill(alex).waitFor({ timeout: 5000 });
			await alex.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			await until("the same view as Fit", () => viewOf(alex), (v) => JSON.stringify(v) === JSON.stringify(fitted));

			// The keys.
			await panAway(alex);
			await lostPill(alex).waitFor({ timeout: 5000 });
			await alex.locator("[data-canvas]").focus();
			await alex.keyboard.press("Shift+Digit2");
			await until("Shift+2 went to a block", () => lostPill(alex).count(), (n) => n === 0);
			expect(await onScreen(alex)).toBeGreaterThan(0);
			await panAway(alex);
			await lostPill(alex).waitFor({ timeout: 5000 });
			await alex.locator("[data-canvas]").focus();
			await alex.keyboard.press("Shift+Digit1");
			await until("Shift+1 fitted all", () => viewOf(alex), (v) => JSON.stringify(v) === JSON.stringify(fitted));
			await until("the pill goes", () => lostPill(alex).count(), (n) => n === 0);

			// Nothing on the canvas was selected, moved or made an undo step.
			expect(await selectionOf(alex)).toEqual([]);
			expect(await layout(alex)).toEqual(before);
			expect(await titleOf(alex, "undo")).toBe(undo);

			// A phone: under the mode switch, inside the 14px gutters.
			const phone = await openCanvas(e2e, "alex", { width: 390, height: 844 });
			try {
				// At 100% the blocks fill a phone: zoomed out, and with the chat minimised (a small window starts so), there is open canvas to wheel from.
				const phoneChat = phone.locator("[data-chat-window='open']");
				if (await phoneChat.count()) await phoneChat.getByRole("button", { name: "Minimise chat" }).click();
				await phone.locator("[data-chat-window='minimised']").waitFor({ timeout: 5000 });
				// A phone's row has no zoom buttons (a pinch zooms): "…" has Zoom out.
				await phone.locator("[data-tool='overflow']").click();
				await phone.getByRole("menuitem", { name: "Zoom out" }).click();
				await panAway(phone);
				await lostPill(phone).waitFor({ timeout: 5000 });
				const box = await boxOf(lostPill(phone));
				const mode = await boxOf(phone.locator("[data-canvas-mode-switch]"));
				const frame = await boxOf(phone.locator("[data-canvas-area]"));
				expect(box.x).toBeGreaterThanOrEqual(frame.x + 14 - 0.5);
				expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width - 14 + 0.5);
				expect(box.y).toBeGreaterThanOrEqual(mode.y + mode.height);
			} finally {
				await phone.context().close();
			}

			// An empty canvas never shows it.
			await alex.locator("[data-canvas]").focus();
			await alex.keyboard.press("Control+a");
			await alex.keyboard.press("Delete");
			await alex.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
			await until("the canvas is empty", () => topCount(alex), (n) => n === 0);
			await panAway(alex);
			await settle(alex);
			expect(await lostPill(alex).count()).toBe(0);
			await alex.locator("[data-canvas]").focus();
			await alex.keyboard.press("Control+z");
			// Back, and all of them off screen again.
			await lostPill(alex).waitFor({ timeout: 5000 });
			await lostPill(alex).getByRole("button", { name: "Fit all" }).click();
			for (const page of both()) await until("the blocks are back", () => layout(page), (got) => JSON.stringify(got) === JSON.stringify(before));
		}),
		90_000,
	);

	test(
		"on a narrow window an expanded block takes the whole canvas, with a clear Close",
		journey("tools-narrow-pane", both, async () => {
			const narrow = await openCanvas(e2e, "alex", { width: 760, height: 900 });
			try {
				await canvasDoc(narrow, brief).locator("h2").dblclick();
				await pane(narrow).waitFor({ timeout: 5000 });
				expect(await narrow.locator("[data-canvas]").getAttribute("data-expanded")).toBe("full");
				const canvas = await boxOf(narrow.locator("[data-canvas]"));
				const box = await boxOf(pane(narrow));
				expect([Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)]).toEqual([Math.round(canvas.x), Math.round(canvas.y), Math.round(canvas.width), Math.round(canvas.height)]);
				expect(await paneDoc(narrow).getAttribute("contenteditable")).toBe("true");
				await pane(narrow).getByRole("button", { name: "Close" }).click();
				await until("closed", () => pane(narrow).count(), (n) => n === 0);
			} finally {
				await narrow.context().close();
			}
		}),
		60_000,
	);
});

test("the canvas tools logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
