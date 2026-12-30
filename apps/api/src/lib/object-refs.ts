/**
 * What object chips and hover previews (F48) read: many objects by their `obj_…` id at once, each with whether the
 * caller may open it, and the backlinks of one object. Visibility is the search's (lib/object-search.ts): a project's
 * objects only in projects the caller can open, private things only for the people they name, never for an agent.
 */
import { OBJECT_RESOLVE_MAX, type ObjectBacklink, type ObjectResolved } from "@yard/shared/contract";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { object, project } from "../db/schema/index.ts";
import { hitsOf, privacyFilter, type SearchCaller, visibleProjects } from "./object-search.ts";
import { linksOfObject } from "./objects.ts";

/** At most this many backlinks are listed; `truncated` says there were more. */
export const BACKLINKS_MAX = 200;

/** Each id's object and state, in the order asked (duplicates answered once each). */
export async function resolveObjects(db: Db, caller: SearchCaller, ids: string[]): Promise<ObjectResolved[]> {
	const wanted = [...new Set(ids)].slice(0, OBJECT_RESOLVE_MAX);
	const rows = wanted.length ? await db.select().from(object).where(and(eq(object.orgId, caller.orgId), inArray(object.id, wanted))) : [];
	const projects = await visibleProjects(db, caller);
	// visibleProjects leaves archived projects out: tell those apart from ones the caller cannot open.
	const projectIds = [...new Set(rows.map((r) => r.projectId).filter((id): id is string => !!id && !projects.has(id)))];
	const archived = new Set(
		(projectIds.length ? await db.select({ id: project.id, status: project.status }).from(project).where(inArray(project.id, projectIds)) : []).filter((p) => p.status === "archived").map((p) => p.id),
	);
	const live = rows.filter((r) => !r.deletedAt && (!r.projectId || projects.has(r.projectId)));
	const visible = new Set((await privacyFilter(db, caller, live)).map((r) => r.id));
	const hits = new Map((await hitsOf(db, rows.filter((r) => visible.has(r.id)), projects)).map((h) => [h.id, h]));
	const byId = new Map(rows.map((r) => [r.id, r]));
	return wanted.map((id) => {
		const row = byId.get(id);
		if (!row || row.deletedAt) return { id, state: "missing", object: null };
		const hit = hits.get(id);
		if (hit) return { id, state: "ok", object: hit };
		// Archived projects are closed to everyone; say so without the title only when the caller could have seen it.
		return { id, state: row.projectId && archived.has(row.projectId) ? "archived" : "no-access", object: null };
	});
}

/** What links to `objectId`, newest first: only links whose other end the caller may open. Empty when it cannot see the object itself. */
export async function backlinksOf(db: Db, caller: SearchCaller, objectId: string): Promise<{ backlinks: ObjectBacklink[]; truncated: boolean }> {
	const [self] = await resolveObjects(db, caller, [objectId]);
	if (!self || self.state !== "ok") return { backlinks: [], truncated: false };
	const links = await linksOfObject(db, caller.orgId, objectId, "in", BACKLINKS_MAX + 1);
	const truncated = links.length > BACKLINKS_MAX;
	const shown = links.slice(0, BACKLINKS_MAX);
	const others = new Map((await resolveChunks(db, caller, [...new Set(shown.map((l) => l.object.id))])).map((r) => [r.id, r]));
	const backlinks: ObjectBacklink[] = [];
	for (const link of shown) {
		const other = others.get(link.object.id);
		if (other?.state !== "ok" || !other.object) continue;
		backlinks.push({ id: link.id, relation: link.relation, quote: link.quote, createdAt: link.createdAt.toISOString(), object: other.object });
	}
	return { backlinks, truncated };
}

async function resolveChunks(db: Db, caller: SearchCaller, ids: string[]): Promise<ObjectResolved[]> {
	const out: ObjectResolved[] = [];
	for (let i = 0; i < ids.length; i += OBJECT_RESOLVE_MAX) out.push(...(await resolveObjects(db, caller, ids.slice(i, i + OBJECT_RESOLVE_MAX))));
	return out;
}
