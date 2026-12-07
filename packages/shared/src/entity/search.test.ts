import { describe, expect, test } from "bun:test";
import { entityHref } from "./search.ts";

const base = "/acme/w/shop";

describe("entityHref", () => {
	test("each kind opens where its kind says", () => {
		expect(entityHref("doc:doc_1", base)).toBe(`${base}/docs/doc_1`);
		expect(entityHref("file:uploads/a b.png", base)).toBe(`${base}/everything?path=uploads%2Fa%20b.png`);
		expect(entityHref("task:tsk_1", base)).toBe(`${base}/plan?ref=task%3Atsk_1`);
		expect(entityHref("cycle:cyc_1", base)).toBe(`${base}/plan?ref=cycle%3Acyc_1`);
		expect(entityHref("cycle-goal:cg_1", base)).toBe(`${base}/plan?ref=cycle-goal%3Acg_1`);
		expect(entityHref("calendar-entry:cal_1", base)).toBe(`${base}/calendar?ref=calendar-entry%3Acal_1`);
		expect(entityHref("date:2026-12-07", base)).toBe(`${base}/calendar?day=2026-12-07`);
		expect(entityHref("conversation:cnv_1", base)).toBe(`${base}/inbox?c=cnv_1`);
		expect(entityHref("conversation-message:cvm_1", base)).toBe(`${base}/inbox?ref=conversation-message%3Acvm_1`);
		expect(entityHref("monitor:flw_1", base)).toBe(`${base}/monitors/flows/flw_1`);
		expect(entityHref("monitor:cmon_1", base)).toBe(`${base}/monitors/cron/cmon_1`);
	});

	test("a project opens by its slug, or the projects when it is not known", () => {
		expect(entityHref("project:ctr_1", base, { projectSlug: (id) => (id === "ctr_1" ? "checkout" : undefined) })).toBe(`${base}/c/checkout`);
		expect(entityHref("project:ctr_2", base)).toBe(`${base}/projects`);
	});

	test("a kind with no page opens at its Preview, else in Everything", () => {
		expect(entityHref("jira.issue:ent_1", base, { preview: "/mods/jira/issue/1" })).toBe(`${base}/mods/jira/issue/1`);
		expect(entityHref("jira.issue:ent_1", base)).toBe(`${base}/everything?ref=jira.issue%3Aent_1`);
		expect(entityHref("comment:cmt_1", base)).toBe(`${base}/everything?ref=comment%3Acmt_1`);
	});
});
