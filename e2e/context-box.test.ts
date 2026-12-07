import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, resourcesFolder, setRole } from "./helpers.ts";

/**
 * The context box above New project: it shows while anything is dragged, even empty, and takes the drop; what is in it
 * is the overview composer's context too (removing it in one removes it in both); its menu starts a project with it,
 * pins it all and clears it; its grip drags it all at once, into a doc as one group of references (a snapshot) and onto
 * the overview's Pinned. A viewer has no box.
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

const sidebar = (page: Page) => page.locator("[data-sidebar='left']").first();
const box = (page: Page) => sidebar(page).locator("[data-context-box]");
/** The docs on the Files page's list (the sidebar lists projects and pins, not docs). */
const docRows = (page: Page) => page.locator("[data-view='everything'] [data-files-list] [data-nav-kind='doc']");

/** A drag as its events with one payload (a headless browser does not pause over a target). */
async function drag(page: Page, from: Locator, to: () => Locator): Promise<void> {
	const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
	await from.dispatchEvent("dragstart", { dataTransfer });
	const target = to();
	await target.waitFor(T);
	await target.dispatchEvent("dragenter", { dataTransfer });
	await target.dispatchEvent("dragover", { dataTransfer });
	await target.dispatchEvent("drop", { dataTransfer });
	await page.evaluate(() => window.dispatchEvent(new DragEvent("dragend")));
}

/**
 * The first doc or repository of Everything's list, dropped into the context box: its key. Everything has no
 * Repositories chip (a repository is one of its Files, which show as a tree), so a repository is found under All.
 */
async function gather(page: Page, chip: "docs" | "repos" = "docs"): Promise<string> {
	await resourcesFolder(page, chip === "docs" ? "docs" : "recent");
	const row = page.locator(`[data-view='everything'] [data-files-list] [data-nav-kind='${chip === "docs" ? "doc" : "repo"}']`).first();
	await row.waitFor(T);
	const key = `${chip === "docs" ? "doc" : "repo"}:${await row.getAttribute("data-nav-doc")}`;
	await drag(page, row.locator("a").first(), () => sidebar(page).locator("[data-drop-target='context']"));
	await box(page).locator(`[data-context-chip='${key}']`).waitFor(T);
	await resourcesFolder(page, "docs");
	return key;
}

/** A new doc of the workspace, open: More in workspace, New doc. */
async function newDoc(page: Page): Promise<void> {
	await page.locator("[data-sidebar='left'] [data-sidebar-more]").click();
	await page.locator("[data-more-item='new-doc']").click();
	await page.locator("[data-doc-body] .ProseMirror").first().waitFor(T);
	// The page opens on `/docs/new` and then on the doc it made, by its id.
	await page.waitForURL((url) => /\/docs\/[^/]+$/.test(url.pathname) && !url.pathname.endsWith("/docs/new"), T);
}

async function menu(page: Page, action: "start" | "attach" | "pin" | "clear"): Promise<void> {
	await box(page).locator("[data-context-head]").click();
	await page.locator(`[data-context-action='${action}']`).click();
}

describe("the context box", () => {
	test(
		"it is there while something is dragged, even empty, lights up only under the pointer, and takes the drop as a chip",
		journey("context-box-drop", () => [alex], async () => {
			expect(await box(alex).count()).toBe(0);
			await resourcesFolder(alex, "docs");
			const row = docRows(alex).first();
			await row.waitFor(T);
			const dataTransfer = await alex.evaluateHandle(() => new DataTransfer());
			await row.locator("a").first().dispatchEvent("dragstart", { dataTransfer });
			await box(alex).locator("[data-context-drop]").waitFor(T);
			expect(await box(alex).getAttribute("data-dragging")).toBe("");
			// R31: only the target under the pointer lights up; the box waits until the pointer reaches it.
			expect(await box(alex).getAttribute("data-drop-lit")).toBeNull();
			await box(alex).dispatchEvent("dragenter", { dataTransfer });
			await until("the box lit up under the pointer", () => box(alex).getAttribute("data-drop-lit"), (lit) => lit === "");
			await alex.evaluate(() => window.dispatchEvent(new DragEvent("dragend")));
			await until("the empty box went with the drag", () => box(alex).count(), (n) => n === 0);
			const key = await gather(alex);
			expect(await box(alex).getAttribute("data-context-box")).toBe("1");
			// The same chip in the overview's composer; removing it there takes it out of the box too.
			await sidebar(alex).locator("[data-sidebar-places] [data-sidebar-nav='home']").click();
			const chip = alex.locator(`[data-overview-composer] [data-composer-chip='${key}']`);
			await chip.waitFor(T);
			await chip.locator("button[aria-label^='Remove']").click();
			await until("it left the box", () => box(alex).count(), (n) => n === 0);
		}),
	);

	test(
		"its menu lists what is in it, removes one, pins them all, and clears it; it holds across a reload",
		journey("context-box-menu", () => [alex], async () => {
			const first = await gather(alex, "docs");
			const second = await gather(alex, "repos");
			await alex.reload({ waitUntil: "domcontentloaded" });
			await box(alex).locator(`[data-context-chip='${second}']`).waitFor(T);
			await box(alex).locator("[data-context-head]").click();
			await alex.locator(`[data-context-row='${first}']`).waitFor(T);
			await alex.screenshot({ path: "test-results/screenshots/context-box-menu.png" });
			await alex.locator(`[data-context-remove='${second}']`).click();
			await until("one left", () => box(alex).getAttribute("data-context-box"), (n) => n === "1");
			await alex.keyboard.press("Escape");
			await menu(alex, "pin");
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/pinned")}`);
			await alex.locator(`[data-overview-section='pinned'] [data-pinned-card='${first}']`).waitFor(T);
			await menu(alex, "clear");
			await until("the box is gone", () => box(alex).count(), (n) => n === 0);
			// Unpinned again from its card's menu.
			await alex.locator(`[data-pinned-menu='${first}']`).click();
			await alex.locator("[data-pinned-unpin]").click();
			await until("unpinned", () => alex.locator(`[data-pinned-card='${first}']`).count(), (n) => n === 0);
		}),
	);

	test(
		"Start a project with it opens the overview with the composer focused and the context in it",
		journey("context-box-start", () => [alex], async () => {
			const key = await gather(alex);
			await docRows(alex).first().locator("a").first().click();
			await alex.locator("[data-doc-body]").waitFor(T);
			await menu(alex, "start");
			await alex.locator("[data-view='home'][data-overview]").waitFor(T);
			await alex.locator(`[data-overview-composer] [data-composer-chip='${key}']`).waitFor(T);
			await until("the composer has the focus", () => alex.evaluate(() => !!document.activeElement?.closest("[data-overview-composer]")), (on) => on);
			await menu(alex, "clear");
		}),
	);

	test(
		"its grip drags it all at once: into a doc as one group of references, a snapshot; onto Pinned, each pinned",
		journey("context-box-group", () => [alex], async () => {
			const one = await gather(alex, "docs");
			const two = await gather(alex, "repos");
			await newDoc(alex);
			const made = new URL(alex.url()).pathname.split("/").pop()!;
			await drag(alex, box(alex).locator("[data-context-grip]"), () => alex.locator("[data-doc-body] .ProseMirror").first());
			const group = alex.locator("[data-doc-body] [data-refgroup]").last();
			await group.waitFor(T);
			expect(await group.locator("[data-refgroup-head]").innerText()).toContain("Context · 2 references");
			expect(await group.locator(".doc-refgroup-rows > *").count()).toBe(2);
			await alex.screenshot({ path: "test-results/screenshots/context-box-group.png" });
			// A snapshot: the box changes, the group does not.
			await box(alex).locator("[data-context-head]").click();
			await alex.locator(`[data-context-remove='${two}']`).click();
			await alex.keyboard.press("Escape");
			await until("one left in the box", () => box(alex).getAttribute("data-context-box"), (n) => n === "1");
			expect(await group.locator(".doc-refgroup-rows > *").count()).toBe(2);
			// Onto the overview's Pinned: each ref pinned.
			await gather(alex, "repos");
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/pinned")}`);
			const grid = alex.locator("[data-overview-section='pinned'] [data-pinned-grid]");
			await grid.waitFor(T);
			await drag(alex, box(alex).locator("[data-context-grip]"), () => grid);
			for (const key of [one, two]) await alex.locator(`[data-pinned-card='${key}']`).waitFor(T);
			// Expand into N: the group gives way to its references.
			await resourcesFolder(alex, "docs");
			await docRows(alex).and(alex.locator(`[data-nav-doc='${made}']`)).locator("a").first().click();
			await group.locator("[data-refgroup-expand]").click();
			await until("the group is gone", () => alex.locator("[data-doc-body] [data-refgroup]").count(), (n) => n === 0);
			// Attach to a doc: its references go at the end of that doc.
			const cards = () => alex.locator("[data-doc-body] [data-reference]").count();
			const before = await cards();
			await menu(alex, "attach");
			await alex.locator(`[data-context-attach-target='${made}']`).click();
			await until("attached to the doc", cards, (n) => n > before);
			await menu(alex, "clear");
		}),
	);

	test(
		"a viewer has no context box, not even while dragging",
		journey("context-box-viewer", () => [alex], async () => {
			await setRole(e2e, "hannah", "viewer");
			const viewer = await e2e.open("hannah", "/:org/w/:workspace", WIDE, { docs: true });
			await resourcesFolder(viewer, "docs");
			const row = docRows(viewer).first();
			await row.waitFor(T);
			const dataTransfer = await viewer.evaluateHandle(() => new DataTransfer());
			await row.locator("a").first().dispatchEvent("dragstart", { dataTransfer });
			await viewer.waitForTimeout(300);
			expect(await box(viewer).count()).toBe(0);
			await viewer.close();
			await setRole(e2e, "hannah", "editor");
		}),
	);
});

test("the context box logged no errors", () => {
	expect(e2e.errors.filter((e) => !/status of 409/.test(e))).toEqual([]);
});
