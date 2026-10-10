import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { canvasBoard, canvasSheet, workspace } from "../db/schema/index.ts";
import { createTestApp } from "../testing/harness.ts";
import { ensureBoards } from "./sheets.ts";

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
