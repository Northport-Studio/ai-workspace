import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, navSection, recentRows, showProjects } from "./helpers.ts";

/**
 * The project a prototype is in, and Work as a place. A prototype in no project has the quiet strip over its head: Link
 * to a project puts it in the seeded project, and the strip then names that project with Open project, the breadcrumb
 * goes through Work and the project, the prototype's row in the sidebar has the project mark and the project's row under
 * Work is outlined while the prototype is on screen. Start work opens the work composer with the prototype as a chip.
 * The rows under Work keep what they had as a section: the hover card, the ⋯ menu (Pin), a drop that attaches, and
 * Ctrl-click selecting with the selection bar under them. The prototype is put on the workspace's document directly,
 * as `yard-canvas prototype` leaves it: the stack seeds none.
 */
let e2e: E2E;
let alex: Page;
let base = "";
let prototypeId = "";
/** A second prototype that stays in no project. */
let quietId = "";
const TITLE = "Invite flow";
const T = { timeout: 20_000 };

const workspaceId = () => e2e.seeded.workspace!.id;
const put = (path: string, content: string) => e2e.api("alex", `/v1/workspaces/${workspaceId()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });
type Ctr = { id: string; slug: string; title: string; links?: string[] };
const containers = () => e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${workspaceId()}/containers`).then((r) => r.containers);

/** A prototype with one round of one screen on the workspace's own document, and its folder. Returns its block's id. */
async function seedPrototype(title: string, dir: string): Promise<string> {
	const TITLE = title;
	const screen = { id: "home", name: "Home", page: `${dir}/round-1/home.html`, image: `${dir}/round-1/shots/home.svg` };
	await put(screen.page, `<!doctype html><title>${TITLE}</title><h1>${TITLE}</h1>\n`);
	await put(screen.image, `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#eef"/></svg>\n`);
	await put(`${dir}/prototype.json`, JSON.stringify({ title: TITLE, rounds: [{ round: 1, screens: [{ id: "home", name: "Home", page: "round-1/home.html", image: "round-1/shots/home.svg" }] }] }, null, 2));
	const doc = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `ws:${workspaceId()}` });
	try {
		const changes = { changed: [], untouched: [] };
		const id = doc.add({ type: "prototype", x: 1000, y: 60, title: TITLE, dir, round: 1, screens: [screen], rounds: [{ round: 1, screens: [screen], changes }], changes, by: "Alex" });
		await until("the prototype is in the library", () => e2e.api<{ prototypes: { id: string }[] }>("alex", `/v1/workspaces/${workspaceId()}/library`), (lib) => lib.prototypes.some((p) => p.id === id));
		return id;
	} finally {
		doc.close();
	}
}

beforeAll(async () => {
	e2e = await startE2E();
	base = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
	prototypeId = await seedPrototype(TITLE, "prototypes/invite-flow");
	quietId = await seedPrototype("Quiet one", "prototypes/quiet-one");
	// A second open project, so there is more than one row under Work to select.
	await e2e.api("alex", `/v1/workspaces/${workspaceId()}/containers`, { json: { title: "Strip second", instructions: "A second project for the sidebar.", blockIds: [], repos: [] } });
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
}, 120_000);
afterAll(() => e2e?.stop());

describe("the project a prototype is in", () => {
	const page = () => alex.locator(`[data-prototype-page='${prototypeId}']`);
	const sidebar = () => alex.locator("[data-sidebar='left']").first();
	// A project's row: in Work's list, or in the Library's "Its projects" while its prototype is on screen.
	const projectRow = (id: string) => sidebar().locator(`[data-nav-doc='${id}'][data-nav-kind='project']`).first();

	test(
		"in no project the strip is quiet; Link to a project puts it in one, and the strip, the breadcrumb and the sidebar then lead to it",
		journey("prototype-project-link", () => [alex], async () => {
			const project = e2e.seeded.container!;
			const projectTitle = (await containers()).find((c) => c.id === project.id)!.title;
			await alex.goto(`${base}/prototypes/${prototypeId}`, { waitUntil: "domcontentloaded" });
			const strip = page().locator("[data-project-strip]");
			await strip.waitFor(T);
			await showProjects(alex, "sidebar");
			expect(await strip.getAttribute("data-project-strip")).toBe("none");
			expect(await strip.innerText()).toContain("Not in a project yet");
			await strip.getByRole("button", { name: "Link to a project" }).waitFor(T);
			await strip.getByRole("button", { name: "New project" }).waitFor(T);
			// Without a project the breadcrumb is as it was, and the head keeps its stage.
			const crumbs = page().locator("[data-prototype-bar] nav[aria-label='Breadcrumb']");
			expect(await crumbs.innerText()).toContain("Prototypes");
			expect(await crumbs.locator("[data-crumb-project]").count()).toBe(0);
			expect(await page().locator("[data-prototype-stage]").count()).toBe(1);
			// The prototype's row (in the sidebar's Recents) has no project mark yet.
			const protoRow = (await recentRows(e2e, alex, [{ kind: "prototype", id: prototypeId, label: "Prototype" }])).locator(`[data-nav-doc='recent:${prototypeId}'][data-nav-kind='prototype']`);
			await strip.waitFor(T);
			await protoRow.waitFor(T);
			expect(await protoRow.locator("[data-nav-mark]").count()).toBe(0);
			await keepShot(alex, "prototype-no-project");

			// Link to a project: a list of the open projects; choosing one puts the prototype in it.
			await strip.getByRole("button", { name: "Link to a project" }).click();
			await alex.locator(`[data-link-project='${project.id}']`).click();
			await until("the project links the prototype", () => containers(), (all) => !!all.find((c) => c.id === project.id)?.links?.includes(prototypeId), 30_000);
			await page().locator("[data-project-strip='in']").waitFor(T);
			expect(await page().locator("[data-project-strip='in'] [data-strip-project]").getAttribute("data-strip-project")).toBe(project.slug);
			// The seeded project is a draft: its strip is still tinted, never the grey of no project.
			expect(await page().locator("[data-project-strip='in']").getAttribute("data-project-tone")).toBe("info");
			expect(await page().locator("[data-used='project']").getAttribute("data-used-tone")).toBe("info");
			// The strip replaces the stage beside the name.
			expect(await page().locator("[data-prototype-stage]").count()).toBe(0);

			// The breadcrumb: <home> / Projects / <project> / <prototype>, Work and the project as links.
			await crumbs.locator(`[data-crumb-project='${project.slug}']`).waitFor(T);
			expect((await crumbs.innerText()).replace(/\s+/g, " ")).toMatch(new RegExp(`/ Projects / ${projectTitle} / ${TITLE}$`));
			expect(await crumbs.locator("[data-crumb-work]").getAttribute("href")).toMatch(/\/projects$/);
			expect(await crumbs.locator("[data-crumb-project]").getAttribute("href")).toMatch(new RegExp(`/c/${project.slug}$`));

			// The sidebar: the prototype's row has the project mark; the project's row, listed first as one of its projects, is outlined with a screen mark.
			await protoRow.locator("[data-nav-mark='layers']").waitFor(T);
			await navSection(alex, "projects");
			const row = projectRow(project.id);
			await row.locator("[data-nav-mark='monitor']").waitFor(T);
			expect(await row.getAttribute("data-related")).toBe("");
			await keepShot(alex, "prototype-in-project");

			// The breadcrumb's Work goes to the Work page; away from the prototype its project is no longer outlined.
			await crumbs.locator("[data-crumb-work]").click();
			await alex.waitForURL(/\/projects$/, T);
			await row.waitFor(T);
			expect(await row.getAttribute("data-related")).toBeNull();
			await alex.goBack();
			// Open project goes to the project's page; so does the breadcrumb's project.
			await page().locator("[data-project-strip='in']").getByRole("button", { name: "Open project" }).click();
			await alex.waitForURL(new RegExp(`/c/${project.slug}$`), T);
			await alex.goBack();
			await crumbs.locator("[data-crumb-project]").click();
			await alex.waitForURL(new RegExp(`/c/${project.slug}$`), T);
		}),
		120_000,
	);

	test(
		"Start work in the quiet strip opens the work composer with the prototype as a chip",
		journey("prototype-project-start", () => [alex], async () => {
			await alex.goto(`${base}/prototypes/${quietId}`, { waitUntil: "domcontentloaded" });
			const strip = alex.locator(`[data-prototype-page='${quietId}'] [data-project-strip='none']`);
			await strip.waitFor(T);
			await strip.getByRole("button", { name: "New project" }).click();
			// Home's composer, with the prototype as a chip there and in your context.
			const composer = alex.locator("[data-view='home'] [data-overview-composer] [data-composer='start']").first();
			await composer.waitFor(T);
			await composer.locator(`[data-composer-chip='prototype:${quietId}']`).waitFor(T);
			const context = alex.locator("[data-sidebar='left'] [data-context-box]");
			await context.locator(`[data-context-chip='prototype:${quietId}']`).waitFor(T);
			await context.locator("[data-context-head]").click();
			await alex.locator("[data-context-action='clear']").click();
			await context.waitFor({ state: "detached", ...T });
		}),
		60_000,
	);

	test(
		"a prototype in a project is picked as context from the start box's Add context, under Prototypes",
		journey("prototype-project-pick", () => [alex], async () => {
			await alex.goto(base, { waitUntil: "domcontentloaded" });
			const composer = alex.locator("[data-view='home'] [data-composer='start']").first();
			await composer.waitFor(T);
			await composer.locator("[data-composer-attach]").first().click();
			await alex.locator("[data-attach-from='context']").click();
			const dialog = alex.locator("[data-dialog='context-selector']");
			await dialog.waitFor(T);
			await dialog.locator("[data-selector-category='prototypes']").click();
			const row = dialog.locator(`[data-selector-row='${prototypeId}']`);
			await row.waitFor(T);
			await keepShot(alex, "prototype-project-pick");
			await row.click();
			await dialog.locator("[data-selector-confirm] button").click();
			await composer.locator(`[data-composer-chip='prototype:${prototypeId}']`).waitFor(T);
		}),
		60_000,
	);

	test(
		"Work's rows keep their hover card, ⋯ menu with Pin, and Ctrl-click selecting with the bar under them",
		journey("prototype-project-work-rows", () => [alex], async () => {
			const project = e2e.seeded.container!;
			const second = (await containers()).find((c) => c.title === "Strip second")!;
			await alex.goto(`${base}/projects`, { waitUntil: "domcontentloaded" });
			await navSection(alex, "projects");
			const row = projectRow(project.id);
			await row.waitFor(T);
			await projectRow(second.id).waitFor(T);

			// Hover card: the project's state beside the row.
			await row.locator("a").hover();
			await alex.locator(`[data-nav-card='${project.id}']`).waitFor(T);
			await alex.mouse.move(800, 600);

			// The Projects page shows the same card under a project's name, and leaving the name closes it.
			const name = alex.locator(`[data-view='projects'] [data-container-row='${project.slug}'] [data-project-open]`);
			await name.hover();
			const card = alex.locator(`[data-project-card='${project.slug}']`);
			await card.locator("[data-project-state-title]").waitFor(T);
			await keepShot(alex, "projects-hover-card");
			await alex.mouse.move(800, 20);
			await card.waitFor({ state: "detached", ...T });

			// ⋯ menu: Pin to the sidebar marks the row pinned.
			await row.hover();
			await row.locator(`[data-doc-menu='${project.id}']`).click();
			await alex.getByRole("menuitem", { name: "Pin to the sidebar" }).click();
			await until("the row is pinned", () => row.getAttribute("data-pinned"), (v) => v === "", 15_000);

			// Ctrl-click selects both, and the selection bar is under them.
			await row.locator("a").click({ modifiers: ["Control"] });
			await projectRow(second.id).locator("a").click({ modifiers: ["Control"] });
			await sidebar().locator("[data-selection-bar='2']").waitFor(T);
			expect(await row.getAttribute("data-selected")).toBe("");
			expect(alex.url()).not.toContain("/c/");
			await keepShot(alex, "work-rows-selected");
			await alex.keyboard.press("Escape");
		}),
		90_000,
	);
});
