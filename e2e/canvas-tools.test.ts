import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { organize, organizeSummary, type OrganizeItem } from "../packages/shared/src/canvas/index.ts";
import { type E2E, startE2E, until, addOnCanvas, blockAction } from "./harness.ts";
import { boxOf, byId, caretToEnd, drag, grip, journey, layout, openCanvas, posOf, selectionOf, TOP, topCount, WIDE } from "./helpers.ts";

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

beforeAll(async () => {
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex", WIDE);
	hannah = await openCanvas(e2e, "hannah", WIDE);
	brief = e2e.seeded.blocks!.brief;
	thread = e2e.seeded.blocks!.thread;
}, 120_000);
afterAll(() => e2e?.stop());

const both = () => [alex, hannah];
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFUlEQVR4nGP8z8Dwn4EIwESMolGFAGzbAhHVVrBXAAAAAElFTkSuQmCC";
const tools = (page: Page) => page.getByRole("toolbar", { name: "Canvas tools" });
const tool = (page: Page, id: string) => page.locator(`[aria-label='Canvas tools'] [data-tool='${id}']`);
const pane = (page: Page) => page.locator("[data-canvas] [data-expand-pane] [role='dialog']");
const canvasDoc = (page: Page, id: string) => byId(page, id).locator(".ProseMirror");
const paneDoc = (page: Page) => pane(page).locator(".ProseMirror");
const titleOf = (page: Page, id: string) => tool(page, id).getAttribute("title");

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
	const boxes = await page.locator(TOP).evaluateAll((els) =>
		els.map((el) => {
			const html = el as HTMLElement;
			return { id: html.dataset.bid!, type: html.dataset.kind!, x: parseFloat(html.style.left), y: parseFloat(html.style.top), w: parseFloat(html.style.width), h: html.offsetHeight };
		}),
	);
	return boxes.map((box) => ({ ...box, type: box.type as OrganizeItem["type"], repoBlockId: repos.get(box.id) }));
}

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

async function settle(page: Page) {
	await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

describe("canvas tools", () => {
	test(
		"a note is not edited on the canvas: a second click only selects, a double-click opens it in the pane beside the canvas, which resizes and remembers its width",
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
			expect((await bar.getByRole("button").allInnerTexts())[0]).toBe("Edit");

			// A double-click opens it beside the canvas, which stays where it was and usable.
			await heading.dblclick();
			await pane(alex).waitFor({ timeout: 5000 });
			expect(await alex.locator("[data-canvas]").getAttribute("data-expanded")).toBe("pane");
			expect(await pane(alex).getAttribute("aria-label")).toStartWith("NOTE · Bulk select");
			const canvasBox = await boxOf(alex.locator("[data-canvas-area]"));
			const paneBox = await boxOf(pane(alex));
			expect(paneBox.x).toBeGreaterThanOrEqual(canvasBox.x + canvasBox.width - 1);
			expect(canvasBox.width).toBeGreaterThan(600);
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

			// The canvas beside it works: a block is selected and moved there while the pane stays open.
			const start = await posOf(alex, thread);
			const handle = await grip(byId(alex, thread));
			await drag(alex, handle, { x: handle.x + 40, y: handle.y + 20 });
			await until("the block moved beside the pane", () => posOf(alex, thread), (p) => p.x === start.x + 40 && p.y === start.y + 20);
			expect(await pane(alex).count()).toBe(1);
			await tool(alex, "undo").click();
			await until("undo put it back", () => posOf(hannah, thread), (p) => p.x === start.x && p.y === start.y);

			// The handle between them resizes the pane; the width is kept for the next time.
			const before = (await boxOf(pane(alex))).width;
			const separator = await boxOf(alex.getByRole("separator", { name: "Resize the expanded block" }));
			await drag(alex, { x: separator.x + separator.width / 2, y: separator.y + 200 }, { x: separator.x + separator.width / 2 - 120, y: separator.y + 200 });
			await until("the pane is wider", async () => (await boxOf(pane(alex))).width, (w) => Math.abs(w - (before + 120)) <= 8);
			const wider = (await boxOf(pane(alex))).width;
			await alex.keyboard.press("Escape");
			await until("Esc closed the pane", () => pane(alex).count(), (n) => n === 0);
			expect((await boxOf(alex.locator("[data-canvas-area]"))).width).toBeGreaterThan(canvasBox.width + 200);

			// Enter on a selected note opens it too, as wide as it was left.
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.waitForSelector("[data-canvas][data-sync='synced'] [data-bid]", { timeout: 20_000 });
			await byId(alex, brief).click({ position: { x: 30, y: 12 } });
			await alex.keyboard.press("Enter");
			await pane(alex).waitFor({ timeout: 5000 });
			expect(Math.abs((await boxOf(pane(alex))).width - wider)).toBeLessThanOrEqual(2);
			await pane(alex).getByRole("button", { name: "Close" }).click();
			await until("Close closed it", () => pane(alex).count(), (n) => n === 0);
		}),
		90_000,
	);

	test(
		"the selection bar sits beside or above the tools and never moves them",
		journey("tools-selection-bar", both, async () => {
			await alex.keyboard.press("Escape");
			const at = await boxOf(tools(alex));
			await byId(alex, thread).click({ position: { x: 100, y: 12 } });
			await byId(alex, brief).click({ position: { x: 30, y: 12 }, modifiers: ["Shift"] });
			await until("two blocks selected", () => selectionOf(alex), (ids) => ids.length === 2);
			await until("the bar offers to group them", () => alex.locator("[data-canvas-selection-bar]").innerText(), (t) => t.includes("Group"));
			expect(await boxOf(tools(alex))).toEqual(at);
			await alex.keyboard.press("Escape");

			// On a narrow window the bar goes above the tools, over the canvas; the tools stay where they are.
			const narrow = await openCanvas(e2e, "alex", { width: 560, height: 860 });
			try {
				const corner = await boxOf(tools(narrow));
				await byId(narrow, brief).click({ position: { x: 30, y: 12 } });
				await until("selected", () => selectionOf(narrow), (ids) => ids.length === 1);
				const bar = narrow.locator("[data-canvas-selection-bar]");
				await until("the bar is above the tools", () => bar.getAttribute("data-canvas-selection-bar"), (v) => v === "above");
				expect(await boxOf(tools(narrow))).toEqual(corner);
				const box = await boxOf(bar);
				expect(box.y + box.height).toBeLessThanOrEqual(corner.y + 1);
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
			const before = await layout(alex);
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
			expect(await layout(alex)).toEqual(before);

			await tool(alex, "organize").click();
			await dialog.getByRole("button", { name: `Organize ${plan.moves.length} blocks` }).click();
			const want = plan.after.map((rect) => `${rect.id}@${rect.x}px,${rect.y}px`).sort();
			for (const page of both()) await until("every block where the plan put it", () => layout(page), (got) => JSON.stringify(got) === JSON.stringify(want));
			// Blocks inside the group stayed inside it.
			expect(await alex.locator("[data-context-item]").count()).toBeGreaterThan(0);
			expect(await titleOf(alex, "undo")).toStartWith("Undo organize");

			await tool(alex, "undo").click();
			for (const page of both()) await until("one undo put everything back", () => layout(page), (got) => JSON.stringify(got) === JSON.stringify(before));
			expect(await titleOf(alex, "redo")).toStartWith("Redo organize");
			await tool(alex, "redo").click();
			for (const page of both()) await until("redo organized again", () => layout(page), (got) => JSON.stringify(got) === JSON.stringify(want));
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("and back once more", () => layout(page), (got) => JSON.stringify(got) === JSON.stringify(before));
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
			const before = await layout(alex);
			const items = await itemsOf(alex);
			const plan = organize(items, { mode: "proximity", distance: 120 });
			expect(plan.loose).toBeGreaterThan(0);

			const free = await emptySpot(alex);
			await alex.mouse.click(free.x, free.y, { button: "right" });
			const menu = alex.getByRole("menu", { name: "Canvas" });
			await menu.waitFor({ timeout: 5000 });
			expect(await menu.getByRole("menuitem").allInnerTexts()).toEqual(["Organize…", expect.stringMatching(/^Undo move/), expect.stringMatching(/^Redo/), "Select all", "Fit to screen"]);
			await menu.getByRole("menuitem", { name: "Organize…" }).click();
			const dialog = alex.locator("[data-dialog='organize']");
			await dialog.getByRole("radio", { name: /By proximity/ }).click();
			await until("the summary counts the islands", () => dialog.locator("[data-organize-summary]").innerText(), (t) => t === organizeSummary(plan, "proximity"));
			expect(await dialog.locator("[data-organize-distance]").count()).toBe(1);
			await dialog.getByRole("button", { name: /^Organize \d+ blocks?$/ }).click();
			const want = plan.after.map((rect) => `${rect.id}@${rect.x}px,${rect.y}px`).sort();
			for (const page of both()) await until("islands tidied in place, loose blocks collected", () => layout(page), (got) => JSON.stringify(got) === JSON.stringify(want));

			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("one undo put everything back", () => layout(page), (got) => JSON.stringify(got) === JSON.stringify(before));
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("and the move before it", () => posOf(page, thread), (p) => p.x === start.x && p.y === start.y);
		}),
		90_000,
	);

	test(
		"Undo and Redo, by the toolbar's buttons and by the keys: a move, an add, a delete and an upload",
		journey("tools-undo-redo", both, async () => {
			await alex.keyboard.press("Escape");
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
			await tools(alex).getByRole("button", { name: "Upload" }).click();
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
			// The selection bar offers the opposite now.
			await until("Unpin on offer", () => alex.locator("[data-canvas-selection-bar] [data-selection-action='unpin']").count(), (n) => n === 1);
			await alex.keyboard.press("Escape");
			await until("the chat's context counts it", () => alex.locator("[data-context-empty]").innerText().catch(() => ""), (t) => t.includes("whole workspace · 1 pinned"));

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

			// Create spec lists what is always included.
			await alex.getByRole("button", { name: "Create spec →" }).click();
			const spec = alex.locator("[data-dialog='create-spec']");
			await until("the dialog names the pinned block", () => spec.locator("[data-spec-pinned]").innerText().catch(() => ""), (t) => t.includes("Support thread"));
			await alex.keyboard.press("Escape");
			await spec.waitFor({ state: "detached", timeout: 5000 });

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
