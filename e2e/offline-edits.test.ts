import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { byId, CANVAS_READY, drag, grip, journey, openCanvas, posOf, toast, TOP, sidebarView } from "./helpers.ts";

/**
 * Changes made in the moments after the runner went away and before anyone
 * noticed (its laptop went to sleep): they are not lost. The canvas keeps
 * them on screen and goes read-only once the runner is known to be gone; the
 * server holds them and applies them when the runner is back, after saving
 * the canvas as it was before; the page says so and offers Undo.
 */
let e2e: E2E;
let page: Page;
const T = { timeout: 15_000 };

/** The workspace home on the runner's disk. */
let home = "";

/** A block of the workspace canvas as the runner keeps it on disk. */
const storedBlock = async (id: string): Promise<{ x: number; y: number } | null> => {
	try {
		return JSON.parse(await Bun.file(join(home, ".yard", "canvas", `${id}.json`)).text()) as { x: number; y: number };
	} catch {
		return null;
	}
};

beforeAll(async () => {
	e2e = await startE2E();
	const spec = [...new Glob(`**/${e2e.seeded.container!.slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0];
	if (!spec) throw new Error("the seeded project has no directory on the runner");
	home = dirname(dirname(spec));
	page = await openCanvas(e2e, "alex");
}, 120_000);
afterAll(() => e2e?.stop());

describe("edits made while the runner was going away", () => {
	test(
		"a block moved after the runner froze stays where it was put, survives the runner coming back, and Undo in the toast puts it back",
		journey("offline-edits", () => [page], async () => {
			await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			// A note: its metadata file on disk carries a title the live block has not, which must not count as a change
			// when the runner starts again (the rewrite would race with the held move).
			const block = page.locator(TOP).filter({ hasText: "Open questions" }).first();
			const id = (await block.getAttribute("data-bid"))!;
			// One change the runner has, not saved to history yet: the footer counts it.
			const first = await grip(block);
			await drag(page, first, { x: first.x - 40, y: first.y + 30 });
			const start = await until("the block moved once", () => posOf(page, id), (at) => !!at);
			await until("the runner has the block where it is", () => storedBlock(id), (b) => !!b && b.x === start.x && b.y === start.y, 15_000);
			await sidebarView(page, "projects");
			await page.locator("[data-footer-unsaved]").waitFor(T);
			expect(await page.locator("[data-footer-unsaved]").innerText()).toMatch(/\d+ unsaved/);

			// The runner stops answering but its connection stays: the API still thinks it is online.
			e2e.stack.runner.freeze();
			const from = await grip(block);
			await drag(page, from, { x: from.x + 140, y: from.y + 90 });
			const moved = await until("the block moved", () => posOf(page, id), (at) => at.x !== start.x || at.y !== start.y);
			// The API gives up on the runner (a write it does not answer): the canvas goes read-only, and keeps the move.
			await page.locator("[data-canvas][data-canvas-offline]").waitFor({ timeout: 40_000 });
			expect(await posOf(page, id)).toEqual(moved);
			// What changed waits for the runner: Save says why it cannot, instead of trying and failing.
			const unsaved = page.locator("[data-footer-unsaved]");
			await until("the footer says the changes wait", () => unsaved.innerText(), (t) => /\d+ (changes? )?waiting/.test(t));
			await unsaved.click();
			const blocked = page.locator("[data-save-blocked]");
			await blocked.waitFor(T);
			expect(await blocked.innerText()).toContain("The computer is offline");
			const save = blocked.locator("xpath=..").getByRole("button", { name: "Save" });
			expect(await save.isDisabled()).toBe(true);
			expect(await save.getAttribute("title")).toContain("The computer is offline");
			await page.keyboard.press("Escape");
			await blocked.waitFor({ state: "detached", ...T });

			// The laptop wakes up: a new runner on the same data. The move is applied, and the page says so.
			await e2e.stack.runner.stop();
			await e2e.stack.runner.start();
			const applied = toast(page, /Applied \d+ changes? made while the computer was away/);
			await applied.waitFor({ timeout: 40_000 });
			await page.waitForSelector(CANVAS_READY, T);
			expect(await page.locator("[data-canvas][data-canvas-offline]").count()).toBe(0);
			expect(await posOf(page, id)).toEqual(moved);
			await until("the runner has the move", () => storedBlock(id), (b) => !!b && b.x === moved.x && b.y === moved.y, 20_000);

			// Undo: back to the canvas as it was before the changes made while the runner was away.
			await applied.getByRole("button", { name: "Undo" }).click();
			await toast(page, /Undone/).waitFor({ timeout: 20_000 });
			await until("the block is back where it was", () => posOf(page, id), (at) => at.x === start.x && at.y === start.y, 20_000);
			await until("for the runner too", () => storedBlock(id), (b) => !!b && b.x === start.x && b.y === start.y, 20_000);
			expect(await byId(page, id).count()).toBe(1);
		}),
		180_000,
	);
});
