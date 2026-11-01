import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { join } from "node:path";
import { canvasHref, conflictHref, cronHref, docHref, flowHref, goalHref, projectHref, workspaceHref } from "./hrefs.ts";

describe("hrefs", () => {
	test("every address has the shape of its route", () => {
		expect(workspaceHref("acme", "site")).toBe("/acme/w/site");
		expect(docHref("acme", "site", "d1")).toBe("/acme/w/site/docs/d1");
		expect(docHref("acme", "site", "d1", { sheet: "s1", comment: "t1" })).toBe("/acme/w/site/docs/d1?sheet=s1&comment=t1");
		expect(canvasHref("acme", "site", "s1")).toBe("/acme/w/site/canvases/s1");
		expect(projectHref("acme", "site", "bulk-select")).toBe("/acme/w/site/c/bulk-select");
		expect(projectHref("acme", "site", "bulk-select", { comment: "t1" })).toBe("/acme/w/site/c/bulk-select?comment=t1");
		expect(goalHref("acme", "site", "g1", { tab: "apps" })).toBe("/acme/w/site/g/g1?tab=apps");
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
			if ((await Bun.file(join(root, file)).text()).includes("/w/${")) offenders.push(file);
		}
		expect(offenders).toEqual([]);
	});
});
