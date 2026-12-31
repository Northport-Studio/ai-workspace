/**
 * The Files toolbar's chips (A6, A14): "Kind: any", "Modified: any", "Starred" and "Sync: any" write the same `kind:`,
 * `modified:`, `is:starred` and `sync:` words the filter field reads (`parseFileFilter`), so a chip and a typed filter are one
 * filter. Pure.
 */
import { type DateFilter, parseFileFilter, type RowKind, type SyncFilter } from "./filters.ts";
import type { FilesSortKey } from "./listing.ts";

/** The kinds a folder's entries can be, in the chip's menu. */
export const KIND_CHOICES: { kind: RowKind; label: string }[] = [
	{ kind: "folder", label: "Folders" },
	{ kind: "doc", label: "Docs" },
	{ kind: "prototype", label: "Prototypes" },
	{ kind: "task", label: "Items" },
	{ kind: "upload", label: "Files" },
];

export const MODIFIED_CHOICES: { value: DateFilter; label: string }[] = [
	{ value: "today", label: "Today" },
	{ value: "week", label: "This week" },
	{ value: "month", label: "This month" },
];

export const SORT_CHOICES: { key: FilesSortKey; label: string }[] = [
	{ key: "name", label: "Name" },
	{ key: "kind", label: "Kind" },
	{ key: "size", label: "Size" },
	{ key: "modified", label: "Modified" },
];

const tokens = (typed: string) => typed.trim().split(/\s+/).filter(Boolean);
const keyOf = (token: string) => token.slice(0, Math.max(0, token.indexOf(":"))).toLowerCase();

/** The filter with its `key:` words swapped for `key:value` (none for null), the rest kept as typed. */
function withToken(typed: string, key: string, value: string | null): string {
	const kept = tokens(typed).filter((token) => keyOf(token) !== key);
	return [...kept, ...(value ? [`${key}:${value}`] : [])].join(" ");
}

export const withKind = (typed: string, kind: RowKind | null): string => withToken(typed, "kind", kind);
export const withModified = (typed: string, value: DateFilter | null): string => withToken(typed, "modified", value === "any" ? null : value);
export function withStarred(typed: string, on: boolean): string {
	const kept = tokens(typed).filter((token) => token.toLowerCase() !== "is:starred");
	return [...kept, ...(on ? ["is:starred"] : [])].join(" ");
}

export const withSync = (typed: string, value: SyncFilter | null): string => withToken(typed, "sync", value);

/** The Sync chip's words: "Kept" for the menu's longer "Kept on this machine". */
const SYNC_CHIP: Record<SyncFilter, string> = { kept: "Kept", synced: "Synced", catching: "Catching up", ondemand: "On demand", offline: "Offline" };

/** What the chips show of a filter: "Kind: Docs", "Modified: This week", "Starred", "Sync: Kept". */
export function chipsOf(typed: string): { kind: string; modified: string | null; starred: boolean; kindOn: RowKind | null; modifiedOn: DateFilter; sync: string; syncOn: SyncFilter | null } {
	const filter = parseFileFilter(typed);
	const kindOn = filter.kinds.length === 1 ? filter.kinds[0]! : null;
	const kind = filter.kinds.length === 0 ? "any" : kindOn ? (KIND_CHOICES.find((c) => c.kind === kindOn)?.label ?? kindOn) : `${filter.kinds.length} kinds`;
	const modified = filter.modified === "any" ? null : (MODIFIED_CHOICES.find((c) => c.value === filter.modified)?.label ?? null);
	return { kind, modified, starred: filter.starred, kindOn, modifiedOn: filter.modified, sync: filter.sync ? SYNC_CHIP[filter.sync] : "any", syncOn: filter.sync };
}

/** The words left for the search field once the chips have taken theirs. */
export const searchText = (typed: string): string => parseFileFilter(typed).text;

/** The field's words with the chips' words kept. */
export function withSearch(typed: string, text: string): string {
	const chips = tokens(typed).filter((token) => ["kind", "modified", "sync"].includes(keyOf(token)) || token.toLowerCase() === "is:starred");
	return [...tokens(text), ...chips].join(" ");
}

/** "1 of 12 selected". */
export const selectedText = (selected: number, total: number): string | null => (selected ? `${selected} of ${total} selected` : null);
