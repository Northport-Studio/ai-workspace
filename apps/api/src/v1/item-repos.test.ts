/**
 * An item's own repositories: picked on the item (each mounted in its project), checked out as worktrees in the box its
 * work starts, and kept once that box is made.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Item } from "@yard/shared/contract";
import { container, repo, workspaceRepo } from "../db/schema/index.ts";
import { adoptContainer } from "../lib/items/sync.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let orgId: string;
let web: string;
let site: string;
let docs: string;
let elsewhere: string;
/** What the item's box was made with: the container create body. */
const made: { repos: { repoId: string; mode: string }[] }[] = [];

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	owner = await t.signUp("owner@work.dev", "Owner");
	orgId = await t.createOrg(owner, "Work");
	viewer = await t.addMember(owner, orgId, "viewer@work.dev", "Viewer", "viewer");
	outsider = await t.signUp("out@elsewhere.dev");
	await t.createOrg(outsider, "Elsewhere");
	web = await t.addWorkspace(orgId, owner, { slug: "web", name: "Web", key: "WEB" });
	const api = await t.addWorkspace(orgId, owner, { slug: "api", name: "Api", key: "API" });
	const add = async (slug: string) => (await db.insert(repo).values({ orgId, slug, fullName: `work/${slug}`, cloneUrl: `https://github.com/work/${slug}.git` }).returning())[0]!.id;
	site = await add("site");
	docs = await add("docs");
	elsewhere = await add("billing");
	await db.insert(workspaceRepo).values([
		{ workspaceId: web, repoId: site, status: "ready" },
		{ workspaceId: web, repoId: docs, status: "ready" },
		// Mounted in another project only.
		{ workspaceId: api, repoId: elsewhere, status: "ready" },
	]);
	// No runner: what the box is made with is recorded, and a bare container row stands for it.
	let n = 0;
	t.deps.containers.create = (async (ws: { id: string }, actor: { id: string }, body: { repos: { repoId: string; mode: string }[] }, opts: { itemId: string }) => {
		made.push(body);
		const [row] = await db.insert(container).values({ workspaceId: ws.id, slug: `box-${++n}`, title: "Box", instructions: "x", status: "ready", createdBy: actor.id }).returning();
		await adoptContainer(db, opts.itemId, row!.id);
		return row!;
	}) as never;
});
afterAll(() => t.close());

const make = async (title: string) => (await (await owner.post(`/v1/projects/${web}/items`, { title })).json()) as Item;

describe("an item's own repositories", () => {
	test("a new item has none; it picks the project's repositories, and the same one twice is one", async () => {
		const it = await make("Pricing page");
		expect(it.repoIds).toEqual([]);
		const res = await owner.patch(`/v1/items/${it.id}`, { repoIds: [site, docs, site] });
		expect(res.status).toBe(200);
		expect(((await res.json()) as Item).repoIds).toEqual([site, docs]);
		expect((((await (await owner.get(`/v1/orgs/${orgId}/items/${it.id}`)).json()) as { item: { item: Item } }).item.item.repoIds).sort()).toEqual([site, docs].sort());
	});

	test("one mounted in another project, or none at all, is not found; a viewer may not pick; an outsider sees no item", async () => {
		const it = await make("Billing export");
		expect((await owner.patch(`/v1/items/${it.id}`, { repoIds: [elsewhere] })).status).toBe(404);
		expect((await owner.patch(`/v1/items/${it.id}`, { repoIds: ["rep_nothing"] })).status).toBe(404);
		expect((await viewer.patch(`/v1/items/${it.id}`, { repoIds: [site] })).status).toBe(403);
		expect((await outsider.patch(`/v1/items/${it.id}`, { repoIds: [site] })).status).toBe(404);
		expect(((await (await owner.get(`/v1/orgs/${orgId}/items/${it.id}`)).json()) as { item: { item: Item } }).item.item.repoIds).toEqual([]);
	});

	test("starting work makes its box with those repositories as worktrees; then they are kept", async () => {
		const it = await make("Docs search");
		await owner.patch(`/v1/items/${it.id}`, { repoIds: [docs] });
		const res = await owner.post(`/v1/items/${it.id}/start`, { planFirst: false });
		expect(res.status).toBe(200);
		expect(made.at(-1)!.repos).toEqual([{ repoId: docs, mode: "worktree" }]);
		const changed = await owner.patch(`/v1/items/${it.id}`, { repoIds: [site] });
		expect(changed.status).toBe(409);
		expect(((await changed.json()) as { code: string }).code).toBe("item_started");
		// The same set again is no change.
		expect((await owner.patch(`/v1/items/${it.id}`, { repoIds: [docs] })).status).toBe(200);
	});
});
