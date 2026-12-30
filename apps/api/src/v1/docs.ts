/**
 * The routes of the edits agents make or propose to docs (A36: they were the Docs mod's `mods/docs/api/doc-edits.ts`
 * until Docs folded into the core). Accept, decline and undo; a request's proposals all at once.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { DocEdit, DocEditList } from "@yard/shared/contract";
import { and, desc, eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { docEdit } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { acceptDocEdit, acceptDocEditBatch, docEditDtos, undoDocEdit } from "../lib/doc-edits.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireLive, requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["docs"];
const IdParam = z.object({ id: z.string() });
const list = createRoute({ method: "get", path: "/workspaces/{ws}/doc-edits", tags, summary: "Edits agents made or proposed to docs: of one doc, one chat, or one state", request: { params: z.object({ ws: z.string() }), query: z.object({ doc: z.string().optional(), chat: z.string().optional(), state: z.enum(["proposed", "accepted", "applied", "undone"]).optional() }) }, responses: { 200: jsonRes(DocEditList), ...errorResponses } });
const accept = createRoute({ method: "post", path: "/doc-edits/{id}/accept", tags, summary: "Apply a proposed edit to its doc", request: { params: IdParam }, responses: { 200: jsonRes(DocEdit), ...errorResponses } });
const undo = createRoute({ method: "post", path: "/doc-edits/{id}/undo", tags, summary: "Decline a proposed edit, or take back an accepted or applied one", request: { params: IdParam }, responses: { 200: jsonRes(DocEdit), ...errorResponses } });
const acceptBatch = createRoute({ method: "post", path: "/workspaces/{ws}/doc-edit-batches/{batch}/accept", tags, summary: "Apply every proposed edit of one request to its doc, in the order they were made: all of them or none", request: { params: z.object({ ws: z.string(), batch: z.string().min(1).max(200) }) }, responses: { 200: jsonRes(DocEditList), ...errorResponses } });

export function registerDocEditRoutes(v1: App, deps: AppDeps): void {
	const { db, links } = deps;

	const open = async (c: Parameters<typeof requireWorkspace>[0], id: string) => {
		const [row] = await db.select().from(docEdit).where(eq(docEdit.id, id));
		if (!row) throw new RequestError(404, "doc_edit_not_found");
		const scope = await requireWorkspace(c, row.workspaceId, "edit");
		return { row, scope };
	};

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const { doc, chat, state } = c.req.valid("query");
		const rows = await db.select().from(docEdit).where(and(eq(docEdit.workspaceId, scope.workspace.id), doc ? eq(docEdit.docId, doc) : undefined, chat ? eq(docEdit.chatId, chat) : undefined, state ? eq(docEdit.state, state) : undefined)).orderBy(desc(docEdit.createdAt)).limit(200);
		return c.json({ edits: await docEditDtos(deps, rows) }, 200);
	});

	const one = async (row: typeof docEdit.$inferSelect) => (await docEditDtos(deps, [row]))[0]!;

	v1.openapi(accept, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id);
		return c.json(await one(await acceptDocEdit(deps, row, requireLive(scope, (id) => links.isOnline(id)))), 200);
	});

	v1.openapi(undo, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id);
		return c.json(await one(await undoDocEdit(deps, row, scope.workspace.runnerId && links.isOnline(scope.workspace.runnerId) ? scope.workspace.runnerId : null)), 200);
	});

	v1.openapi(acceptBatch, async (c) => {
		const { ws, batch } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const [any] = await db.select({ id: docEdit.id }).from(docEdit).where(and(eq(docEdit.workspaceId, scope.workspace.id), eq(docEdit.batchId, batch))).limit(1);
		if (!any) throw new RequestError(404, "doc_edit_not_found");
		const rows = await acceptDocEditBatch(deps, scope.workspace.id, batch, requireLive(scope, (id) => links.isOnline(id)));
		return c.json({ edits: await docEditDtos(deps, rows) }, 200);
	});
}
