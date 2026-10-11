/**
 * A board's icon: one of the contract's set, kept as null for the default one, and changed only by workspace owners and
 * whoever made the board. Another organization does not learn that the board exists.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Board } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { canvasBoard, runner, workspace } from "../db/schema/index.ts";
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
