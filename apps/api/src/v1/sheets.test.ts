/**
 * A board's access: who may open it is decided on the board, for all its tabs, by workspace owners and whoever made
 * it. Its tabs carry no access of their own. The first board holds the workspace canvas and stays open.
 *
 * A board's icon: one of the contract's set, kept as null for the default one, and changed only by workspace owners and
 * whoever made the board. Another organization does not learn that the board exists.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Board, BoardMembers, Sheet } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { canvasBoard, canvasSheet, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let vic: TestUser;
let eve: TestUser;
let wsId: string;
let alexBoard: string;
let vicBoard: string;
const json = async <T>(res: Response) => (await res.json()) as T;
const stored = async (id: string) => (await t.deps.db.select({ icon: canvasBoard.icon }).from(canvasBoard).where(eq(canvasBoard.id, id)))[0]!.icon;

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
	const boards = await d
		.insert(canvasBoard)
		.values([
			{ workspaceId: wsId, name: "Dev", position: 0, first: true, createdBy: alex.id },
			{ workspaceId: wsId, name: "Support", position: 1, createdBy: vic.id },
		])
		.returning();
	alexBoard = boards[0]!.id;
	vicBoard = boards[1]!.id;
});
afterAll(() => t.close());

test("a board has the default icon until one of the set is picked; the default is kept as null", async () => {
	const named = await json<Board>(await alex.patch(`/v1/boards/${alexBoard}`, { name: "Development" }));
	expect(named.icon).toBeNull();
	const picked = await alex.patch(`/v1/boards/${alexBoard}`, { icon: "chat" });
	expect(picked.status).toBe(200);
	expect((await json<Board>(picked)).icon).toBe("chat");
	expect(await stored(alexBoard)).toBe("chat");
	// A rename leaves the icon alone.
	expect((await json<Board>(await alex.patch(`/v1/boards/${alexBoard}`, { name: "Dev" }))).icon).toBe("chat");
	expect((await json<Board>(await alex.patch(`/v1/boards/${alexBoard}`, { icon: "board" }))).icon).toBeNull();
	expect(await stored(alexBoard)).toBeNull();
});

test("an icon outside the set is refused and nothing is stored", async () => {
	await alex.patch(`/v1/boards/${alexBoard}`, { icon: "key" });
	for (const icon of ["rocket", "", "Chat", "🚀", 7]) expect((await alex.patch(`/v1/boards/${alexBoard}`, { icon })).status).toBe(400);
	expect(await stored(alexBoard)).toBe("key");
	// A value the set no longer has reads as the default one.
	await t.deps.db.update(canvasBoard).set({ icon: "rocket" }).where(eq(canvasBoard.id, alexBoard));
	expect((await json<Board>(await alex.patch(`/v1/boards/${alexBoard}`, {}))).icon).toBeNull();
});

test("only workspace owners and whoever made the board change its icon; another organization gets a 404", async () => {
	await alex.patch(`/v1/boards/${alexBoard}`, { icon: "key" });
	// Vic may edit the workspace but did not make Alex's board.
	const refused = await vic.patch(`/v1/boards/${alexBoard}`, { icon: "home" });
	expect(refused.status).toBe(403);
	expect(await stored(alexBoard)).toBe("key");
	// Vic made Support; Alex owns the workspace.
	expect((await json<Board>(await vic.patch(`/v1/boards/${vicBoard}`, { icon: "mail" }))).icon).toBe("mail");
	expect((await json<Board>(await alex.patch(`/v1/boards/${vicBoard}`, { icon: "bell" }))).icon).toBe("bell");
	expect((await eve.patch(`/v1/boards/${alexBoard}`, { icon: "home" })).status).toBe(404);
	expect((await eve.patch(`/v1/boards/${vicBoard}`, { icon: "home" })).status).toBe(404);
	expect(await stored(vicBoard)).toBe("bell");
});

test("access is each sheet's own: restricting one closes it to people off its list, and a board has none", async () => {
	const d = t.deps.db;
	const [first, second] = await d
		.insert(canvasSheet)
		.values([
			{ workspaceId: wsId, boardId: vicBoard, name: "Inbox", position: 1, createdBy: vic.id },
			{ workspaceId: wsId, boardId: vicBoard, name: "Escalations", position: 2, createdBy: alex.id },
		])
		.returning();
	const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${(await d.select().from(workspace).where(eq(workspace.id, wsId)))[0]!.orgId}/invites`, { email: "hannah@northport.dev", role: "member" }));
	const hannah = await t.signUp("hannah@northport.dev", "Hannah");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const list = async (who: TestUser) => json<{ sheets: Sheet[]; boards: Board[] }>(await who.get(`/v1/workspaces/${wsId}/sheets`));
	const tabs = async (who: TestUser) => (await list(who)).sheets.flatMap((s) => (s.id ? [s.id] : []));
	expect(await tabs(hannah)).toEqual([first!.id, second!.id]);
	expect((await list(hannah)).sheets.filter((s) => s.id).every((s) => s.access === "workspace")).toBe(true);

	// A board has no access of its own any more.
	expect((await vic.patch(`/v1/boards/${vicBoard}`, { access: "restricted" })).status).toBe(409);
	// Hannah may edit the workspace but did not make the tab.
	expect((await hannah.put(`/v1/sheets/${first!.id}/access`, { access: "restricted" })).status).toBe(403);

	// Vic made the first tab: restricting it keeps Vic on it, and closes only it to Hannah.
	const restricted = await json<BoardMembers>(await vic.put(`/v1/sheets/${first!.id}/access`, { access: "restricted" }));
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
	const [sheet] = await d.insert(canvasSheet).values({ workspaceId: wsId, boardId: vicBoard, kind: "canvas", name: "Evidence", position: 3, createdBy: vic.id }).returning();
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
