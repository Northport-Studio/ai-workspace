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

test("access is the board's: restricting it closes every tab to people off its list, and a tab has no access of its own", async () => {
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
	expect((await list(hannah)).sheets.every((s) => !("access" in s))).toBe(true);

	// A tab takes no access: the field is not part of it any more, and the board stays as it was.
	await vic.patch(`/v1/sheets/${first!.id}`, { access: "restricted" });
	expect(await tabs(hannah)).toEqual([first!.id, second!.id]);
	// Hannah may edit the workspace but did not make the board.
	expect((await hannah.patch(`/v1/boards/${vicBoard}`, { access: "restricted" })).status).toBe(403);
	// The first board holds the workspace canvas: it is not restricted, even by an owner.
	expect((await alex.patch(`/v1/boards/${alexBoard}`, { access: "restricted" })).status).toBe(409);

	// Vic made the board: restricting it keeps Vic on it, and closes both tabs to Hannah, whoever made them.
	const restricted = await json<Board>(await vic.patch(`/v1/boards/${vicBoard}`, { access: "restricted" }));
	expect(restricted).toMatchObject({ access: "restricted", role: "editor", canManage: true });
	expect((await json<BoardMembers>(await vic.get(`/v1/boards/${vicBoard}/members`))).members.map((m) => [m.userId, m.role])).toEqual([[vic.id, "editor"]]);
	expect(await tabs(hannah)).toEqual([]);
	expect((await list(hannah)).boards.map((b) => b.id)).toEqual([alexBoard]);
	expect(await tabs(alex)).toEqual([first!.id, second!.id]);
	// To Hannah the board and its tabs are not there: nothing of them is told, and nothing is added to them.
	for (const res of [await hannah.get(`/v1/boards/${vicBoard}/members`), await hannah.patch(`/v1/boards/${vicBoard}`, { name: "Mine" }), await hannah.patch(`/v1/sheets/${first!.id}`, { name: "Mine" }), await hannah.post(`/v1/workspaces/${wsId}/sheets`, { name: "Sneaky", boardId: vicBoard })]) expect(res.status).toBe(404);

	// On the list as a viewer: both tabs open, read-only; no tab added.
	await vic.put(`/v1/boards/${vicBoard}/members/${hannah.id}`, { role: "viewer" });
	expect((await list(hannah)).sheets.filter((s) => s.id).map((s) => [s.id, s.role])).toEqual([[first!.id, "viewer"], [second!.id, "viewer"]]);
	expect((await list(hannah)).boards.find((b) => b.id === vicBoard)).toMatchObject({ access: "restricted", role: "viewer", canManage: false });
	expect((await hannah.patch(`/v1/sheets/${second!.id}`, { name: "Mine" })).status).toBe(403);
	expect((await hannah.post(`/v1/workspaces/${wsId}/sheets`, { name: "Sneaky", boardId: vicBoard })).status).toBe(403);
	expect((await hannah.put(`/v1/boards/${vicBoard}/members/${hannah.id}`, { role: "editor" })).status).toBe(403);
	// Someone who cannot open the workspace is not put on a board's list.
	expect((await vic.put(`/v1/boards/${vicBoard}/members/${eve.id}`, { role: "viewer" })).status).toBe(404);

	// Off the list again, then open to the workspace again.
	await vic.delete(`/v1/boards/${vicBoard}/members/${hannah.id}`);
	expect(await tabs(hannah)).toEqual([]);
	await vic.patch(`/v1/boards/${vicBoard}`, { access: "workspace" });
	expect(await tabs(hannah)).toEqual([first!.id, second!.id]);
});
