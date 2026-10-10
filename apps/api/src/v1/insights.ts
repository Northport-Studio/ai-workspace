import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { AskInsightBody, CreateInsightBoardBody, CreateInsightSourceBody, InsightBoard, InsightBoardList, InsightCard, InsightSource, InsightSourceList, Ok, PatchInsightBoardBody, PatchInsightCardBody, PatchInsightSourceBody } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { insightBoard, insightCard, insightSource } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { requireMonitorRow } from "../lib/monitors/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["insights"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

const listSources = createRoute({ method: "get", path: "/workspaces/{ws}/insights/sources", tags, summary: "The workspace's insight sources (Postgres databases); connection strings are never returned", request: { params: WsParam }, responses: { 200: jsonRes(InsightSourceList), ...errorResponses } });
const createSource = createRoute({ method: "post", path: "/workspaces/{ws}/insights/sources", tags, summary: "Connect a Postgres database; its URL is sealed", request: { params: WsParam, body: jsonBody(CreateInsightSourceBody) }, responses: { 200: jsonRes(InsightSource), ...errorResponses } });
const patchSource = createRoute({ method: "patch", path: "/insights/sources/{id}", tags, summary: "Change a source, or which tables and columns the agent may see", request: { params: IdParam, body: jsonBody(PatchInsightSourceBody) }, responses: { 200: jsonRes(InsightSource), ...errorResponses } });
const deleteSource = createRoute({ method: "delete", path: "/insights/sources/{id}", tags, summary: "Remove a source with its boards", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const introspect = createRoute({ method: "post", path: "/insights/sources/{id}/introspect", tags, summary: "Read the source's tables and columns, from the workspace's box", request: { params: IdParam }, responses: { 200: jsonRes(InsightSource), ...errorResponses } });
const listBoards = createRoute({ method: "get", path: "/workspaces/{ws}/insights/boards", tags, summary: "The workspace's insight boards", request: { params: WsParam }, responses: { 200: jsonRes(InsightBoardList), ...errorResponses } });
const createBoard = createRoute({ method: "post", path: "/workspaces/{ws}/insights/boards", tags, summary: "Create a board on a source", request: { params: WsParam, body: jsonBody(CreateInsightBoardBody) }, responses: { 200: jsonRes(InsightBoard), ...errorResponses } });
const getBoard = createRoute({ method: "get", path: "/insights/boards/{id}", tags, summary: "A board with its cards and their latest snapshots", request: { params: IdParam }, responses: { 200: jsonRes(InsightBoard), ...errorResponses } });
const patchBoard = createRoute({ method: "patch", path: "/insights/boards/{id}", tags, summary: "Rename a board or change how often it refreshes", request: { params: IdParam, body: jsonBody(PatchInsightBoardBody) }, responses: { 200: jsonRes(InsightBoard), ...errorResponses } });
const deleteBoard = createRoute({ method: "delete", path: "/insights/boards/{id}", tags, summary: "Delete a board and its cards", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const ask = createRoute({ method: "post", path: "/insights/boards/{id}/ask", tags, summary: "Ask a question: your own agent writes one SELECT, it runs read-only on the runner, and becomes a card", request: { params: IdParam, body: jsonBody(AskInsightBody) }, responses: { 200: jsonRes(InsightCard), ...errorResponses } });
const refresh = createRoute({ method: "post", path: "/insights/boards/{id}/refresh", tags, summary: "Run every card of a board again now", request: { params: IdParam }, responses: { 200: jsonRes(InsightBoard), ...errorResponses } });
const patchCard = createRoute({ method: "patch", path: "/insights/cards/{id}", tags, summary: "Retitle a card, change its chart or move it", request: { params: IdParam, body: jsonBody(PatchInsightCardBody) }, responses: { 200: jsonRes(InsightCard), ...errorResponses } });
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
		const { row: board } = await requireMonitorRow(c, insightBoard, card.boardId, need, "card_not_found");
		return { card, board };
	};

	v1.openapi(listSources, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ sources: await insights().sources(scope.workspace.id) }, 200);
	});

	v1.openapi(createSource, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const row = await insights().createSource({ id: scope.workspace.id, orgId: scope.org.id }, c.req.valid("json"), scope.auth.user.id);
		return c.json(insights().sourceDto(row), 200);
	});

	v1.openapi(patchSource, async (c) => {
		const { row } = await requireMonitorRow(c, insightSource, c.req.valid("param").id, "edit", "source_not_found");
		return c.json(insights().sourceDto(await insights().updateSource(row, c.req.valid("json"))), 200);
	});

	v1.openapi(deleteSource, async (c) => {
		const { row } = await requireMonitorRow(c, insightSource, c.req.valid("param").id, "edit", "source_not_found");
		await insights().removeSource(row);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(introspect, async (c) => {
		const { row } = await requireMonitorRow(c, insightSource, c.req.valid("param").id, "edit", "source_not_found");
		return c.json(insights().sourceDto(await insights().introspect(row)), 200);
	});

	v1.openapi(listBoards, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ boards: await insights().boards(scope.workspace.id) }, 200);
	});

	v1.openapi(createBoard, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const row = await insights().createBoard({ id: scope.workspace.id, orgId: scope.org.id }, c.req.valid("json"), scope.auth.user.id);
		return c.json(await insights().board(row), 200);
	});

	v1.openapi(getBoard, async (c) => {
		const { row } = await requireMonitorRow(c, insightBoard, c.req.valid("param").id, "view", "board_not_found");
		return c.json(await insights().board(row), 200);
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

	v1.openapi(patchCard, async (c) => {
		const { card, board } = await requireCard(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		const [updated] = await db.update(insightCard).set({ ...(body.title ? { title: body.title } : {}), ...(body.viz ? { viz: body.viz } : {}), ...(body.mapping ? { mapping: body.mapping } : {}), ...(body.position !== undefined ? { position: body.position } : {}) }).where(eq(insightCard.id, card.id)).returning();
		insights().changed(board.workspaceId, "insight-board", board.id);
		return c.json((await insights().cardDtos([updated!]))[0]!, 200);
	});

	v1.openapi(deleteCard, async (c) => {
		const { card, board } = await requireCard(c, c.req.valid("param").id, "edit");
		await db.delete(insightCard).where(eq(insightCard.id, card.id));
		insights().changed(board.workspaceId, "insight-board", board.id);
		return c.json({ ok: true as const }, 200);
	});
}
