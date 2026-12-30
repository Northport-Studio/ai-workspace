import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoScope, journey, keepShot, makeItem, makePrototype, seededProject, WIDE } from "./helpers.ts";

/**
 * The project a prototype is in (A44): a prototype is an object of its project, so the project's Prototypes list holds
 * it. One made in an item says so on its tile ("Made by KEY-n") and is found by that key; one still kept as a block of
 * the project's canvas (as `yard-canvas prototype` left it before bundles) is listed beside the bundles with a Canvas
 * badge, the "Kept as" filter splits the two, and its page plays it and says it is on the canvas. Another project's
 * list does not hold them, and the org-wide scope asks for a project.
 */
let e2e: E2E;
let alex: Page;
let project: { id: string; key: string };
let bundle: { id: string; name: string };
let item: { key: string };
let canvasId = "";
const T = { timeout: 20_000 };

const put = (path: string, content: string) => e2e.api("alex", `/v1/workspaces/${project.id}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });

/** A prototype with one round of one screen (its picture a stand-in: the fs API writes text) as a block of the project's canvas, and its folder. Returns its block's id. */
async function seedCanvasPrototype(title: string, dir: string): Promise<string> {
	const screen = { id: "home", name: "Home", page: `${dir}/round-1/home.html`, image: `${dir}/round-1/shots/home.png` };
	await put(screen.page, `<!doctype html><title>${title}</title><h1>${title}</h1>\n`);
	await put(screen.image, `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#eef"/></svg>\n`);
	await put(`${dir}/prototype.json`, JSON.stringify({ title, rounds: [{ round: 1, screens: [{ id: "home", name: "Home", page: "round-1/home.html", image: "round-1/shots/home.png" }] }] }, null, 2));
	const doc = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `ws:${project.id}` });
	try {
		const changes = { changed: [], untouched: [] };
		const id = doc.add({ type: "prototype", x: 1000, y: 60, title, dir, round: 1, screens: [screen], rounds: [{ round: 1, screens: [screen], changes }], changes, by: "Alex" });
		await until("the prototype is in the library", () => e2e.api<{ prototypes: { id: string }[] }>("alex", `/v1/workspaces/${project.id}/library`), (lib) => lib.prototypes.some((p) => p.id === id));
		return id;
	} finally {
		doc.close();
	}
}

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	item = await makeItem(e2e, project.id, "Invite people to a library");
	bundle = await makePrototype(e2e, project.id, "Invite flow", { madeBy: item.key });
	canvasId = await seedCanvasPrototype("Quiet one", "prototypes/quiet-one");
	alex = await e2e.open("alex", `/:org/${project.key}/prototypes`, WIDE);
}, 180_000);
afterAll(() => e2e?.stop());

describe("the project a prototype is in", () => {
	const list = () => alex.locator("[data-prototypes-page]");
	const tile = (key: string) => list().locator(`[data-prototype-row='${key}']`);

	test(
		"the project's list holds its bundle, made in an item, and its canvas prototype; Kept as splits them",
		journey("prototype-project-list", () => [alex], async () => {
			await tile(bundle.name).waitFor(T);
			await tile(canvasId).waitFor(T);
			expect(await tile(bundle.name).getAttribute("data-source")).toBe("bundle");
			expect(await tile(bundle.name).innerText()).toContain(`Made by ${item.key}`);
			expect(await tile(canvasId).getAttribute("data-source")).toBe("canvas");
			expect(await tile(canvasId).innerText()).toContain("Canvas");
			await keepShot(alex, "prototypes-list");

			// Kept as: only the bundles, then only the canvas's.
			const keptAs = list().getByRole("radiogroup", { name: "Kept as" });
			await keptAs.getByRole("radio", { name: /^Bundles/ }).click();
			await tile(canvasId).waitFor({ state: "detached", ...T });
			await tile(bundle.name).waitFor(T);
			await keptAs.getByRole("radio", { name: /^On the canvas/ }).click();
			await tile(bundle.name).waitFor({ state: "detached", ...T });
			await tile(canvasId).waitFor(T);
			await keptAs.getByRole("radio", { name: /^All/ }).click();

			// The item it was made in finds it.
			await list().getByRole("searchbox").or(list().locator("input[type='search']")).first().fill(item.key);
			await tile(bundle.name).waitFor(T);
			await tile(canvasId).waitFor({ state: "detached", ...T });
		}),
		90_000,
	);

	test(
		"a canvas prototype's page plays it and says it is on the canvas; comments wait for bundles",
		journey("prototype-project-canvas", () => [alex], async () => {
			await gotoScope(e2e, alex, project.key, `/prototypes/${canvasId}`);
			const page = alex.locator(`[data-prototype-page='${canvasId}']`);
			await page.locator("[data-proto-player]").waitFor(T);
			await page.getByText("On the canvas", { exact: true }).first().waitFor(T);
			expect(await page.locator("[data-proto-composer]").count()).toBe(0);
			// Its back link is the project's list.
			await page.getByRole("link", { name: "Prototypes" }).first().click();
			await alex.waitForURL(new RegExp(`/${project.key}/prototypes$`), T);
		}),
		60_000,
	);

	test(
		"another scope does not hold them: the org-wide scope asks for a project",
		journey("prototype-project-scope", () => [alex], async () => {
			await gotoScope(e2e, alex, "all", "/prototypes");
			await alex.getByText("Pick a project").first().waitFor(T);
			expect(await alex.locator("[data-prototype-row]").count()).toBe(0);
		}),
		60_000,
	);

	test("the prototype project journey logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
