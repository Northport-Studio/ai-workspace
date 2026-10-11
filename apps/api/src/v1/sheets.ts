import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, compareVersions, notFound, RequestError } from "@yard/shared";
import { docIds } from "@yard/shared/canvas";
import { Board, BoardIcon, CreateBoardBody, CreatedBoard, CreateSheetBody, Ok, SetSheetMemberBody, Sheet, SheetList, SheetMembers, UpdateBoardBody, UpdateSheetBody } from "@yard/shared/contract";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { canvasBoard, canvasSheet, canvasSheetMember, container, orgMember, runner, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireAuth } from "../middleware/auth.ts";
import { type BoardRow, ensureBoards, FIRST_SHEET_NAME } from "../lib/sheets.ts";
import { requireLive, requireSheet, requireWorkspace, type SheetRow, sheetAccess, visibleSheets, workspaceAccess } from "../lib/workspace-scope.ts";

const tags = ["sheets"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

/** Runners from this version on keep sheets (`DocRef.sheet`, `doc.archive`). An older one would open the workspace canvas instead. */
export const MIN_SHEETS_VERSION = "0.11.0";
const MAX_SHEETS = 50;

const list = createRoute({ method: "get", path: "/workspaces/{ws}/sheets", tags, summary: "The sheets of the workspace canvas the caller may open, the first one first", request: { params: WsParam }, responses: { 200: jsonRes(SheetList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/sheets", tags, summary: "Add a sheet to the workspace canvas", request: { params: WsParam, body: jsonBody(CreateSheetBody) }, responses: { 200: jsonRes(Sheet), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/sheets/{id}", tags, summary: "Rename a sheet, move it, or change who may open it", request: { params: IdParam, body: jsonBody(UpdateSheetBody) }, responses: { 200: jsonRes(Sheet), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/sheets/{id}", tags, summary: "Delete a sheet (its files are archived in the workspace's history)", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const createBoard = createRoute({ method: "post", path: "/workspaces/{ws}/boards", tags, summary: "Add a board, with its first tab", request: { params: WsParam, body: jsonBody(CreateBoardBody) }, responses: { 200: jsonRes(CreatedBoard), ...errorResponses } });
const updateBoard = createRoute({ method: "patch", path: "/boards/{id}", tags, summary: "Rename a board, change its icon or move it", request: { params: IdParam, body: jsonBody(UpdateBoardBody) }, responses: { 200: jsonRes(Board), ...errorResponses } });
const removeBoard = createRoute({ method: "delete", path: "/boards/{id}", tags, summary: "Delete a board with its tabs (their files are archived in the workspace's history)", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const members = createRoute({ method: "get", path: "/sheets/{id}/members", tags, summary: "Who is on a sheet's list", request: { params: IdParam }, responses: { 200: jsonRes(SheetMembers), ...errorResponses } });
const setMember = createRoute({ method: "put", path: "/sheets/{id}/members/{user}", tags, summary: "Put someone on a sheet's list, or change their role there", request: { params: IdParam.extend({ user: z.string() }), body: jsonBody(SetSheetMemberBody) }, responses: { 200: jsonRes(SheetMembers), ...errorResponses } });
const removeMember = createRoute({ method: "delete", path: "/sheets/{id}/members/{user}", tags, summary: "Take someone off a sheet's list", request: { params: IdParam.extend({ user: z.string() }) }, responses: { 200: jsonRes(SheetMembers), ...errorResponses } });

/**
 * Sheets: more canvases in one workspace, shown as tabs. The first sheet is the workspace canvas (no row, always
 * open to the workspace); each other one is a document of its own, so a restricted sheet's blocks never reach
 * people who are not on its list. Workspace owners and editors add sheets; renaming and moving takes edit rights
 * on the sheet; access, members and deleting take a workspace owner or the sheet's creator.
 */
export function registerSheetRoutes(v1: App, deps: AppDeps): void {
	const { db, broker, links, rooms } = deps;

	const names = async (ids: (string | null)[]) => {
		const wanted = [...new Set(ids.filter((id): id is string => !!id))];
		const rows = wanted.length ? await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, wanted)) : [];
		return new Map(rows.map((r) => [r.id, r]));
	};

	const toDto = (row: SheetRow, standing: { role: z.infer<typeof Sheet>["role"]; canManage: boolean }, people: Map<string, { id: string; name: string }>): z.infer<typeof Sheet> => ({
		id: row.id,
		name: row.name,
		boardId: row.boardId ?? "",
		docId: docIds.sheet(row.workspaceId, row.id),
		access: row.access,
		role: standing.role,
		canManage: standing.canManage,
		createdBy: row.createdBy ? (people.get(row.createdBy) ?? null) : null,
	});

	/** Renaming, moving and deleting a board: workspace owners, and whoever made it while they may still edit. */
	const boardManage = (who: { role: z.infer<typeof Sheet>["role"]; userId: string }, board: BoardRow) => who.role === "owner" || (board.createdBy === who.userId && canEditWorkspace(who.role));
	const boardDto = (board: BoardRow, who: { role: z.infer<typeof Sheet>["role"]; userId: string }): z.infer<typeof Board> => ({ id: board.id, name: board.name, icon: BoardIcon.safeParse(board.icon).data ?? null, first: board.first, canManage: boardManage(who, board) });

	/** What adding a sheet needs: a runner that keeps sheets, the `sheets` directory free, and room for one more. */
	const sheetRoom = async (scope: Awaited<ReturnType<typeof requireWorkspace>>) => {
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const [host] = await db.select({ version: runner.version }).from(runner).where(eq(runner.id, runnerId));
		if (!host?.version || compareVersions(host.version, MIN_SHEETS_VERSION) < 0) throw new RequestError(409, "runner_update_required", `This workspace's runner${host?.version ? ` (${host.version})` : ""} is too old for sheets. Update it to ${MIN_SHEETS_VERSION} or later.`);
		// `~/sheets` is where sheets live: a project of that name from before sheets would be in the way.
		const [clash] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, scope.workspace.id), eq(container.slug, "sheets")));
		if (clash) throw new RequestError(409, "sheets_dir_taken", "A project in this workspace is called “sheets”, which is where sheets are kept. Rename or delete that project first.");
		const [{ n, last } = { n: 0, last: -1 }] = await db.select({ n: sql<number>`count(*)::int`, last: sql<number>`coalesce(max(${canvasSheet.position}), -1)::int` }).from(canvasSheet).where(eq(canvasSheet.workspaceId, scope.workspace.id));
		if (n >= MAX_SHEETS) throw new RequestError(409, "too_many_sheets", `A workspace can have at most ${MAX_SHEETS + 1} sheets.`);
		return last + 1;
	};

	/** Takes a sheet off every canvas and has the runner keep its files in the history. Its row is gone already. */
	const archiveSheet = async (runnerId: string, row: SheetRow, author: { name: string; email: string }) => {
		await rooms.recheck(docIds.sheet(row.workspaceId, row.id), async () => null);
		await rooms.settle(docIds.sheet(row.workspaceId, row.id));
		rooms.drop(docIds.sheet(row.workspaceId, row.id));
		await links.call(runnerId, "doc.archive", { workspaceId: row.workspaceId, sheet: row.id, author }, { timeoutMs: 60_000 });
	};

	/** Open tabs read their list again; each person only ever receives the sheets they may see. */
	const changed = (workspaceId: string) => broker.publish(`ws:${workspaceId}`, "sheets.changed", { workspaceId });

	/** Who is on the list now. */
	const describeMembers = async (row: SheetRow): Promise<z.infer<typeof SheetMembers>> => {
		const rows = await db.select({ userId: canvasSheetMember.userId, role: canvasSheetMember.role, name: user.name, email: user.email }).from(canvasSheetMember).innerJoin(user, eq(user.id, canvasSheetMember.userId)).where(eq(canvasSheetMember.sheetId, row.id)).orderBy(user.name);
		return { access: row.access, members: rows };
	};

	/**
	 * Everyone with the sheet open is checked again: someone who lost it is dropped from its document, someone whose
	 * role there changed is joined again by their tab with the new one.
	 */
	const recheck = (row: SheetRow) => rooms.recheck(docIds.sheet(row.workspaceId, row.id), async (userId) => {
		const access = await sheetAccess(db, userId, row.id);
		return access ? { canEdit: canEditWorkspace(access.sheetRole) } : null;
	});

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		// Insight boards from before stats become tabs of a "Stats" board, once, when the runner is there to write them.
		await deps.monitors.insights.migrateBoards(scope.workspace).catch((err) => console.error(JSON.stringify({ tag: "insight_board_move_failed", workspaceId: scope.workspace.id, error: String(err) })));
		const boards = await ensureBoards(db, scope.workspace.id);
		const rows = await visibleSheets(db, scope.auth.user.id, { workspaceId: scope.workspace.id, role: scope.role });
		const people = await names(rows.map((r) => r.sheet.createdBy));
		const firstBoard = boards.find((board) => board.first)!;
		const first: z.infer<typeof Sheet> = { id: null, name: FIRST_SHEET_NAME, boardId: firstBoard.id, docId: docIds.workspace(scope.workspace.id), access: "workspace", role: scope.role, canManage: false, createdBy: null };
		// A board all of whose tabs are restricted away from this person is not told to them.
		const seen = new Set(rows.map((r) => r.sheet.boardId));
		const who = { role: scope.role, userId: scope.auth.user.id };
		return c.json({ sheets: [first, ...rows.map((r) => toDto(r.sheet, r, people))], boards: boards.filter((board) => board.first || seen.has(board.id) || boardManage(who, board)).map((board) => boardDto(board, who)) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		const position = await sheetRoom(scope);
		const boards = await ensureBoards(db, scope.workspace.id);
		const board = body.boardId ? boards.find((b) => b.id === body.boardId) : boards.find((b) => b.first);
		if (!board) throw notFound("board_not_found");
		const [row] = await db.insert(canvasSheet).values({ workspaceId: scope.workspace.id, boardId: board.id, name: body.name, position, createdBy: scope.auth.user.id }).returning();
		changed(scope.workspace.id);
		const standing = (await sheetAccess(db, scope.auth.user.id, row!.id))!;
		return c.json(toDto(row!, { role: standing.sheetRole, canManage: standing.canManage }, await names([row!.createdBy])), 200);
	});

	v1.openapi(update, async (c) => {
		const body = c.req.valid("json");
		const scope = await requireSheet(c, c.req.valid("param").id, body.access !== undefined ? "manage" : "edit");
		const row = scope.sheet;
		let next = row;
		await db.transaction(async (tx) => {
			if (body.position !== undefined && body.position !== row.position) {
				// The others close up around it, so positions stay 0, 1, 2… in tab order.
				const all = await tx.select({ id: canvasSheet.id, boardId: canvasSheet.boardId }).from(canvasSheet).where(and(eq(canvasSheet.workspaceId, row.workspaceId), ne(canvasSheet.id, row.id))).orderBy(canvasSheet.position, canvasSheet.createdAt);
				// `position` is its place among its own board's tabs; the tabs of other boards keep their order around it.
				const mine = all.filter((r) => r.boardId === row.boardId).map((r) => r.id);
				mine.splice(Math.min(body.position, mine.length), 0, row.id);
				const others = [...all.filter((r) => r.boardId !== row.boardId).map((r) => r.id), ...mine];
				for (const [i, id] of others.entries()) await tx.update(canvasSheet).set({ position: i }).where(eq(canvasSheet.id, id));
			}
			const patch = { ...(body.name !== undefined ? { name: body.name } : {}), ...(body.access !== undefined ? { access: body.access } : {}) };
			const [updated] = Object.keys(patch).length ? await tx.update(canvasSheet).set(patch).where(eq(canvasSheet.id, row.id)).returning() : await tx.select().from(canvasSheet).where(eq(canvasSheet.id, row.id));
			next = updated!;
			// Whoever restricts a sheet stays on it.
			if (body.access === "restricted" && row.access !== "restricted" && scope.role !== "owner") {
				await tx.insert(canvasSheetMember).values({ sheetId: row.id, userId: scope.auth.user.id, role: "editor" }).onConflictDoNothing();
			}
		});
		changed(row.workspaceId);
		if (body.access !== undefined && body.access !== row.access) await recheck(next);
		const standing = (await sheetAccess(db, scope.auth.user.id, row.id))!;
		return c.json(toDto(next, { role: standing.sheetRole, canManage: standing.canManage }, await names([next.createdBy])), 200);
	});

	v1.openapi(remove, async (c) => {
		const scope = await requireSheet(c, c.req.valid("param").id, "manage");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const row = scope.sheet;
		// Gone from the list first, so nobody can open it again, then off every canvas; the runner keeps the files in the history.
		await db.delete(canvasSheet).where(eq(canvasSheet.id, row.id));
		changed(row.workspaceId);
		await archiveSheet(runnerId, row, { name: scope.auth.user.name, email: scope.auth.user.email });
		// A board without tabs is no place: it goes with its last one (never the first board, which keeps the workspace canvas).
		if (row.boardId) {
			const [left] = await db.select({ n: sql<number>`count(*)::int` }).from(canvasSheet).where(eq(canvasSheet.boardId, row.boardId));
			if (!left?.n) await db.delete(canvasBoard).where(and(eq(canvasBoard.id, row.boardId), eq(canvasBoard.first, false)));
			changed(row.workspaceId);
		}
		return c.json({ ok: true as const }, 200);
	});

	/** The board and the caller's standing in its workspace. A board in a workspace they cannot open is a 404, like one that does not exist. */
	const requireBoard = async (c: Parameters<typeof requireWorkspace>[0], boardId: string, need: "edit" | "manage") => {
		const [board] = await db.select().from(canvasBoard).where(eq(canvasBoard.id, boardId));
		if (!board) {
			// Authenticate first, so an anonymous caller gets the same answer as for any other route.
			requireAuth(c);
			throw notFound("board_not_found");
		}
		const scope = await requireWorkspace(c, board.workspaceId, "edit").catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw notFound("board_not_found");
			throw err;
		});
		if (need === "manage" && !boardManage({ role: scope.role, userId: scope.auth.user.id }, board)) throw new RequestError(403, "forbidden", "Only workspace owners and whoever made this board can delete it.");
		return { scope, board };
	};

	v1.openapi(createBoard, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		const position = await sheetRoom(scope);
		const boards = await ensureBoards(db, scope.workspace.id);
		const { board, row } = await db.transaction(async (tx) => {
			const [board] = await tx.insert(canvasBoard).values({ workspaceId: scope.workspace.id, name: body.name, position: boards.reduce((max, b) => Math.max(max, b.position + 1), 0), createdBy: scope.auth.user.id }).returning();
			const [row] = await tx.insert(canvasSheet).values({ workspaceId: scope.workspace.id, boardId: board!.id, name: body.tab ?? "Tab 1", position, createdBy: scope.auth.user.id }).returning();
			return { board: board!, row: row! };
		});
		changed(scope.workspace.id);
		const standing = (await sheetAccess(db, scope.auth.user.id, row.id))!;
		return c.json({ board: boardDto(board, { role: scope.role, userId: scope.auth.user.id }), sheet: toDto(row, { role: standing.sheetRole, canManage: standing.canManage }, await names([row.createdBy])) }, 200);
	});

	v1.openapi(updateBoard, async (c) => {
		const body = c.req.valid("json");
		const { scope, board } = await requireBoard(c, c.req.valid("param").id, "edit");
		// The sidebar offers "Change icon" to whoever may manage the board; the route holds the same line.
		if (body.icon !== undefined && !boardManage({ role: scope.role, userId: scope.auth.user.id }, board)) throw new RequestError(403, "forbidden", "Only workspace owners and whoever made this board can change its icon.");
		let next = board;
		await db.transaction(async (tx) => {
			if (body.position !== undefined) {
				const others = (await tx.select({ id: canvasBoard.id }).from(canvasBoard).where(and(eq(canvasBoard.workspaceId, board.workspaceId), ne(canvasBoard.id, board.id))).orderBy(canvasBoard.position, canvasBoard.createdAt)).map((r) => r.id);
				others.splice(Math.min(body.position, others.length), 0, board.id);
				for (const [i, id] of others.entries()) await tx.update(canvasBoard).set({ position: i }).where(eq(canvasBoard.id, id));
			}
			// The default icon is kept as null, so a board that never chose one follows the default if it changes.
			const set = { ...(body.name !== undefined ? { name: body.name } : {}), ...(body.icon !== undefined ? { icon: body.icon === "board" ? null : body.icon } : {}) };
			const [updated] = Object.keys(set).length ? await tx.update(canvasBoard).set(set).where(eq(canvasBoard.id, board.id)).returning() : await tx.select().from(canvasBoard).where(eq(canvasBoard.id, board.id));
			next = updated!;
		});
		changed(board.workspaceId);
		return c.json(boardDto(next, { role: scope.role, userId: scope.auth.user.id }), 200);
	});

	v1.openapi(removeBoard, async (c) => {
		const { scope, board } = await requireBoard(c, c.req.valid("param").id, "manage");
		if (board.first) throw new RequestError(409, "first_board", "The first board holds the workspace canvas and cannot be deleted.");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const rows = await db.select().from(canvasSheet).where(eq(canvasSheet.boardId, board.id));
		await db.delete(canvasSheet).where(eq(canvasSheet.boardId, board.id));
		await db.delete(canvasBoard).where(eq(canvasBoard.id, board.id));
		changed(board.workspaceId);
		for (const row of rows) await archiveSheet(runnerId, row, { name: scope.auth.user.name, email: scope.auth.user.email });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(members, async (c) => {
		const scope = await requireSheet(c, c.req.valid("param").id, "view");
		return c.json(await describeMembers(scope.sheet), 200);
	});

	/** The person must be able to open the workspace: a sheet's list is only ever a narrowing of it. */
	const workspacePerson = async (scope: Awaited<ReturnType<typeof requireSheet>>, userId: string) => {
		const [member] = await db.select({ role: orgMember.role }).from(orgMember).where(and(eq(orgMember.orgId, scope.org.id), eq(orgMember.userId, userId)));
		if (!member || !(await workspaceAccess(db, userId, scope.workspace.id))) throw notFound("member_not_found");
	};

	v1.openapi(setMember, async (c) => {
		const { id, user: userId } = c.req.valid("param");
		const scope = await requireSheet(c, id, "manage");
		await workspacePerson(scope, userId);
		const { role } = c.req.valid("json");
		await db.insert(canvasSheetMember).values({ sheetId: scope.sheet.id, userId, role }).onConflictDoUpdate({ target: [canvasSheetMember.sheetId, canvasSheetMember.userId], set: { role } });
		changed(scope.sheet.workspaceId);
		await recheck(scope.sheet);
		return c.json(await describeMembers(scope.sheet), 200);
	});

	v1.openapi(removeMember, async (c) => {
		const { id, user: userId } = c.req.valid("param");
		const scope = await requireSheet(c, id, "manage");
		await db.delete(canvasSheetMember).where(and(eq(canvasSheetMember.sheetId, scope.sheet.id), eq(canvasSheetMember.userId, userId)));
		changed(scope.sheet.workspaceId);
		await recheck(scope.sheet);
		return c.json(await describeMembers(scope.sheet), 200);
	});
}
