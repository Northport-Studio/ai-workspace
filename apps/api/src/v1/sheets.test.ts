/**
 * A workspace's sheets: its canvases (and the documents of docs kept apart from its own), each with its own access,
 * set by workspace owners and whoever made it. The workspace's own document has no row and stays open.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Sheet, SheetMembers } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { canvasSheet, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let vic: TestUser;
let eve: TestUser;
let wsId: string;
const json = async <T>(res: Response) => (await res.json()) as T;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${orgId}/invites`, { email: "vic@northport.dev", role: "member" }));
	vic = await t.signUp("vic@northport.dev", "Vic");
	await vic.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	eve = await t.signUp("eve@elsewhere.dev", "Eve");
	await eve.post("/v1/orgs", { name: "Elsewhere" });
	const d = t.deps.db;
	const [host] = await d.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash-of-a-token", version: "0.23.0" }).returning();
	const [ws] = await d.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
});
afterAll(() => t.close());

test("a new sheet is a canvas; the list has no boards, the workspace's own document first", async () => {
	// The runner is offline here: the row is made as the route makes it.
	const [row] = await t.deps.db.insert(canvasSheet).values({ workspaceId: wsId, name: "Launch plan", createdBy: alex.id }).returning();
	const listed = await json<{ sheets: Sheet[] }>(await alex.get(`/v1/workspaces/${wsId}/sheets`));
	expect(Object.keys(listed)).toEqual(["sheets"]);
	expect(listed.sheets[0]).toMatchObject({ id: null, kind: "tab", docId: `ws:${wsId}` });
	const made = listed.sheets.find((s) => s.id === row!.id)!;
	expect(made).toMatchObject({ name: "Launch plan", kind: "canvas", access: "workspace", canManage: true });
	expect(made).not.toHaveProperty("boardId");
	// The routes of boards are gone.
	expect((await alex.post(`/v1/workspaces/${wsId}/boards`, { name: "Stats" })).status).toBe(404);
	expect((await alex.get(`/v1/workspaces/${wsId}/board-items`)).status).toBe(404);
	// The library reads the documents from the runner: with it offline it lists nothing, and another organization gets a 404.
	expect(await json<unknown>(await alex.get(`/v1/workspaces/${wsId}/library`))).toEqual({ docs: [], prototypes: [] });
	expect((await eve.get(`/v1/workspaces/${wsId}/library`)).status).toBe(404);
	await t.deps.db.delete(canvasSheet).where(eq(canvasSheet.id, row!.id));
});

test("access is each sheet's own: restricting one closes it to people off its list", async () => {
	const d = t.deps.db;
	const [first, second] = await d
		.insert(canvasSheet)
		.values([
			{ workspaceId: wsId, name: "Inbox", position: 1, createdBy: vic.id },
			{ workspaceId: wsId, name: "Escalations", position: 2, createdBy: alex.id },
		])
		.returning();
	const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${(await d.select().from(workspace).where(eq(workspace.id, wsId)))[0]!.orgId}/invites`, { email: "hannah@northport.dev", role: "member" }));
	const hannah = await t.signUp("hannah@northport.dev", "Hannah");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const list = async (who: TestUser) => json<{ sheets: Sheet[] }>(await who.get(`/v1/workspaces/${wsId}/sheets`));
	const tabs = async (who: TestUser) => (await list(who)).sheets.flatMap((s) => (s.id ? [s.id] : []));
	expect(await tabs(hannah)).toEqual([first!.id, second!.id]);
	expect((await list(hannah)).sheets.filter((s) => s.id).every((s) => s.access === "workspace")).toBe(true);

	// Hannah may edit the workspace but did not make the tab.
	expect((await hannah.put(`/v1/sheets/${first!.id}/access`, { access: "restricted" })).status).toBe(403);

	// Vic made the first tab: restricting it keeps Vic on it, and closes only it to Hannah.
	const restricted = await json<SheetMembers>(await vic.put(`/v1/sheets/${first!.id}/access`, { access: "restricted" }));
	expect(restricted.access).toBe("restricted");
	expect(restricted.members.map((m) => [m.userId, m.role])).toEqual([[vic.id, "editor"]]);
	expect(await tabs(hannah)).toEqual([second!.id]);
	expect(await tabs(alex)).toEqual([first!.id, second!.id]);
	// To Hannah the tab is not there: nothing of it is told, and nothing is changed on it.
	for (const res of [await hannah.get(`/v1/sheets/${first!.id}/members`), await hannah.patch(`/v1/sheets/${first!.id}`, { name: "Mine" })]) expect(res.status).toBe(404);

	// On the list as a viewer: the tab opens, read-only.
	await vic.put(`/v1/sheets/${first!.id}/members/${hannah.id}`, { role: "viewer" });
	expect((await list(hannah)).sheets.filter((s) => s.id).map((s) => [s.id, s.role, s.access])).toEqual([[first!.id, "viewer", "restricted"], [second!.id, "editor", "workspace"]]);
	expect((await hannah.patch(`/v1/sheets/${first!.id}`, { name: "Mine" })).status).toBe(403);
	expect((await hannah.put(`/v1/sheets/${first!.id}/members/${hannah.id}`, { role: "editor" })).status).toBe(403);
	// Someone who cannot open the workspace is not put on a list.
	expect((await vic.put(`/v1/sheets/${first!.id}/members/${eve.id}`, { role: "viewer" })).status).toBe(404);

	// Off the list again, then open to the workspace again.
	await vic.delete(`/v1/sheets/${first!.id}/members/${hannah.id}`);
	expect(await tabs(hannah)).toEqual([second!.id]);
	await vic.put(`/v1/sheets/${first!.id}/access`, { access: "workspace" });
	expect(await tabs(hannah)).toEqual([first!.id, second!.id]);
});

test("a sheet's snapshot is served to whoever may open the sheet, and is a 404 to everyone else", async () => {
	const d = t.deps.db;
	const [sheet] = await d.insert(canvasSheet).values({ workspaceId: wsId, kind: "canvas", name: "Evidence", position: 3, createdBy: vic.id }).returning();
	const snapshot = (who: TestUser, id: string) => who.get(`/v1/workspaces/${wsId}/snapshot?sheet=${id}`);
	const open = await snapshot(alex, sheet!.id);
	expect(open.status).toBe(200);
	expect((await snapshot(vic, sheet!.id)).status).toBe(200);
	// Restricted to Vic: Alex owns the workspace and still sees it; a sheet that does not exist reads the same as a closed one.
	await vic.put(`/v1/sheets/${sheet!.id}/access`, { access: "restricted" });
	const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${(await d.select().from(workspace).where(eq(workspace.id, wsId)))[0]!.orgId}/invites`, { email: "ivan@northport.dev", role: "member" }));
	const ivan = await t.signUp("ivan@northport.dev", "Ivan");
	await ivan.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	expect((await snapshot(ivan, sheet!.id)).status).toBe(404);
	expect((await snapshot(ivan, "sht_nope")).status).toBe(404);
	expect((await snapshot(eve, sheet!.id)).status).toBe(404);
	expect((await ivan.get(`/v1/workspaces/${wsId}/snapshot`)).status).toBe(200);
});
