/**
 * "Made by SHED-41" (spec decision 2, plan A3/A4): an object made in an item carries the item's key in its bundle's
 * identity file and a `made_by` link in `object_link` from the object to the item, so the object names its item and
 * the item lists what was made in it (its backlinks of that relation).
 */
import { notFound } from "@yard/shared";
import { itemKey, parseItemKey } from "@yard/shared/item";
import { and, eq, isNull } from "drizzle-orm";
import type { AuthContext } from "../auth/session.ts";
import type { Db } from "../db/client.ts";
import { item, objectLink } from "../db/schema/index.ts";
import { projectKeys } from "./items/query.ts";
import { ensureObject } from "./objects.ts";
import { projectByKey } from "./project-key.ts";
import { workspaceAccess } from "./workspace-scope.ts";

export interface MadeIn {
	id: string;
	orgId: string;
	projectId: string;
	title: string;
	key: string;
}

/** The item `key` names in the org, when the caller can open its project; a 404 otherwise, as for no such item. */
export async function itemOfKey(db: Db, auth: Pick<AuthContext, "user" | "apiKey">, orgId: string, key: string): Promise<MadeIn> {
	const parsed = parseItemKey(key);
	const found = parsed && (await projectByKey(db, orgId, parsed.key));
	if (!parsed || !found) throw notFound("item_not_found");
	if (!(await workspaceAccess(db, auth.user.id, found.id, auth.apiKey))) throw notFound("item_not_found");
	const [row] = await db
		.select({ id: item.id, orgId: item.orgId, projectId: item.projectId, title: item.title, number: item.number })
		.from(item)
		.where(and(eq(item.projectId, found.id), eq(item.number, parsed.number), isNull(item.deletedAt)));
	if (!row) throw notFound("item_not_found");
	const keys = await projectKeys(db, [row.projectId]);
	return { id: row.id, orgId: row.orgId, projectId: row.projectId, title: row.title, key: itemKey(keys.get(row.projectId) ?? null, row.number) };
}

/** The `made_by` link from an object to the item it was made in (once). */
export async function linkMadeBy(db: Db, input: { orgId: string; objectId: string; made: MadeIn; userId: string | null }): Promise<void> {
	const itemObject = await ensureObject(db, { kind: "item", refId: input.made.id, orgId: input.made.orgId, projectId: input.made.projectId, title: input.made.title });
	await db
		.insert(objectLink)
		.values({ orgId: input.orgId, fromObjectId: input.objectId, toObjectId: itemObject, relation: "made_by", originObjectId: input.objectId, createdBy: input.userId })
		.onConflictDoNothing();
}
