import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { AttachLinkBody, EntityKeyString, EntityLinkDto, LinksDto, Ok } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { entityLink } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { docTextListeners, registerDocLinkWriter } from "../lib/doc-links.ts";
import { linksOf, visibleKeys } from "../lib/links.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["links"];
const WsParam = z.object({ ws: z.string() });

const list = createRoute({ method: "get", path: "/workspaces/{ws}/links", tags, summary: "What a thing links to, what links to it, and what is attached to it", request: { params: WsParam, query: z.object({ ref: EntityKeyString }) }, responses: { 200: jsonRes(LinksDto), ...errorResponses } });
const attach = createRoute({ method: "post", path: "/workspaces/{ws}/links", tags, summary: "Attach a thing to another", request: { params: WsParam, body: jsonBody(AttachLinkBody) }, responses: { 200: jsonRes(EntityLinkDto), ...errorResponses } });
const detach = createRoute({ method: "delete", path: "/links/{id}", tags, summary: "Detach an attached thing", request: { params: z.object({ id: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });

/**
 * Links between any two things of a workspace (`entity_link`): the Linked panel reads them, and Attach and Detach
 * write the `attached` ones. Mentions and references are written by their own systems (docs, comments, messages).
 */
export function registerLinkRoutes(v1: App, deps: AppDeps): void {
	const { db, broker } = deps;
	registerDocLinkWriter(deps, docTextListeners);

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await linksOf(db, scope.workspace.id, scope.auth.user.id, c.req.valid("query").ref), 200);
	});

	v1.openapi(attach, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const { to, thing } = c.req.valid("json");
		if (to === thing) throw new RequestError(400, "same_thing", "A thing cannot be attached to itself.");
		const visible = await visibleKeys(db, scope.workspace.id, scope.auth.user.id, [to, thing]);
		if (!visible.has(to) || !visible.has(thing)) throw notFound("not_found");
		// Attach is its own origin (the target): detaching never touches what a doc or a message links.
		const [row] = await db
			.insert(entityLink)
			.values({ workspaceId: scope.workspace.id, fromKey: to, fromKind: to.slice(0, to.indexOf(":")), toKey: thing, toKind: thing.slice(0, thing.indexOf(":")), relation: "attached", originKey: to, createdBy: scope.auth.user.id })
			.onConflictDoUpdate({ target: [entityLink.workspaceId, entityLink.fromKey, entityLink.toKey, entityLink.relation, entityLink.originKey], set: { createdBy: scope.auth.user.id } })
			.returning();
		broker.publish(`ws:${scope.workspace.id}`, "link.changed", { keys: [to, thing] });
		const links = await linksOf(db, scope.workspace.id, scope.auth.user.id, to);
		return c.json(links.attached.find((link) => link.id === row!.id)!, 200);
	});

	v1.openapi(detach, async (c) => {
		const [row] = await db.select().from(entityLink).where(eq(entityLink.id, c.req.valid("param").id));
		if (!row) throw notFound("not_found");
		const scope = await requireWorkspace(c, row.workspaceId, "edit");
		const visible = await visibleKeys(db, row.workspaceId, scope.auth.user.id, [row.fromKey, row.toKey]);
		if (!visible.has(row.fromKey) || !visible.has(row.toKey)) throw notFound("not_found");
		if (row.relation !== "attached") throw new RequestError(409, "not_attached", "Only attached things can be detached; remove the mention where it was made.");
		await db.delete(entityLink).where(eq(entityLink.id, row.id));
		broker.publish(`ws:${row.workspaceId}`, "link.changed", { keys: [row.fromKey, row.toKey] });
		return c.json({ ok: true as const }, 200);
	});
}
