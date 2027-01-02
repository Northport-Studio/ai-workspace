/**
 * A look inside a folder without opening it (A6): the few words after its name in the list ("logo, icons, fonts",
 * "31 files"), the count beside it in the column, and its entries drawn under it when it is expanded in place
 * (Pane's tree in a table: `.p-tw`, `--lvl`). Pure: `FolderPeek` reads the folders, these shape what it read.
 */
import { plural } from "@yard/shared";
import { visibleEntries } from "./hidden.ts";
import { type FilesSort, type FolderRow, sortRows, toRow } from "./listing.ts";

/** A row of the list with how deep it sits under the open folder: 0 for its own entries. */
export type TreeRow = FolderRow & { depth: number };

/** The entries an expanded folder shows under it; more are left to opening it. */
export const PEEK_ROWS = 50;

/** Kinds that read well counted: "31 videos". */
const KIND_PLURALS: Record<string, string> = { Image: "images", Video: "videos", Audio: "audio files", Archive: "archives", Doc: "docs", Item: "items", Prototype: "prototypes", Automation: "automations", Canvas: "canvases" };

/**
 * What is in a folder, in a few words: its first folders by name ("logo, icons, fonts", with "…" when there are
 * more), else how many files ("31 files"; "31 images" when they are all of one kind with a one-word name). "Empty"
 * for nothing shown.
 */
export function folderSummary(children: readonly FolderRow[], showHidden = false): string {
	const shown = visibleEntries(children, showHidden);
	if (!shown.length) return "Empty";
	const folders = shown.filter((row) => row.dir && !row.bundle).map((row) => row.name);
	if (folders.length) {
		const names = folders.toSorted((a, b) => a.localeCompare(b));
		const rest = shown.length - folders.length;
		const head = names.slice(0, 3).join(", ") + (names.length > 3 ? ", …" : "");
		return rest ? `${head} · ${plural(rest, "file")}` : head;
	}
	const kinds = new Set(shown.map((row) => row.kind));
	const [only] = kinds;
	const many = kinds.size === 1 && only ? KIND_PLURALS[only] : undefined;
	return many ? plural(shown.length, only!.toLowerCase(), many) : plural(shown.length, "file");
}

/** How many entries a folder shows: the count beside it in the column. */
export const folderCount = (children: readonly FolderRow[], showHidden = false): number => visibleEntries(children, showHidden).length;

/** The words after a folder's name from what its own listing said is inside: nothing is read for them. */
export function insideSummary(row: Pick<FolderRow, "path" | "inside" | "place">, showHidden = false): string | null {
	if (row.place?.what) return row.place.what;
	if (!row.inside) return null;
	const rows = row.inside.names.map((name) => {
		const plain = name.replace(/\/$/, "");
		return toRow({ path: `${row.path}/${plain}`, name: plain, dir: name.endsWith("/"), size: 0, mtimeMs: 0 });
	});
	const more = row.inside.total - rows.length;
	return more > 0 ? `${plural(row.inside.total, "entry", "entries")}` : folderSummary(rows, showHidden);
}

/**
 * The open folder's rows with each expanded folder's entries under it, as deep as they are expanded: hidden ones only
 * with the switch on, sorted as the list is, at most `PEEK_ROWS` each.
 */
export function treeRows(rows: readonly FolderRow[], expanded: ReadonlySet<string>, children: Readonly<Record<string, readonly FolderRow[]>>, showHidden: boolean, sort: FilesSort): TreeRow[] {
	const out: TreeRow[] = [];
	const walk = (level: readonly FolderRow[], depth: number) => {
		for (const row of level) {
			out.push({ ...row, depth });
			const inside = children[row.path];
			if (row.dir && !row.bundle && expanded.has(row.path) && inside) walk(sortRows(visibleEntries(inside, showHidden), sort).slice(0, PEEK_ROWS), depth + 1);
		}
	};
	walk(rows, 0);
	return out;
}
