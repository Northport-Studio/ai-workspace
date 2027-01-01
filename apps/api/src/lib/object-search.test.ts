/** DM15: one search over every kind of object, limited to what the caller may open; mentions; the drag payload. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mentionTokens, OBJECT_DRAG_MIME, readObjectDrag } from "@yard/shared/contract";
import { agent, item, object, searchDocument } from "../db/schema/index.ts";
import { eq } from "drizzle-orm";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { ensureObject } from "./objects.ts";
import { resolveMentions, searchObjects } from "./object-search.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let stranger: TestUser;
let orgId: string;
let open: string;
let closed: string;
let itemId: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@search.dev", "Olive Owner");
	stranger = await t.signUp("stranger@search.dev");
	orgId = await t.createOrg(owner, "Search");
	member = await t.addMember(owner, orgId, "mia@search.dev", "Mia Member");
	open = await t.addWorkspace(orgId, owner, { slug: "shed", name: "Shed", key: "SHED" } as never);
	closed = await t.addWorkspace(orgId, owner, { slug: "vault", name: "Vault", key: "VLT", orgAccess: "none" } as never);
	const db = t.deps.db;
	const [it] = await db.insert(item).values({ orgId, projectId: open, number: 41, title: "Fix the release script" }).returning();
	itemId = it!.id;
	await ensureObject(db, { kind: "item", refId: itemId, orgId, projectId: open, title: "Fix the release script" });
	await ensureObject(db, { kind: "doc", refId: "doc_release", orgId, projectId: open, title: "Release notes", path: "docs/release.md" });
	await ensureObject(db, { kind: "automation", refId: "act_release", orgId, projectId: open, title: "Release", path: ".yard/automations/release.flow" });
	await ensureObject(db, { kind: "doc", refId: "doc_secret", orgId, projectId: closed, title: "Release plan (closed)" });
	await ensureObject(db, { kind: "conversation", refId: "cnv_private", orgId, projectId: open, title: "Release chat" });
	await db.insert(searchDocument).values({ workspaceId: open, entityKey: "conversation:cnv_private", kind: "conversation", title: "Release chat", visibleTo: [owner.id] });
	const [a] = await db.insert(agent).values({ orgId, name: "Reviewer", provider: "anthropic", model: "x" } as never).returning();
	expect(a).toBeTruthy();
});
afterAll(() => t.close());

const caller = (u: TestUser, role: "owner" | "member" = "member", forAgent = false) => ({ orgId, userId: u.id, orgRole: role, forAgent });

describe("object search", () => {
	test("finds every kind by title or path, only in projects the caller can open", async () => {
		const hits = await searchObjects(t.deps.db, caller(member), { q: "release" });
		expect(hits.map((h) => h.kind).sort()).toEqual(["automation", "doc", "item"]);
		expect(hits.find((h) => h.kind === "item")).toMatchObject({ key: "SHED-41", projectKey: "SHED", refId: itemId });
		expect((await searchObjects(t.deps.db, caller(member), { q: "release.flow" })).map((h) => h.kind)).toEqual(["automation"]);
		expect((await searchObjects(t.deps.db, caller(member), { q: "release", kinds: ["doc"] })).map((h) => h.refId)).toEqual(["doc_release"]);
	});

	test("visible_to: a private thing only for the people it names, never for an agent", async () => {
		const mine = await searchObjects(t.deps.db, caller(owner, "owner"), { q: "release" });
		expect(mine.map((h) => h.refId)).toContain("cnv_private");
		expect(mine.map((h) => h.refId)).toContain("doc_secret");
		const agentHits = await searchObjects(t.deps.db, caller(owner, "owner", true), { q: "release" });
		expect(agentHits.map((h) => h.refId)).not.toContain("cnv_private");
	});

	test("#KEY-n finds the item first, and nothing in a closed project", async () => {
		const [first] = await searchObjects(t.deps.db, caller(member), { q: "#shed-41" });
		expect(first).toMatchObject({ kind: "item", key: "SHED-41" });
		const [i] = await t.deps.db.insert(item).values({ orgId, projectId: closed, number: 1, title: "Hidden" }).returning();
		expect(i).toBeTruthy();
		expect(await searchObjects(t.deps.db, caller(member), { q: "VLT-1" })).toEqual([]);
	});

	test("a deleted object is not found", async () => {
		await t.deps.db.update(object).set({ deletedAt: new Date() }).where(eq(object.refId, "doc_release"));
		expect((await searchObjects(t.deps.db, caller(member), { q: "release notes" })).length).toBe(0);
		await t.deps.db.update(object).set({ deletedAt: null }).where(eq(object.refId, "doc_release"));
	});

	test("routes: members search, non-members get 404", async () => {
		const res = await member.get(`/v1/orgs/${orgId}/search?q=release&project=SHED`);
		expect(res.status).toBe(200);
		const { results } = (await res.json()) as { results: { kind: string }[] };
		expect(results.length).toBe(3);
		expect((await member.get(`/v1/orgs/${orgId}/search?q=release&project=VLT`)).status).toBe(200);
		expect(((await (await member.get(`/v1/orgs/${orgId}/search?q=release&project=VLT`)).json()) as { results: unknown[] }).results).toEqual([]);
		expect((await stranger.get(`/v1/orgs/${orgId}/search?q=release`)).status).toBe(404);
		expect((await stranger.post(`/v1/orgs/${orgId}/mentions/resolve`, { text: "@mia" })).status).toBe(404);
	});
});

describe("mentions", () => {
	test("tokens: @person, @address, @agent and #KEY-n", () => {
		expect(mentionTokens("ask @mia and @Reviewer about #SHED-41 (cc @olive@search.dev).").map((m) => [m.kind, m.name])).toEqual([
			["person-or-agent", "mia"],
			["person-or-agent", "reviewer"],
			["item", "SHED-41"],
			["person-or-agent", "olive@search.dev"],
		]);
		expect(mentionTokens("mail me at a@b.dev, not #lower-1")).toEqual([]);
	});

	test("resolves people, agents and items the caller may see", async () => {
		const { mentions } = await resolveMentions(t.deps.db, caller(member), "@mia @owner@search.dev @reviewer #SHED-41 #VLT-1 @nobody");
		expect(mentions.map((m) => m.object?.kind ?? null)).toEqual(["person", "person", "agent", "item", null, null]);
		expect(mentions[0]!.object!.projectId).toBeNull();
		const res = await member.post(`/v1/orgs/${orgId}/mentions/resolve`, { text: "see #SHED-41" });
		expect(res.status).toBe(200);
		expect(((await res.json()) as { mentions: { object: { key: string } }[] }).mentions[0]!.object.key).toBe("SHED-41");
	});
});

describe("drag payload", () => {
	test("reads its own MIME data and nothing else", () => {
		expect(OBJECT_DRAG_MIME).toBe("application/x-yard-object");
		const payload = { v: 1, id: "obj_abc123", kind: "item", refId: "itm_x", projectId: "ws_1", title: "Fix", path: null, key: "SHED-41" };
		expect(readObjectDrag(JSON.stringify(payload))).toEqual(payload as never);
		expect(readObjectDrag("not json")).toBeNull();
		expect(readObjectDrag(JSON.stringify({ ...payload, v: 2 }))).toBeNull();
	});
});

