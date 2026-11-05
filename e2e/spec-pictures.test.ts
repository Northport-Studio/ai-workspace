import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot } from "./helpers.ts";

/**
 * Pictures in a project's spec: a before-shot under `.yard/screenshots/` and the project's prototype, referenced on
 * lines of their own one after the other, show side by side; the prototype as its kept screens (not the capture of today, not a screen
 * marked not kept). A pressed screen opens the Screens tab on that screen. On a phone the two stack.
 */
let e2e: E2E;
let alex: Page;
let base = "";
let slug = "";
let protoId = "";
const T = { timeout: 20_000 };
const ws = () => e2e.seeded.workspace!.id;

const picture = (fill: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="${fill}"/></svg>\n`;
const DIR = "prototypes/bulk";
const screen = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, page: `${DIR}/round-1/${id}.html`, image: `${DIR}/round-1/shots/${id}.svg`, ...extra });
const SCREENS = [screen("today", "The page today", { capture: true }), screen("grid", "Grid"), screen("bar", "Bulk bar"), screen("old", "Old idea", { kept: false })];

beforeAll(async () => {
	e2e = await startE2E();
	base = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
	const made = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${ws()}/containers`, { json: { title: "Bulk select", instructions: "", start: false, flow: "direct", blockIds: [], repos: [] } });
	slug = made.slug;
	await until("the project is set up", () => e2e.api<{ status: string }>("alex", `/v1/containers/${made.id}`), (row) => row.status !== "creating", 60_000);

	const put = (path: string, content: string) => e2e.api("alex", `/v1/workspaces/${ws()}/fs/file?scope=container&container=${slug}&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });
	for (const one of SCREENS) {
		await put(one.page, `<!doctype html><title>${one.name}</title><h1>${one.name}</h1>\n`);
		await put(one.image, picture(one.id === "bar" ? "#cde" : "#dde"));
	}
	await put(".yard/screenshots/before-library.svg", picture("#edd"));
	const doc = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `ctr:${ws()}:${slug}` });
	try {
		const changes = { changed: [], untouched: [] };
		protoId = doc.add({ type: "prototype", x: 100, y: 60, title: "Bulk select", dir: DIR, round: 1, screens: SCREENS, rounds: [{ round: 1, screens: SCREENS, changes }], changes, by: "Alex" });
	} finally {
		doc.close();
	}
	await put("spec.md", `# Bulk select\n\n## Goal\n\nSelect many assets at once.\n\n## Visuals\n\n[[image:.yard/screenshots/before-library.svg]](Today: the library)\n\n[[block:${protoId}]](Proposed: bulk bar)\n\n## Acceptance criteria\n\n- [ ] Works (must)\n`);
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 });
}, 240_000);
afterAll(() => e2e?.stop());

describe("pictures in a project's spec", () => {
	test(
		"a before-shot and a prototype sit side by side, and a pressed screen opens the Screens tab on it",
		journey("spec-pictures", () => [alex], async () => {
			await alex.goto(`${base}/c/${slug}?tab=plan`, { waitUntil: "domcontentloaded" });
			const spec = alex.locator("[data-spec-editor]");
			const before = spec.locator(".note-reference[data-shown='image']");
			const proto = spec.locator(".note-reference[data-shown='prototype']");
			await proto.locator("[data-reference-screen='bar'] img").waitFor(T);
			await before.locator("img").waitFor(T);

			// The kept screens only: not the capture of today, not the one marked not kept.
			expect(await proto.locator("[data-reference-screen]").evaluateAll((els) => els.map((el) => el.getAttribute("data-reference-screen")))).toEqual(["grid", "bar"]);
			await expect(proto.textContent()).resolves.toContain("round 1 · 2 screens");
			// Every picture loaded.
			await until("the pictures load", () => spec.locator("img").evaluateAll((imgs) => imgs.every((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0)), (loaded) => loaded, 20_000);

			// Side by side: one row, the before-shot first.
			await before.evaluate((el) => el.scrollIntoView({ block: "center" }));
			const a = (await before.boundingBox())!;
			const b = (await proto.boundingBox())!;
			expect(Math.abs(a.y - b.y)).toBeLessThan(2);
			expect(b.x).toBeGreaterThan(a.x + a.width);
			await keepShot(alex, "spec-pictures");

			// A screen opens the Screens tab, that screen large.
			await proto.locator("[data-reference-screen='bar']").click();
			await until("the Screens tab", async () => new URL(alex.url()).searchParams.get("tab"), (tab) => tab === "screens", 20_000);
			await alex.locator("[data-project-screens] [data-screen-view='bar']").waitFor(T);
			expect(await alex.locator(`[data-project-prototype='${protoId}']`).count()).toBe(1);
		}),
		120_000,
	);

	test(
		"on a phone the pictures stack",
		journey("spec-pictures-phone", () => [alex], async () => {
			await alex.setViewportSize({ width: 390, height: 844 });
			await alex.goto(`${base}/c/${slug}?tab=plan`, { waitUntil: "domcontentloaded" });
			const spec = alex.locator("[data-spec-editor]");
			const before = spec.locator(".note-reference[data-shown='image']");
			const proto = spec.locator(".note-reference[data-shown='prototype']");
			await proto.locator("[data-reference-screen='bar'] img").waitFor(T);
			await before.evaluate((el) => el.scrollIntoView({ block: "start" }));
			const a = (await before.boundingBox())!;
			const b = (await proto.boundingBox())!;
			expect(b.y).toBeGreaterThanOrEqual(a.y + a.height - 1);
			// Nothing wider than the screen.
			expect(await alex.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
			await keepShot(alex, "spec-pictures-phone");
		}),
		120_000,
	);
});
