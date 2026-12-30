/**
 * The Files page's pure parts (A6, A12): what the `[...path]` of `/[org]/[scope]/files/…` names, the crumbs, the
 * order and filter of a folder's rows, and the words of a row's kind. No state: `folder.svelte.ts` holds it.
 */
import { BUNDLE_KINDS, kindOfBundleName } from "@yard/shared/objects";
import type { FolderEntry } from "@yard/shared/contract";

/** A folder, or one of the two places beside it: `~history` and `~trash`. */
export type FilesView = { view: "folder"; path: string } | { view: "history" } | { view: "trash" };

/** The `[...path]` param as the page reads it: `docs/specs` is a folder, `~history` and `~trash` the two side views. */
export function parseFilesPath(param: string | undefined): FilesView {
	const path = (param ?? "")
		.split("/")
		.filter((part) => part !== "" && part !== "." && part !== "..")
		.join("/");
	if (path === "~history") return { view: "history" };
	if (path === "~trash") return { view: "trash" };
	return { view: "folder", path };
}

/** The address of a folder, or of a side view, under a scope. Each part is encoded; the slashes stay. */
export function filesHref(org: string, scope: string, to: string): string {
	const tail = to.split("/").filter(Boolean).map(encodeURIComponent).join("/");
	return `/${org}/${scope}/files${tail ? `/${tail}` : ""}`;
}

export interface FilesCrumb {
	label: string;
	href?: string;
}

/** Files › docs › specs: each folder above a link, the folder itself not. */
export function crumbsOf(path: string, href: (path: string) => string, root = "Files"): FilesCrumb[] {
	const parts = path.split("/").filter(Boolean);
	const crumbs: FilesCrumb[] = [{ label: root, ...(parts.length ? { href: href("") } : {}) }];
	parts.forEach((part, i) => crumbs.push({ label: part, ...(i < parts.length - 1 ? { href: href(parts.slice(0, i + 1).join("/")) } : {}) }));
	return crumbs;
}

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
}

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
		return sign * (by(a, b) || collator.compare(a.name, b.name));
	});
}

/** The rows whose name holds the filter's words, in any order, case ignored. */
export function filterRows(rows: readonly FolderRow[], filter: string): FolderRow[] {
	const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length) return [...rows];
	return rows.filter((row) => words.every((word) => row.name.toLowerCase().includes(word)));
}

/** Clicking the head of a column: the same column flips, another starts ascending (dates and sizes newest/biggest first). */
export function nextSort(sort: FilesSort, key: FilesSortKey): FilesSort {
	if (sort.key === key) return { key, dir: sort.dir === "asc" ? "desc" : "asc" };
	return { key, dir: key === "modified" || key === "size" ? "desc" : "asc" };
}

/** Emptying more than this many entries at once asks to type the count (Pane's typed confirm). */
export const TYPED_CONFIRM_OVER = 20;
export const needsTypedConfirm = (count: number): boolean => count > TYPED_CONFIRM_OVER;
