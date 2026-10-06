import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { openCanvasDoc, type OpenCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openCanvas, WIDE } from "./helpers.ts";

/**
 * Arrows between blocks as an agent draws them: a `yard-canvas connect` request left in the workspace's
 * `.yard/run/canvas/` is carried out by the runner, and every open canvas draws the arrow with its head and label.
 * Zoomed out below 50%, the canvas shows block titles only.
 */
let e2e: E2E;
let alex: Page;
let doc: OpenCanvasDoc;

const CANVAS = "[data-view='canvas'] [data-canvas]";

beforeAll(async () => {
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex", WIDE);
	doc = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `ws:${e2e.seeded.workspace!.id}` });
}, 120_000);
afterAll(async () => {
	doc?.close();
	await e2e?.stop();
});

/** The workspace's directory on the runner: where the block's metadata file is written. */
async function homeOf(blockId: string): Promise<string> {
	return until(
		"the block's file on the runner",
		async () => [...new Glob(`**/.yard/canvas/${blockId}.json`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0] ?? null,
		(file) => !!file,
	).then((file) => dirname(dirname(dirname(file!))));
}

/** What `yard-canvas` does in a box: leaves a request, then waits for the runner's answer. */
async function yardCanvas(home: string, request: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
	const dir = join(home, ".yard", "run", "canvas");
	mkdirSync(dir, { recursive: true });
	const name = `e2e-${Date.now()}`;
	writeFileSync(join(dir, `.${name}.tmp`), JSON.stringify(request));
	renameSync(join(dir, `.${name}.tmp`), join(dir, `${name}.json`));
	return until(
		"the runner's answer",
		async () => {
			try {
				return JSON.parse(readFileSync(join(dir, `${name}.result.json`), "utf8"));
			} catch {
				return null;
			}
		},
		(answer) => !!answer,
	);
}

describe("arrows between blocks", () => {
	test(
		"yard-canvas connect draws an arrow with its label; zoomed out, blocks show titles only",
		journey("canvas-connectors", () => [alex], async () => {
			const api = doc.add({ type: "note", x: 120, y: 520, title: "", by: "Agent" }, "## API\n\nServes the app.\n");
			const db = doc.add({ type: "note", x: 620, y: 620, title: "", by: "Agent" }, "## Database\n\nPostgres.\n");
			const home = await homeOf(api);
			await homeOf(db);

			expect(await yardCanvas(home, { op: "connect", from: api, to: db, label: "reads" })).toMatchObject({ ok: true });
			const arrow = alex.locator(`${CANVAS} [data-edge-link='l:${api}:${db}']`);
			await arrow.waitFor({ state: "attached", timeout: 15_000 });
			expect(await arrow.getAttribute("marker-end")).toMatch(/^url\(#canvas-arrow-/);
			expect(await alex.locator(`${CANVAS} [data-edge-label]`).filter({ hasText: "reads" }).count()).toBe(1);
			// The arrow leaves API's right edge and ends at the database's left edge.
			const d = (await arrow.getAttribute("d"))!;
			const [, x0] = /^M(-?[\d.]+) /.exec(d)!;
			const end = /,(-?[\d.]+) (-?[\d.]+)$/.exec(d)!;
			expect(Number(x0)).toBeGreaterThan(120);
			expect(Number(end[1])).toBe(620);

			// Removing it takes the arrow away.
			expect(await yardCanvas(home, { op: "connect", from: api, to: db, remove: true })).toMatchObject({ ok: true });
			await arrow.waitFor({ state: "detached", timeout: 15_000 });

			// Zoomed out below 50%: titles only, no note text.
			const canvas = alex.locator(CANVAS);
			expect(await canvas.getAttribute("data-detail")).toBeNull();
			for (let i = 0; i < 6; i++) await alex.getByRole("button", { name: "Zoom out" }).click();
			await until("titles only", () => canvas.getAttribute("data-detail"), (v) => v === "titles");
			const title = alex.locator(`${CANVAS} [data-bid='${api}'] [data-block-title-only]`);
			await title.waitFor({ timeout: 10_000 });
			expect((await title.textContent())?.trim()).toBe("API");
			expect(await alex.locator(`${CANVAS} [data-bid='${api}']`).textContent()).not.toContain("Serves the app.");
			// Back in, the contents return.
			for (let i = 0; i < 6; i++) await alex.getByRole("button", { name: "Zoom in" }).click();
			await until("contents again", () => canvas.getAttribute("data-detail"), (v) => v === null);
		}),
		90_000,
	);
});

test("the journeys logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
