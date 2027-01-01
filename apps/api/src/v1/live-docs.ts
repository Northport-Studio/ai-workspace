import { createRoute, z } from "@hono/zod-openapi";
import { notFound } from "@yard/shared";
import { DocId } from "@yard/shared/canvas";
import { DocExportFormat, DocMigrateYdocResult, LIVE_DOCS_FEATURE } from "@yard/shared/protocol";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { registerLiveDocMeta } from "../lib/live-doc-meta.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { docHome } from "../lib/sheets.ts";
import { requireWorkspace, sheetAccess } from "../lib/workspace-scope.ts";
import { liveRunnerWith } from "./objects.ts";

const tags = ["docs"];
const DocParam = z.object({ ws: z.string(), doc: DocId });

const exportDoc = createRoute({
	method: "get",
	path: "/workspaces/{ws}/docs/{doc}/export",
	tags,
	summary: "A doc as a file to download: Markdown, PDF or Word, made on the workspace's computer",
	request: { params: DocParam, query: z.object({ format: DocExportFormat }) },
	responses: { 200: { description: "The file", content: { "application/octet-stream": { schema: z.string().openapi({ format: "binary" }) } } }, ...errorResponses },
});

const MoveToLive = z.object({ dryRun: z.boolean().optional(), rollback: z.boolean().optional() });
const moveToLive = createRoute({
	method: "post",
	path: "/workspaces/{ws}/docs/move-to-live",
	tags,
	summary: "Give each of the workspace's docs a live document of its own (or, with rollback, move the pages back); dryRun only says what would happen",
	request: { params: z.object({ ws: z.string() }), body: jsonBody(MoveToLive) },
	responses: { 200: jsonRes(DocMigrateYdocResult), ...errorResponses },
});

/**
 * Live docs (plan A26, A33, A74): downloads of a doc, and the move of a workspace's doc pages into documents of their
 * own. The doc's own channel (`doc:ydoc:<ws>:<doc>`) is the hub's; `registerLiveDocMeta` keeps `doc_meta` in step.
 */
export function registerLiveDocRoutes(v1: App, deps: AppDeps): void {
	const { db, links, rooms } = deps;
	registerLiveDocMeta(deps);

	v1.openapi(exportDoc, async (c) => {
		const { ws, doc } = c.req.valid("param");
		const { format } = c.req.valid("query");
		const scope = await requireWorkspace(c, ws);
		const runnerId = liveRunnerWith(links, scope, LIVE_DOCS_FEATURE);
		const home = await docHome(db, rooms, runnerId, scope.workspace.id, doc);
		if (!home) throw notFound("doc_not_found");
		// A doc kept in a sheet: for the people who may open that sheet, as its page is.
		if (home.sheetId) {
			const access = await sheetAccess(db, scope.auth.user.id, home.sheetId, scope.auth.apiKey);
			if (!access || access.workspace.id !== scope.workspace.id) throw notFound("doc_not_found");
		}
		const file = await links.call(runnerId, "doc.export", { workspaceId: scope.workspace.id, doc, format, sheet: home.sheetId }, { timeoutMs: 120_000 });
		const bytes = Buffer.from(file.data, "base64");
		c.header("Content-Type", file.mime);
		c.header("Content-Length", String(bytes.byteLength));
		c.header("Content-Disposition", `attachment; filename="${asciiName(file.name)}"; filename*=UTF-8''${encodeURIComponent(file.name)}`);
		c.header("Cache-Control", "no-store");
		return c.body(bytes, 200);
	});

	v1.openapi(moveToLive, async (c) => {
		const { ws } = c.req.valid("param");
		const body = c.req.valid("json");
		// The whole workspace's docs change where they are kept: for its owners.
		const scope = await requireWorkspace(c, ws, "own");
		const runnerId = liveRunnerWith(links, scope, LIVE_DOCS_FEATURE);
		const result = await links.call(runnerId, "doc.migrateYdoc", { workspaceId: scope.workspace.id, dryRun: body.dryRun, rollback: body.rollback }, { timeoutMs: 120_000 });
		return c.json(result, 200);
	});
}

/** A header-safe fallback for `filename=`; the real name goes in `filename*`. */
function asciiName(name: string): string {
	return name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
}
