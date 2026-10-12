import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { canvasBoard, canvasSheet, workspace } from "../db/schema/index.ts";
import { createTestApp } from "../testing/harness.ts";
import { boardOfTab, ensureBoards, otherTabs } from "./sheets.ts";

test("a sheet from before boards becomes a board with that sheet as its only tab", async () => {
	const t = await createTestApp();
	const owner = await t.signUp("owner@northport.dev");
	const org = (await (await owner.post("/v1/orgs", { name: "Northport" })).json()) as { id: string };
	const [created] = await t.deps.db.insert(workspace).values({ orgId: org.id, slug: "asset-library", name: "Asset library", status: "ready", createdBy: owner.id }).returning();
	const ws = created!;
	const [old] = await t.deps.db.insert(canvasSheet).values({ workspaceId: ws.id, name: "Ideas", createdBy: owner.id }).returning();

	const boards = await ensureBoards(t.deps.db, ws.id);
	expect(boards.map((board) => [board.name, board.first])).toEqual([["Board", true], ["Ideas", false]]);
	const [sheet] = await t.deps.db.select().from(canvasSheet).where(eq(canvasSheet.id, old!.id));
	expect(sheet!.boardId).toBe(boards[1]!.id);

	// Asked again, nothing is added.
	await ensureBoards(t.deps.db, ws.id);
	expect(await t.deps.db.select().from(canvasBoard).where(eq(canvasBoard.workspaceId, ws.id))).toHaveLength(2);

	const listed = (await (await owner.get(`/v1/workspaces/${ws.id}/sheets`)).json()) as { sheets: { id: string | null; boardId: string }[]; boards: { id: string; first: boolean }[] };
	expect(listed.sheets[0]).toMatchObject({ id: null, boardId: boards[0]!.id });
	expect(listed.sheets[1]).toMatchObject({ id: old!.id, boardId: boards[1]!.id });
	expect(listed.boards).toHaveLength(2);
	await t.close();
});

test("a tab's board holds that board's tabs only, so the chat and new projects keep boards apart", async () => {
	const t = await createTestApp();
	const owner = await t.signUp("owner@northport.dev");
	const org = (await (await owner.post("/v1/orgs", { name: "Northport" })).json()) as { id: string };
	const [created] = await t.deps.db.insert(workspace).values({ orgId: org.id, slug: "asset-library", name: "Asset library", status: "ready", createdBy: owner.id }).returning();
	const ws = created!;
	const [first] = await ensureBoards(t.deps.db, ws.id);
	const [cutroom] = await t.deps.db.insert(canvasBoard).values({ workspaceId: ws.id, name: "Cutroom", position: 1 }).returning();
	const [notes] = await t.deps.db.insert(canvasSheet).values({ workspaceId: ws.id, boardId: first!.id, name: "Notes", createdBy: owner.id }).returning();
	const [edits] = await t.deps.db.insert(canvasSheet).values({ workspaceId: ws.id, boardId: cutroom!.id, name: "Edits", createdBy: owner.id }).returning();

	const home = await boardOfTab(t.deps.db, owner.id, ws.id, null);
	expect(home).toMatchObject({ id: first!.id, first: true });
	expect(home!.tabs.map((tab) => tab.sheetId)).toEqual([null, notes!.id]);
	const other = await boardOfTab(t.deps.db, owner.id, ws.id, edits!.id);
	expect(other).toMatchObject({ id: cutroom!.id, name: "Cutroom", first: false });
	expect(other!.tabs.map((tab) => [tab.sheetId, tab.prefix])).toEqual([[edits!.id, `sheets/${edits!.id}/`]]);

	// The other tabs whose pins are read: the sending tab's board only; without a board, every tab as before.
	expect((await otherTabs(t.deps.db, owner.id, ws.id, other!.tabs[0]!.docId, other)).map((tab) => tab.sheetId)).toEqual([]);
	expect((await otherTabs(t.deps.db, owner.id, ws.id, home!.tabs[0]!.docId, home)).map((tab) => tab.sheetId)).toEqual([notes!.id]);
	expect((await otherTabs(t.deps.db, owner.id, ws.id, home!.tabs[0]!.docId)).map((tab) => tab.sheetId).sort()).toEqual([notes!.id, edits!.id].sort());
	expect(await otherTabs(t.deps.db, owner.id, ws.id, home!.tabs[0]!.docId, null)).toEqual([]);

	// Someone outside the workspace has no board.
	const stranger = await t.signUp("stranger@example.com");
	expect(await boardOfTab(t.deps.db, stranger.id, ws.id, edits!.id)).toBeNull();
	await t.close();
});
