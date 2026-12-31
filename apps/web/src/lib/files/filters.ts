/**
 * Everything's filters and the selection's shared actions, as plain functions (plan 7): the list
 * (the Files app) and ⌘K use them, and tests read them without the app around them.
 */

/** The kinds of row Everything lists. */
export type RowKind = "doc" | "prototype" | "sheet" | "repo" | "research" | "upload" | "project" | "chat" | "monitor" | "task" | "folder" | "chart" | "entity";
/**
 * Everything's kind filters. `files`: what is a file (uploads, sheets, prototypes, repositories, research), drawn as a
 * tree; `message`: files sent in my conversations, listed under Messages; `mod:<kind>`: a mod's kind.
 */
export type KindFilter = "all" | "project" | "doc" | "files" | "prototype" | "sheet" | "repo" | "upload" | "chat" | "monitor" | "chart" | "task" | "folder" | "message" | `mod:${string}` | `tag:${string}`;
export type DateFilter = "any" | "today" | "week" | "month";

/** The kinds the Files filter shows. */
export const FILE_KINDS: readonly RowKind[] = ["upload", "sheet", "prototype", "repo", "research"];

/** Whether a row passes a kind filter. */
export function kindPasses(row: { kind: RowKind; entityKind?: string }, filter: KindFilter): boolean {
	if (filter === "all") return true;
	if (filter === "files") return FILE_KINDS.includes(row.kind);
	if (filter.startsWith("mod:")) return row.entityKind === filter.slice(4);
	// A tag's chip passes any kind; the list keeps what the tag marks.
	if (filter.startsWith("tag:")) return true;
	return row.kind === filter;
}

/** Whether a time is inside a date filter, counted back from `now`. */
export function datePasses(at: string | undefined, filter: DateFilter, now = Date.now()): boolean {
	if (filter === "any") return true;
	if (!at) return false;
	const days = filter === "today" ? 1 : filter === "week" ? 7 : 31;
	return now - Date.parse(at) <= days * 86_400_000;
}

/** The names every list has, in the first list's order: the actions a mixed selection shares. */
export function sharedOf(lists: readonly (readonly string[])[]): string[] {
	if (!lists.length) return [];
	const [first, ...rest] = lists;
	return [...new Set(first)].filter((name) => rest.every((list) => list.includes(name)));
}

/**
 * What Everything shows for a link to one thing (`?ref=jira.issue:…`, where a search result goes): its kind's chip and
 * its title in the search, so it is the row on screen. Null until the thing is among the rows.
 */
export function focusOfRef(rows: readonly { key: string; kind: string; title: string; entityKind?: string }[], ref: string): { filter: KindFilter; query: string } | null {
	const row = rows.find((candidate) => candidate.key === ref);
	if (!row) return null;
	return { filter: row.entityKind ? `mod:${row.entityKind}` : (row.kind as KindFilter), query: row.title };
}

/** A mod's kind in one word, for a browser that knows only Yard's own kinds: `Issue` of `jira.issue`; null for Yard's. */
export function modKindWord(kind: string): string | null {
	if (!kind.includes(".")) return null;
	const word = kind.slice(kind.indexOf(".") + 1).replace(/-/g, " ");
	return word.charAt(0).toUpperCase() + word.slice(1);
}

/** What a typed Files filter asks for: `kind:doc modified:week tag:draft is:starred plan`. */
export interface FileFilter {
	kinds: RowKind[];
	modified: DateFilter;
	tags: string[];
	starred: boolean;
	/** `sync:kept|synced|catching|ondemand|offline`: the row's state in the Sync column; null for any. */
	sync: SyncFilter | null;
	/** The words left over, matched against names. */
	text: string;
}

const ROW_KINDS: readonly RowKind[] = ["doc", "prototype", "sheet", "repo", "research", "upload", "project", "chat", "monitor", "task", "folder", "chart", "entity"];
const DATE_FILTERS: readonly DateFilter[] = ["any", "today", "week", "month"];
/** The Sync column's states, as `sync:` words (`files/sync.ts` SyncKey). */
export type SyncFilter = "kept" | "synced" | "catching" | "ondemand" | "offline";
const SYNC_FILTERS: readonly SyncFilter[] = ["kept", "synced", "catching", "ondemand", "offline"];

/**
 * A Files filter typed in the bar (A14): `kind:`, `modified:today|week|month`, `tag:`, `is:starred`, `sync:`, and free text. A
 * token it does not know (`kind:nope`, `size:big`) stays as text, so nothing typed is silently dropped.
 */
export function parseFileFilter(input: string): FileFilter {
	const filter: FileFilter = { kinds: [], modified: "any", tags: [], starred: false, sync: null, text: "" };
	const words: string[] = [];
	for (const token of input.trim().split(/\s+/).filter(Boolean)) {
		const colon = token.indexOf(":");
		const key = colon > 0 ? token.slice(0, colon).toLowerCase() : "";
		const value = colon > 0 ? token.slice(colon + 1) : "";
		if (key === "kind" && ROW_KINDS.includes(value.toLowerCase() as RowKind)) {
			const kind = value.toLowerCase() as RowKind;
			if (!filter.kinds.includes(kind)) filter.kinds.push(kind);
		} else if (key === "modified" && DATE_FILTERS.includes(value.toLowerCase() as DateFilter)) filter.modified = value.toLowerCase() as DateFilter;
		else if (key === "tag" && value) {
			if (!filter.tags.includes(value)) filter.tags.push(value);
		} else if (key === "is" && value.toLowerCase() === "starred") filter.starred = true;
		else if (key === "sync" && SYNC_FILTERS.includes(value.toLowerCase() as SyncFilter)) filter.sync = value.toLowerCase() as SyncFilter;
		else words.push(token);
	}
	filter.text = words.join(" ");
	return filter;
}
