import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc, type OpenCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { CANVAS_READY, journey, openCanvas, WIDE } from "./helpers.ts";

/**
 * Where a canvas opens: back on the view it was left at, or fitted around its
 * blocks when that view would show none (blocks moved away since, or nothing
 * remembered). The workspace canvas only: a project has no canvas of its own any more (its page lists what it links
 * as rows), so the same checks on a project's canvas, and that the two are remembered apart, have nothing to run on.
 */
let e2e: E2E;
let alex: Page;
let workspaceDoc: OpenCanvasDoc;
let wsUrl: string;
let projectUrl: string;

const WORKSPACE = "[data-view='canvas'] [data-canvas]";
/** Far from where any canvas starts: a view left at the origin shows nothing there. */
const FAR = 9000;

beforeAll(async () => {
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex", WIDE);
	wsUrl = e2e.baseUrl + e2e.path("/:org/w/:workspace");
	projectUrl = e2e.baseUrl + e2e.path("/:org/w/:workspace/c/:container");
	const workspaceId = e2e.seeded.workspace!.id;
	const open = (docId: string) => openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId });
	workspaceDoc = await open(`ws:${workspaceId}`);
}, 120_000);
afterAll(async () => {
	workspaceDoc?.close();
	await e2e?.stop();
});

/** Pan and zoom of the canvas under `scope`. */
async function viewIn(page: Page, scope: string): Promise<{ x: number; y: number; zoom: number }> {
	const transform = await page.locator(`${scope} [data-canvas-layer]`).first().evaluate((el) => (el as HTMLElement).style.transform);
	const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(transform);
	if (!m) throw new Error(`unexpected canvas transform: ${transform}`);
	return { x: Number(m[1]), y: Number(m[2]), zoom: Number(m[3]) };
}

/** How many blocks of the canvas under `scope` are (at least partly) on screen. */
const onScreen = (page: Page, scope: string) =>
	page.locator(scope).first().evaluate((canvas) => {
		const frame = canvas.getBoundingClientRect();
		return [...canvas.querySelectorAll("[data-canvas-layer] > [data-bid]")].filter((el) => {
			const r = el.getBoundingClientRect();
			return r.right > frame.left && r.left < frame.right && r.bottom > frame.top && r.top < frame.bottom;
		}).length;
	});

/** Pans the canvas under `scope` with the wheel, over an empty part of it. */
async function pan(page: Page, scope: string, dx: number, dy: number) {
	const box = (await page.locator(scope).first().boundingBox())!;
	// Left of the middle, over the canvas itself.
	await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
	for (let i = 0; i < 4; i++) await page.mouse.wheel(dx / 4, dy / 4);
}

/** Every block on the canvas itself moved by `dx` to the right. */
function shiftAll(doc: OpenCanvasDoc, dx: number) {
	for (const block of doc.blocks().filter((b) => !b.parent)) doc.update(block.id, { x: block.x + dx });
}

const near = (a: { x: number; y: number; zoom: number }, b: { x: number; y: number; zoom: number }) =>
	Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1 && Math.abs(a.zoom - b.zoom) < 0.001;

async function openWorkspace() {
	await alex.goto(wsUrl, { waitUntil: "domcontentloaded" });
	await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
}
/** Somewhere else: a project's page, which has no canvas. */
async function openProject() {
	await alex.goto(projectUrl, { waitUntil: "domcontentloaded" });
	await alex.waitForSelector("[data-view='container'] [data-project-page]", { timeout: 20_000 });
	expect(await alex.locator("[data-view='container'] [data-canvas]").count()).toBe(0);
}

describe("a canvas opens where it was left, or fitted, never on empty space", () => {
	test(
		"the workspace canvas comes back to the view it was left at; with its blocks moved away it opens fitted",
		journey("canvas-view-workspace", () => [alex], async () => {
			const opened = await viewIn(alex, WORKSPACE);
			await pan(alex, WORKSPACE, 240, 160);
			const left = await until("panned", () => viewIn(alex, WORKSPACE), (v) => !near(v, opened));
			// The view is remembered a moment after the panning stops.
			await alex.waitForTimeout(600);
			await openProject();
			await openWorkspace();
			await until("back where it was left", () => viewIn(alex, WORKSPACE), (v) => near(v, left));
			expect(await onScreen(alex, WORKSPACE)).toBeGreaterThan(0);

			// Someone moves every block far away: the remembered view would be empty, so it opens fitted.
			shiftAll(workspaceDoc, FAR);
			await until("moved for the runner", async () => workspaceDoc.blocks().filter((b) => !b.parent).every((b) => b.x >= FAR - 2000), (all) => all);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			const total = await alex.locator(`${WORKSPACE} [data-canvas-layer] > [data-bid]`).count();
			await until("every block in view", () => onScreen(alex, WORKSPACE), (n) => n > 0 && n === total);
		}),
		60_000,
	);
});

describe("a sideways swipe on the canvas stays on the page", () => {
	test(
		"the wheel going sideways pans over the canvas and goes nowhere over its toolbar, so the browser never takes it for Back",
		journey("canvas-view-swipe", () => [alex], async () => {
			await openWorkspace();
			// What the browser is left with: a wheel nobody cancelled is its to turn into Back or Forward.
			await alex.evaluate(() => {
				const seen: boolean[] = [];
				(window as unknown as { wheels: boolean[] }).wheels = seen;
				window.addEventListener("wheel", (event) => seen.push(event.defaultPrevented));
			});
			const wheels = () => alex.evaluate(() => (window as unknown as { wheels: boolean[] }).wheels.splice(0));

			const before = await viewIn(alex, WORKSPACE);
			await pan(alex, WORKSPACE, -200, 0);
			await until("panned sideways", () => viewIn(alex, WORKSPACE), (v) => Math.abs(v.x - before.x - 200) <= 1 && Math.abs(v.y - before.y) <= 1);
			expect(await wheels()).toEqual([true, true, true, true]);

			// Over the toolbar there is nothing to pan or scroll: the swipe is taken all the same.
			const bar = (await alex.locator(`${WORKSPACE} [data-canvas-toolbar]`).first().boundingBox())!;
			await alex.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
			await alex.mouse.wheel(-120, 0);
			await until("the wheel arrived", wheels, (seen) => seen.length > 0).then((seen) => expect(seen).toEqual([true]));
			expect(await alex.evaluate(() => document.documentElement.style.getPropertyValue("overscroll-behavior-x"))).toBe("none");

			// A page without a canvas keeps the browser's swipe.
			await openProject();
			expect(await alex.evaluate(() => document.documentElement.style.getPropertyValue("overscroll-behavior-x"))).toBe("");
		}),
		60_000,
	);
});

test("the journeys logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
