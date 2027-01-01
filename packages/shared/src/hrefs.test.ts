import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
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
		// Plan, Feedback, Monitors and Actions are core now (spec D5): their old addresses land on the project's own pages.
		const scope = join(app, "[org]/[scope]");
		const landsOn = [
			[planHref("acme", "site"), "/acme/SITE/items", "items"],
			[feedbackHref("acme", "site"), "/acme/SITE/feedback", "feedback"],
			[flowHref("acme", "site", "f1"), "/acme/SITE/automations/f1", "automations/[automation]"],
			[cronHref("acme", "site", "c1"), "/acme/SITE/automations/c1", "automations/[automation]"],
		] as const;
		for (const [href, to, route] of landsOn) {
			expect({ href, to: await lands(href) }).toEqual({ href, to });
			expect(page(join(scope, route)) || existsSync(join(scope, route, "+page.ts")), route).toBe(true);
		}
	});
});
