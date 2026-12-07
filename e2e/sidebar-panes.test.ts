import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, libraryOf, moreItem, recentsSection, userId } from "./helpers.ts";

/**
 * The sidebar of places (plan 6): New, the ⌘K field, then Home, Inbox and Everything; Recents (the last things opened,
 * folding and kept folded or open across a reload), Projects (the open projects with their state in a word, Show all /
 * Show less past the first six; its heading opens the projects list), Messages and the sections mods add; Mods,
 * Computers, Agents, Workspace settings and More in workspace at its foot. More reaches every place the old places,
 * Runs and Pinned did (Calendar, Plan, Pinned, Monitors, Apps…). `/uploads` is the uploads/ folder of Everything.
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
const place = (page: Page, id: string) => sidebar(page).locator(`[data-sidebar-places] [data-sidebar-nav='${id}']`);
const closeMore = async (page: Page) => {
	await page.keyboard.press("Escape");
	await page.locator("[data-more-item]").first().waitFor({ state: "detached", ...T });
};

describe("the sidebar", () => {
	test(
		"the places in order, Projects with the open project and its state word, Monitors and Apps under More; no panes",
		journey("sidebar-places", () => [alex], async () => {
			const ids = await sidebar(alex).locator("[data-sidebar-places] [data-sidebar-nav]").evaluateAll((all) => all.map((el) => el.getAttribute("data-sidebar-nav")));
			expect(ids).toEqual(["search", "home", "inbox", "running", "everything", "accounts"]);
			expect(await place(alex, "home").getAttribute("aria-current")).toBe("page");
			expect(await sidebar(alex).locator("[data-sidebar-pane], [data-pane-fold]").count()).toBe(0);
			await sidebar(alex).locator("[data-nav-kind-section='messages']").waitFor(T);
			const sections = await sidebar(alex).locator("[data-nav-kind-section]").evaluateAll((all) => all.map((el) => el.getAttribute("data-nav-kind-section")));
			expect(sections.slice(0, 3)).toEqual(["recent", "active", "messages"]);
			for (const gone of ["pinned", "docs", "prototypes", "canvases", "repos", "runs"]) expect(sections).not.toContain(gone);
			const project = sidebar(alex).locator(`[data-nav-kind-section='active'] [data-nav-doc='${e2e.seeded.container!.id}']`);
			await project.waitFor(T);
			expect((await project.locator("[data-nav-note]").innerText()).trim()).toMatch(/^(asks|failed|working|ready|review|draft|stopped)$/);
			// Few open projects: no Show all; the Projects heading goes to the projects list.
			expect(await sidebar(alex).locator("[data-nav-section-more='active']").count()).toBe(0);
			await sidebar(alex).locator("[data-nav-section-link='active']").click();
			await alex.locator("[data-view='projects']").waitFor(T);
			// Monitors and Apps (the old Runs section) are rows of More in workspace.
			for (const id of ["monitors", "apps"]) await moreItem(alex, id);
			await closeMore(alex);
			await place(alex, "inbox").click();
			await alex.locator("[data-view='inbox']").waitFor(T);
			await (await moreItem(alex, "calendar")).click();
			await alex.locator("[data-calendar]").waitFor(T);
			await (await moreItem(alex, "plan")).click();
			await alex.waitForURL(/\/plan/, T);
			await place(alex, "everything").click();
			await alex.locator("[data-view='everything']").waitFor(T);
			expect(await place(alex, "everything").getAttribute("aria-current")).toBe("page");
			await place(alex, "search").click();
			await alex.getByRole("dialog", { name: "Search and run" }).waitFor(T);
			await alex.keyboard.press("Escape");
			await place(alex, "home").click();
			await alex.locator("[data-view='home']").waitFor(T);
		}),
	);

	test(
		"Projects past six open projects: Show all lists them in place, stays unfolded after a reload, Show less folds them",
		journey("sidebar-active-more", () => [alex], async () => {
			const workspaceId = e2e.seeded.workspace!.id;
			const made: string[] = [];
			for (let at = 0; at < 7; at++) {
				const created = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: `Extra project ${at + 1}`, instructions: `Extra project ${at + 1}.`, blockIds: [], repos: [] } });
				made.push(created.id);
			}
			try {
				const active = sidebar(alex).locator("[data-nav-kind-section='active']");
				const rows = active.locator("[data-nav-doc]");
				const toggle = active.locator("[data-nav-section-more='active']");
				const total = active.locator("[data-nav-section-link='active'] [data-nav-count]");
				// Every project listed is open and not done: the heading's count is how many there are.
				await until("Show all under Projects", () => toggle.innerText().catch(() => ""), (text) => text.trim() === "Show all", 60_000);
				const open = Number((await total.innerText()).trim());
				expect(open).toBeGreaterThan(6);
				expect(await toggle.evaluate((el) => el.tagName)).toBe("BUTTON");
				expect(await toggle.getAttribute("aria-expanded")).toBe("false");
				expect(await rows.count()).toBe(6);
				await alex.screenshot({ path: "test-results/screenshots/sidebar-active-more.png" });
				const at = alex.url();
				// By keyboard: it is a button, Enter unfolds it in place.
				await toggle.focus();
				await alex.keyboard.press("Enter");
				await until("every open project listed", () => rows.count(), (n) => n === open);
				expect(alex.url()).toBe(at);
				expect((await toggle.innerText()).trim()).toBe("Show less");
				expect(await toggle.getAttribute("aria-expanded")).toBe("true");
				await alex.screenshot({ path: "test-results/screenshots/sidebar-active-less.png" });
				await alex.reload({ waitUntil: "domcontentloaded" });
				await until("still unfolded after a reload", () => rows.count(), (n) => n === open, 60_000);
				expect((await toggle.innerText()).trim()).toBe("Show less");
				await toggle.click();
				await until("folded back to six", () => rows.count(), (n) => n === 6);
				expect(await toggle.getAttribute("aria-expanded")).toBe("false");
			} finally {
				for (const id of made) await e2e.api("alex", `/v1/containers/${id}/close?force=true`, { method: "POST" }).catch(() => undefined);
			}
		}),
		180_000,
	);

	test(
		"Recents folds, and stays as left after a reload",
		journey("sidebar-recents-fold", () => [alex], async () => {
			const section = sidebar(alex).locator("[data-nav-kind-section='recent']");
			const fold = section.locator("[data-nav-section-fold='recent']");
			await fold.waitFor(T);
			if ((await fold.getAttribute("aria-expanded")) === "false") await fold.click();
			expect(await fold.getAttribute("aria-expanded")).toBe("true");
			await fold.click();
			expect(await fold.getAttribute("aria-expanded")).toBe("false");
			expect(await section.getAttribute("data-folded")).toBe("");
			await alex.reload({ waitUntil: "domcontentloaded" });
			await fold.waitFor(T);
			expect(await fold.getAttribute("aria-expanded")).toBe("false");
			await fold.click();
			expect(await fold.getAttribute("aria-expanded")).toBe("true");
		}),
	);

	test(
		"Recents lists what was opened, rows that drag and open; a project row ⌘/Ctrl-clicked is selected; Customize sidebar hides and moves sections",
		journey("sidebar-recents", () => [alex], async () => {
			const doc = (await libraryOf(e2e)).docs.find((one) => !(one as { archived?: boolean }).archived)!;
			const recents = await recentsSection(e2e, alex, [doc]);
			const row = recents.locator(`[data-nav-doc='recent:${doc.id}']`);
			await row.waitFor(T);
			expect(await recents.locator("[draggable='true']").count()).toBeGreaterThan(0);
			// ⌘/Ctrl-click selects a project row, and the sidebar's bulk bar counts it; Clear lets it go.
			const project = sidebar(alex).locator(`[data-nav-kind-section='active'] [data-nav-doc='${e2e.seeded.container!.id}']`);
			await project.locator("a").first().click({ modifiers: ["ControlOrMeta"] });
			const bar = alex.locator("[data-selection-projects] [data-selection-bar]");
			await bar.waitFor(T);
			expect(Number(await bar.getAttribute("data-selection-bar"))).toBeGreaterThan(0);
			await bar.locator("[data-selection-clear]").click();
			await bar.waitFor({ state: "detached", ...T });
			// A Recents row opens what it stands for, and is the current one.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`);
			await alex.locator("[data-view='home']").waitFor(T);
			await row.locator("a").first().click();
			await alex.locator(`[data-doc-page='${doc.id}']`).waitFor(T);
			await until("its row is the current one", () => row.getAttribute("data-current"), (current) => current === "");

			// Customize sidebar (from More in workspace) hides a section and moves another; Show all brings them back.
			const list = sidebar(alex).locator("[data-sidebar-list]");
			const order = () => list.locator(":scope > [data-nav-kind-section]").evaluateAll((all) => all.map((el) => el.getAttribute("data-nav-kind-section")));
			const first = await order();
			expect(first.slice(0, 3)).toEqual(["recent", "active", "messages"]);
			await (await moreItem(alex, "customize")).click();
			const dialog = alex.getByRole("dialog", { name: "Customize sidebar" });
			await dialog.waitFor(T);
			await dialog.getByRole("switch", { name: "Show Recents" }).click();
			await dialog.getByRole("button", { name: "Move Messages up" }).click();
			await until("Recents is hidden and Messages comes before Projects", order, (ids) => !ids.includes("recent") && ids.indexOf("messages") < ids.indexOf("active"));
			await dialog.getByRole("button", { name: "Show all" }).click();
			await until("every section is back in the first order", order, (ids) => ids.slice(0, 3).join() === first.slice(0, 3).join());
			await alex.keyboard.press("Escape");
			await dialog.waitFor({ state: "detached", ...T });
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`);
			await alex.locator("[data-view='home']").waitFor(T);
		}),
	);

	test(
		"Workspace settings opens the settings; More in workspace reaches repositories, insights, feedback, history, pinned, people and settings, and makes a doc",
		journey("sidebar-foot", () => [alex], async () => {
			await sidebar(alex).locator("[data-sidebar-foot='settings']").click();
			await alex.locator("[data-dialog='workspace-settings']").waitFor(T);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });
			const more = sidebar(alex).locator("[data-sidebar-more]");
			expect(await more.getAttribute("aria-label")).toBe("More in workspace");
			await more.click();
			expect(await more.getAttribute("aria-expanded")).toBe("true");
			const items = await alex.locator("[data-more-item]").evaluateAll((all) => all.map((el) => el.getAttribute("data-more-item")));
			for (const id of ["repositories", "insights", "feedback", "history", "pinned", "new-doc", "customize", "people", "settings"]) expect(items).toContain(id);
			await alex.locator("[data-more-item='insights']").click();
			await until("it went to Insights", () => Promise.resolve(alex.url()), (url) => /\/insights$/.test(url));
			await alex.goto(`${e2e.baseUrl}${new URL(alex.url()).pathname.replace(/\/insights$/, "")}/uploads`);
			await until("it went to the uploads folder of Everything", () => Promise.resolve(alex.url()), (url) => /\/everything\?dir=uploads$/.test(url));
		}),
	);

	test(
		"with messages, an entry today and a cycle: Inbox counts unread, Calendar says N today and Plan names the cycle in More, Messages lists unread conversations bold first",
		journey("sidebar-suite", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const hannah = await userId(e2e, "hannah");
			const conversation = (json: Record<string, unknown>) => e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/conversations`, { json });
			const frontend = await conversation({ kind: "channel", name: "frontend", members: [hannah] });
			const backend = await conversation({ kind: "channel", name: "backend", members: [hannah] });
			const dm = await conversation({ kind: "dm", members: [hannah] });
			for (const c of [frontend, backend, dm]) await e2e.api("hannah", `/v1/conversations/${c.id}/messages`, { json: { body: "The export queue is up for review" } });
			const now = new Date();
			const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
			const plus = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
			await e2e.api("alex", `/v1/workspaces/${ws}/cycles`, { json: { name: "Cycle 14", startsOn: day(plus(-7)), endsOn: day(plus(13)) } });
			const at = (h: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h).toISOString();
			await e2e.api("alex", `/v1/workspaces/${ws}/calendar/entries`, { json: { title: "Design review", startsAt: at(10), endsAt: at(11) } });

			await alex.reload({ waitUntil: "domcontentloaded" });
			const count = place(alex, "inbox").locator("[data-nav-count]");
			await until("Inbox counts the unread", async () => (await count.count()) && (await count.innerText()), (text) => text === "3");
			const aside = async (id: string) => {
				const text = (await (await moreItem(alex, id)).innerText()).trim();
				await closeMore(alex);
				return text;
			};
			await until("Calendar says 1 today", () => aside("calendar"), (text) => text.endsWith("1 today"));
			await until("Plan names the cycle", () => aside("plan"), (text) => text.endsWith("Cycle 14"));
			const rows = sidebar(alex).locator("[data-nav-kind-section='messages'] [data-nav-doc]");
			await until("three conversations", () => rows.count(), (n) => n === 3);
			const titles = (await rows.allInnerTexts()).map((t) => t.trim().split("\n")[0]);
			expect(titles.some((t) => t?.includes("frontend"))).toBe(true);
			expect(titles.some((t) => t?.includes("backend"))).toBe(true);
			for (const { id } of [frontend, backend, dm]) {
				const row = sidebar(alex).locator(`[data-nav-kind-section='messages'] [data-nav-doc='conversation:${id}']`);
				expect(await row.getAttribute("data-unread")).toBe("true");
				expect(await row.locator("[data-nav-unread]").count()).toBe(1);
			}
			await alex.screenshot({ path: "../.yard/screenshots/sidebar-suite.png" });
		}),
		120_000,
	);
});

test("the sidebar logged no errors", () => {
	expect(e2e.errors.filter((e) => !/status of 409/.test(e))).toEqual([]);
});
