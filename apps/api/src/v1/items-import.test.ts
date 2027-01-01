import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ItemsImportResult } from "@yard/shared/contract";
import { createTestApp, okJson, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let viewer: TestUser;
let web: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@studio.dev", "Owner");
	const orgId = await t.createOrg(owner, "Studio");
	member = await t.addMember(owner, orgId, "member@studio.dev", "Member");
	viewer = await t.addMember(owner, orgId, "viewer@studio.dev", "Viewer", "viewer");
	web = await t.addWorkspace(orgId, owner, { slug: "web", name: "Web", key: "WEB" });
});
afterAll(() => t.close());

describe("items import (O59)", () => {
	test("CSV rows become items; bad rows are skipped with why", async () => {
		const text = ["Title,Kind,Priority,Due,Assignee", "Fix login,task,high,2027-01-15,member@studio.dev", '"Onboarding, shorter",goal,,,', ",task,,,", "Odd,epic,,,", "Late,task,,15/01/2027,", "Stranger,task,,,nobody@else.dev"].join("\n");
		const result = await okJson<ItemsImportResult>(member.post(`/v1/projects/${web}/items/import`, { text }));
		expect(result.created.map((i) => [i.key, i.title])).toEqual([
			["WEB-1", "Fix login"],
			["WEB-2", "Onboarding, shorter"],
		]);
		expect(result.created[0]).toMatchObject({ priority: "high", dueOn: "2027-01-15", assigneeUserId: member.id });
		expect(result.created[1]!.kind).toBe("goal");
		expect(result.skipped.map((s) => s.line)).toEqual([4, 5, 6, 7]);
		expect(result.cycleId).toBeNull();
	});

	test("TSV with a cycle puts every item in the new cycle", async () => {
		const text = "title\tpriority\nShip it\turgent\n";
		const result = await okJson<ItemsImportResult>(owner.post(`/v1/projects/${web}/items/import`, { text, cycle: { name: "Sprint 1", startsOn: "2027-01-04", endsOn: "2027-01-15" } }));
		expect(result.cycleId).toStartWith("cyc");
		expect(result.created).toHaveLength(1);
		expect(result.created[0]!.milestoneId).toBe(result.cycleId);
	});

	test("no title column is a 400; a viewer can't import", async () => {
		expect((await owner.post(`/v1/projects/${web}/items/import`, { text: "kind\ntask" })).status).toBe(400);
		expect((await viewer.post(`/v1/projects/${web}/items/import`, { text: "title\nNope" })).status).toBe(403);
	});
});
