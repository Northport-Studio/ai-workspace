/**
 * Item relations (plan W, W3): blocks, relates, duplicates, follows; also across projects of one org. Adding one needs
 * edit access to the item it starts from and view access to the other; an item the caller cannot open is not found.
 * Relations to items in projects the caller cannot open are left out of the list.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, notFound, RequestError } from "@yard/shared";
import { ItemRelation, ItemRelationCreate, ItemRelationList } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { item, itemRelation } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { resolveItem } from "../lib/items/index.ts";
import { addRelation, listRelations, removeRelation } from "../lib/items/relations.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { workspaceAccess } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";
import { itemAccess } from "./items.ts";

const tags = ["items"];
const idParam = z.object({ id: z.string() });

const list = createRoute({ method: "get", path: "/items/{id}/relations", tags, summary: "An item's relations, both ways", request: { params: idParam }, responses: { 200: jsonRes(ItemRelationList), ...errorResponses } });
const add = createRoute({ method: "post", path: "/items/{id}/relations", tags, summary: "Relate the item to another (blocks, relates, duplicates, follows)", request: { params: idParam, body: jsonBody(ItemRelationCreate) }, responses: { 200: jsonRes(ItemRelation), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/relations/{id}", tags, summary: "Remove a relation", request: { params: idParam }, responses: { 200: jsonRes(z.object({ ok: z.literal(true) })), ...errorResponses } });

export function registerItemRelationRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(list, async (c) => {
		const { row, auth } = await itemAccess(c, db, c.req.valid("param").id, "view");
		const canSee = async (projectId: string) => !!(await workspaceAccess(db, auth.user.id, projectId, auth.apiKey));
		return c.json(await listRelations(db, row.id, canSee), 200);
	});

	v1.openapi(add, async (c) => {
		const { row, auth } = await itemAccess(c, db, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		const found = await resolveItem(db, row.orgId, body.to, row.projectId);
		const there = found && (await workspaceAccess(db, auth.user.id, found.projectId, auth.apiKey));
		if (!found || !there) throw notFound("item_not_found");
		if (found.id === row.id) throw new RequestError(400, "invalid_relation", "An item cannot be related to itself.");
		return c.json(await addRelation(deps, row, found, body.kind, body.gatesMerge ?? true, auth.user.id), 200);
	});

	v1.openapi(remove, async (c) => {
		const auth = requireAuth(c);
		const [rel] = await db.select().from(itemRelation).where(eq(itemRelation.id, c.req.valid("param").id));
		const [from] = rel ? await db.select({ projectId: item.projectId }).from(item).where(eq(item.id, rel.fromItemId)) : [];
		const access = from && (await workspaceAccess(db, auth.user.id, from.projectId, auth.apiKey));
		// Only those who may open the item it starts from see it at all.
		if (!rel || !access) throw notFound("relation_not_found");
		if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You have view-only access to this project.");
		await removeRelation(deps, rel);
		return c.json({ ok: true as const }, 200);
	});
}
