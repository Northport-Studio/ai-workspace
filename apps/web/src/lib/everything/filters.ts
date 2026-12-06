/**
 * Everything's filters and the selection's shared actions, as plain functions (plan 7): the list
 * (`files-list.svelte.ts`) and ⌘K use them, and tests read them without the app around them.
 */

/** The kinds of row Everything lists. */
export type RowKind = "doc" | "prototype" | "sheet" | "repo" | "research" | "upload" | "project" | "chat" | "task" | "folder" | "chart" | "entity";
/**
 * Everything's kind filters. `files`: what is a file (uploads, sheets, prototypes, repositories, research), drawn as a
 * tree; `message`: files sent in my conversations, listed under Messages; `mod:<kind>`: a mod's kind.
 */
export type KindFilter = "all" | "project" | "doc" | "files" | "prototype" | "sheet" | "repo" | "upload" | "chat" | "chart" | "task" | "folder" | "message" | `mod:${string}`;
export type DateFilter = "any" | "today" | "week" | "month";

/** The kinds the Files filter shows. */
export const FILE_KINDS: readonly RowKind[] = ["upload", "sheet", "prototype", "repo", "research"];

/** Whether a row passes a kind filter. */
export function kindPasses(row: { kind: RowKind; entityKind?: string }, filter: KindFilter): boolean {
	if (filter === "all") return true;
	if (filter === "files") return FILE_KINDS.includes(row.kind);
	if (filter.startsWith("mod:")) return row.entityKind === filter.slice(4);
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
