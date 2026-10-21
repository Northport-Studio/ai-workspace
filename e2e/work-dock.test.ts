import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { navSection, dock, journey, keepShot, openDoc, openDock } from "./helpers.ts";

/**
 * Starting work from a doc with the floating work composer (the dock): ⌘J on a doc opens it with nothing in its
 * context and a banner saying the doc is not in it; "Add this doc" adds the doc and the repositories it has selected as
 * chips; "Start work" makes a project that keeps the doc it started from (`sourceDocId`); the project is listed under
 * Work in the sidebar, and the doc shows it in its "Linked work" band, with "Open project".
 *
 * The dock is not modal: with it open the sidebar still navigates, and the dock stays with its draft. Escape minimises
 * it to its "Start work" pill, and the pill brings it back.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
type Ctr = { id: string; slug: string; title: string; flow: string; sourceDocId?: string | null; sourceSheetId?: string | null };
const containers = async () => (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/containers`)).containers;
const chipIds = () => dock(alex).locator("[data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")!));

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	await openDoc(alex, "Main");
}, 180_000);
afterAll(() => e2e?.stop());

describe("the work dock", () => {
	let docId = "";
	let repos: string[] = [];

	test(
		"⌘J on a doc opens the dock with nothing in it and the doc not in context; Add this doc adds the doc and the repos it references as chips",
		journey("work-dock-add-doc", () => [alex], async () => {
			// A repository mentioned in the doc comes along with it.
			await alex.locator("[data-doc-page] [data-doc-add-repo]").click();
			const picker = alex.locator("[data-reference-menu='repo']");
			await picker.getByRole("option").first().waitFor(T);
			await alex.keyboard.press("Enter");
			await picker.waitFor({ state: "detached", ...T });
			await alex.locator("[data-doc-page] p [data-reference='repo']").first().waitFor(T);

			// The floating "Start work" button is on the doc while the dock is closed.
			await alex.locator("[data-start-work]").first().waitFor(T);
			const composer = await openDock(alex);
			await alex.locator("[data-work-dock='open'] [data-work-dock-head]").waitFor(T);
			// Nothing is added on its own: the doc on screen is offered instead.
			expect(await chipIds()).toEqual([]);
			const banner = alex.locator("[data-work-dock='open'] [data-work-dock-outside]");
			await banner.waitFor(T);
			expect(await banner.innerText()).toContain("is not in context");
			expect(await banner.innerText()).toContain("Main");
			// Work is the mode; "Create a spec first" is off, so the button reads "Start work".
			expect(await composer.locator("[data-composer-mode='work']").getAttribute("aria-checked")).toBe("true");
			expect((await composer.locator("[data-composer-submit]").innerText()).trim()).toMatch(/^Start work/);

			await banner.locator("[data-work-dock-add-doc]").click();
			await banner.waitFor({ state: "detached", ...T });
			const ids = await until("the doc and its repos are chips", chipIds, (now) => now.some((id) => id.startsWith("repo:")), 15_000);
			repos = ids.filter((id) => id.startsWith("repo:")).map((id) => id.slice("repo:".length));
			const doc = ids.find((id) => id.startsWith("doc:"));
			expect(doc).toBeTruthy();
			docId = doc!.slice("doc:".length);
			expect(repos.length).toBeGreaterThan(0);
			await keepShot(alex, "work-dock-add-doc");
		}),
	);

	test(
		"the dock is not modal: a sidebar row navigates, and the dock stays with its draft; Escape minimises it, the pill brings it back",
		journey("work-dock-not-modal", () => [alex], async () => {
			const composer = dock(alex);
			await composer.locator("[data-composer-text]").fill("Add a CSV export to the pricing table");
			// The sidebar is usable beside it.
			await alex.locator("[data-sidebar='left'] [data-sidebar-nav='monitors']").first().click();
			await alex.locator("[data-view='monitors']").waitFor(T);
			await dock(alex).waitFor(T);
			expect(await dock(alex).locator("[data-composer-text]").inputValue()).toBe("Add a CSV export to the pricing table");
			expect((await chipIds()).length).toBe(1 + repos.length);
			// Escape minimises it to a pill that says a draft is kept.
			await dock(alex).locator("[data-composer-text]").focus();
			await alex.keyboard.press("Escape");
			const pill = alex.locator("[data-work-dock='minimised'] [data-start-work]");
			await pill.waitFor(T);
			expect(await pill.getAttribute("data-start-work")).toBe("draft");
			expect(await alex.locator("[data-work-dock='open']").count()).toBe(0);
			// Back on the doc, the pill opens it again with the draft as it was.
			await alex.goBack();
			await alex.waitForSelector(DOC_READY, T);
			await alex.locator("[data-start-work]").first().click();
			await dock(alex).waitFor(T);
			expect(await dock(alex).locator("[data-composer-text]").inputValue()).toBe("Add a CSV export to the pricing table");
			expect(await chipIds()).toContain(`doc:${docId}`);
		}),
	);

	test(
		"Start work makes a project from the doc: it keeps the doc, is listed under Work in the sidebar, and the doc shows it as linked work with Open project",
		journey("work-dock-start", () => [alex], async () => {
			const had = new Set((await containers()).map((c) => c.id));
			await dock(alex).locator("[data-composer-submit]").click();
			const project = await until("the project is made", async () => (await containers()).find((c) => !had.has(c.id)) ?? null, (c) => !!c, 30_000);
			expect(project!.sourceDocId).toBe(docId);
			expect(project!.flow).toBe("direct");
			// The dock closes once the work is started.
			await alex.locator("[data-work-dock='open']").waitFor({ state: "detached", ...T });

			// In the sidebar, under Work.
			const tree = await navSection(alex, "projects");
			await tree.locator(`[data-nav-doc='${project!.id}'][data-nav-kind='project']`).waitFor(T);

			// The doc's band: "Linked work: …", with Open project.
			const band = alex.locator(`[data-linked-work] [data-linked-project='${project!.id}']`);
			await band.waitFor(T);
			expect((await band.innerText()).replace(/\s+/g, " ")).toContain("Linked work:");
			await keepShot(alex, "work-dock-linked");
			await band.locator("[data-linked-open]").click();
			await alex.waitForURL(new RegExp(`/c/${project!.slug}`), T);
		}),
	);
});

test("the work dock logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
