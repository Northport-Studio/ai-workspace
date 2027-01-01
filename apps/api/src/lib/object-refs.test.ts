/** F48: object chips resolve many objects at once (each with its state) and list an object's backlinks. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { item, object, objectLink, project } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { backlinksOf, resolveObjects } from "./object-refs.ts";
import { ensureObject } from "./objects.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let stranger: TestUser;
let orgId: string;
const ids: Record<string, string> = {};

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@refs.dev", "Olive Owner");
	stranger = await t.signUp("stranger@refs.dev");
	orgId = await t.createOrg(owner, "Refs");
	member = await t.addMember(owner, orgId, "mia@refs.dev", "Mia Member");
	const open = await t.addWorkspace(orgId, owner, { slug: "shed", name: "Shed", key: "SHED" } as never);
	const closed = await t.addWorkspace(orgId, owner, { slug: "vault", name: "Vault", key: "VLT", orgAccess: "none" } as never);
	const old = await t.addWorkspace(orgId, owner, { slug: "old", name: "Old", key: "OLD" } as never);
	const db = t.deps.db;
	ids.plan = await ensureObject(db, { kind: "doc", refId: "doc_plan", orgId, projectId: open, title: "Plan" });
	ids.notes = await ensureObject(db, { kind: "doc", refId: "doc_notes", orgId, projectId: open, title: "Notes" });
	ids.secret = await ensureObject(db, { kind: "doc", refId: "doc_secret", orgId, projectId: closed, title: "Secret" });
	ids.old = await ensureObject(db, { kind: "doc", refId: "doc_old", orgId, projectId: old, title: "Old doc" });
	ids.gone = await ensureObject(db, { kind: "doc", refId: "doc_gone", orgId, projectId: open, title: "Gone" });
	await db.update(object).set({ deletedAt: new Date() }).where(eq(object.id, ids.gone));
	await db.insert(item).values([
		{ orgId, projectId: open, number: 7, title: "Fix the tabs" },
		{ orgId, projectId: closed, number: 1, title: "Hidden" },
	]);
	await db.update(project).set({ status: "archived" }).where(eq(project.id, old));
	await db.insert(objectLink).values([
		{ orgId, fromObjectId: ids.notes, toObjectId: ids.plan, relation: "mentions", quote: "see the plan" },
		{ orgId, fromObjectId: ids.secret, toObjectId: ids.plan, relation: "references" },
	]);
});
afterAll(() => t.close());

const caller = (u: TestUser) => ({ orgId, userId: u.id, orgRole: "member" as const });

describe("object refs", () => {
	test("each id once, in order, with its state; nothing of what the caller may not see", async () => {
		const got = await resolveObjects(t.deps.db, caller(member), [ids.plan!, ids.secret!, ids.plan!, ids.gone!, ids.old!, "obj_nothing"]);
		expect(got.map((r): string[] => [r.id, r.state])).toEqual([
			[ids.plan!, "ok"],
			[ids.secret!, "no-access"],
			[ids.gone!, "missing"],
			[ids.old!, "archived"],
			["obj_nothing", "missing"],
		]);
		expect(got[0]!.object).toMatchObject({ title: "Plan", projectKey: "SHED" });
		expect(got[1]!.object).toBeNull();
	});

	test("by address too: KEY-n for an item, kind:refId for the rest, answered under the address asked", async () => {
		const got = await resolveObjects(t.deps.db, caller(member), ["SHED-7", "doc:doc_plan", "doc:doc_secret", "VLT-1", "doc:nothing", "SHED-99"]);
		expect(got.map((r): [string, string, string | null] => [r.id, r.state, r.object?.title ?? null])).toEqual([
			["SHED-7", "ok", "Fix the tabs"],
			["doc:doc_plan", "ok", "Plan"],
			["doc:doc_secret", "no-access", null],
			["VLT-1", "missing", null],
			["doc:nothing", "missing", null],
			["SHED-99", "missing", null],
		]);
	});

	test("backlinks leave out what links from a place the caller cannot open", async () => {
		const { backlinks } = await backlinksOf(t.deps.db, caller(member), ids.plan!);
		expect(backlinks.map((b) => [b.object.title, b.relation, b.quote])).toEqual([["Notes", "mentions", "see the plan"]]);
		expect((await backlinksOf(t.deps.db, caller(member), ids.secret!)).backlinks).toEqual([]);
	});

	test("routes: members only", async () => {
		const res = await member.post(`/v1/orgs/${orgId}/objects/resolve`, { ids: [ids.plan] });
		expect(res.status).toBe(200);
		expect(((await res.json()) as { objects: { state: string }[] }).objects[0]!.state).toBe("ok");
		expect((await member.get(`/v1/orgs/${orgId}/backlinks?object=${ids.plan}`)).status).toBe(200);
		expect((await stranger.post(`/v1/orgs/${orgId}/objects/resolve`, { ids: [ids.plan] })).status).toBe(404);
		expect((await member.post(`/v1/orgs/${orgId}/objects/resolve`, { ids: Array.from({ length: 101 }, (_, i) => `obj_${i}`) })).status).toBe(400);
	});
});
