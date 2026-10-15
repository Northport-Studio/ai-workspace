import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, compareVersions, ErrorBody, notFound, RequestError } from "@yard/shared";
import { docIds, isKept, pageFragment, readBlocks, readDocs } from "@yard/shared/canvas";
import { fragmentToMarkdown } from "@yard/shared/doc";
import { Board, BoardIcon, BoardItemsList, BoardMembers, CreateBoardBody, CreatedBoard, CreateSheetBody, DocNameSuggestions, DocNameSuggestionsBody, MigrateDocsResult, Ok, SetBoardMemberBody, SetSheetAccessBody, Sheet, SheetList, UpdateBoardBody, UpdateSheetBody } from "@yard/shared/contract";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { accessChanged } from "../lib/access-changed.ts";
import { canvasBoard, canvasSheet, canvasSheetMember, orgMember, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { type BoardRow, docNamesPrompt, ensureBoards, FIRST_SHEET_NAME, FIRST_TAB_TITLE, parseDocNames, requireDocsRunner, sheetRoom as roomFor } from "../lib/sheets.ts";
import { askOnce, OneShotError } from "../lib/one-shot.ts";
import { sheetInvestigation } from "../lib/chat/investigations.ts";
import { boardAccess, type BoardScope, requireBoard, requireLive, requireSheet, requireWorkspace, type SheetRow, sheetAccess, visibleBoards, visibleSheets, workspaceAccess } from "../lib/workspace-scope.ts";

const tags = ["sheets"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

export { MIN_SHEETS_VERSION } from "../lib/sheets.ts";

const list = createRoute({ method: "get", path: "/workspaces/{ws}/sheets", tags, summary: "The sheets of the workspace canvas the caller may open, the first one first", request: { params: WsParam }, responses: { 200: jsonRes(SheetList), ...errorResponses } });
const boardItems = createRoute({ method: "get", path: "/workspaces/{ws}/board-items", tags, summary: "The docs and prototypes of every board the caller may open", request: { params: WsParam }, responses: { 200: jsonRes(BoardItemsList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/sheets", tags, summary: "Add a sheet to the workspace canvas", request: { params: WsParam, body: jsonBody(CreateSheetBody) }, responses: { 200: jsonRes(Sheet), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/sheets/{id}", tags, summary: "Rename a sheet or move it", request: { params: IdParam, body: jsonBody(UpdateSheetBody) }, responses: { 200: jsonRes(Sheet), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/sheets/{id}", tags, summary: "Delete a sheet (its files are archived in the workspace's history)", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const createBoard = createRoute({ method: "post", path: "/workspaces/{ws}/boards", tags, summary: "Add a board, with its first tab", request: { params: WsParam, body: jsonBody(CreateBoardBody) }, responses: { 200: jsonRes(CreatedBoard), ...errorResponses } });
const updateBoard = createRoute({ method: "patch", path: "/boards/{id}", tags, summary: "Rename a board, change its icon, move it, or change who may open it", request: { params: IdParam, body: jsonBody(UpdateBoardBody) }, responses: { 200: jsonRes(Board), ...errorResponses } });
const removeBoard = createRoute({ method: "delete", path: "/boards/{id}", tags, summary: "Delete a board with its tabs (their files are archived in the workspace's history)", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const members = createRoute({ method: "get", path: "/sheets/{id}/members", tags, summary: "Who may open a sheet (a canvas, or a tab with its docs), and who is on its list", request: { params: IdParam }, responses: { 200: jsonRes(BoardMembers), ...errorResponses } });
const setAccess = createRoute({ method: "put", path: "/sheets/{id}/access", tags, summary: "Open a sheet to the workspace, or restrict it to its list", request: { params: IdParam, body: jsonBody(SetSheetAccessBody) }, responses: { 200: jsonRes(BoardMembers), ...errorResponses } });
const setMember = createRoute({ method: "put", path: "/sheets/{id}/members/{user}", tags, summary: "Put someone on a sheet's list, or change their role there", request: { params: IdParam.extend({ user: z.string() }), body: jsonBody(SetBoardMemberBody) }, responses: { 200: jsonRes(BoardMembers), ...errorResponses } });
const migrateDocs = createRoute({
	method: "post",
	path: "/workspaces/{ws}/boards/{board}/migrate-docs",
	tags,
	summary: "Move a board's tabs into docs, once: each tab becomes a doc, its blocks the board's library",
	request: { params: WsParam.extend({ board: z.string() }) },
	responses: { 200: jsonRes(MigrateDocsResult), ...errorResponses },
});
const nameSuggestions = createRoute({
	method: "post",
	path: "/workspaces/{ws}/docs/name-suggestions",
	tags,
	summary: "Up to three short titles for a doc, from its first words (a one-shot question to the caller's agent, not stored)",
	request: { params: WsParam, body: jsonBody(DocNameSuggestionsBody) },
	responses: { 200: jsonRes(DocNameSuggestions), 502: jsonRes(ErrorBody, "The agent gave no answer"), 503: jsonRes(ErrorBody, "The agent did not answer in time"), ...errorResponses },
});
const removeMember = createRoute({ method: "delete", path: "/sheets/{id}/members/{user}", tags, summary: "Take someone off a sheet's list", request: { params: IdParam.extend({ user: z.string() }) }, responses: { 200: jsonRes(BoardMembers), ...errorResponses } });

/**
 * Sheets: more canvases in one workspace, shown as the tabs of its boards. The first sheet is the workspace canvas
 * (no row, always open to the workspace); each other one is a document of its own. Who may open a sheet is its
 * board's to say: a restricted board's tabs, and their blocks, never reach people who are not on its list. Adding,
 * renaming and moving tabs takes edit rights on the board; deleting one takes a workspace owner or the tab's creator;
 * a board's icon, access, members and deleting it take a workspace owner or the board's creator.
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
		role: standing.role,
		canManage: standing.canManage,
		createdBy: row.createdBy ? (people.get(row.createdBy) ?? null) : null,
		kind: row.kind,
		investigation: sheetInvestigation(row),
		access: row.access,
	});

	type Standing = { role: z.infer<typeof Sheet>["role"]; canManage: boolean };
	const boardDto = (board: BoardRow, standing: Standing): z.infer<typeof Board> => ({ id: board.id, name: board.name, icon: BoardIcon.safeParse(board.icon).data ?? null, first: board.first, access: board.access, role: standing.role, canManage: standing.canManage });
	const standingOf = (scope: BoardScope): Standing => ({ role: scope.boardRole, canManage: scope.canManage });

	/** What adding a sheet needs: a runner that keeps sheets, the `sheets` directory free, and room for one more. */
	const sheetRoom = async (scope: Awaited<ReturnType<typeof requireWorkspace>>) => {
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		return roomFor(db, scope.workspace.id, runnerId);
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
	const describeMembers = async (sheetId: string): Promise<z.infer<typeof BoardMembers>> => {
		const [sheet] = await db.select({ access: canvasSheet.access }).from(canvasSheet).where(eq(canvasSheet.id, sheetId));
		const rows = await db.select({ userId: canvasSheetMember.userId, role: canvasSheetMember.role, name: user.name, email: user.email }).from(canvasSheetMember).innerJoin(user, eq(user.id, canvasSheetMember.userId)).where(eq(canvasSheetMember.sheetId, sheetId)).orderBy(user.name);
		return { access: sheet?.access ?? "workspace", members: rows };
	};

	/** Everyone with the sheet open is checked again: someone who lost it is dropped from its document, someone whose role changed is joined again with the new one. */
	const recheck = async (sheet: SheetRow) => {
		await rooms.recheck(docIds.sheet(sheet.workspaceId, sheet.id), async (userId) => {
			const access = await sheetAccess(db, userId, sheet.id);
			return access ? { canEdit: canEditWorkspace(access.sheetRole) } : null;
		});
		// The tab's chats (`chat:<id>`) are checked again too, on every socket in the workspace.
		accessChanged(deps.broker, { workspaceId: sheet.workspaceId });
	};

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		// Insight boards from before stats become tabs of a "Stats" board, once, when the runner is there to write them.
		await deps.monitors.insights.migrateBoards(scope.workspace).catch((err) => console.error(JSON.stringify({ tag: "insight_board_move_failed", workspaceId: scope.workspace.id, error: String(err) })));
		const boards = await ensureBoards(db, scope.workspace.id);
		const rows = await visibleSheets(db, scope.auth.user.id, { workspaceId: scope.workspace.id, role: scope.role });
		const people = await names(rows.map((r) => r.sheet.createdBy));
		const firstBoard = boards.find((board) => board.first)!;
		const first: z.infer<typeof Sheet> = { id: null, name: FIRST_SHEET_NAME, boardId: firstBoard.id, docId: docIds.workspace(scope.workspace.id), role: scope.role, canManage: false, createdBy: null, kind: "tab", investigation: null, access: "workspace" };
		// A board is only there for someone who may open one of its tabs (the first holds the workspace canvas, for everyone).
		const open = new Set(rows.map((r) => r.sheet.boardId));
		const mine = (await visibleBoards(db, scope.auth.user.id, { workspaceId: scope.workspace.id, role: scope.role })).filter((b) => b.board.first || open.has(b.board.id));
		return c.json({ sheets: [first, ...rows.map((r) => toDto(r.sheet, r, people))], boards: mine.map((b) => boardDto(b.board, b)) }, 200);
	});

	v1.openapi(boardItems, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const boards = await ensureBoards(db, scope.workspace.id);
		const mine = await visibleBoards(db, scope.auth.user.id, { workspaceId: scope.workspace.id, role: scope.role });
		const rows = await visibleSheets(db, scope.auth.user.id, { workspaceId: scope.workspace.id, role: scope.role });
		const runnerId = scope.workspace.runnerId;
		const out: z.infer<typeof BoardItemsList>["boards"] = [];
		// A board's docs and prototypes are in its first tab's document; a runner that is offline gives none.
		if (runnerId && deps.links.isOnline(runnerId)) {
			for (const { board } of mine) {
				const known = boards.find((b) => b.id === board.id);
				const firstTab = known?.first ? null : rows.find(({ sheet }) => sheet.boardId === board.id && sheet.kind === "tab")?.sheet;
				if (!known?.first && !firstTab) continue;
				const docId = known?.first ? docIds.workspace(scope.workspace.id) : docIds.sheet(scope.workspace.id, firstTab!.id);
				const items = await deps.rooms
					.read(docId, runnerId, (doc) => ({
						docs: readDocs(doc).map((meta) => {
							const text = fragmentToMarkdown(pageFragment(doc, meta.id)).replace(/[#>*_`\[\]()!-]/g, " ").replace(/\s+/g, " ").trim();
							return { id: meta.id, title: meta.title || "Untitled", untitled: !meta.title || meta.naming !== "named", archived: !!meta.archived, excerpt: text.slice(0, 220), createdAt: meta.createdAt ?? null };
						}),
						// Newest first: the sidebar shows the same order for the open board, whichever source it reads.
						prototypes: readBlocks(doc)
							.toSorted((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.id.localeCompare(b.id))
							.flatMap((block) => {
								if (block.type !== "prototype") return [];
								const shown = block.screens.find((screen) => isKept(screen) && !screen.capture) ?? block.screens[0];
								return [{ id: block.id, title: block.title || "Prototype", archived: !!block.archived, round: block.round, image: shown?.image ?? null }];
							}),
					}))
					.catch(() => null);
				if (items) out.push({ boardId: board.id, ...items });
			}
		}
		return c.json({ boards: out }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		const boards = await ensureBoards(db, scope.workspace.id);
		const board = body.boardId ? boards.find((b) => b.id === body.boardId) : boards.find((b) => b.first);
		// A board this person may not open is not there for them; one they only view takes no tab from them.
		const standing = board ? await boardAccess(db, scope.auth.user.id, board.id, scope.auth.apiKey) : null;
		if (!board || !standing) throw notFound("board_not_found");
		if (!canEditWorkspace(standing.boardRole)) throw new RequestError(403, "forbidden", "You have view-only access to this board.");
		const position = await sheetRoom(scope);
		const [row] = await db.insert(canvasSheet).values({ workspaceId: scope.workspace.id, boardId: board.id, name: body.name, position, createdBy: scope.auth.user.id, kind: body.kind ?? "tab" }).returning();
		changed(scope.workspace.id);
		const made = (await sheetAccess(db, scope.auth.user.id, row!.id))!;
		return c.json(toDto(row!, { role: made.sheetRole, canManage: made.canManage }, await names([row!.createdBy])), 200);
	});

	v1.openapi(update, async (c) => {
		const body = c.req.valid("json");
		const scope = await requireSheet(c, c.req.valid("param").id, "edit");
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
			const [updated] = body.name !== undefined ? await tx.update(canvasSheet).set({ name: body.name }).where(eq(canvasSheet.id, row.id)).returning() : await tx.select().from(canvasSheet).where(eq(canvasSheet.id, row.id));
			next = updated!;
		});
		changed(row.workspaceId);
		const standing = (await sheetAccess(db, scope.auth.user.id, row.id))!;
		return c.json(toDto(next, { role: standing.sheetRole, canManage: standing.canManage }, await names([next.createdBy])), 200);
	});

	v1.openapi(remove, async (c) => {
		const scope = await requireSheet(c, c.req.valid("param").id, "manage");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const row = scope.sheet;
		// An investigation's chat is closed with its tab: its turn stops and nothing more is written in it (its messages stay).
		await deps.chats.shutSheet(row.workspaceId, row.id);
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
		return c.json({ board: boardDto(board, standingOf((await boardAccess(db, scope.auth.user.id, board.id))!)), sheet: toDto(row, { role: standing.sheetRole, canManage: standing.canManage }, await names([row.createdBy])) }, 200);
	});

	v1.openapi(updateBoard, async (c) => {
		const body = c.req.valid("json");
		// The sidebar offers "Change icon" and "Access" to whoever may manage the board; the route holds the same line.
		if (body.access !== undefined) throw new RequestError(409, "access_per_item", "Who may open something is set on each canvas or doc now, not on the board.");
		const scope = await requireBoard(c, c.req.valid("param").id, body.icon !== undefined ? "manage" : "edit");
		const board = scope.board;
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
		return c.json(boardDto(next, standingOf((await boardAccess(db, scope.auth.user.id, board.id))!)), 200);
	});

	v1.openapi(removeBoard, async (c) => {
		const scope = await requireBoard(c, c.req.valid("param").id, "manage");
		const board = scope.board;
		if (board.first) throw new RequestError(409, "first_board", "The first board holds the workspace canvas and cannot be deleted.");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const rows = await db.select().from(canvasSheet).where(eq(canvasSheet.boardId, board.id));
		for (const row of rows) await deps.chats.shutSheet(row.workspaceId, row.id);
		await db.delete(canvasSheet).where(eq(canvasSheet.boardId, board.id));
		await db.delete(canvasBoard).where(eq(canvasBoard.id, board.id));
		changed(board.workspaceId);
		for (const row of rows) await archiveSheet(runnerId, row, { name: scope.auth.user.name, email: scope.auth.user.email });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(members, async (c) => {
		const scope = await requireSheet(c, c.req.valid("param").id, "view");
		return c.json(await describeMembers(scope.sheet.id), 200);
	});

	/** The person must be able to open the workspace: a sheet's list is only ever a narrowing of it. */
	const workspacePerson = async (scope: Awaited<ReturnType<typeof requireSheet>>, userId: string) => {
		const [member] = await db.select({ role: orgMember.role }).from(orgMember).where(and(eq(orgMember.orgId, scope.org.id), eq(orgMember.userId, userId)));
		if (!member || !(await workspaceAccess(db, userId, scope.workspace.id))) throw notFound("member_not_found");
	};

	v1.openapi(setAccess, async (c) => {
		const scope = await requireSheet(c, c.req.valid("param").id, "manage");
		const { access } = c.req.valid("json");
		await db.transaction(async (tx) => {
			await tx.update(canvasSheet).set({ access }).where(eq(canvasSheet.id, scope.sheet.id));
			// Whoever restricts it stays on it.
			if (access === "restricted" && scope.sheet.access !== "restricted" && scope.role !== "owner") {
				await tx.insert(canvasSheetMember).values({ sheetId: scope.sheet.id, userId: scope.auth.user.id, role: "editor" }).onConflictDoNothing();
			}
		});
		changed(scope.sheet.workspaceId);
		await recheck({ ...scope.sheet, access });
		return c.json(await describeMembers(scope.sheet.id), 200);
	});

	v1.openapi(setMember, async (c) => {
		const { id, user: userId } = c.req.valid("param");
		const scope = await requireSheet(c, id, "manage");
		await workspacePerson(scope, userId);
		const { role } = c.req.valid("json");
		await db.insert(canvasSheetMember).values({ sheetId: scope.sheet.id, userId, role }).onConflictDoUpdate({ target: [canvasSheetMember.sheetId, canvasSheetMember.userId], set: { role } });
		changed(scope.sheet.workspaceId);
		await recheck(scope.sheet);
		return c.json(await describeMembers(scope.sheet.id), 200);
	});

	v1.openapi(migrateDocs, async (c) => {
		const { ws, board: boardId } = c.req.valid("param");
		// Opening the board is the line: anyone who may change it may move it to docs, which is done once for everyone.
		const scope = await requireBoard(c, boardId, "edit");
		if (scope.workspace.id !== ws) throw notFound("board_not_found");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		await requireDocsRunner(db, runnerId);
		const board = scope.board;
		// Its tabs in order; an investigation's tab is no doc.
		const rows = await db.select({ id: canvasSheet.id, name: canvasSheet.name }).from(canvasSheet).where(and(eq(canvasSheet.boardId, board.id), eq(canvasSheet.kind, "tab"))).orderBy(canvasSheet.position, canvasSheet.createdAt);
		const tabs = [...(board.first ? [{ sheet: null, title: FIRST_TAB_TITLE }] : []), ...rows.map((r) => ({ sheet: r.id, title: r.name }))];
		const firstTab = tabs[0];
		if (!firstTab) throw new RequestError(409, "board_empty", "This board has no tabs to make docs of.");
		const result = await links.call(runnerId, "doc.migrateDocs", { workspaceId: board.workspaceId, container: null, sheet: firstTab.sheet, tabs }, { timeoutMs: 120_000 });
		return c.json({ made: result.made }, 200);
	});

	v1.openapi(nameSuggestions, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		await deps.limiter.hit(`doc-names:${scope.auth.user.id}`, { max: 60, windowMs: 10 * 60_000 });
		let reply: string;
		try {
			reply = (await askOnce(deps, { runnerId, workspaceId: scope.workspace.id, userId: scope.auth.user.id, prompt: docNamesPrompt(c.req.valid("json").text), timeoutMs: 30_000 })).text;
		} catch (err) {
			// No answer in time is the agent being unavailable for now, not a broken answer.
			if (err instanceof OneShotError && err.status === 504) throw new RequestError(503, "agent_timeout", "The agent did not answer in time. Try again in a moment.");
			throw err;
		}
		const suggestions = parseDocNames(reply);
		if (!suggestions.length) throw new RequestError(502, "no_suggestions", "The agent did not suggest any titles.");
		return c.json({ suggestions }, 200);
	});

	v1.openapi(removeMember, async (c) => {
		const { id, user: userId } = c.req.valid("param");
		const scope = await requireSheet(c, id, "manage");
		await db.delete(canvasSheetMember).where(and(eq(canvasSheetMember.sheetId, scope.sheet.id), eq(canvasSheetMember.userId, userId)));
		changed(scope.sheet.workspaceId);
		await recheck(scope.sheet);
		return c.json(await describeMembers(scope.sheet.id), 200);
	});
}
