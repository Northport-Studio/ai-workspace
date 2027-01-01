import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { workspaceMember } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let orgId: string;
let ws: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@northport.test", "Owner");
	orgId = await t.createOrg(owner, "Northport");
	member = await t.addMember(owner, orgId, "mia@northport.test", "Mia");
	viewer = await t.addMember(owner, orgId, "val@northport.test", "Val");
	outsider = await t.signUp("eve@elsewhere.test", "Eve");
	await t.createOrg(outsider, "Elsewhere");
	ws = await t.addWorkspace(orgId, owner, { slug: "shed", name: "Shed" });
	await t.deps.db.insert(workspaceMember).values({ workspaceId: ws, userId: viewer.id, role: "viewer" });
});
afterAll(() => t.close());

const json = async <T = Record<string, unknown>>(res: Response | Promise<Response>, status = 200): Promise<T> => {
	const r = await res;
	const body = await r.json();
	if (r.status !== status) throw new Error(`${r.status}: ${JSON.stringify(body)}`);
	return body as T;
};

describe("saved views", () => {
	test("a person's view is theirs alone", async () => {
		const view = await json<{ id: string; canEdit: boolean; query: { q: string } }>(member.post(`/v1/orgs/${orgId}/views`, { name: "Mine", app: "items", query: { q: "assignee:me" } }));
		expect(view.canEdit).toBe(true);
		expect(view.query.q).toBe("assignee:me");
		const others = await json<{ views: { id: string }[]; builtIn: unknown[] }>(owner.get(`/v1/orgs/${orgId}/views?app=items`));
		expect(others.views.map((v) => v.id)).not.toContain(view.id);
		expect(others.builtIn.length).toBeGreaterThan(10);
		expect((await owner.patch(`/v1/views/${view.id}`, { name: "Taken" })).status).toBe(404);
		expect((await outsider.delete(`/v1/views/${view.id}`)).status).toBe(404);
		expect((await json<{ name: string }>(member.patch(`/v1/views/${view.id}`, { name: "Renamed", starred: true }))).name).toBe("Renamed");
		await json(member.delete(`/v1/views/${view.id}`));
		expect((await member.patch(`/v1/views/${view.id}`, { name: "x" })).status).toBe(404);
	});

	test("a project's view is seen by its people and changed only by its editors", async () => {
		expect((await viewer.post(`/v1/orgs/${orgId}/views`, { name: "Board", app: "items", ownerKind: "project", projectId: ws, layout: "board" })).status).toBe(403);
		expect((await member.post(`/v1/orgs/${orgId}/views`, { name: "Board", app: "items", ownerKind: "project" })).status).toBe(400);
		const view = await json<{ id: string }>(member.post(`/v1/orgs/${orgId}/views`, { name: "Board", app: "items", ownerKind: "project", projectId: ws, layout: "board", builtIn: "board" }));
		const seen = await json<{ views: { id: string; canEdit: boolean }[] }>(viewer.get(`/v1/orgs/${orgId}/views`));
		expect(seen.views.find((v) => v.id === view.id)?.canEdit).toBe(false);
		expect((await viewer.patch(`/v1/views/${view.id}`, { name: "Mine now" })).status).toBe(403);
		expect((await outsider.patch(`/v1/views/${view.id}`, { name: "Mine now" })).status).toBe(404);
		expect((await owner.patch(`/v1/views/${view.id}`, { layout: "table" })).status).toBe(200);
	});

	test("an org view needs an admin", async () => {
		expect((await member.post(`/v1/orgs/${orgId}/views`, { name: "Everyone", app: "runs", ownerKind: "org" })).status).toBe(403);
		const view = await json<{ id: string }>(owner.post(`/v1/orgs/${orgId}/views`, { name: "Everyone", app: "runs", ownerKind: "org" }));
		expect((await json<{ views: { id: string }[] }>(member.get(`/v1/orgs/${orgId}/views?app=runs`))).views.map((v) => v.id)).toContain(view.id);
		expect((await member.delete(`/v1/views/${view.id}`)).status).toBe(403);
		expect((await owner.post(`/v1/orgs/${orgId}/views`, { name: "x", app: "items", builtIn: "nope" })).status).toBe(400);
	});
});

describe("pins", () => {
	test("pin, pin again, reorder, unpin", async () => {
		const a = await json<{ id: string; position: number }>(member.post(`/v1/orgs/${orgId}/pins`, { entityKey: "item:itm_a", projectId: ws }));
		const again = await json<{ id: string }>(member.post(`/v1/orgs/${orgId}/pins`, { entityKey: "item:itm_a", projectId: ws }));
		expect(again.id).toBe(a.id);
		const b = await json<{ id: string; position: number }>(member.post(`/v1/orgs/${orgId}/pins`, { entityKey: "view:svw_b" }));
		expect(b.position).toBe(a.position + 1);
		const order = await json<{ pins: { id: string }[] }>(member.post("/v1/pins/reorder", { orgId, ids: [b.id, "pin_nope"] }));
		expect(order.pins.map((p) => p.id)).toEqual([b.id, a.id]);
		expect((await json<{ pins: unknown[] }>(owner.get(`/v1/orgs/${orgId}/pins`))).pins).toEqual([]);
		expect((await owner.delete(`/v1/pins/${a.id}`)).status).toBe(404);
		expect((await outsider.post(`/v1/orgs/${orgId}/pins`, { entityKey: "item:itm_a" })).status).toBe(404);
		await json(member.delete(`/v1/pins/${a.id}`));
		expect((await json<{ pins: unknown[] }>(member.get(`/v1/orgs/${orgId}/pins`))).pins).toHaveLength(1);
	});
});
