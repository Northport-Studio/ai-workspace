import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { type RedirectLookups, resolveRedirect } from "./redirects.ts";
import { ADMIN_RUNNERS_HREF, APP_HOME_HREF, orgRunnersHref, orgSettingsHref, conflictHref, cronHref, docHref, flowHref, feedbackHref, planHref, projectHref, workspaceHref } from "./hrefs.ts";

describe("hrefs", () => {
	test("every address has the shape of its route", () => {
		expect(workspaceHref("acme", "site")).toBe("/acme/w/site");
		expect(docHref("acme", "site", "d1")).toBe("/acme/w/site/docs/d1");
		expect(docHref("acme", "site", "d1", { sheet: "s1", comment: "t1" })).toBe("/acme/w/site/docs/d1?sheet=s1&comment=t1");
		expect(projectHref("acme", "site", "bulk-select")).toBe("/acme/w/site/c/bulk-select");
		expect(projectHref("acme", "site", "bulk-select", { comment: "t1" })).toBe("/acme/w/site/c/bulk-select?comment=t1");
		expect(planHref("acme", "site", { task: "tsk_1" })).toBe("/acme/w/site/plan?task=tsk_1");
		expect(feedbackHref("acme", "site")).toBe("/acme/w/site/feedback");
		expect(conflictHref("acme", "site", "c1")).toBe("/acme/w/site/conflicts?id=c1");
		expect(conflictHref("acme", "site")).toBe("/acme/w/site/conflicts");
		expect(flowHref("acme", "site", "f1")).toBe("/acme/w/site/monitors/flows/f1");
		expect(cronHref("acme", "site", "c1")).toBe("/acme/w/site/monitors/cron/c1");
	});

	test("every address goes to a route that exists, or redirects to one", async () => {
		const routes = join(import.meta.dir, "../../../apps/web/src/routes");
		const app = join(routes, "(app)");
		const page = (dir: string) => existsSync(join(dir, "+page.svelte"));
		expect(orgSettingsHref("acme", "billing")).toBe("/acme/settings/billing");
		expect(page(join(app, "[org]/(shell)/settings/[[section]]"))).toBe(true);
		expect(page(join(routes, APP_HOME_HREF.slice(1)))).toBe(true);
		expect(page(join(app, ADMIN_RUNNERS_HREF.slice(1)))).toBe(true);
		// The old addresses (F54): the org's layout redirects them (`/acme?runners`, everything under `/w/`).
		expect(existsSync(join(app, "[org]/+layout.ts"))).toBe(true);
		expect(existsSync(join(app, "[org]/w/[workspace]/[...rest]/+page.ts"))).toBe(true);
		const lookups: RedirectLookups = { projectKey: async () => "SITE", itemRef: async () => "SITE-1" };
		const lands = async (href: string) => {
			const url = new URL(href, "http://x");
			return (await resolveRedirect("acme", url.pathname, url.search, lookups))?.href ?? null;
		};
		expect(await lands(orgRunnersHref("acme"))).toBe("/acme/settings/machines");
		for (const href of [workspaceHref("acme", "site"), projectHref("acme", "site", "bulk"), conflictHref("acme", "site", "c1"), docHref("acme", "site", "d1")]) expect({ href, to: await lands(href) }).not.toEqual({ href, to: null });
		// A mod's pages are its own: files in its folder, drawn by the project's mod route.
		expect(existsSync(join(app, "[org]/[scope]/[app]/[...rest]/+page.svelte"))).toBe(true);
		const mods = join(import.meta.dir, "../../../mods");
		const modPage = (route: string) => readdirSync(mods).some((mod) => existsSync(join(mods, mod, "pages", `${route}.svelte`)));
		for (const route of ["plan", "feedback", "monitors/flows/[id]", "monitors/cron/[id]", "actions/[action]/runs/[run]"]) expect(modPage(route), route).toBe(true);
	});
});
