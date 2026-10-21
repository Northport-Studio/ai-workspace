import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { boxOf, byId, caretToEnd, grip, journey, openCanvas, posOf, setRole, toast, TOP, topCount, WIDE } from "./helpers.ts";

/**
 * A note as a list of blocks: each has a handle to move it by and a menu to
 * change it with, a note holds images and files next to its text, and blocks
 * travel between a note and the canvas. Two people watch the same canvas;
 * the tests are one journey on the seeded brief. A note is written in the pane
 * a double-click opens beside the canvas (on the canvas it is only shown):
 * Alex works there, Hannah watches the note on her canvas.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let brief = "";

beforeAll(async () => {
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex", WIDE);
	hannah = await openCanvas(e2e, "hannah", WIDE);
	brief = e2e.seeded.blocks!.brief;
}, 120_000);
afterAll(() => e2e?.stop());

const both = () => [alex, hannah];
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFUlEQVR4nGP8z8Dwn4EIwESMolGFAGzbAhHVVrBXAAAAAElFTkSuQmCC";

const note = (page: Page) => byId(page, brief);
/** The expanded block's pane beside the canvas. */
const pane = (page: Page) => page.locator("[data-expand-pane] [role='dialog']");
/** Where each person's copy of the brief is: Alex's in the pane he writes in, Hannah's on her canvas. */
const host = (page: Page) => (page === alex ? pane(alex) : note(page));
const doc = (page: Page) => host(page).locator(".ProseMirror");
/** The brief as it is drawn on a canvas. */
const shownDoc = (page: Page) => note(page).locator(".ProseMirror");
/** Alex opens the brief in the pane beside the canvas (a double-click on it), unless it is open already. */
async function openPane() {
	if (await pane(alex).count()) return;
	await shownDoc(alex).locator("h2").dblclick();
	await pane(alex).waitFor({ timeout: 5000 });
	await until("the pane's note is editable", () => doc(alex).getAttribute("contenteditable"), (v) => v === "true");
}
/** Alex closes the expanded brief, back to the canvas. */
async function closePane() {
	if (!(await pane(alex).count())) return;
	await pane(alex).getByRole("button", { name: "Close" }).click();
	await pane(alex).waitFor({ state: "detached", timeout: 5000 });
}
/** The blocks of the brief, top to bottom, as short strings: `h2:Bulk select…`, `ul:Delete|Move to folder`, `image:pasted.png`. */
const outline = (page: Page, root: Locator = doc(page)) =>
	root.evaluate((el) =>
		[...el.children]
			.filter((child) => !child.classList.contains("ProseMirror-trailingBreak") && !child.classList.contains("ProseMirror-gapcursor"))
			.map((original) => {
				// Other people's carets carry a name label; it is not the note's text.
				const child = original.cloneNode(true) as HTMLElement;
				for (const caret of child.querySelectorAll(".collab-caret")) caret.remove();
				const kind = child.dataset.attachment;
				if (kind) return `${kind === "noteImage" ? "image" : kind === "noteFile" ? "file" : "link"}:${child.querySelector("img")?.getAttribute("alt") ?? child.textContent?.trim().slice(0, 24)}`;
				const tag = child.tagName.toLowerCase();
				const list = child.getAttribute("data-type") === "taskList" ? "todo" : tag;
				if (tag === "ul" || tag === "ol") return `${list}:${[...child.children].map((item) => (item.querySelector(":scope > div") ?? item).textContent?.trim()).join("|")}`;
				return `${tag}:${child.textContent?.trim().slice(0, 24)}`;
			})
			.filter((line) => !/^p:$/.test(line)),
	);
const same = (want: string[]) => (got: string[]) => JSON.stringify(got) === JSON.stringify(want);
const runnerNotes = () => Promise.all([...new Glob("**/canvas/*.md").scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })].map((f) => Bun.file(f).text().catch(() => "")));
const menu = (page: Page) => page.getByRole("menu", { name: "Block options" });
const loaded = (image: Locator) => image.evaluate((el) => (el as HTMLImageElement).naturalWidth).catch(() => 0);

/** The handle of the block `target` is (or is in): it shows beside the block the pointer is over. */
async function handleOf(page: Page, target: Locator, root: Locator = host(page)): Promise<{ x: number; y: number }> {
	const box = await boxOf(target);
	const handle = root.locator("[data-block-handle]");
	const at = { x: box.x + Math.min(box.width / 2, 60), y: box.y + Math.min(box.height / 2, 9) };
	await page.mouse.move(at.x + 3, at.y + 1);
	await page.mouse.move(at.x, at.y);
	return until(
		"the handle is beside the block",
		async () => {
			const grip = await handle.boundingBox();
			return grip && grip.y + grip.height > box.y - 2 && grip.y < box.y + Math.max(box.height, 20) ? { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 } : null;
		},
		(grip) => grip !== null,
	) as Promise<{ x: number; y: number }>;
}

/** Drags from a handle (or any point) to another point, the way a hand does: press, travel, let go. */
/** `alt`: Alt is held once the drag is under way (a canvas block goes into a note only then) and let go after the drop. */
async function dragTo(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, during?: () => Promise<void>, alt = false) {
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + 4, from.y + 6, { steps: 2 });
	if (alt) await page.keyboard.down("Alt");
	await page.mouse.move(to.x, to.y, { steps: 10 });
	await during?.();
	await page.mouse.up();
	if (alt) await page.keyboard.up("Alt");
}

/** The label by the pointer while a canvas block is held over a note or the spec. */
const carried = (page: Page) => page.locator("[data-block-ghost='carried']");

async function openMenu(page: Page, target: Locator, root?: Locator) {
	const grip = await handleOf(page, target, root);
	await page.mouse.click(grip.x, grip.y);
	await menu(page).waitFor({ timeout: 5000 });
}

async function turnInto(page: Page, target: Locator, kind: string, root?: Locator) {
	await openMenu(page, target, root);
	await menu(page).getByRole("menuitem", { name: /^Turn into/ }).click();
	await menu(page).getByRole("menuitemradio", { name: kind }).click();
	await menu(page).waitFor({ state: "detached", timeout: 5000 });
}

/** A point on the open canvas with nothing on it or near it. With a note expanded, a point on the scrim over such a place. */
async function emptySpot(page: Page): Promise<{ x: number; y: number }> {
	const spot = await page.evaluate(() => {
		const surface = document.querySelector("[data-canvas-surface]")!;
		const scrim = document.querySelector<HTMLElement>("[data-canvas] [data-expand-scrim]");
		const frame = surface.getBoundingClientRect();
		const open: { x: number; y: number }[] = [];
		// What is under the scrim is looked at with the scrim out of the way.
		if (scrim) scrim.style.visibility = "hidden";
		try {
			for (let y = frame.bottom - 160; y > frame.top + 80; y -= 40) {
				for (let x = frame.left + 60; x < frame.right - 320; x += 40) {
					if ([[0, 0], [-30, -30], [260, -30], [-30, 120], [260, 120]].every(([dx, dy]) => document.elementFromPoint(x + dx!, y + dy!) === surface)) open.push({ x, y });
				}
			}
		} finally {
			if (scrim) scrim.style.visibility = "";
		}
		return open.find(({ x, y }) => !scrim || document.elementFromPoint(x, y) === scrim) ?? null;
	});
	if (!spot) throw new Error("no empty spot on the canvas");
	return spot;
}

describe("a note is a list of blocks", () => {
	test(
		"a block is dragged above another by its handle, for both people, as one step that undo takes back",
		journey("notes-reorder", both, async () => {
			const start = ["h2:Bulk select in the asset", "p:Teams with big libraries", "ul:Delete|Move to folder"];
			// On the canvas the note has no handles: it is shown there, and written in the pane.
			expect(await note(alex).locator("[data-block-handle]").count()).toBe(0);
			await openPane();
			for (const page of both()) await until("the seeded brief", () => outline(page), same(start));

			// The paragraph goes above the heading.
			const grip = await handleOf(alex, doc(alex).locator("p").first());
			const heading = await boxOf(doc(alex).locator("h2"));
			await dragTo(alex, grip, { x: heading.x + 80, y: heading.y + 2 }, async () => {
				// While it is held: a line where it would go, a label under the pointer, the block faded in its old place.
				expect(await pane(alex).locator("[data-drop-line]").count()).toBe(1);
				expect(await alex.locator("[data-block-ghost]").innerText()).toContain("Teams with big libraries");
				expect(await doc(alex).locator("p.block-dragging").count()).toBe(1);
			});
			const moved = [start[1]!, start[0]!, start[2]!];
			for (const page of both()) await until("the paragraph is first", () => outline(page), same(moved));
			expect(await pane(alex).locator("[data-drop-line]").count()).toBe(0);
			expect(await alex.locator("[data-block-ghost]").count()).toBe(0);

			// The caret is in the note, so its own undo is at hand: one step back, one forward.
			await until("the note's editor has focus", () => doc(alex).evaluate((el) => document.activeElement === el), Boolean);
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("undo put it back", () => outline(page), same(start));
			await alex.keyboard.press("Control+Shift+z");
			for (const page of both()) await until("redo moved it again", () => outline(page), same(moved));

			// A list item is a block too: "Move to folder" goes above "Delete".
			const item = await handleOf(alex, doc(alex).locator("li", { hasText: "Move to folder" }));
			const first = await boxOf(doc(alex).locator("li").filter({ hasText: /^Delete$/ }));
			await dragTo(alex, item, { x: first.x + 60, y: first.y + 1 });
			const swapped = [moved[0]!, moved[1]!, "ul:Move to folder|Delete"];
			for (const page of both()) await until("the items traded places", () => outline(page), same(swapped));

			// Letting go where the block already is changes nothing; Escape gives up a drag.
			const again = await handleOf(alex, doc(alex).locator("h2"));
			const target = await boxOf(doc(alex).locator("ul"));
			await alex.mouse.move(again.x, again.y);
			await alex.mouse.down();
			await alex.mouse.move(target.x + 60, target.y + target.height + 4, { steps: 8 });
			expect(await alex.locator("[data-block-ghost]").count()).toBe(1);
			await alex.keyboard.press("Escape");
			expect(await alex.locator("[data-block-ghost]").count()).toBe(0);
			await alex.mouse.up();
			expect(await outline(alex)).toEqual(swapped);
			// The pane stayed open through it all: Escape gave up the drag only.
			expect(await pane(alex).count()).toBe(1);
		}),
		90_000,
	);

	test(
		"the handle's menu turns a paragraph into a heading and into a list item, and a list item into a to-do",
		journey("notes-turn-into", both, async () => {
			await openPane();
			const paragraph = () => doc(alex).locator("> *", { hasText: "Teams with big libraries" });
			await openMenu(alex, paragraph());
			// The block the menu is for is picked out, and the menu says what it is.
			expect(await doc(alex).locator(".block-active").innerText()).toContain("Teams with big libraries");
			expect(await menu(alex).getByRole("menuitem").allInnerTexts()).toEqual([expect.stringContaining("Turn into"), "Attach image or file below…", "Duplicate", "Move up", "Move down", "Delete"]);
			expect(await menu(alex).getByRole("menuitem", { name: "Move up" }).isDisabled()).toBe(true);
			await menu(alex).getByRole("menuitem", { name: /^Turn into/ }).click();
			expect(await menu(alex).getByRole("menuitemradio").allInnerTexts()).toEqual(["Text", "Heading 1", "Heading 2", "Heading 3", "Bulleted list", "Numbered list", "To-do", "Quote", "Code", "Table"].map((label) => expect.stringContaining(label)));
			expect(await menu(alex).getByRole("menuitemradio", { name: "Text" }).getAttribute("aria-checked")).toBe("true");
			await menu(alex).getByRole("menuitemradio", { name: "Heading 1" }).click();
			for (const page of both()) await until("the paragraph is a heading", () => outline(page), (o) => o[0] === "h1:Teams with big libraries");

			// A heading back to text, then to a list item: it joins nothing (the heading below is in between).
			await turnInto(alex, paragraph(), "Text");
			await until("text again", () => outline(alex), (o) => o[0] === "p:Teams with big libraries");
			await turnInto(alex, paragraph(), "Bulleted list");
			for (const page of both()) await until("the paragraph is a list item", () => outline(page), (o) => o[0]!.startsWith("ul:Teams with big libraries"));

			// One item of the list at the bottom becomes a to-do: the list splits around it.
			await turnInto(alex, doc(alex).locator("li").filter({ hasText: /^Delete$/ }), "To-do");
			for (const page of both()) await until("Delete is a to-do", () => outline(page), (o) => o.slice(2).join(" / ") === "ul:Move to folder / todo:Delete");
			expect(await doc(hannah).locator("ul[data-type='taskList'] input[type='checkbox']").count()).toBe(1);

			// Duplicate, Move down, Delete.
			await openMenu(alex, doc(alex).locator("h2"));
			await menu(alex).getByRole("menuitem", { name: "Duplicate" }).click();
			await until("two headings", () => doc(alex).locator("h2").count(), (n) => n === 2);
			await openMenu(alex, doc(alex).locator("h2").first());
			await menu(alex).getByRole("menuitem", { name: "Delete" }).click();
			for (const page of both()) await until("one heading again", () => doc(page).locator("h2").count(), (n) => n === 1);
			await openMenu(alex, doc(alex).locator("h2"));
			await menu(alex).getByRole("menuitem", { name: "Move up" }).click();
			for (const page of both()) await until("the heading leads", () => outline(page), (o) => o[0]!.startsWith("h2:Bulk select") && o[1]!.startsWith("ul:Teams with"));

			// Markdown shortcuts still work in the same note: "## " at the start of a line makes a heading.
			await caretToEnd(alex, doc(alex).locator("h2"));
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("### Typed heading");
			for (const page of both()) await until("the typed heading", () => doc(page).locator("h3").allInnerTexts(), (t) => t.length === 1 && t[0]!.includes("Typed heading"));
			await alex.keyboard.press("Escape");
			await until("Escape closed the pane", () => pane(alex).count(), (n) => n === 0);
			expect(await shownDoc(alex).getAttribute("contenteditable")).toBe("false");

			await until("the runner's file has the note as markdown", runnerNotes, (all) => all.some((text) => text.includes("## Bulk select in the asset library\n\n### Typed heading\n\n- Teams with big libraries") && text.includes("- Move to folder\n\n* [ ] Delete")), 15_000);
		}),
		90_000,
	);

	test(
		"an image attached from the menu and a file dropped on the note are blocks of it, and are still there after a reload",
		journey("notes-attach", both, async () => {
			const before = await topCount(alex);
			await openPane();
			// From the menu of the first heading: the picture goes right below it.
			await openMenu(alex, doc(alex).locator("h2"));
			const chooser = alex.waitForEvent("filechooser");
			await menu(alex).getByRole("menuitem", { name: "Attach image or file below…" }).click();
			await (await chooser).setFiles({ name: "attached.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") });
			for (const page of both()) {
				await until("the image is the second block", () => outline(page), (o) => o[1] === "image:attached.png", 20_000);
				await until("the image loads", () => loaded(doc(page).locator("img[alt='attached.png']")), (w) => w > 0, 20_000);
			}

			// A file dragged in from the desktop, let go over the note: it lands in the note where the line was, not on the canvas.
			const last = await boxOf(doc(alex).locator("ul[data-type='taskList']"));
			await alex.evaluate(
				async ({ x, y, selector }) => {
					const data = new DataTransfer();
					data.items.add(new File(["a,b\n1,2\n"], "export.csv", { type: "text/csv" }));
					// File managers also carry the file's address: the editor must not type it in.
					data.setData("text/uri-list", "file:///home/alex/export.csv");
					const target = document.elementFromPoint(x, y)!;
					if (!target.closest(selector)) throw new Error("the drop point is not on the note");
					const init = { dataTransfer: data, clientX: x, clientY: y, bubbles: true, cancelable: true };
					target.dispatchEvent(new DragEvent("dragenter", init));
					target.dispatchEvent(new DragEvent("dragover", init));
					await new Promise((r) => requestAnimationFrame(() => r(null)));
					if (!document.querySelector(`${selector} [data-drop-line]`)) throw new Error("no drop line while files are over the note");
					if (document.querySelector("[data-canvas] [role='status']")?.textContent?.includes("Drop to add")) throw new Error("the canvas dropzone shows although the note takes the files");
					target.dispatchEvent(new DragEvent("drop", init));
				},
				{ x: last.x + 40, y: last.y + last.height - 2, selector: "[data-expand-pane]" },
			);
			for (const page of both()) await until("the file is the last block", () => outline(page), (o) => o[o.length - 1]!.startsWith("file:export.csv"), 20_000);
			expect(await doc(hannah).locator("[data-attachment='noteFile']").innerText()).toContain("CSV");
			expect(await doc(alex).innerText()).not.toContain("file://");
			// Nothing was added to the canvas itself.
			expect(await topCount(alex)).toBe(before);

			// On the runner: the bytes are in uploads/, and the note's markdown names them, each on a line of its own.
			const notes = await until("the note's file has both attachments", runnerNotes, (all) => all.some((text) => /!\[attached\.png\]\(uploads\/[^)\s]+\)/.test(text) && /\[export\.csv\]\(uploads\/[^)\s]+ "8 bytes"\)/.test(text)), 15_000);
			const path = /!\[attached\.png\]\((uploads\/[^)\s]+)\)/.exec(notes.find((text) => text.includes("attached.png"))!)![1]!;
			const onDisk = [...new Glob(`**/${path}`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })];
			expect(onDisk.length).toBe(1);
			expect(Buffer.from(await Bun.file(onDisk[0]!).arrayBuffer()).toString("base64")).toBe(PNG);

			const kept = await outline(alex);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.waitForSelector("[data-canvas][data-sync='synced'] [data-bid]", { timeout: 20_000 });
			await until("the same blocks after a reload", () => outline(alex, shownDoc(alex)), same(kept), 20_000);
			await until("the image still loads", () => loaded(shownDoc(alex).locator("img[alt='attached.png']")), (w) => w > 0, 20_000);
		}),
		120_000,
	);

	test(
		"an image dragged out of a note becomes a canvas block where it is let go, and dragged back onto the note goes in again",
		journey("notes-canvas-dnd", both, async () => {
			const before = await topCount(alex);
			// Out of the expanded note, let go on the scrim beside it: it lands on the canvas underneath.
			await openPane();
			const withImage = await outline(alex);
			const without = withImage.filter((line) => line !== "image:attached.png");
			const onCanvas = (page: Page) => page.locator(TOP, { has: page.locator("img[alt='attached.png']") }).filter({ hasNot: page.locator(".ProseMirror") });

			const grip = await handleOf(alex, doc(alex).locator("[data-attachment='noteImage']"));
			const spot = await emptySpot(alex);
			await dragTo(alex, grip, spot);
			for (const page of both()) {
				await until("an image block on the canvas", () => onCanvas(page).count(), (n) => n === 1);
				await until("the note no longer has the image", () => outline(page), same(without));
				await until("the image block shows the picture", () => loaded(onCanvas(page).locator("img")), (w) => w > 0, 20_000);
			}
			expect(await topCount(alex)).toBe(before + 1);
			const placed = await boxOf(onCanvas(alex));
			expect(Math.abs(placed.x - (spot.x - 24))).toBeLessThan(40);
			expect(Math.abs(placed.y - (spot.y - 16))).toBeLessThan(40);

			// One step: undo on the canvas takes the block away and puts the image back where it was in the note.
			// It was a canvas step, so the keys are the canvas's again (not the note editor's).
			await alex.keyboard.press("Control+z");
			for (const page of both()) {
				await until("undo removed the canvas block", () => onCanvas(page).count(), (n) => n === 0);
				await until("undo put the image back in the note", () => outline(page), same(withImage));
			}
			await alex.keyboard.press("Control+Shift+z");
			for (const page of both()) {
				await until("redo made the canvas block again", () => onCanvas(page).count(), (n) => n === 1);
				await until("redo took it out of the note", () => outline(page), same(without));
			}

			// Back in, on the canvas (the expanded note covers it): the canvas block is dragged over the brief's card; a line shows where it would go; let go, it is part of the note.
			await closePane();
			const block = await boxOf(onCanvas(alex));
			const todo = await boxOf(shownDoc(alex).locator("ul[data-type='taskList']"));
			await dragTo(
				alex,
				{ x: block.x + block.width / 2, y: block.y + 30 },
				{ x: todo.x + 50, y: todo.y - 3 },
				async () => {
					await until("the drop line in the note", () => note(alex).locator("[data-drop-line]").count(), (n) => n === 1);
					expect(await carried(alex).textContent()).toContain("Put into");
					// Alt let go without moving: the line goes at once, and the label says how to bring it back.
					await alex.keyboard.up("Alt");
					await until("no drop line without Alt", () => note(alex).locator("[data-drop-line]").count(), (n) => n === 0);
					await until("the label says to hold Alt", () => carried(alex).textContent(), (t) => !!t?.includes("Hold Alt to put it into"));
					await alex.keyboard.down("Alt");
					await until("the drop line again with Alt", () => note(alex).locator("[data-drop-line]").count(), (n) => n === 1);
				},
				true,
			);
			const index = without.findIndex((line) => line.startsWith("todo:"));
			const inside = [...without.slice(0, index), "image:attached.png", ...without.slice(index)];
			for (const page of both()) {
				await until("the canvas block is gone", () => onCanvas(page).count(), (n) => n === 0);
				await until("the image is in the note, above the to-do", () => outline(page, shownDoc(page)), same(inside));
				await until("and shows", () => loaded(shownDoc(page).locator("img[alt='attached.png']")), (w) => w > 0, 20_000);
			}
			expect(await topCount(alex)).toBe(before);
			expect(await note(alex).locator("[data-drop-line]").count()).toBe(0);

			// Text goes out too: a heading let go on the canvas is a note of its own with that heading in it.
			await openPane();
			const heading = await handleOf(alex, doc(alex).locator("h3"));
			const place = await emptySpot(alex);
			await dragTo(alex, heading, place);
			for (const page of both()) {
				await until("a new note holds the heading", () => page.locator(TOP).filter({ has: page.locator("h3", { hasText: "Typed heading" }) }).count(), (n) => n === 1);
				await until("the brief no longer has it", () => shownDoc(page).locator("h3").count(), (n) => n === 0);
			}
			await closePane();
			// A note dragged onto a note without Alt is only moved: Hannah lets it go over the brief on her canvas.
			const made = alex.locator(TOP).filter({ has: alex.locator("h3", { hasText: "Typed heading" }) }).filter({ hasNot: alex.locator(`[data-bid="${brief}"]`) });
			const madeId = (await made.getAttribute("data-bid"))!;
			const briefBefore = await outline(alex, shownDoc(alex));
			const was = await posOf(hannah, madeId);
			const theirs = await boxOf(byId(hannah, madeId));
			const body = await boxOf(shownDoc(hannah).locator("h2"));
			await dragTo(hannah, { x: theirs.x + theirs.width - 30, y: theirs.y + 10 }, { x: body.x + 60, y: body.y + body.height + 3 }, async () => {
				await until("the label says to hold Alt", () => carried(hannah).textContent(), (t) => !!t?.includes("Hold Alt to put it into"));
				expect(await note(hannah).locator("[data-drop-line]").count()).toBe(0);
			});
			for (const page of both()) {
				await until("the note is moved, not merged", () => posOf(page, madeId), (at) => at.x !== was.x || at.y !== was.y);
				expect(await byId(page, madeId).locator("h3", { hasText: "Typed heading" }).count()).toBe(1);
				expect(await outline(page, shownDoc(page))).toEqual(briefBefore);
				expect(await topCount(page)).toBe(before + 1);
			}
			expect(await carried(hannah).count()).toBe(0);
			expect(await toast(hannah, /Moved into/).count()).toBe(0);
			// Put back where it was (Hannah's own step), so Alex finds it there.
			await hannah.keyboard.press("Control+z");
			await until("undo put the note back", () => posOf(alex, madeId), (at) => at.x === was.x && at.y === was.y);

			// With Alt held, a note dragged onto a note merges into it.
			const card = await boxOf(made);
			const top = await boxOf(shownDoc(alex).locator("h2"));
			// Let go once the line shows where it goes (it waits for a short hover).
			await dragTo(alex, { x: card.x + card.width - 30, y: card.y + 10 }, { x: top.x + 60, y: top.y + top.height + 3 }, () => until("the merge line", () => note(alex).locator("[data-drop-line]").count(), (n) => n === 1).then(() => {}), true);
			await toast(alex, /Moved into "[^"]{1,40}"\. Undo brings it back/).waitFor({ timeout: 5000 });
			for (const page of both()) {
				await until("the heading is back in the brief, under its first heading", () => outline(page, shownDoc(page)), (o) => o[1] === "h3:Typed heading");
				await until("and its note is gone", () => topCount(page), (n) => n === before);
			}
			await until("the runner's file has the image between the lists", runnerNotes, (all) => all.some((text) => /- Move to folder\n\n!\[attached\.png\]\(uploads\/[^)]+\)\n\n- \[ \] Delete/.test(text) && text.includes("## Bulk select in the asset library\n\n### Typed heading")), 15_000);
		}),
		120_000,
	);

	test(
		"a note dragged over another with Alt shows the merge line only within about 4px of its text, after a short hover; let go elsewhere, nothing merges",
		journey("notes-merge-reach", both, async () => {
			await alex.keyboard.press("Escape");
			if (await pane(alex).count()) await pane(alex).getByRole("button", { name: "Close" }).click();
			await until("no pane", () => pane(alex).count(), (n) => n === 0);
			const before = await topCount(alex);
			const ids = () => alex.locator(TOP).evaluateAll((els) => els.map((el) => el.getAttribute("data-bid")!));
			const known = new Set(await ids());
			// A new note, from its key, somewhere free.
			const spot = await emptySpot(alex);
			await alex.mouse.click(spot.x, spot.y);
			await alex.keyboard.press("n");
			await until("a new note", () => topCount(alex), (n) => n === before + 1);
			const fresh = byId(alex, (await ids()).find((id) => !known.has(id))!);
			await alex.keyboard.press("Escape");

			// The brief's text and the card around it: the widest margin between them is where the pointer goes.
			const [card, text] = [await boxOf(note(alex)), await boxOf(shownDoc(alex))];
			const sides = [
				{ gap: text.x - card.x, at: (d: number) => ({ x: text.x - d, y: text.y + Math.min(40, text.height / 2) }) },
				{ gap: card.x + card.width - (text.x + text.width), at: (d: number) => ({ x: text.x + text.width + d, y: text.y + Math.min(40, text.height / 2) }) },
				{ gap: card.y + card.height - (text.y + text.height), at: (d: number) => ({ x: text.x + text.width / 2, y: text.y + text.height + d }) },
			].sort((a, b) => b.gap - a.gap);
			// Only a side the pointer can reach: the projects rail floats over the board's left edge.
			const onCard = (at: { x: number; y: number }) => alex.evaluate(({ x, y, id }) => document.elementFromPoint(x, y)?.closest("[data-bid]")?.getAttribute("data-bid") === id, { ...at, id: brief });
			const open = [];
			for (const candidate of sides) if ((await onCard(candidate.at(3))) && (await onCard(candidate.at(10)))) open.push(candidate);
			const side = open[0]!;
			// The card has room outside the 4px: the far point is on the card, not beside it.
			expect(side.gap).toBeGreaterThanOrEqual(11);
			const line = () => note(alex).locator("[data-drop-line]").count();

			const from = await grip(fresh);
			await alex.mouse.move(from.x, from.y);
			await alex.mouse.down();
			await alex.mouse.move(from.x + 6, from.y + 6, { steps: 2 });
			// Alt held throughout: without it a note never takes the block, however close.
			await alex.keyboard.down("Alt");
			// 10px from the text, held well past the hover delay: no line.
			const far = side.at(10);
			await alex.mouse.move(far.x, far.y, { steps: 12 });
			await alex.waitForTimeout(500);
			expect(await line()).toBe(0);
			// 3px from it: the line comes once the pointer has rested a moment.
			const near = side.at(3);
			await alex.mouse.move(near.x, near.y, { steps: 3 });
			await until("the merge line shows", line, (n) => n === 1, 5000);
			// Away again and let go on open canvas: the line goes, and nothing merged.
			const away = await emptySpot(alex);
			await alex.mouse.move(away.x, away.y, { steps: 10 });
			await until("the line went", line, (n) => n === 0, 5000);
			await alex.mouse.up();
			await alex.keyboard.up("Alt");
			for (const page of both()) await until("both notes are still there", () => topCount(page), (n) => n === before + 1);
			// Put back as it was: the move, then the new note.
			await alex.keyboard.press("Control+z");
			await alex.keyboard.press("Control+z");
			for (const page of both()) await until("the new note is gone", () => topCount(page), (n) => n === before);
		}),
		60_000,
	);

	test(
		"double-clicking a note opens it in the pane beside the canvas, with the same handles; a second click on the canvas only selects it",
		journey("notes-expand", both, async () => {
			const overlay = pane(alex);
			await alex.keyboard.press("Escape");
			if (await overlay.count()) await alex.keyboard.press("Escape");
			// On the text of a note.
			await shownDoc(alex).locator("h2").dblclick();
			await overlay.waitFor({ timeout: 5000 });
			expect(await overlay.getAttribute("aria-label")).toStartWith("Note: Bulk select");
			// Alex's canvas shows it as lines while it is open beside it (one editor per note); Hannah's has the same blocks.
			expect(await note(alex).locator("[contenteditable='true']").count()).toBe(0);
			const page = overlay.locator(".ProseMirror");
			expect(await outline(alex, page)).toEqual(await outline(hannah));

			// The expanded note has the handles and the menu, and a "+" that adds a block below.
			await turnInto(alex, page.locator("h3"), "Quote", overlay);
			await until("hannah sees the quote on her canvas", () => doc(hannah).locator("blockquote").innerText().catch(() => ""), (t) => t.includes("Typed heading"));
			await handleOf(alex, page.locator("blockquote"), overlay);
			await overlay.locator("[data-block-add]").click();
			await until("the caret is in a new empty paragraph under the quote", () => page.evaluate((el) => document.activeElement === el && getSelection()?.anchorNode?.nodeName === "P" && (getSelection()!.anchorNode as HTMLElement).previousElementSibling?.tagName === "BLOCKQUOTE"), Boolean);
			await alex.keyboard.type("ADDEDBELOW");
			await until("hannah sees what was typed there", () => doc(hannah).innerText(), (t) => t.includes("ADDEDBELOW"));

			// "/" on an empty line offers the same kinds; typing narrows them, Enter chooses.
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("/");
			const slash = alex.locator("[data-slash-menu]");
			await slash.waitFor({ timeout: 5000 });
			expect((await slash.getByRole("option").allInnerTexts()).map((text) => text.split("\n").pop()!.trim())).toEqual(["Text", "Heading 1", "Heading 2", "Heading 3", "Bulleted list", "Numbered list", "To-do", "Quote", "Code", "Table", "Divider", "Schema", "Image or file"]);
			await alex.keyboard.type("num");
			await until("only the numbered list is left", () => slash.getByRole("option").count(), (n) => n === 1);
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("SLASHED");
			await until("a numbered item, without the slash", () => page.locator("ol > li").allInnerTexts(), (items) => items.join() === "SLASHED");
			expect(await slash.count()).toBe(0);
			await until("hannah has it too", () => doc(hannah).locator("ol > li").allInnerTexts(), (items) => items.length === 1 && items[0]!.includes("SLASHED"));
			// Escape closes only the menu, not the note.
			await alex.keyboard.press("Enter");
			await alex.keyboard.press("Enter");
			await alex.keyboard.type("/");
			await slash.waitFor({ timeout: 5000 });
			await alex.keyboard.press("Escape");
			await until("the menu closed", () => slash.count(), (n) => n === 0);
			expect(await overlay.count()).toBe(1);
			await alex.keyboard.press("Backspace");
			// The keyboard moves the block the caret is in: the numbered item goes above the paragraph.
			await page.locator("ol > li").click();
			// The shortcut acts on the block holding the caret, so the click has to have landed first.
			// The editor reads where the caret is from the page a moment after the page has it (on `selectionchange`),
			// and the shortcut uses the editor's idea of it: wait for that one, or a busy machine moves the line before.
			await until(
				"the editor has the caret in the item",
				() =>
					alex.evaluate(() => {
						const editor = (document.getSelection()?.anchorNode?.parentElement?.closest(".ProseMirror") as (Element & { editor?: { state: { selection: { $head: { depth: number; node(d: number): { type: { name: string } } } } } } }) | null)?.editor;
						const head = editor?.state.selection.$head;
						if (!head) return false;
						for (let d = head.depth; d > 0; d--) if (head.node(d).type.name === "orderedList") return true;
						return false;
					}),
				(inside) => inside,
			);
			await alex.keyboard.press("Control+Shift+ArrowUp");
			await until("the item moved up", () => outline(alex, page), (o) => o.indexOf("ol:SLASHED") === o.indexOf("p:ADDEDBELOW") - 1);
			await alex.keyboard.press("Escape");
			await until("Esc closed the note", () => overlay.count(), (n) => n === 0);

			// On the canvas a click selects the note and a second click leaves it as it is: no caret, no editing there.
			await shownDoc(alex).locator("h2").click();
			await alex.waitForTimeout(700);
			await shownDoc(alex).locator("h2").click();
			await alex.waitForTimeout(300);
			expect(await shownDoc(alex).getAttribute("contenteditable")).toBe("false");
			expect(await alex.evaluate(() => document.activeElement?.classList.contains("ProseMirror") ?? false)).toBe(false);
			expect(await overlay.count()).toBe(0);
			// The label row above the text opens it too, and so does Enter.
			await note(alex).locator("[data-note-head]").dblclick();
			await overlay.waitFor({ timeout: 5000 });
			await alex.keyboard.press("Escape");
			await until("closed again", () => overlay.count(), (n) => n === 0);
			await note(alex).click({ position: { x: 30, y: 12 } });
			await alex.keyboard.press("Enter");
			await overlay.waitFor({ timeout: 5000 });
			await alex.keyboard.press("Escape");
			await until("and closed", () => overlay.count(), (n) => n === 0);
			await alex.keyboard.press("Escape");
		}),
		90_000,
	);

	test(
		"a viewer sees the blocks and attachments but gets no handles, on the canvas or expanded",
		journey("notes-viewer", both, async () => {
			await setRole(e2e, "hannah", "viewer");
			await hannah.reload({ waitUntil: "domcontentloaded" });
			await hannah.waitForSelector("[data-canvas][data-sync='synced'] [data-bid]", { timeout: 20_000 });
			await until("the read-only pill", () => hannah.locator("[data-canvas-status]").innerText().catch(() => ""), (t) => t.includes("Read-only"));
			await until("the image shows for the viewer", () => loaded(doc(hannah).locator("img[alt='attached.png']")), (w) => w > 0, 20_000);
			const heading = await boxOf(doc(hannah).locator("h2"));
			await hannah.mouse.move(heading.x + 40, heading.y + 8);
			await hannah.mouse.move(heading.x + 44, heading.y + 9);
			await doc(hannah).locator("h2").dblclick();
			const overlay = pane(hannah);
			await overlay.waitFor({ timeout: 5000 });
			const title = await boxOf(overlay.locator(".ProseMirror h2"));
			await hannah.mouse.move(title.x + 40, title.y + 8);
			await hannah.mouse.move(title.x + 44, title.y + 9);
			// What Alex does next arrives after her hovering had its chance to show a handle.
			await openPane();
			await turnInto(alex, doc(alex).locator("blockquote"), "Text");
			await until("the viewer follows", () => overlay.locator(".ProseMirror blockquote").count(), (n) => n === 0);
			expect(await hannah.locator("[data-block-handle], [data-block-add], [data-note-attach]").count()).toBe(0);
			expect(await overlay.getByRole("button", { name: /image or file/i }).count()).toBe(0);
			await hannah.keyboard.press("Escape");
			await setRole(e2e, "hannah", "editor");
		}),
		90_000,
	);

	test(
		"clicked into, a note draws no ring; reached from the keyboard, the ring is on the block being written in, not around the note; a note that grows past the default height is cut on the canvas and offers the rest",
		journey("notes-ring-and-cap", both, async () => {
			await openPane();
			await doc(alex).locator("p, li, h2").last().click();
			const rings = () =>
				doc(alex).evaluate((el) => {
					const ringed = (node: Element) => getComputedStyle(node).outlineStyle !== "none" && parseFloat(getComputedStyle(node).outlineWidth) >= 2;
					return { doc: ringed(el), blocks: el.querySelectorAll(".block-editing").length, block: Array.from(el.querySelectorAll(".block-editing")).every(ringed), offset: getComputedStyle(el.querySelector(".block-editing") ?? el).outlineOffset };
				});
			// Clicked into: no ring at all, the caret shows where the writing goes.
			expect(await until("no ring", rings, (r) => r.blocks === 0 && !r.doc)).toMatchObject({ doc: false, blocks: 0 });
			// Left and reached again from the keyboard: one block has the ring, with room between it and the text; the document has none of its own.
			await alex.keyboard.press("Shift+Tab");
			await alex.keyboard.press("Tab");
			expect(await until("the block's ring", rings, (r) => r.blocks === 1)).toEqual({ doc: false, blocks: 1, block: true, offset: "4px" });

			// Written long while it is on the canvas: both people see it cut at the default height, with the rest on offer.
			await alex.keyboard.press("Control+End");
			for (let i = 1; i <= 30; i++) {
				await alex.keyboard.press("Enter");
				await alex.keyboard.insertText(`Line ${i} of a long note.`);
			}
			await closePane();
			for (const page of both()) {
				await note(page).locator("[data-block-more]").waitFor({ timeout: 10_000 });
				expect((await boxOf(note(page))).height).toBeLessThanOrEqual(362);
			}
			expect(await note(alex).locator("[data-block-more] button").innerText()).toMatch(/^Show all \d+ lines$/);
			// "Show all" gives the note the height its text asks for, for everyone, as a resize would.
			await note(alex).locator("[data-block-more] button").click();
			for (const page of both()) {
				await note(page).locator("[data-block-more]").waitFor({ state: "detached", timeout: 10_000 });
				await until("the whole note", async () => (await boxOf(note(page))).height, (h) => h > 600);
			}
		}),
		90_000,
	);
});

test("the notes logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
