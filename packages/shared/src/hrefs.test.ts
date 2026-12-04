import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ADMIN_RUNNERS_HREF, APP_HOME_HREF, orgRunnersHref, orgSettingsHref, canvasHref, conflictHref, cronHref, docHref, flowHref, feedbackHref, planHref, projectHref, workspaceHref } from "./hrefs.ts";

describe("hrefs", () => {
	test("every address has the shape of its route", () => {
		expect(workspaceHref("acme", "site")).toBe("/acme/w/site");
		expect(docHref("acme", "site", "d1")).toBe("/acme/w/site/docs/d1");
		expect(docHref("acme", "site", "d1", { sheet: "s1", comment: "t1" })).toBe("/acme/w/site/docs/d1?sheet=s1&comment=t1");
		expect(canvasHref("acme", "site", "s1")).toBe("/acme/w/site/canvases/s1");
		expect(projectHref("acme", "site", "bulk-select")).toBe("/acme/w/site/c/bulk-select");
		expect(projectHref("acme", "site", "bulk-select", { comment: "t1" })).toBe("/acme/w/site/c/bulk-select?comment=t1");
		expect(planHref("acme", "site", { task: "tsk_1" })).toBe("/acme/w/site/plan?task=tsk_1");
		expect(feedbackHref("acme", "site")).toBe("/acme/w/site/feedback");
		expect(conflictHref("acme", "site", "c1")).toBe("/acme/w/site/conflicts?id=c1");
		expect(conflictHref("acme", "site")).toBe("/acme/w/site/conflicts");
		expect(flowHref("acme", "site", "f1")).toBe("/acme/w/site/monitors/flows/f1");
		expect(cronHref("acme", "site", "c1")).toBe("/acme/w/site/monitors/cron/c1");
	});

	test("the API writes workspace addresses only through these helpers", async () => {
		const root = join(import.meta.dir, "../../../apps/api/src");
		const offenders: string[] = [];
		for await (const file of new Glob("**/*.ts").scan(root)) {
			if (file.endsWith(".test.ts")) continue;
			if ((await Bun.file(join(root, file)).text()).match(/\/w\/\$\{|\/\$\{[^}]*\}\/(runners|settings)\b/)) offenders.push(file);
		}
		expect(offenders).toEqual([]);
	});

	test("every address goes to a route that exists", () => {
		const routes = join(import.meta.dir, "../../../apps/web/src/routes");
		const app = join(routes, "(app)");
		const page = (dir: string) => existsSync(join(dir, "+page.svelte"));
		expect(orgRunnersHref("acme")).toBe("/acme?runners");
		expect(page(join(app, "[org]"))).toBe(true);
		// Older links to the Runners page still land on the panel.
		expect(existsSync(join(app, "[org]/runners/+page.ts"))).toBe(true);
		expect(orgSettingsHref("acme", "billing")).toBe("/acme/settings/billing");
		expect(page(join(app, "[org]/settings/[[section]]")) || existsSync(join(app, "[org]/[[section]]"))).toBe(true);
		expect(page(join(routes, APP_HOME_HREF.slice(1)))).toBe(true);
		expect(page(join(app, ADMIN_RUNNERS_HREF.slice(1)))).toBe(true);
		for (const dir of ["c/[container]", "plan", "feedback", "conflicts", "monitors/flows/[id]", "monitors/cron/[id]", "canvases/[sheet]", "docs/[doc]", "actions/[action]/runs/[run]"]) expect(existsSync(join(app, "[org]/w/[workspace]", dir))).toBe(true);
	});
});
