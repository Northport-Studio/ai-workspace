import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { ApproveStatBody, AskInsightBody, AskStatBody, CreateInsightBoardBody, CreateInsightSourceBody, CreateStatBody, FixStatBody, InsightBoard, InsightBoardList, InsightCard, InsightSource, InsightSourceList, Ok, PatchCardColumnsBody, PatchInsightBoardBody, PatchInsightCardBody, PatchInsightSourceBody, RunStatsBody, StatAsked, StatList } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { insightBoard, insightCard, insightSource } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { requireMonitorRow } from "../lib/monitors/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { sheetPlace } from "../lib/sheets.ts";
import { requireWorkspace, visibleSheets } from "../lib/workspace-scope.ts";

const tags = ["insights"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

const listSources = createRoute({ method: "get", path: "/workspaces/{ws}/insights/sources", tags, summary: "The workspace's insight sources (Postgres databases); connection strings are never returned", request: { params: WsParam }, responses: { 200: jsonRes(InsightSourceList), ...errorResponses } });
const createSource = createRoute({ method: "post", path: "/workspaces/{ws}/insights/sources", tags, summary: "Connect a Postgres database; its URL is sealed", request: { params: WsParam, body: jsonBody(CreateInsightSourceBody) }, responses: { 200: jsonRes(InsightSource), ...errorResponses } });
const patchSource = createRoute({ method: "patch", path: "/insights/sources/{id}", tags, summary: "Change a source, or its field access: which tables the agent may see, and per column whether the AI can read its values (`ai`) or only people do (`people`)", request: { params: IdParam, body: jsonBody(PatchInsightSourceBody) }, responses: { 200: jsonRes(InsightSource), ...errorResponses } });
const deleteSource = createRoute({ method: "delete", path: "/insights/sources/{id}", tags, summary: "Remove a source with its boards", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const introspect = createRoute({ method: "post", path: "/insights/sources/{id}/introspect", tags, summary: "Read the source's tables and columns, from the workspace's box", request: { params: IdParam }, responses: { 200: jsonRes(InsightSource), ...errorResponses } });
const listBoards = createRoute({ method: "get", path: "/workspaces/{ws}/insights/boards", tags, summary: "The workspace's insight boards", request: { params: WsParam }, responses: { 200: jsonRes(InsightBoardList), ...errorResponses } });
const createBoard = createRoute({ method: "post", path: "/workspaces/{ws}/insights/boards", tags, summary: "Create a board on a source", request: { params: WsParam, body: jsonBody(CreateInsightBoardBody) }, responses: { 200: jsonRes(InsightBoard), ...errorResponses } });
const getBoard = createRoute({ method: "get", path: "/insights/boards/{id}", tags, summary: "A board with its cards and their latest snapshots", request: { params: IdParam }, responses: { 200: jsonRes(InsightBoard), ...errorResponses } });
const patchBoard = createRoute({ method: "patch", path: "/insights/boards/{id}", tags, summary: "Rename a board or change how often it refreshes", request: { params: IdParam, body: jsonBody(PatchInsightBoardBody) }, responses: { 200: jsonRes(InsightBoard), ...errorResponses } });
const deleteBoard = createRoute({ method: "delete", path: "/insights/boards/{id}", tags, summary: "Delete a board and its cards", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const ask = createRoute({ method: "post", path: "/insights/boards/{id}/ask", tags, summary: "Ask a question on a board from before stats: your own agent writes one SELECT, kept as a proposed card. It does not run until a person approves it", request: { params: IdParam, body: jsonBody(AskInsightBody) }, responses: { 200: jsonRes(InsightCard), ...errorResponses } });
const refresh = createRoute({ method: "post", path: "/insights/boards/{id}/refresh", tags, summary: "Run every approved card of a board again now", request: { params: IdParam }, responses: { 200: jsonRes(InsightBoard), ...errorResponses } });
const listStats = createRoute({ method: "get", path: "/workspaces/{ws}/stats", tags, summary: "The stats on the tabs you may open, each with its query, what waits for approval, its last result and who gets each column's values. `sheet`: one tab only (`first` for the first tab). `place=insights`: the stats of the Insights page, which are the ones on the tabs of the board named Stats, or of every board when no board has that name (`scope` says which)", request: { params: WsParam, query: z.object({ sheet: z.string().max(40).optional(), place: z.enum(["insights"]).optional() }) }, responses: { 200: jsonRes(StatList), ...errorResponses } });
const createStat = createRoute({ method: "post", path: "/workspaces/{ws}/stats", tags, summary: "Add a stat: the question goes to the stat block's own chat, whose agent writes one read-only query. It is kept as a proposal and does not run until a person approves it", request: { params: WsParam, body: jsonBody(CreateStatBody) }, responses: { 200: jsonRes(StatAsked), ...errorResponses } });
const runStats = createRoute({ method: "post", path: "/workspaces/{ws}/stats/run", tags, summary: "Run all stats of a tab again: every approved one, now", request: { params: WsParam, body: jsonBody(RunStatsBody) }, responses: { 200: jsonRes(StatList), ...errorResponses } });
const getCard = createRoute({ method: "get", path: "/insights/cards/{id}", tags, summary: "A stat: its query, what waits for approval, and its last result", request: { params: IdParam }, responses: { 200: jsonRes(InsightCard), ...errorResponses } });
const approveCard = createRoute({ method: "post", path: "/insights/cards/{id}/approve", tags, summary: "Approve and run: the proposed query (or your edited version of it) becomes the stat's query and runs read-only. Until then the earlier approved query and its last result stay", request: { params: IdParam, body: jsonBody(ApproveStatBody) }, responses: { 200: jsonRes(InsightCard), ...errorResponses } });
const askCard = createRoute({ method: "post", path: "/insights/cards/{id}/ask", tags, summary: "Change a stat's question: it goes to the block's chat and comes back as a new query to approve. The approved query and its result stay until then", request: { params: IdParam, body: jsonBody(AskStatBody) }, responses: { 200: jsonRes(StatAsked.omit({ blockId: true })), ...errorResponses } });
const runCard = createRoute({ method: "post", path: "/insights/cards/{id}/run", tags, summary: "Run a stat again now. Refused (409 `stat_not_approved`) while its query is not approved. A run that fails keeps its error on the stat", request: { params: IdParam }, responses: { 200: jsonRes(InsightCard), ...errorResponses } });
const fixCard = createRoute({ method: "post", path: "/insights/cards/{id}/fix", tags, summary: "Ask the agent to fix it: the error of the stat's last run goes into the block's chat as a turn", request: { params: IdParam, body: jsonBody(FixStatBody) }, responses: { 200: jsonRes(StatAsked.omit({ blockId: true })), ...errorResponses } });
const patchCard = createRoute({ method: "patch", path: "/insights/cards/{id}", tags, summary: "Change a stat: its title, how it is drawn (only redraws), how often it runs by itself, or its query (saving a query approves it, and it runs)", request: { params: IdParam, body: jsonBody(PatchInsightCardBody) }, responses: { 200: jsonRes(InsightCard), ...errorResponses } });
const patchCardColumns = createRoute({ method: "patch", path: "/insights/cards/{id}/columns", tags, summary: "What the AI may read, for this stat: its own choice per result column (`ai` or `people`; null takes the choice away, so the column follows its table again). Applies at once", request: { params: IdParam, body: jsonBody(PatchCardColumnsBody) }, responses: { 200: jsonRes(InsightCard), ...errorResponses } });
const deleteCard = createRoute({ method: "delete", path: "/insights/cards/{id}", tags, summary: "Remove a card", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

/** Questions per person: each one is a model turn on their own account and a query on the customer's database. */
const ASK_LIMIT = { max: 30, windowMs: 60 * 60_000 };

export function registerInsightRoutes(v1: App, deps: AppDeps): void {
	const insights = () => deps.monitors.insights;
	const { db } = deps;

	/** A card's board decides who may see it. */
	const requireCard = async (c: Parameters<typeof requireWorkspace>[0], id: string, need: "view" | "edit") => {
		const [card] = await db.select().from(insightCard).where(eq(insightCard.id, id));
		if (!card) throw new RequestError(404, "card_not_found");
		const { row: board, scope } = await requireMonitorRow(c, insightBoard, card.boardId, need, "card_not_found");
		// A stat on a tab the person may not open is not theirs to see either.
		if (board.holder && board.sheetId && !(await sheetPlace(db, scope.auth.user.id, board.workspaceId, board.sheetId))) throw new RequestError(404, "card_not_found");
		return { card, board, scope };
	};

	v1.openapi(listSources, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ sources: await insights().sources(scope.workspace.id) }, 200);
	});

	v1.openapi(createSource, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const row = await insights().createSource({ id: scope.workspace.id, orgId: scope.org.id }, c.req.valid("json"), scope.auth.user.id);
		return c.json(await insights().sourceOut(row), 200);
	});

	v1.openapi(patchSource, async (c) => {
		const { row } = await requireMonitorRow(c, insightSource, c.req.valid("param").id, "edit", "source_not_found");
		return c.json(await insights().sourceOut(await insights().updateSource(row, c.req.valid("json"))), 200);
	});

	v1.openapi(deleteSource, async (c) => {
		const { row } = await requireMonitorRow(c, insightSource, c.req.valid("param").id, "edit", "source_not_found");
		await insights().removeSource(row);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(introspect, async (c) => {
		const { row } = await requireMonitorRow(c, insightSource, c.req.valid("param").id, "edit", "source_not_found");
		return c.json(await insights().sourceOut(await insights().introspect(row)), 200);
	});

	v1.openapi(listBoards, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		// Boards from before stats move to tabs of the "Stats" board the first time the runner is there for it.
		await insights().migrateBoards(scope.workspace).catch((err) => console.error(JSON.stringify({ tag: "insight_board_move_failed", workspaceId: scope.workspace.id, error: String(err) })));
		return c.json({ boards: await insights().boards(scope.workspace.id) }, 200);
	});

	v1.openapi(createBoard, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const row = await insights().createBoard({ id: scope.workspace.id, orgId: scope.org.id }, c.req.valid("json"), scope.auth.user.id);
		return c.json(await insights().board(row), 200);
	});

	v1.openapi(getBoard, async (c) => {
		const { row, scope } = await requireMonitorRow(c, insightBoard, c.req.valid("param").id, "view", "board_not_found");
		// `monitors/insights/<id>` opens the tab the board became: it is moved there now when it was not yet.
		if (!row.holder) await insights().migrateBoards(scope.workspace).catch((err) => console.error(JSON.stringify({ tag: "insight_board_move_failed", workspaceId: row.workspaceId, error: String(err) })));
		return c.json(await insights().board((await insights().getBoard(row.id)) ?? row), 200);
	});

	v1.openapi(patchBoard, async (c) => {
		const { row } = await requireMonitorRow(c, insightBoard, c.req.valid("param").id, "edit", "board_not_found");
		const body = c.req.valid("json");
		const [updated] = await db.update(insightBoard).set({ ...(body.name ? { name: body.name } : {}), ...(body.refreshMinutes !== undefined ? { refreshMinutes: body.refreshMinutes } : {}) }).where(eq(insightBoard.id, row.id)).returning();
		insights().changed(row.workspaceId, "insight-board", row.id);
		return c.json(await insights().board(updated!), 200);
	});

	v1.openapi(deleteBoard, async (c) => {
		const { row } = await requireMonitorRow(c, insightBoard, c.req.valid("param").id, "edit", "board_not_found");
		await db.delete(insightBoard).where(eq(insightBoard.id, row.id));
		insights().changed(row.workspaceId, "insight-board", row.id);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(ask, async (c) => {
		const { row, scope } = await requireMonitorRow(c, insightBoard, c.req.valid("param").id, "edit", "board_not_found");
		await deps.limiter.hit(`insight-ask:${scope.auth.user.id}`, ASK_LIMIT);
		return c.json(await insights().ask(row, c.req.valid("json").question, scope.auth.user.id), 200);
	});

	v1.openapi(refresh, async (c) => {
		const { row } = await requireMonitorRow(c, insightBoard, c.req.valid("param").id, "edit", "board_not_found");
		await insights().refresh(row);
		return c.json(await insights().board(row), 200);
	});

	/** The tab a stat is on, for this person: one they may not open is not found. */
	const tabOf = async (c: Parameters<typeof requireWorkspace>[0], workspaceId: string, userId: string, sheetId: string | null) => {
		const place = await sheetPlace(db, userId, workspaceId, sheetId);
		if (!place) throw new RequestError(404, "sheet_not_found");
		return place.sheetId;
	};
	/** A turn in a stat's chat is a model turn on the person's own account: told now when they have none, and counted like a chat message. */
	const mayAsk = async (scope: Awaited<ReturnType<typeof requireWorkspace>>, body: { provider?: string; model?: string; effort?: string }) => {
		await deps.agents.resolve(scope.auth.user.id, body as never, await deps.agents.defaultsFor(scope.workspace, null));
		await deps.limiter.hit(`insight-ask:${scope.auth.user.id}`, ASK_LIMIT);
		await deps.limiter.hit(`chat:${scope.auth.user.id}`, LIMITS.chatSend);
	};

	v1.openapi(listStats, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const sheet = c.req.valid("query").sheet;
		const open = new Set((await visibleSheets(db, scope.auth.user.id, { workspaceId: scope.workspace.id, role: scope.role })).map((s) => s.sheet.id));
		if (c.req.valid("query").place === "insights") {
			const found = await insights().placeStats(scope.workspace.id);
			return c.json({ stats: found.stats.filter((card) => card.sheetId === null || open.has(card.sheetId)), scope: found.scope }, 200);
		}
		const stats = (await insights().stats(scope.workspace.id, sheet === undefined ? undefined : sheet === "first" ? null : sheet)).filter((card) => card.sheetId === null || open.has(card.sheetId));
		return c.json({ stats }, 200);
	});

	v1.openapi(createStat, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		let wanted = body.sheetId ?? null;
		if (body.place === "insights") {
			// Asked on the Insights page: on the first tab of the board "Stats" this person may open, when there is one.
			const tabs = await insights().statsTabs(scope.workspace.id);
			const open = tabs ? new Set((await visibleSheets(db, scope.auth.user.id, { workspaceId: scope.workspace.id, role: scope.role })).map((s) => s.sheet.id)) : null;
			wanted = tabs?.first ? null : (tabs?.sheetIds.find((id) => open!.has(id)) ?? null);
		}
		const sheetId = await tabOf(c, scope.workspace.id, scope.auth.user.id, wanted);
		await mayAsk(scope, body);
		return c.json(await insights().addStat(scope.workspace, { ...body, sheetId }, scope.auth.user), 200);
	});

	v1.openapi(runStats, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const sheetId = await tabOf(c, scope.workspace.id, scope.auth.user.id, c.req.valid("json").sheetId ?? null);
		return c.json({ stats: await insights().runTab(scope.workspace.id, sheetId) }, 200);
	});

	v1.openapi(getCard, async (c) => {
		const { card } = await requireCard(c, c.req.valid("param").id, "view");
		return c.json((await insights().cardDtos([card]))[0]!, 200);
	});

	v1.openapi(approveCard, async (c) => {
		const { card, board } = await requireCard(c, c.req.valid("param").id, "edit");
		return c.json(await insights().approve(card, board, c.req.valid("json").sql), 200);
	});

	v1.openapi(askCard, async (c) => {
		const { card, board, scope } = await requireCard(c, c.req.valid("param").id, "edit");
		const { question, ...choice } = c.req.valid("json");
		await mayAsk(scope, choice);
		return c.json(await insights().askAgain(card, board, question, scope.auth.user, choice), 200);
	});

	v1.openapi(runCard, async (c) => {
		const { card, board } = await requireCard(c, c.req.valid("param").id, "edit");
		await insights().runCard(card, board, true);
		return c.json(await insights().dto(card.id), 200);
	});

	v1.openapi(fixCard, async (c) => {
		const { card, board, scope } = await requireCard(c, c.req.valid("param").id, "edit");
		const choice = c.req.valid("json");
		await mayAsk(scope, choice);
		return c.json(await insights().fix(card, board, scope.auth.user, choice), 200);
	});

	v1.openapi(patchCard, async (c) => {
		const { card, board } = await requireCard(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		const values = { ...(body.title ? { title: body.title } : {}), ...(body.viz ? { viz: body.viz } : {}), ...(body.mapping ? { mapping: body.mapping } : {}), ...(body.position !== undefined ? { position: body.position } : {}), ...(body.refreshMinutes !== undefined ? { refreshMinutes: body.refreshMinutes } : {}) };
		const [updated] = Object.keys(values).length ? await db.update(insightCard).set(values).where(eq(insightCard.id, card.id)).returning() : [card];
		// A query a person saved is approved by saving it, and runs. How it is drawn, or how often it runs, runs nothing.
		if (body.sql !== undefined && body.sql !== card.sql) return c.json(await insights().approve(updated!, board, body.sql, true), 200);
		insights().changed(board.workspaceId, "insight-card", card.id);
		insights().changed(board.workspaceId, "insight-board", board.id);
		return c.json((await insights().cardDtos([updated!]))[0]!, 200);
	});

	v1.openapi(patchCardColumns, async (c) => {
		const { card, board } = await requireCard(c, c.req.valid("param").id, "edit");
		return c.json(await insights().setColumnAccess(card, board, c.req.valid("json").columns), 200);
	});

	v1.openapi(deleteCard, async (c) => {
		const { card, board } = await requireCard(c, c.req.valid("param").id, "edit");
		await db.delete(insightCard).where(eq(insightCard.id, card.id));
		insights().changed(board.workspaceId, "insight-board", board.id);
		return c.json({ ok: true as const }, 200);
	});
}
