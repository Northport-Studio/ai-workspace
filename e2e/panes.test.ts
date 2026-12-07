import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openDoc } from "./helpers.ts";

/**
 * Split panes (spec Phase 9 items 5 and 6): the line between two panes resizes them, the layout is kept across a reload
 * until a pane's last tab goes, Reset layout returns to one pane; a tab dragged onto another strip moves there, and
 * dragged onto a composer it is added as context and stays where it was.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const WIDE = { width: 1440, height: 900 };

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
	await alex.locator("[data-view='home']").waitFor(T);
}, 120_000);
afterAll(() => e2e?.stop());

const panes = () => alex.locator("[data-pane-grid] [data-pane]:not([data-pane-body])");
/** Panes on screen: one pane draws no grid, only its strip. */
const paneCount = async () => ((await alex.locator("[data-pane-grid]").count()) ? panes().count() : alex.locator("[data-tab-strip]").count());
const strip = (pane: string) => alex.locator(`[data-pane-strip='${pane}']`);
const paneIds = () => panes().evaluateAll((all) => all.map((el) => el.getAttribute("data-pane")!));
const widths = () => panes().evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().width)));

async function paneMenu(pane: string, item: string) {
	await alex.locator(`[data-pane-menu='${pane}']`).click();
	await alex.locator(`[data-pane-options='${pane}']`).getByRole("menuitem", { name: item }).click();
}

/** Headless Chromium starts no HTML drag from mouse moves: the drag's events are dispatched, the source's own dragstart filling the payload. */
async function drag(from: string, to: string, at: [number, number] = [0.5, 0.5]) {
	await alex.locator(from).first().evaluate(
		(node, [to, at]) => {
			const data = new DataTransfer();
			node.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: data }));
			const target = document.querySelector(to as string)!;
			const box = target.getBoundingClientRect();
			const [x, y] = at as [number, number];
			const point = { clientX: box.left + box.width * x, clientY: box.top + box.height * y };
			for (const kind of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data, ...point }));
			node.dispatchEvent(new DragEvent("dragend", { bubbles: true, cancelable: true, dataTransfer: data }));
		},
		[to, at] as const,
	);
}

/** Home and the seeded project as a kept tab, in one pane, split so the project has a pane of its own on the right. */
async function twoPanes() {
	const slug = e2e.seeded.container!.slug;
	await alex.locator(`[data-sidebar='left'] a[href$='/c/${slug}']`).first().dblclick();
	await alex.locator(`[data-tab-strip] [data-tab='project:${slug}']:not([data-tab-preview])`).waitFor(T);
	await splitRight(slug);
	return { slug, ids: await paneIds() };
}

/** One pane: the project's tab dropped at the right edge of the work area opens a column for it there. */
async function splitRight(slug: string) {
	// A pane's only tab cannot go beside itself: Everything is opened as a second one.
	await alex.locator("[data-sidebar='left'] [data-sidebar-places] [data-sidebar-nav='everything']").click();
	await alex.locator("[data-view='everything']").waitFor(T);
	await drag(`[data-tab-strip] [data-tab='project:${slug}']`, "[data-content-frame]", [0.97, 0.5]);
	await until("2 panes", paneCount, (n) => n === 2);
}

describe("split panes", () => {
	test(
		"the line between panes resizes them, the layout survives a reload, Reset layout returns to one pane, and a pane goes with its last tab",
		journey("panes-resize", () => [alex], async () => {
			const { slug, ids } = await twoPanes();
			const before = await widths();
			const line = alex.locator("[data-pane-line]").first();
			const box = (await line.boundingBox())!;
			await alex.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
			await alex.mouse.down();
			await alex.mouse.move(box.x - 180, box.y + box.height / 2, { steps: 8 });
			await alex.mouse.up();
			const after = await widths();
			expect(after[0]!).toBeLessThan(before[0]! - 120);
			expect(after[1]!).toBeGreaterThan(before[1]! + 120);
			const share = await line.getAttribute("aria-valuenow");

			// Kept across a reload: the same panes, the same share, the project still in the right one.
			await alex.reload({ waitUntil: "domcontentloaded" });
			await until("2 panes", paneCount, (n) => n === 2);
			expect(await paneIds()).toEqual(ids);
			expect(await alex.locator("[data-pane-line]").first().getAttribute("aria-valuenow")).toBe(share);
			await strip(ids[1]!).locator(`[data-tab='project:${slug}']`).waitFor(T);
			await alex.screenshot({ path: "../.yard/screenshots/panes-resized.png" });

			// Reset layout: one pane with every tab, and still one after a reload.
			await paneMenu(ids[0]!, "Reset layout");
			await until("1 panes", paneCount, (n) => n === 1);
			await alex.locator(`[data-tab-strip] [data-tab='project:${slug}']`).waitFor(T);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.locator(`[data-tab-strip] [data-tab='project:${slug}']`).waitFor(T);
			expect(await paneCount()).toBe(1);

			// Split again, then close the right pane's only tab: the pane goes, and stays gone after a reload.
			await splitRight(slug);
			const right = (await paneIds())[1]!;
			const tab = strip(right).locator(`[data-tab='project:${slug}']`);
			await tab.hover();
			// The close button is hidden from the accessibility tree (Delete closes a focused tab); the mouse finds it by its label.
			await tab.locator("button[aria-label^='Close']").click();
			await until("1 panes", paneCount, (n) => n === 1);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await alex.locator("[data-tab-strip] [data-tab='home']").waitFor(T);
			expect(await paneCount()).toBe(1);
		}),
		120_000,
	);

	test(
		"a tab dropped on another strip moves there; dropped on a composer it is added as context and stays where it was",
		journey("panes-tab-drag", () => [alex], async () => {
			const { slug, ids } = await twoPanes();
			// A tab of the right pane dropped on the left pane's strip: it moves, and the right pane, left without tabs, goes.
			await drag(`[data-pane-strip='${ids[1]}'] [data-tab='project:${slug}']`, `[data-pane-strip='${ids[0]}']`, [0.6, 0.5]);
			await until("1 panes", paneCount, (n) => n === 1);
			await alex.locator(`[data-tab-strip] [data-tab='project:${slug}']`).waitFor(T);

			// A doc's tab dragged onto the project's composer is added as context; the tab stays.
			await openDoc(alex, "Main");
			const docTab = "[data-tab-strip] [data-tab-kind='doc']";
			await alex.locator(docTab).first().waitFor(T);
			await alex.locator(`[data-tab-strip] [data-tab='project:${slug}'] a`).first().click();
			const composer = "[data-chat-composer-area] [data-field='box']";
			await alex.locator(composer).waitFor(T);
			const tabsBefore = await alex.locator("[data-tab-strip] [data-tab]").evaluateAll((all) => all.map((el) => el.getAttribute("data-tab")));
			await drag(docTab, composer);
			await alex.locator("[data-composer-chip]", { hasText: "Main" }).first().waitFor(T);
			const tabsAfter = await alex.locator("[data-tab-strip] [data-tab]").evaluateAll((all) => all.map((el) => el.getAttribute("data-tab")));
			expect(tabsAfter).toEqual(tabsBefore);
			await alex.screenshot({ path: "../.yard/screenshots/panes-tab-as-context.png" });
		}),
		120_000,
	);
});
