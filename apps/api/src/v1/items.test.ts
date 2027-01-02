import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Item, ItemList, ItemLookup } from "@yard/shared/contract";
import { entityKey } from "@yard/shared/entity";
import { and, eq } from "drizzle-orm";
import { item, object, objectLink, repo, workspaceRepo } from "../db/schema/index.ts";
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

	test("Make item from a branch or pull request: the description is kept and the item links to where it started", async () => {
		const db = t.deps.db;
		const [rp] = await db.insert(repo).values({ orgId, slug: "site", fullName: "studio/site", cloneUrl: "https://github.com/studio/site.git" }).returning();
		await db.insert(workspaceRepo).values({ workspaceId: web, repoId: rp!.id, status: "ready" });
		const from = { key: entityKey({ kind: "repo", id: rp!.id, repo: { repoId: rp!.id, ref: { type: "pr", name: "fix-login", number: 12 } } }), title: "site #12" };
		const made = await make(member, web, { title: "Fix the login redirect", body: "From PR #12.\n\n- keep the next param", from });
		const [row] = await db.select({ body: item.body }).from(item).where(eq(item.id, made.id));
		expect(row!.body).toBe("From PR #12.\n\n- keep the next param");
		const links = await db
			.select({ relation: objectLink.relation, kind: object.kind, refId: object.refId, title: object.title })
			.from(objectLink)
			.innerJoin(object, eq(object.id, objectLink.toObjectId))
			.where(eq(objectLink.fromObjectId, (await db.select({ id: object.id }).from(object).where(and(eq(object.kind, "item"), eq(object.refId, made.id))))[0]!.id));
		expect(links).toEqual([{ relation: "started_from", kind: "repo", refId: from.key.slice("repo:".length), title: "site #12" }]);

		// A repository the project does not have, or a key of no kind, is refused; nothing is made.
		const [other] = await db.insert(repo).values({ orgId, slug: "elsewhere", fullName: "studio/elsewhere", cloneUrl: "https://github.com/studio/elsewhere.git" }).returning();
		expect((await member.post(`/v1/projects/${web}/items`, { title: "Nope", from: { key: entityKey({ kind: "repo", id: other!.id, repo: { repoId: other!.id, ref: { type: "branch", name: "main" } } }) } })).status).toBe(404);
		expect((await member.post(`/v1/projects/${web}/items`, { title: "Nope", from: { key: "nothing-here" } })).status).toBe(400);
		const list = (await (await member.get(`/v1/projects/${web}/items?q=Nope`)).json()) as ItemList;
		expect(list.items).toEqual([]);
	});

	test("the description is edited as versions: the body it was made with stays version 1, a stale edit is refused", async () => {
		const db = t.deps.db;
		const made = await make(owner, web, { title: "Describe me", body: "First text" });
		const page = async () => ((await (await member.get(`/v1/orgs/${orgId}/items/${made.key}`)).json()) as ItemLookup).item!;
		expect((await page()).description).toMatchObject({ body: "First text", version: 0 });

		expect((await member.patch(`/v1/items/${made.id}`, { body: "Second text", bodyVersion: 0 })).status).toBe(200);
		expect((await page()).description).toMatchObject({ body: "Second text", version: 2, updatedBy: { id: member.id }, via: "web" });
		// An edit from the version before is refused; nothing is written over.
		const stale = await owner.patch(`/v1/items/${made.id}`, { body: "Old tab", bodyVersion: 0 });
		expect(stale.status).toBe(409);
		expect(((await stale.json()) as { code: string }).code).toBe("description_conflict");
		// With other fields in the same patch, both land.
		expect((await owner.patch(`/v1/items/${made.id}`, { body: "Third text", bodyVersion: 2, priority: "low" })).status).toBe(200);
		const [row] = await db.select({ body: item.body, priority: item.priority }).from(item).where(eq(item.id, made.id));
		expect(row!.body).toBe("Third text");

		const versions = (await (await member.get(`/v1/items/${made.id}/description/versions`)).json()) as { versions: { body: string; version: number }[] };
		expect(versions.versions.map((v) => [v.version, v.body])).toEqual([[3, "Third text"], [2, "Second text"], [1, "First text"]]);
		// Someone outside the org cannot read them.
		expect((await outsider.get(`/v1/items/${made.id}/description/versions`)).status).toBe(404);
		// Clearing is a real saved version, and a fresh editor can add text again.
		expect((await owner.patch(`/v1/items/${made.id}`, { body: "", bodyVersion: 3 })).status).toBe(200);
		expect((await page()).description).toMatchObject({ body: "", version: 4 });
		expect((await member.patch(`/v1/items/${made.id}`, { body: "Restored", bodyVersion: 4 })).status).toBe(200);
		expect((await page()).description).toMatchObject({ body: "Restored", version: 5 });
	});
});

describe("who a new item is for", () => {
	test("the person who makes it, unless they name someone or nobody; an API key's stays unassigned", async () => {
		const own = await t.addWorkspace(orgId, owner, { slug: "own", name: "Own", key: "OWN" });
		const mine = await make(member, own, { title: "Mine" });
		expect(mine.assigneeUserId).toBe(member.id);
		expect((await make(member, own, { title: "Theirs", assigneeUserId: owner.id })).assigneeUserId).toBe(owner.id);
		expect((await make(member, own, { title: "Anyone's", assigneeUserId: null })).assigneeUserId).toBeNull();
		const { secret } = (await (await member.post("/v1/me/api-keys", { name: "script", scopes: ["read", "write"] })).json()) as { secret: string };
		const res = await t.request(`/v1/projects/${own}/items`, { method: "POST", json: { title: "From a script" }, origin: null, headers: { authorization: `Bearer ${secret}` } });
		expect(res.status).toBe(200);
		expect(((await res.json()) as Item).assigneeUserId).toBeNull();
		const list = (await (await member.get(`/v1/projects/${own}/items?q=assignee:me`)).json()) as ItemList;
		expect(list.items.map((i) => i.key)).toEqual([mine.key]);
	});
});
