import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, navSection, sidebarView } from "./helpers.ts";

/**
 * One sidebar for the whole workspace: going between a sheet, a prototype, a doc and a project keeps the very same
 * element on the page, the same list in it, its sections folded or unfolded as they were, and no row goes away on the way.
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
			// The sidebar's list: Projects unfolded with its rows, Recents folded (what is visited on the way goes into it).
			const list = await navSection(alex, "projects");
			await list.locator("[data-nav-doc]").first().waitFor(T);
			const recentsFold = alex.locator("[data-sidebar='left'] [data-nav-section-fold='recent']");
			if ((await recentsFold.getAttribute("aria-expanded")) === "true") await recentsFold.click();
			await alex.locator("[data-sidebar='left'] [data-nav-kind-section='recent'][data-folded]").waitFor(T);
			expect(await alex.locator("[data-sidebar='left'] [data-nav-kind-section='active'][data-folded]").count()).toBe(0);

			const scroller = await alex.locator("[data-sidebar='left'] [data-sidebar-list]").elementHandle();
			const sidebar = await alex.locator("[data-sidebar='left']").elementHandle();
			// Rows taken off the page while going places: a flash, whether or not they come back.
			await alex.evaluate(() => {
				const lost: string[] = [];
				(window as unknown as { lostRows: string[] }).lostRows = lost;
				new MutationObserver((records) => {
					for (const record of records) for (const node of record.removedNodes) if (node instanceof HTMLElement && (node.matches("[data-nav-doc]") || node.querySelector("[data-nav-doc]"))) lost.push(node.getAttribute("data-nav-doc") ?? "group");
				}).observe(document.querySelector("[data-sidebar='left'] [data-sidebar-list]")!, { childList: true, subtree: true });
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
				const state = await alex.evaluate(([bar, scroll]) => ({ sameBar: bar === document.querySelector("[data-sidebar='left']"), sameList: scroll === document.querySelector("[data-sidebar='left'] [data-sidebar-list]"), recents: document.querySelector("[data-nav-section-fold='recent']")?.getAttribute("aria-expanded"), projects: document.querySelector("[data-nav-kind-section='active']")?.hasAttribute("data-folded") }), [sidebar, scroller] as const);
				expect({ at: name, ...state }).toEqual({ at: name, sameBar: true, sameList: true, recents: "false", projects: false });
			}
			expect(await alex.evaluate(() => (window as unknown as { lostRows: string[] }).lostRows)).toEqual([]);
		}),
		120_000,
	);

	test(
		"a tab only passed through gives way to the next; opened again, double clicked or written in, it stays",
		journey("tabs-preview", () => [alex], async () => {
			const base = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
			const slug = e2e.seeded.container!.slug;
			const strip = alex.locator("[data-tab-strip]");
			const tab = (key: string) => strip.locator(`[data-tab='${key}']`);
			const projectRow = alex.locator(`[data-sidebar='left'] [data-nav-kind-section='active'] a[href$='/c/${slug}']`);
			const stays = (key: string) => strip.locator(`[data-tab='${key}']:not([data-tab-preview])`).waitFor(T);
			const clear = async () => {
				await alex.evaluate(() => {
					for (const key of Object.keys(localStorage)) if (key.startsWith("yard:tabs:")) localStorage.removeItem(key);
				});
				await alex.goto(`${base}/insights`, { waitUntil: "domcontentloaded" });
				await tab("page:insights").waitFor(T);
			};
			// Cleared again after the page went away, in case it wrote what it held as it went.
			await clear();
			await clear();
			await sidebarView(alex, "projects");
			// Active lists the open projects; the earlier ones are on the Projects page.
			expect(await strip.locator("[data-tab]").count()).toBe(2); // Home, and the page

			// Passing through: the project takes the page's spot, in italics.
			await projectRow.click();
			await tab(`project:${slug}`).waitFor(T);
			expect(await tab("page:insights").count()).toBe(0);
			expect(await tab(`project:${slug}`).getAttribute("data-tab-preview")).toBe("");

			// Its row pressed again: it stays, and the next place opens beside it.
			await strip.locator(`[data-tab="project:${slug}"][data-tab-active]`).waitFor(T);
			await projectRow.click();
			await stays(`project:${slug}`);
			await alex.goto(`${base}/monitors`, { waitUntil: "domcontentloaded" });
			await tab("page:monitors").waitFor(T);
			await stays(`project:${slug}`);
			expect(await tab("page:monitors").getAttribute("data-tab-preview")).toBe("");

			// Its tab pressed while on screen: the same.
			await tab("page:monitors").locator("a").click();
			await stays("page:monitors");
			await alex.goto(`${base}/insights`, { waitUntil: "domcontentloaded" });
			await tab("page:insights").waitFor(T);
			expect(await strip.locator("[data-tab]").count()).toBe(4); // Home, and three pages

			// A double click on a tab that is not on screen.
			await alex.goto(base, { waitUntil: "domcontentloaded" });
			await tab("page:insights").waitFor(T);
			await tab("page:insights").locator("a").dblclick();
			await stays("page:insights");

			// Writing in a page's composer, and a reload keeps what stayed and what did not.
			await alex.goto(`${base}/feedback`, { waitUntil: "domcontentloaded" });
			await tab("page:feedback").waitFor(T);
			await alex.goto(`${base}/apps`, { waitUntil: "domcontentloaded" });
			await tab("page:apps").waitFor(T);
			expect(await tab("page:feedback").count()).toBe(0);
			await alex.goto(`${base}/insights`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-composer-text]").first().pressSequentially("a question");
			await stays("page:insights");
			await alex.reload({ waitUntil: "domcontentloaded" });
			await tab("page:apps").waitFor(T);
			expect(await tab("page:apps").getAttribute("data-tab-preview")).toBe("");
			await stays("page:insights");
		}),
		60_000,
	);

	test(
		"tabs have one width and a card with the whole name, and no browser tip",
		journey("tabs-uniform", () => [alex], async () => {
			const base = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
			await alex.goto(`${base}/c/${e2e.seeded.container!.slug}`, { waitUntil: "domcontentloaded" });
			// Pressed while on screen it stays, so the next page has a tab beside it.
			await alex.locator("[data-tab-strip] [data-tab^='project:'][data-tab-active] a").click();
			await alex.locator("[data-tab-strip] [data-tab^='project:']:not([data-tab-preview])").waitFor(T);
			await alex.goto(`${base}/monitors`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-tab-strip] [data-tab='page:monitors'][data-tab-active]").waitFor(T);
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
