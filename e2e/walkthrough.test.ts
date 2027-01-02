import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, makeItem, seededProject, WIDE } from "./helpers.ts";

/**
 * Every page of the new shell has a place, walked as a person would: each W page (items, inbox, chat, runs, people,
 * agents, pinned, history) and each A page (files, docs, code, photos, prototypes, canvas, automations, apps) opens in
 * the shell under the seeded project's key or the org, and none is the not-found page, a "No such project" or an error
 * the page could not read. The rail reaches the apps without a reload, and the old `/w/<workspace>` addresses a link can
 * name land on their new pages.
 */
let e2e: E2E;
let page: Page | undefined;
let project: { id: string; key: string };
let itemKey = "";
const T = { timeout: 20_000 };

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	itemKey = (await makeItem(e2e, project.id, "Walkthrough item")).key;
}, 240_000);
afterAll(async () => {
	await e2e?.stop();
});

/** The page is in the shell and is not lost: no not-found page, no unknown project, nothing the page could not read. */
async function notLost(p: Page, where: string): Promise<void> {
	await p.locator("[data-mount='main']").first().waitFor(T);
	await p.waitForLoadState("domcontentloaded");
	expect({ where, notFound: await p.getByRole("heading", { name: /not found|^404$/i }).count() }).toEqual({ where, notFound: 0 });
	expect({ where, noProject: await p.getByText("No such project").count() }).toEqual({ where, noProject: 0 });
	expect({ where, unread: await p.getByText(/could not be read$/).count() }).toEqual({ where, unread: 0 });
}

describe("every page has a place in the new shell", () => {
	test(
		"each W and A page of the project, the org and all projects opens in the shell",
		journey("walkthrough", () => [page], async () => {
			page = await e2e.open("alex", `/:org/${project.key}`, WIDE);
			const p = page;
			const org = e2e.seeded.org.slug;
			const pages = [
				// The project's own pages (W and A).
				`/${org}/${project.key}`,
				`/${org}/${project.key}/items`,
				`/${org}/${project.key}/items?layout=board`,
				`/${org}/${project.key}/items?view=cycles`,
				`/${org}/${project.key}/items?view=ready`,
				`/${org}/${project.key}/items/${itemKey}`,
				`/${org}/${project.key}/runs`,
				`/${org}/${project.key}/runs/running`,
				`/${org}/${project.key}/runs/tests`,
				`/${org}/${project.key}/runs/merge-queue`,
				`/${org}/${project.key}/history`,
				`/${org}/${project.key}/files`,
				`/${org}/${project.key}/docs`,
				`/${org}/${project.key}/code`,
				`/${org}/${project.key}/photos`,
				`/${org}/${project.key}/prototypes`,
				`/${org}/${project.key}/canvas`,
				`/${org}/${project.key}/automations`,
				`/${org}/${project.key}/apps`,
				`/${org}/${project.key}/settings`,
				// The org's pages, and all projects at once.
				`/${org}`,
				`/${org}/inbox`,
				`/${org}/chat`,
				`/${org}/people`,
				`/${org}/agents`,
				`/${org}/pinned`,
				`/${org}/settings`,
				`/${org}/all/items`,
				`/${org}/all/runs`,
			];
			for (const path of pages) {
				await p.goto(`${e2e.baseUrl}${path}`, { waitUntil: "domcontentloaded" });
				await notLost(p, path);
			}
		}),
		240_000,
	);

	test(
		"the rail opens each app of the project without a reload",
		journey("walkthrough-rail", () => [page], async () => {
			page = await e2e.open("alex", `/:org/${project.key}/items`, WIDE);
			const p = page;
			await p.locator("[data-items-list]").waitFor(T);
			// A mark on the window: a reload loses it.
			await p.evaluate(() => ((window as unknown as { __walk: boolean }).__walk = true));
			for (const app of ["docs", "files", "runs", "prototypes", "automations", "apps", "items"]) {
				const link = p.locator(`a[href$='/${project.key}/${app}']`).first();
				await link.waitFor(T);
				await link.click();
				await p.waitForURL(new RegExp(`/${project.key}/${app}(\\?|$)`), T);
				await notLost(p, app);
			}
			expect(await p.evaluate(() => (window as unknown as { __walk?: boolean }).__walk === true)).toBe(true);
		}),
		120_000,
	);

	test(
		"old workspace addresses land on their new pages",
		journey("walkthrough-redirects", () => [page], async () => {
			page = await e2e.open("alex", `/:org/${project.key}`, WIDE);
			const p = page;
			const org = e2e.seeded.org.slug;
			const old = e2e.path("/:org/w/:workspace");
			for (const [from, to] of [
				["", new RegExp(`^/${org}/${project.key}$`)],
				["/projects", new RegExp(`^/${org}/${project.key}/items$`)],
				["/tickets", new RegExp(`^/${org}/${project.key}/items$`)],
				["/plan", new RegExp(`^/${org}/${project.key}/items$`)],
				// The canvas was removed: its addresses open the project.
				["/canvases/main", new RegExp(`^/${org}/${project.key}$`)],
				["/everything", new RegExp(`^/${org}/${project.key}/files`)],
				["/prototypes", new RegExp(`^/${org}/${project.key}/prototypes$`)],
				["/inbox", new RegExp(`^/${org}/inbox$`)],
			] as const) {
				await p.goto(`${e2e.baseUrl}${old}${from}`, { waitUntil: "domcontentloaded" });
				for (let i = 0; i < 100 && !to.test(new URL(p.url()).pathname); i++) await p.waitForTimeout(200);
				expect({ from, at: new URL(p.url()).pathname }).toEqual({ from, at: expect.stringMatching(to) });
				await notLost(p, `${old}${from}`);
			}
		}),
		120_000,
	);

	test("the walkthrough logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
