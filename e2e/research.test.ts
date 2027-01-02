import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, seededProject } from "./helpers.ts";

/**
 * The research library (`/<org>/<KEY>/docs/research`): a topic typed into the page's one box starts an agent's chat and
 * shows as being researched at once; research filed through the API in one project shows there by topic; shared with a
 * second project it shows there as "From <the first>"; moved to the org it shows on the org's research page
 * (`/<org>/all/docs/research`); its doc opens with its text, related research and sources; and an example built from a
 * folder of the project opens in the example viewer, its files read through the research's own file route.
 *
 * Set YARD_E2E_SHOTS to keep the pictures (app-empty, app-asked, app-library, app-library-phone, app-org, app-doc,
 * app-doc-phone, app-example).
 */
let e2e: E2E;
let alex: Page;
let a: { id: string; key: string; name: string };
let b: { id: string; key: string; name: string };
/** Project A's directory on the runner's disk. */
let home: string;
let researchId = "";
/** The research's doc in project A, before it moved to the org. */
let oldDocId = "";
let exampleId = "";

const T = { timeout: 20_000 };
const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const TITLE = "Shadow maps for large scenes";
const libraryUrl = (key: string) => `${e2e.baseUrl}/${e2e.seeded.org.slug}/${key}/docs/research`;
const row = (page: Page) => page.locator(`[data-research-row='${researchId}']`);

beforeAll(async () => {
	e2e = await startE2E();
	a = await seededProject(e2e);
	const slug = e2e.seeded.container!.slug;
	const spec = [...new Glob(`**/${slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0];
	if (!spec) throw new Error("the seeded project has no directory on the runner");
	home = dirname(dirname(spec));
	const made = await e2e.api<{ id: string }>("alex", `/v1/orgs/${e2e.seeded.org.id}/workspaces`, { json: { name: "Lighthouse", runnerId: e2e.seeded.runners.online.id } });
	const bHome = await e2e.api<{ project: { key: string | null; name: string } }>("alex", `/v1/projects/${made.id}/home`);
	if (!bHome.project.key) throw new Error("the second project has no key");
	b = { id: made.id, key: bHome.project.key, name: bHome.project.name };
	alex = await (await e2e.context("alex", DESK)).newPage();
}, 120_000);
afterAll(() => e2e?.stop());

describe("the research library", () => {
	test(
		"a topic typed into the box starts an agent's chat, shown as being researched on the page, and makes no item",
		journey("research-ask", () => [alex], async () => {
			const items = async () => (await e2e.api<{ items: unknown[] }>("alex", `/v1/projects/${a.id}/items`)).items.length;
			const before = await items();
			await alex.goto(libraryUrl(a.key), { waitUntil: "domcontentloaded" });
			const box = alex.locator("[data-research-topic]");
			await box.waitFor(T);
			await alex.getByText("No research yet").waitFor(T);
			await keepShot(alex, "app-empty");
			await box.fill("Tides in shallow seas");
			await box.press("Enter");
			const chat = alex.locator("[data-research-asked] a", { hasText: "Tides in shallow seas" });
			await chat.waitFor(T);
			expect(await box.inputValue()).toBe("");
			expect(new URL(alex.url()).pathname).toEndWith(`/${a.key}/docs/research`);
			await keepShot(alex, "app-asked");
			expect(await items()).toBe(before);

			await chat.click();
			await alex.waitForURL(/\/chat\/agent\/cht_/, T);
			await alex.getByText("Research: Tides in shallow seas").first().waitFor(T);
		}),
		60_000,
	);

	test(
		"research filed through the API shows in its project's library under its topic, with its sources",
		journey("research-file", () => [alex], async () => {
			const filed = await e2e.api<{ id: string; docId: string; layer: string; category: string; sourceCount: number; sources: unknown[] }>("alex", `/v1/projects/${a.id}/research`, {
				json: {
					title: TITLE,
					layer: "topic",
					category: "Rendering/Shadows",
					tags: ["shadows"],
					summary: "Cascaded shadow maps keep near shadows sharp; four cascades cover a city block.",
					markdown: "## Overview\n\nCascaded shadow maps split the view into slices.\n\n## Details\n\nFour cascades, 2048 px each.",
					sources: [
						{ title: "Cascaded Shadow Maps | Dimitrov, 2007 | Splitting the view keeps near shadows sharp", url: "https://example.com/csm", kind: "paper" },
						{ title: "Shadow techniques", url: "https://example.com/shadows", kind: "web" },
					],
				},
			});
			researchId = filed.id;
			oldDocId = filed.docId;
			expect(filed).toMatchObject({ layer: "topic", category: "Rendering/Shadows", sourceCount: 2 });
			expect(filed.sources).toHaveLength(2);

			await alex.goto(libraryUrl(a.key), { waitUntil: "domcontentloaded" });
			await alex.locator("[data-research-library]").waitFor(T);
			await row(alex).waitFor(T);
			const text = await row(alex).innerText();
			expect(text).toContain(TITLE);
			expect(text).toContain("2 sources");
			await alex.locator("[data-research-group='Rendering']").waitFor(T);
			// A search that matches nothing says so; one that matches keeps the row.
			const search = alex.getByPlaceholder("Search research");
			await search.fill("nothing like it");
			await alex.getByText("Nothing found").waitFor(T);
			await search.fill("cascaded shadow");
			await row(alex).waitFor(T);
		}),
		60_000,
	);

	test(
		"shared with a second project it shows there as From the first, and as shared in its own",
		journey("research-share", () => [alex], async () => {
			await e2e.api("alex", `/v1/research/${researchId}/share`, { method: "PUT", json: { scope: "projects", projects: [{ projectId: b.id }] } });
			await alex.goto(libraryUrl(b.key), { waitUntil: "domcontentloaded" });
			await row(alex).waitFor(T);
			await until("the row says where it is from", () => row(alex).innerText().catch(() => ""), (text) => text.includes(`From ${a.name}`), 20_000);

			await alex.goto(libraryUrl(a.key), { waitUntil: "domcontentloaded" });
			await until("the row says who it is shared with", () => row(alex).innerText().catch(() => ""), (text) => text.includes(`Shared · ${b.name}`), 20_000);
			await keepShot(alex, "app-library");

			const phone = await (await e2e.context("alex", PHONE)).newPage();
			try {
				await phone.goto(libraryUrl(a.key), { waitUntil: "domcontentloaded" });
				await row(phone).waitFor(T);
				// The page fits the phone: nothing runs off to the side.
				expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
				await keepShot(phone, "app-library-phone");
			} finally {
				await phone.close();
			}
		}),
		60_000,
	);

	test(
		"moved to the org it shows on the org's research page, and its old doc leaves its project's docs but still opens",
		journey("research-org", () => [alex], async () => {
			const docsUrl = `${e2e.baseUrl}/${e2e.seeded.org.slug}/${a.key}/docs`;
			const oldLink = (page: Page, where: string) => page.locator(`${where} a[href$='/docs/${oldDocId}']`);
			// Before the move the doc is one of project A's docs.
			await alex.goto(docsUrl, { waitUntil: "domcontentloaded" });
			await oldLink(alex, "[data-docs-list]").first().waitFor(T);

			const moved = await e2e.api<{ research: { docId: string; homeProjectId: string } }>("alex", `/v1/research/${researchId}/move-to-org`, { method: "POST" });
			// Its old doc is kept (archived, not deleted) and says so in the project's objects, with where it went.
			type Listed = { objects: { refId: string; archived: boolean; deleted: boolean; movedTo: { id: string; projectId: string } | null }[] };
			const old = await until(
				"the old doc is listed as archived",
				async () => (await e2e.api<Listed>("alex", `/v1/projects/${a.id}/objects?kind=doc`)).objects.find((o) => o.refId === oldDocId),
				(o) => !!o?.archived,
				30_000,
			);
			expect(old).toMatchObject({ deleted: false, movedTo: { id: moved.research.docId, projectId: moved.research.homeProjectId } });
			// Project A's Docs list and sidebar no longer show it, once its docs are read.
			await alex.goto(docsUrl, { waitUntil: "domcontentloaded" });
			// The list (or "No docs") shows once the docs are loaded.
			await alex.locator("[data-docs-list], [data-docs-empty]").first().waitFor(T);
			expect(await oldLink(alex, "[data-docs-list]").count()).toBe(0);
			expect(await oldLink(alex, "[data-docs-sidebar]").count()).toBe(0);
			// Its link still opens it, saying where it went.
			await alex.goto(`${docsUrl}/${oldDocId}`, { waitUntil: "domcontentloaded" });
			const note = alex.locator("[data-doc-moved]");
			await note.waitFor(T);
			expect(await note.innerText()).toContain(`Moved to ${e2e.seeded.org.name} research`);
			expect(await note.locator("a").getAttribute("href")).toContain(`/docs/${moved.research.docId}`);

			await alex.goto(libraryUrl("all"), { waitUntil: "domcontentloaded" });
			await row(alex).waitFor(T);
			expect(await row(alex).innerText()).toContain(TITLE);
			await keepShot(alex, "app-org");
		}),
		60_000,
	);

	test(
		"its doc opens with its whole text, its neighbours as links and its sources, also by a link that names the research",
		journey("research-doc", () => [alex], async () => {
			const near = await e2e.api<{ id: string }>("alex", `/v1/projects/${a.id}/research`, {
				json: { title: "Percentage-closer filtering", category: "Filtering", summary: "How soft edges are made from hard shadow maps.", markdown: `Used with [[research:${researchId}]](${TITLE}).` },
			});
			// Filed while the page is open: it shows without a reload.
			await alex.locator(`[data-research-row='${near.id}']`).waitFor(T);
			await row(alex).click();
			await alex.locator(`[data-research-doc='${researchId}']`).waitFor(T);
			await alex.locator("[data-research-reader]").getByText("Cascaded shadow maps split the view into slices.").waitFor(T);
			await alex.locator("[data-research-reader]").getByText("Four cascades, 2048 px each.").waitFor(T);
			await alex.locator("[data-research-sources]").getByText("Splitting the view keeps near shadows sharp").waitFor(T);
			await alex.locator("[data-research-neighbours] a", { hasText: "Percentage-closer filtering" }).waitFor(T);
			await alex.locator("[data-doc-aside='research'] [data-research-aside]").waitFor(T);
			await alex.locator("[data-research-sources]").getByText("Cascaded Shadow Maps").waitFor(T);
			await keepShot(alex, "app-doc");

			// The chip an agent leaves in a chat names the research; it leads to its doc, and from there back.
			await alex.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/${a.key}/docs/${near.id}`, { waitUntil: "domcontentloaded" });
			await alex.locator(`[data-research-doc='${near.id}']`).waitFor(T);
			await alex.locator("[data-research-reader] .p-doc-text a", { hasText: TITLE }).click();
			await alex.locator(`[data-research-doc='${researchId}']`).waitFor(T);

			const phone = await (await e2e.context("alex", PHONE)).newPage();
			try {
				await phone.goto(alex.url(), { waitUntil: "domcontentloaded" });
				await phone.locator("[data-research-neighbours]").waitFor(T);
				expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
				await keepShot(phone, "app-doc-phone");
			} finally {
				await phone.close();
			}
		}),
		60_000,
	);

	test(
		"an example built from a folder of the project opens in the viewer, its page read through the research's file route",
		journey("research-example", () => [alex], async () => {
			const dir = join(home, "research-example");
			mkdirSync(dir, { recursive: true });
			writeFileSync(join(dir, "index.html"), "<!doctype html><title>Cascades</title><h1>Four cascades</h1>\n");
			const made = await e2e.api<{ id: string; status: string }>("alex", `/v1/research/${researchId}/examples`, {
				json: { kind: "web", title: "Cascade split preview", entry: "index.html", from: { projectId: a.id, dir: "research-example" } },
			});
			exampleId = made.id;
			expect(made.status).toBe("ready");
			const detail = await e2e.api<{ files: { path: string; url: string }[] }>("alex", `/v1/research/examples/${exampleId}`);
			const page = detail.files.find((f) => f.path === "index.html");
			expect(page?.url).toBe(`/v1/research/examples/${exampleId}/file?path=index.html`);
			const file = await e2e.api<{ content: string; encoding: string }>("alex", page!.url);
			expect(file.content).toContain("Four cascades");

			await alex.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/${a.key}/docs/research/examples/${exampleId}`, { waitUntil: "domcontentloaded" });
			await alex.locator(`[data-research-examples='${exampleId}'] [data-example-viewer]`).waitFor(T);
			await alex.locator("[data-example-viewer] h1", { hasText: "Cascade split preview" }).waitFor(T);
			await alex.locator("[data-example-web]").waitFor(T);
			const frame = alex.frameLocator("[data-example-web] iframe").first();
			await frame.getByText("Four cascades").waitFor(T);
			await keepShot(alex, "app-example");
		}),
		60_000,
	);
});

test("the research pages logged no errors", () => {
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
