/**
 * The rows `core.search` keeps (`search_document`) and how words match them. Only `core.search`
 * (`entities/systems.ts`) writes them; `entities/search.ts` reads them.
 */
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { searchDocument } from "../db/schema/index.ts";

/** An `ilike` pattern for text that holds `q` (trimmed), its `%`, `_` and `\` matched as themselves. */
export const likeContains = (q: string): string => `%${q.trim().replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

/** The most text kept of one thing. */
export const SEARCH_BODY_MAX = 200 * 1024;

export interface SearchEntry {
	workspaceId: string;
	key: string;
	kind: string;
	title: string;
	body?: string | null;
	by?: string | null;
	/** Null: everyone in the workspace. */
	visibleTo?: string[] | null;
	updatedAt?: Date;
}

/** Text as people read it: `[[task:tsk_1]](T-42)` becomes `T-42`, and a reference with no label is dropped. */
export function plainOfReferences(text: string): string {
	return text.replace(/\[\[[a-z]+(?:-[a-z]+)*:[^\]\n]*\]\](?:\(([^)\n]*)\))?/g, (_, label: string | undefined) => label ?? "");
}

/** Puts one thing in the index, or brings it up to date. */
export async function indexEntry(db: Db, entry: SearchEntry): Promise<void> {
	const values = {
		workspaceId: entry.workspaceId,
		entityKey: entry.key,
		kind: entry.kind,
		title: entry.title.slice(0, 500),
		body: entry.body ? plainOfReferences(entry.body).slice(0, SEARCH_BODY_MAX) : null,
		byName: entry.by ?? null,
		visibleTo: entry.visibleTo ?? null,
		updatedAt: entry.updatedAt ?? new Date(),
	};
	await db
		.insert(searchDocument)
		.values(values)
		.onConflictDoUpdate({ target: [searchDocument.workspaceId, searchDocument.entityKey], set: { kind: values.kind, title: values.title, body: values.body, byName: values.byName, visibleTo: values.visibleTo, updatedAt: values.updatedAt } });
}

export async function unindex(db: Db, workspaceId: string, key: string): Promise<void> {
	await db.delete(searchDocument).where(and(eq(searchDocument.workspaceId, workspaceId), eq(searchDocument.entityKey, key)));
}

/** The words of `q` as a prefix query: `check out` finds "checkout page" and "checking out". */
export function tsQueryOf(q: string): string | null {
	const words = q
		.toLowerCase()
		.split(/[^\p{L}\p{N}_]+/u)
		.filter(Boolean)
		.slice(0, 12);
	return words.length ? words.map((word) => `${word}:*`).join(" & ") : null;
}

/** The words around the first match of any word of `q` in `text`, the match between « and ». */
export function snippetOf(text: string | null, q: string): string | null {
	if (!text) return null;
	const words = q.toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter(Boolean);
	const lower = text.toLowerCase();
	let at = -1;
	let len = 0;
	for (const word of words) {
		const found = lower.indexOf(word);
		if (found >= 0 && (at < 0 || found < at)) {
			at = found;
			len = word.length;
		}
	}
	if (at < 0) return text.slice(0, 160).replace(/\s+/g, " ").trim() || null;
	const from = Math.max(0, at - 60);
	const to = Math.min(text.length, at + len + 100);
	return `${from > 0 ? "…" : ""}${text.slice(from, at)}«${text.slice(at, at + len)}»${text.slice(at + len, to)}${to < text.length ? "…" : ""}`.replace(/\s+/g, " ").trim();
}
