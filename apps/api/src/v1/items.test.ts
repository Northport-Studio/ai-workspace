import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Item, ItemList, ItemLookup } from "@yard/shared/contract";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let outsider: TestUser;
let orgId: string;
let otherOrg: string;
let web: string;
let api: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@studio.dev", "Owner");
	orgId = await t.createOrg(owner, "Studio");
	member = await t.addMember(owner, orgId, "member@studio.dev", "Member");
	outsider = await t.signUp("out@elsewhere.dev");
	otherOrg = await t.createOrg(outsider, "Elsewhere");
	web = await t.addWorkspace(orgId, owner, { slug: "web", name: "Web", key: "WEB" });
	api = await t.addWorkspace(orgId, owner, { slug: "api", name: "Api", key: "API" });
});
afterAll(() => t.close());

const make = async (who: TestUser, projectId: string, body: Record<string, unknown>) => {
	const res = await who.post(`/v1/projects/${projectId}/items`, body);
	expect(res.status).toBe(200);
	return (await res.json()) as Item;
};

describe("items read/write (W2)", () => {
	test("make, list with tokens and groups, page through", async () => {
		const a = await make(owner, web, { title: "Fix the login page", priority: "high" });
		const b = await make(owner, web, { title: "Shorter onboarding", assigneeUserId: member.id });
		await make(owner, api, { title: "Rate limits" });
		expect(a.key).toBe("WEB-1");
		expect(b.key).toBe("WEB-2");
		expect(a.status).toBe("planned");
		expect(a.priority).toBe("high");

		const all = (await (await member.get(`/v1/orgs/${orgId}/items?group=status`)).json()) as ItemList;
		expect(all.total).toBe(3);
		expect(all.groups.find((g) => g.id === "planned")!.count).toBe(3);
		const mine = (await (await member.get(`/v1/orgs/${orgId}/items?q=${encodeURIComponent("assignee:me project:WEB bogus:x")}`)).json()) as ItemList;
		expect(mine.items.map((i) => i.key)).toEqual(["WEB-2"]);
		expect(mine.invalid).toEqual(["bogus:x"]);
		const text = (await (await member.get(`/v1/projects/${web}/items?q=login`)).json()) as ItemList;
		expect(text.items.map((i) => i.key)).toEqual(["WEB-1"]);

		const first = (await (await member.get(`/v1/orgs/${orgId}/items?sort=number&limit=2`)).json()) as ItemList;
		expect(first.items).toHaveLength(2);
		const rest = (await (await member.get(`/v1/orgs/${orgId}/items?sort=number&limit=2&cursor=${first.nextCursor}`)).json()) as ItemList;
		expect(rest.items).toHaveLength(1);
		expect(rest.nextCursor).toBeNull();
		expect(new Set([...first.items, ...rest.items].map((i) => i.id)).size).toBe(3);
	});

	test("a key from another org is not found, and so is the org", async () => {
		const res = await outsider.get(`/v1/orgs/${otherOrg}/items/WEB-1`);
		expect(res.status).toBe(404);
		expect(((await res.json()) as { code: string }).code).toBe("item_not_found");
		expect((await outsider.get(`/v1/orgs/${orgId}/items/WEB-1`)).status).toBe(404);
		expect((await outsider.get(`/v1/orgs/${orgId}/items`)).status).toBe(404);
	});

	test("patch, move to another project (the old key redirects), trash and restore", async () => {
		const item = await make(owner, web, { title: "Dark mode" });
		const patched = (await (await member.patch(`/v1/items/${item.id}`, { title: "Dark mode everywhere", dueOn: "2027-01-15" })).json()) as Item;
		expect(patched.title).toBe("Dark mode everywhere");
		expect((await member.patch(`/v1/items/${item.id}`, { parentId: item.id })).status).toBe(400);

		const moved = (await (await member.post(`/v1/items/${item.id}/move-project`, { projectId: api })).json()) as Item;
		expect(moved.key).toBe("API-2");
		const old = (await (await member.get(`/v1/orgs/${orgId}/items/${item.key}`)).json()) as ItemLookup;
		expect(old.redirect).toEqual({ id: item.id, key: "API-2" });
		const now = (await (await member.get(`/v1/orgs/${orgId}/items/API-2`)).json()) as ItemLookup;
		expect(now.item!.item.id).toBe(item.id);
		expect(now.item!.aliases).toContain(item.key);

		const trashed = (await (await member.delete(`/v1/items/${item.id}`)).json()) as Item;
		expect(trashed.deletedAt).not.toBeNull();
		const live = (await (await member.get(`/v1/projects/${api}/items`)).json()) as ItemList;
		expect(live.items.map((i) => i.id)).not.toContain(item.id);
		const bin = (await (await member.get(`/v1/projects/${api}/items?q=is:deleted`)).json()) as ItemList;
		expect(bin.items.map((i) => i.id)).toEqual([item.id]);
		const back = (await (await member.post(`/v1/items/${item.id}/restore`)).json()) as Item;
		expect(back.deletedAt).toBeNull();
		expect(back.key).toBe("API-2");
	});
});
