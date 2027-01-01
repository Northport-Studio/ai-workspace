/**
 * `yard item …` in a box (wave 21): an agent reads an item's description and writes a new version of it. Any item of
 * the org the box's person may open, by its `KEY-n` (or a bare number in the box's project). A write needs edit access
 * to the item's project, and is kept as a version like one from the page (`via` "cli").
 */
import { canEditWorkspace, RequestError } from "@yard/shared";
import { itemKey } from "@yard/shared/item";
import type { BoxCliOp, BoxItem } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { item, org } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { publishProject } from "../realtime.ts";
import { workspaceAccess } from "../workspace-scope.ts";
import { readDescription, writeDescription } from "./description.ts";
import { itemSummary } from "./query.ts";
import { resolveItem } from "./resolve.ts";
import { projectKeyOf, type ItemRow } from "./write.ts";

type ItemOp = Extract<BoxCliOp, { op: `item.${string}` }>;
export const isItemOp = (request: BoxCliOp): request is ItemOp => request.op.startsWith("item.");

interface Caller {
	workspace: { id: string; orgId: string };
	userId: string;
}

export async function itemBoxOp(deps: AppDeps, caller: Caller, request: ItemOp): Promise<BoxItem> {
	const { db } = deps;
	const missing = () => new RequestError(404, "item_not_found", `There is no item ${request.item} you can open (use its key, like SHED-41).`);
	const found = await resolveItem(db, caller.workspace.orgId, request.item, caller.workspace.id);
	if (!found) throw missing();
	const access = await workspaceAccess(db, caller.userId, found.projectId);
	const [row] = access ? await db.select().from(item).where(eq(item.id, found.id)) : [];
	if (!access || !row || row.deletedAt) throw missing();
	const projectKey = await projectKeyOf(db, row.projectId);
	const key = itemKey(projectKey, row.number);
	const [orgRow] = await db.select({ slug: org.slug }).from(org).where(eq(org.id, row.orgId));
	const base = deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "");

	const answer = async (now: ItemRow, changed?: boolean): Promise<BoxItem> => {
		const d = await readDescription(db, now);
		return {
			key,
			title: now.title,
			status: itemSummary(now, projectKey).status,
			description: d?.body ?? null,
			version: d?.version ?? 0,
			updatedBy: d?.updatedBy?.name ?? null,
			updatedAt: d?.updatedAt ?? null,
			...(changed === undefined ? {} : { changed }),
			url: `${base}/${orgRow?.slug ?? ""}/${projectKey ?? "ITEM"}/items/${key}`,
		};
	};

	if (request.op === "item.show") return answer(row);

	if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You have view-only access to this item's project.");
	const written = await writeDescription(db, row, { body: request.markdown, base: request.base, userId: caller.userId, via: "cli" });
	if (written.changed) publishProject(deps.broker, row.projectId, "item.changed", { projectId: row.projectId, itemId: row.id, key, changed: ["body"] });
	return answer(written.row, written.changed);
}
