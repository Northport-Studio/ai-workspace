// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { projectBadge } from "./project-badge.ts";

const active = (title: string, links: string[]) => ({ title, links, state: "active" as const, statusLabel: "Working" });
const done = (title: string, links: string[], statusLabel = "PR #12 merged") => ({ title, links, state: "done" as const, statusLabel });

describe("projectBadge", () => {
	test("no project links the block: no badge", () => {
		expect(projectBadge("b1", [active("Billing", ["b2"])])).toBeUndefined();
	});

	test("active projects are counted", () => {
		expect(projectBadge("b1", [active("Billing", ["b1"])])).toEqual({ text: "IN 1 PROJECT", tone: "accent", title: 'Linked into "Billing"' });
		expect(projectBadge("b1", [active("Billing", ["b1"]), active("Bulk select", ["b1", "b2"])])?.text).toBe("IN 2 PROJECTS");
	});

	test("one active and one done project: only the active one is counted", () => {
		expect(projectBadge("b1", [active("Billing", ["b1"]), done("Bulk select", ["b1"])])).toMatchObject({ text: "IN 1 PROJECT", tone: "accent", title: 'Linked into "Billing"' });
	});

	test("every project done: the badge says where, in the done tone", () => {
		expect(projectBadge("b1", [done("Billing banner", ["b1"])])).toEqual({ text: 'DONE IN "BILLING BANNER"', tone: "green", title: 'Done in "Billing banner" · PR #12 merged' });
		expect(projectBadge("b1", [done("Bulk select in the asset library grid", ["b1"], "Closed")])?.text).toBe('DONE IN "BULK SELECT IN THE ASSET LI…"');
		expect(projectBadge("b1", [done("Billing", ["b1"]), done("Bulk select", ["b1"], "Closed")])).toEqual({ text: "DONE IN 2 PROJECTS", tone: "green", title: 'Done in "Billing" · PR #12 merged, "Bulk select" · Closed' });
	});

	test("a block inside a linked group wears its project's badge, each project once", () => {
		expect(projectBadge("note", [active("Billing", ["outer"])], ["inner", "outer"])?.text).toBe("IN 1 PROJECT");
		expect(projectBadge("note", [active("Billing", ["note", "outer"])], ["outer"])?.text).toBe("IN 1 PROJECT");
		expect(projectBadge("note", [done("Billing", ["outer"])], ["outer"])?.tone).toBe("green");
	});
});
