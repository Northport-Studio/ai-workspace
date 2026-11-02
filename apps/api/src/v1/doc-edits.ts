import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { DocEdit, DocEditList } from "@yard/shared/contract";
import { and, desc, eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { docEdit } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { acceptDocEdit, docEditDto, undoDocEdit } from "../lib/doc-edits.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireLive, requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["docs"];
const IdParam = z.object({ id: z.string() });
const list = createRoute({ method: "get", path: "/workspaces/{ws}/doc-edits", tags, summary: "Edits agents proposed to docs: of one doc, one chat, or one state", request: { params: z.object({ ws: z.string() }), query: z.object({ doc: z.string().optional(), chat: z.string().optional(), state: z.enum(["proposed", "accepted", "undone"]).optional() }) }, responses: { 200: jsonRes(DocEditList), ...errorResponses } });
const accept = createRoute({ method: "post", path: "/doc-edits/{id}/accept", tags, summary: "Apply a proposed edit to its doc", request: { params: IdParam }, responses: { 200: jsonRes(DocEdit), ...errorResponses } });
const undo = createRoute({ method: "post", path: "/doc-edits/{id}/undo", tags, summary: "Decline a proposed edit, or take back an accepted one", request: { params: IdParam }, responses: { 200: jsonRes(DocEdit), ...errorResponses } });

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
		return c.json({ edits: rows.map(docEditDto) }, 200);
	});

	v1.openapi(accept, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id);
		return c.json(docEditDto(await acceptDocEdit(deps, row, requireLive(scope, (id) => links.isOnline(id)))), 200);
	});

	v1.openapi(undo, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id);
		return c.json(docEditDto(await undoDocEdit(deps, row, scope.workspace.runnerId && links.isOnline(scope.workspace.runnerId) ? scope.workspace.runnerId : null)), 200);
	});
}
