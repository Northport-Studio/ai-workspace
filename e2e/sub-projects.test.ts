import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, showProjects, toast } from "./helpers.ts";

/**
 * Sub-projects: the follow-ups of a project's report are picked and made into sub-projects in one go, without starting
 * an agent; the sidebar's Active list folds them under their parent; the Projects page nests them, groups by parent and
 * selects a parent's sub-projects; starting many asks first; a sub-project's page leads back to its parent, whose
 * Overview lists them; and closing the parent asks what becomes of them.
 */
const T = { timeout: 20_000 };
let e2e: E2E;
let alex: Page;

beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(() => e2e?.stop());

const FOLLOW_UPS = [
	"**Critical: SSRF in the image proxy**: `apps/api/src/media/proxy.ts` fetches any URL it is given.",
	"**Critical: SQL injection in invoice search**: `searchInvoices` builds its WHERE clause from the query.",
	"**High: Session tokens written to logs**: the request logger prints the Cookie header on 4xx.",
	"**High: No CSRF check on billing webhooks**: `/billing/hooks` takes form posts without the origin guard.",
	"**High: Path traversal in file export**: `export.ts` joins the user's file name onto the export folder.",
	"**Medium: Open redirect after sign-in**: `?next=` is followed to any origin.",
];
const shot = async (page: Page, name: string) => {
	if (process.env.REPORT_SHOTS) await page.screenshot({ path: join(process.env.REPORT_SHOTS, `${name}.png`) });
};
type Ctr = { id: string; slug: string; title: string; parentId: string | null; unstarted: boolean; status: string; agentState: string; reportAt: string | null; closedAt: string | null };

describe("sub-projects", () => {
	test(
		"follow-ups become sub-projects in one go, nest in the sidebar and on the Projects page, and the parent's page lists them",
		journey("sub-projects", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const parent = await e2e.api<Ctr>("alex", `/v1/workspaces/${ws}/containers`, { json: { title: "Security review", instructions: "Review every app for security issues. Write down what was found.", blockIds: [], repos: [] } });
			await until("the review's draft", () => e2e.api<Ctr>("alex", `/v1/containers/${parent.id}`), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			const home = dirname([...new Glob(`**/${parent.slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0]!);
			mkdirSync(join(home, ".yard"), { recursive: true });
			writeFileSync(join(home, ".yard", "report.md"), ["# Security review: all apps", "", "## Summary", "", "540 issues across six apps; the worst are below.", "", "## Follow-ups", "", ...FOLLOW_UPS.map((line) => `- ${line}`), ""].join("\n"));

			alex = await e2e.open("alex", `/:org/w/:workspace/c/${parent.slug}?tab=overview`, { width: 1440, height: 900 });
			await until("the report is read", () => e2e.api<Ctr>("alex", `/v1/containers/${parent.id}`), (c) => c.reportAt !== null, 30_000);
			const card = alex.locator("[data-report-follow-ups]");
			await card.waitFor(T);
			const items = card.locator("[data-report-follow-up]");
			await until("every follow-up listed", () => items.count(), (n) => n === FOLLOW_UPS.length);

			// One made on its own, then five picked with Select all (it leaves the one already made out).
			await items.first().locator("[data-report-follow-up-create]").click();
			await card.locator("[data-report-follow-up-project]").first().waitFor(T);
			await card.locator("[data-report-follow-ups-all] [role='checkbox']").click();
			await until("five picked", () => card.locator("[data-report-follow-up][data-picked]").count(), (n) => n === 5);
			const create = alex.locator("[data-report-create-sub-projects='5']");
			await create.waitFor(T);
			await shot(alex, "after-report-bulk");
			await create.click();
			await toast(alex, "5 sub-projects created").waitFor(T);
			await until("each follow-up links to its sub-project", () => card.locator("[data-report-follow-up-project]").count(), (n) => n === FOLLOW_UPS.length);

			// Six sub-projects of the review, none of them started.
			const children = (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/containers/${parent.id}/children`)).containers;
			expect(children).toHaveLength(6);
			expect(children.every((c) => c.parentId === parent.id && c.unstarted)).toBe(true);

			// The links hold after a reload: they are read from the sub-projects themselves.
			await alex.reload();
			await card.waitFor(T);
			await until("the links after a reload", () => card.locator("[data-report-follow-up-project]").count(), (n) => n === FOLLOW_UPS.length);

			// The parent's Overview lists them.
			const subs = alex.locator("[data-overview-card='sub-projects']");
			await subs.waitFor(T);
			await until("six sub-projects on the card", () => subs.locator("[data-sub-project]").count(), (n) => n === 6);

			// The sidebar: only the review at the top level, folded, with a fold button; unfolded, its sub-projects under it.
			await showProjects(alex, "sidebar");
			const sidebar = alex.locator("[data-sidebar='left']");
			const fold = sidebar.locator(`[data-nav-fold='${parent.id}']`);
			await fold.waitFor(T);
			// It is the project on screen, so it is unfolded to show where you are; fold it, then unfold it again.
			if ((await fold.getAttribute("aria-expanded")) === "true") await fold.click();
			await until("folded", () => fold.getAttribute("aria-expanded"), (v) => v === "false");
			expect(await sidebar.locator(`[data-nav-children='${parent.id}']`).count()).toBe(0);
			for (const child of children) expect(await sidebar.locator(`[data-nav-doc='${child.id}']`).count()).toBe(0);
			await fold.click();
			await until("unfolded", () => sidebar.locator(`[data-nav-children='${parent.id}'] [data-nav-doc]`).count(), (n) => n === 6);

			// A sub-project's page leads back to its parent.
			await sidebar.locator(`[data-nav-children='${parent.id}'] [data-nav-doc='${children[0]!.id}'] a`).first().click();
			const crumb = alex.locator("[data-project-parents] [data-project-parent-link]");
			await crumb.waitFor(T);
			expect(await crumb.innerText()).toBe("Security review");
			await shot(alex, "after-sub-project-page");

			// The Projects page: the sub-projects nest under the review, Group: parent makes it a group of its own.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/projects")}`);
			await showProjects(alex);
			const list = alex.locator("[data-view='projects'] [data-projects-list]");
			await list.locator("[data-projects-group-menu]").click();
			await alex.getByRole("menuitemradio", { name: "By parent" }).click();
			const family = list.locator(`[data-project-group='parent:${parent.id}']`);
			await family.waitFor(T);
			await until("the review and its six", () => family.locator("[data-container-row]").count(), (n) => n === 7);
			expect(await family.locator(`[data-container-row='${children[0]!.slug}'] [data-project-depth='1']`).count()).toBe(1);
			expect(await family.locator(`[data-project-fold='${parent.slug}']`).getAttribute("aria-expanded")).toBe("true");

			// Picking the review offers its sub-projects; picking them all and starting asks first.
			await family.locator(`[data-container-row='${parent.slug}'] [data-list-check]`).first().click();
			const selectKids = alex.locator("[data-select-sub-projects='6']");
			await selectKids.waitFor(T);
			await shot(alex, "after-projects-page");
			await selectKids.click();
			await until("seven picked", () => list.locator("[data-container-row][data-selected='true']").count(), (n) => n === 7);

			// On a phone: the Projects list and the sidebar's drawer, two levels deep, without sideways scrolling.
			const phone = await e2e.open("alex", "/:org/w/:workspace/projects", { width: 390, height: 844 });
			await phone.locator("[data-view='projects'] [data-projects-list]").waitFor(T);
			await phone.locator(`[data-container-row='${children[0]!.slug}']`).waitFor(T);
			expect(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
			await shot(phone, "after-projects-phone");
			await showProjects(phone, "sidebar");
			await phone.locator(`[data-sidebar='left'] [data-nav-fold='${parent.id}']`).waitFor(T);
			if ((await phone.locator(`[data-sidebar='left'] [data-nav-fold='${parent.id}']`).getAttribute("aria-expanded")) !== "true") await phone.locator(`[data-sidebar='left'] [data-nav-fold='${parent.id}']`).click();
			await phone.locator(`[data-sidebar='left'] [data-nav-children='${parent.id}']`).waitFor(T);
			expect(await phone.evaluate(() => [...document.querySelectorAll("[data-sidebar='left'] [data-sidebar-list]")].every((el) => el.scrollWidth <= el.clientWidth + 1))).toBe(true);
			await shot(phone, "after-sidebar-phone");
			await phone.context().close();
			// Starting all seven is more than five agents at once: it asks first, and Cancel starts none.
			const bar = alex.locator("[data-selection-bar]").last();
			await bar.locator("[data-selection-more]").click();
			await alex.getByRole("menuitem", { name: /^Start/ }).click();
			const confirm = alex.locator("[data-dialog='start-projects']");
			await confirm.waitFor(T);
			// Six or seven: what is startable right now (one whose agent is writing its spec at this moment is not).
			expect(await confirm.innerText()).toMatch(/Start [67] projects\?/);
			await confirm.getByRole("button", { name: "Cancel" }).click();
			expect((await e2e.api<{ containers: Ctr[] }>("alex", `/v1/containers/${parent.id}/children`)).containers.every((c) => c.unstarted)).toBe(true);

		}),
		240_000,
	);

	test(
		"closing a parent asks what happens to its sub-projects, and keeping them moves them up a level",
		journey("sub-projects-close", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const parent = await e2e.api<Ctr>("alex", `/v1/workspaces/${ws}/containers`, { json: { title: "Audit", instructions: "Audit", start: false, blockIds: [], repos: [] } });
			const made = (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/containers/${parent.id}/children`, { json: { items: [{ title: "Fix one" }, { title: "Fix two" }] } })).containers;
			alex = await e2e.open("alex", `/:org/w/:workspace/c/${parent.slug}`, { width: 1440, height: 900 });
			await alex.locator("[data-project-header]").waitFor(T);
			// The project menu's Close project.
			await alex.locator("[data-project-more] button").first().click();
			await alex.locator("[data-project-command='close']").click();
			const dialog = alex.locator("[data-dialog='close-project']");
			await dialog.waitFor(T);
			await dialog.locator("[data-close-children='keep']").waitFor(T);
			await shot(alex, "after-close-dialog");
			await dialog.getByRole("button", { name: "Close project" }).click();
			await until("the audit closed", () => e2e.api<Ctr>("alex", `/v1/containers/${parent.id}`), (c) => !!c.closedAt, 30_000);
			for (const child of made) {
				const now = await e2e.api<Ctr>("alex", `/v1/containers/${child.id}`);
				expect(now.parentId).toBeNull();
				expect(now.closedAt).toBeNull();
			}
		}),
		120_000,
	);
});
