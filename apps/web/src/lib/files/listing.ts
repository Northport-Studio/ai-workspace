/**
 * The Files page's pure parts (A6, A12): what the `[...path]` of `/[org]/[scope]/files/…` names, the crumbs, the
 * order and filter of a folder's rows, and the words of a row's kind. No state: `folder.svelte.ts` holds it.
 */
import { BUNDLE_KINDS, kindOfBundleName } from "@yard/shared/objects";
import type { FolderEntry } from "@yard/shared/contract";
import { datePasses, parseFileFilter, type RowKind, type SyncFilter } from "./filters.ts";
import type { Place } from "./organize.ts";

/**
 * A folder, or one of the places beside it: `~items` (the items' folders), `~repos` (the clones), `~history`, `~trash`,
 * `~conflicts` (the open conflicts, A23), and the gathered lists `~recent`, `~starred`, `~tray` (A14).
 */
const SIDE_VIEWS = ["items", "repos", "history", "trash", "conflicts", "recent", "starred", "tray"] as const;
export type FilesSideView = (typeof SIDE_VIEWS)[number];
export const SIDE_TITLES: Record<FilesSideView, string> = { items: "Items", repos: "Repositories", history: "History", trash: "Trash", conflicts: "Conflicts", recent: "Recent", starred: "Starred", tray: "Tray" };
export type FilesView = { view: "folder"; path: string } | { view: FilesSideView };

/** The `[...path]` param as the page reads it: `docs/specs` is a folder, `~history` and `~trash` the two side views. */
export function parseFilesPath(param: string | undefined): FilesView {
	const path = (param ?? "")
		.split("/")
		.filter((part) => part !== "" && part !== "." && part !== "..")
		.join("/");
	const side = SIDE_VIEWS.find((name) => path === `~${name}`);
	return side ? { view: side } : { view: "folder", path };
}

/** The address of a folder, or of a side view, under a scope. Each part is encoded; the slashes stay. */
export function filesHref(org: string, scope: string, to: string): string {
	const tail = to.split("/").filter(Boolean).map(encodeURIComponent).join("/");
	return `/${org}/${scope}/files${tail ? `/${tail}` : ""}`;
}

/** The address a file opens at, full width: its own, so Back, a tab and a shared link all work. */
export const viewHref = (fileHref: string): string => `${fileHref}?view`;

export type FilesSortKey = "name" | "kind" | "size" | "modified";
export interface FilesSort {
	key: FilesSortKey;
	dir: "asc" | "desc";
}

/** A row of the table: the entry, with the id the table selects by (its path) and the words of its kind. */
export interface FolderRow extends FolderEntry {
	id: string;
	kind: string;
	/** A Yard object's bundle (`plan.ydoc`): opens as the object, not as a folder. */
	bundle: boolean;
	/** Whose folder it is and what it is called here (`organize.ts`). */
	place?: Place;
}

/** What a row is called: Yard's folders go by a readable name, everything else by its name on disk. */
export const rowName = (row: Pick<FolderRow, "name" | "place">): string => row.place?.label ?? row.name;

const KIND_WORDS: Record<string, string> = {
	md: "Markdown",
	txt: "Text",
	json: "JSON",
	yaml: "YAML",
	yml: "YAML",
	csv: "CSV",
	pdf: "PDF",
	png: "Image",
	jpg: "Image",
	jpeg: "Image",
	gif: "Image",
	webp: "Image",
	svg: "SVG",
	ts: "TypeScript",
	js: "JavaScript",
	py: "Python",
	html: "HTML",
	css: "CSS",
	zip: "Archive",
	mp4: "Video",
	mov: "Video",
	webm: "Video",
	mp3: "Audio",
	wav: "Audio",
	m4a: "Audio",
};

const BUNDLE_WORDS: Record<string, string> = { item: "Item", doc: "Doc", proto: "Prototype", canvas: "Canvas", flow: "Automation", app: "App", album: "Album" };

/** "Folder", "Doc", "Markdown", "PNG file". */
export function kindWord(name: string, dir: boolean): string {
	const bundle = dir ? kindOfBundleName(name) : null;
	if (bundle) return BUNDLE_WORDS[bundle] ?? BUNDLE_KINDS[bundle].kind;
	if (dir) return "Folder";
	const dot = name.lastIndexOf(".");
	const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
	return KIND_WORDS[ext] ?? (ext ? `${ext.toUpperCase()} file` : "File");
}

export const toRow = (entry: FolderEntry): FolderRow => ({ ...entry, id: entry.path, kind: kindWord(entry.name, entry.dir), bundle: entry.dir && kindOfBundleName(entry.name) !== null });

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Folders first (bundles count as files: they open), then by the sort; names break ties. */
export function sortRows(rows: readonly FolderRow[], sort: FilesSort): FolderRow[] {
	const sign = sort.dir === "asc" ? 1 : -1;
	const by = (a: FolderRow, b: FolderRow): number => {
		if (sort.key === "size") return a.size - b.size;
		if (sort.key === "modified") return a.mtimeMs - b.mtimeMs;
		if (sort.key === "kind") return collator.compare(a.kind, b.kind);
		return 0;
	};
	return [...rows].sort((a, b) => {
		const folders = Number(b.dir && !b.bundle) - Number(a.dir && !a.bundle);
		if (folders) return folders;
		return sign * (by(a, b) || collator.compare(rowName(a), rowName(b)));
	});
}

/** A typed `kind:` against a row's kind word: `folder` is a plain folder, `doc` a Doc bundle, `upload` any plain file. */
function kindMatches(row: FolderRow, kind: RowKind): boolean {
	if (kind === "folder") return row.dir && !row.bundle;
	if (kind === "upload") return !row.dir;
	const word = BUNDLE_WORDS[kind === "prototype" ? "proto" : kind === "task" ? "item" : kind];
	return !!word && row.bundle && row.kind === word;
}

/**
 * The rows the filter bar keeps (A14, `parseFileFilter`): `kind:` and `modified:` narrow them, `is:starred` keeps the
 * starred paths, `sync:` the rows `syncOf` gives that state (none while it knows nothing), and the words left must all
 * be in the name, in any order, case ignored. Tags name no folder entry, so `tag:` keeps nothing until the folder knows
 * its tags.
 */
export function filterRows(rows: readonly FolderRow[], typed: string, starred: ReadonlySet<string> = new Set(), now = Date.now(), syncOf: (path: string) => SyncFilter | null = () => null): FolderRow[] {
	const filter = parseFileFilter(typed);
	const words = filter.text.toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length && !filter.kinds.length && filter.modified === "any" && !filter.starred && !filter.tags.length && !filter.sync) return [...rows];
	return rows.filter(
		(row) =>
			!filter.tags.length &&
			(!filter.kinds.length || filter.kinds.some((kind) => kindMatches(row, kind))) &&
			datePasses(new Date(row.mtimeMs).toISOString(), filter.modified, now) &&
			(!filter.starred || starred.has(row.path)) &&
			(!filter.sync || syncOf(row.path) === filter.sync) &&
			words.every((word) => row.name.toLowerCase().includes(word) || rowName(row).toLowerCase().includes(word)),
	);
}

/** Clicking the head of a column: the same column flips, another starts ascending (dates and sizes newest/biggest first). */
export function nextSort(sort: FilesSort, key: FilesSortKey): FilesSort {
	if (sort.key === key) return { key, dir: sort.dir === "asc" ? "desc" : "asc" };
	return { key, dir: key === "modified" || key === "size" ? "desc" : "asc" };
}

/** Emptying more than this many entries at once asks to type the count (Pane's typed confirm). */
export const TYPED_CONFIRM_OVER = 20;
export const needsTypedConfirm = (count: number): boolean => count > TYPED_CONFIRM_OVER;
