import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, sidebarView } from "./helpers.ts";

/**
 * One sidebar for the whole workspace: going between a sheet, a prototype, a doc and a project keeps the very same
 * element on the page, how far it is scrolled, Projects or Resources, what is unfolded, and no row goes away on the way.
 * The tabs above the work have one width, cut long names, and show a card instead of a browser tip.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 700 }, { docs: true });
}, 180_000);
afterAll(() => e2e?.stop());

describe("a steady sidebar", () => {
	test(
		"sheet to prototype to doc to project: same node, same scroll, same view, no row lost",
		journey("sidebar-steady", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const put = (path: string, content: string) => e2e.api("alex", `/v1/workspaces/${ws}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });
			const dir = "prototypes/steady";
			const screen = { id: "home", name: "Home", page: `${dir}/round-1/home.html`, image: `${dir}/round-1/shots/home.svg` };
			await put(screen.page, "<!doctype html><title>Steady</title><h1>Steady</h1>\n");
			await put(screen.image, `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#eef"/></svg>\n`);
			await put(`${dir}/prototype.json`, JSON.stringify({ title: "Steady prototype", rounds: [{ round: 1, screens: [{ id: "home", name: "Home", page: "round-1/home.html", image: "round-1/shots/home.svg" }] }] }));
			const doc = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `ws:${ws}` });
			let docId = "";
			let protoId = "";
			try {
				// Enough docs for the list to scroll.
				for (let i = 0; i < 30; i++) docId = doc.addDoc(`Steady doc ${String(i).padStart(2, "0")}`);
				const changes = { changed: [], untouched: [] };
				protoId = doc.add({ type: "prototype", x: 1000, y: 60, title: "Steady prototype", dir, round: 1, screens: [screen], rounds: [{ round: 1, screens: [screen], changes }], changes, by: "Alex" });
			} finally {
				doc.close();
			}
			await until("the docs and the prototype are listed", () => e2e.api<{ docs: unknown[]; prototypes: { id: string }[] }>("alex", `/v1/workspaces/${ws}/library`), (lib) => lib.docs.length >= 30 && lib.prototypes.some((p) => p.id === protoId), 30_000);
			const sheet = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/sheets`, { json: { name: "Steady sheet" } });
			const base = e2e.path("/:org/w/:workspace");
			const project = e2e.seeded.container!;

			await alex.goto(`${e2e.baseUrl}${base}/canvases/${sheet.id}`, { waitUntil: "domcontentloaded" });
			const list = await sidebarView(alex, "resources");
			await list.locator("[data-nav-doc]").nth(20).waitFor(T);

			const scroller = await alex.locator("[data-nav-scroll]").elementHandle();
			const sidebar = await alex.locator("[data-sidebar='left']").elementHandle();
			await scroller!.evaluate((el) => {
				el.scrollTop = 240;
			});
			expect(await scroller!.evaluate((el) => el.scrollTop)).toBe(240);
			// Rows taken off the page while going places: a flash, whether or not they come back.
			await alex.evaluate(() => {
				const lost: string[] = [];
				(window as unknown as { lostRows: string[] }).lostRows = lost;
				new MutationObserver((records) => {
					for (const record of records) for (const node of record.removedNodes) if (node instanceof HTMLElement && (node.matches("[data-nav-doc]") || node.querySelector("[data-nav-doc]"))) lost.push(node.getAttribute("data-nav-doc") ?? "group");
				}).observe(document.querySelector("[data-nav-scroll]")!, { childList: true, subtree: true });
			});

			const stops: [string, string, string][] = [
				["prototype", `${base}/prototypes/${protoId}`, "[data-prototype-page]"],
				["doc", `${base}/docs/${docId}`, "[data-doc-page]"],
				["project", `${base}/c/${project.slug}`, "[data-project-work]"],
				["sheet", `${base}/canvases/${sheet.id}`, "[data-view='canvas']"],
			];
			for (const [name, href, ready] of stops) {
				// Going by an address the page has: a link, as a row or a tab would be.
				await alex.evaluate((to) => {
					const link = Object.assign(document.createElement("a"), { href: to });
					document.querySelector("[data-work-area]")!.append(link);
					link.click();
					link.remove();
				}, href);
				await alex.locator(ready).first().waitFor(T);
				await alex.waitForTimeout(400);
				const state = await alex.evaluate(([bar, scroll]) => ({ sameBar: bar === document.querySelector("[data-sidebar='left']"), sameScroll: scroll === document.querySelector("[data-nav-scroll]"), top: (scroll as HTMLElement).scrollTop, view: document.querySelector("[data-sidebar-view='resources']")?.getAttribute("aria-pressed") }), [sidebar, scroller] as const);
				expect({ at: name, ...state }).toEqual({ at: name, sameBar: true, sameScroll: true, top: 240, view: "true" });
			}
			expect(await alex.evaluate(() => (window as unknown as { lostRows: string[] }).lostRows)).toEqual([]);
		}),
		120_000,
	);

	test(
		"tabs have one width and a card with the whole name, and no browser tip",
		journey("tabs-uniform", () => [alex], async () => {
			await alex.locator("[data-tab-strip] [data-tab^='project:']").waitFor(T);
			const widths = await alex.locator("[data-tab-strip] [data-tab]").evaluateAll((tabs) => tabs.map((tab) => Math.round(tab.getBoundingClientRect().width)));
			expect(widths.length).toBeGreaterThanOrEqual(2);
			expect(new Set(widths).size).toBe(1);
			const project = alex.locator("[data-tab-strip] [data-tab^='project:']");
			expect(await project.locator("[title]").count()).toBe(0);
			await project.hover();
			const card = alex.locator("[data-tab-card]");
			await card.waitFor(T);
			expect(await card.locator("[data-tab-card-title]").innerText()).toBe((await e2e.api<{ title: string }>("alex", `/v1/containers/${e2e.seeded.container!.id}`)).title);
			expect(await card.locator("[data-tab-card-kind]").innerText()).toBe("Project");
			await alex.mouse.move(700, 500);
			await card.waitFor({ state: "detached", ...T });
		}),
		60_000,
	);
});
