/**
 * The entity search: what `core.search` (`systems.ts`) keeps of every entity with a `Title`, found by words. One
 * search serves ⌘K, Everything, Files and the CLI (`GET /entities/search`).
 */
import type { SearchResult } from "@yard/shared/contract";
import { and, arrayContains, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { searchDocument } from "../../db/schema/index.ts";
import { linkCounts } from "../links.ts";
import { likeContains, snippetOf, tsQueryOf } from "../search.ts";

/**
 * What `userId` finds in a workspace: entities they may see (everyone's, or theirs by `visible_to`), matching `q` by
 * words (best rank first, then the latest) or, with no `q`, the latest. `kinds` keeps some entity kinds; `cursor` is
 * the offset of the next page.
 */
export async function searchEntities(db: Db, input: { workspaceId: string; userId: string; q: string; kinds?: string[]; cursor?: string | null; limit?: number }): Promise<{ results: SearchResult[]; cursor: string | null }> {
	const limit = Math.min(input.limit ?? 30, 100);
	const offset = Math.max(0, Number.parseInt(input.cursor ?? "0", 10) || 0);
	const query = tsQueryOf(input.q);
	const conditions = [eq(searchDocument.workspaceId, input.workspaceId), or(isNull(searchDocument.visibleTo), arrayContains(searchDocument.visibleTo, [input.userId]))];
	// The calendar is gone; what it indexed stays in the table until a cleanup drops it.
	conditions.push(ne(searchDocument.kind, "calendar-entry"));
	if (input.kinds?.length) conditions.push(inArray(searchDocument.kind, input.kinds));
	if (query) conditions.push(or(sql`${searchDocument.tsv} @@ to_tsquery('simple', ${query})`, sql`${searchDocument.title} ilike ${likeContains(input.q)}`));
	const rank = query ? sql`ts_rank(${searchDocument.tsv}, to_tsquery('simple', ${query}))` : sql`0`;
	const rows = await db
		.select({ key: searchDocument.entityKey, kind: searchDocument.kind, title: searchDocument.title, body: searchDocument.body, by: searchDocument.byName, updatedAt: searchDocument.updatedAt })
		.from(searchDocument)
		.where(and(...conditions))
		.orderBy(desc(rank), desc(searchDocument.updatedAt))
		.limit(limit + 1)
		.offset(offset);
	const page = rows.slice(0, limit);
	const counts = await linkCounts(db, input.workspaceId, input.userId, page.map((row) => row.key));
	return {
		results: page.map((row) => ({ ref: row.key, kind: row.kind, title: row.title, snippet: input.q.trim() ? snippetOf(row.body, input.q) : null, updatedAt: row.updatedAt.toISOString(), by: row.by, links: counts.get(row.key) ?? 0 })),
		cursor: rows.length > limit ? String(offset + limit) : null,
	};
}
