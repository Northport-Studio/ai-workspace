/**
 * What an address's query asks of the Files page (A77): the old addresses land here with it (`@yard/shared/redirects`)
 * and the page does what they named. `/w/<ws>/everything?kind=&q=&dir=` lands on the folder with `?kind=&q=`, which
 * fill the filter bar; `/w/<ws>/search?q=` lands on the top with `?q=`, which opens the search in the files' contents;
 * `/w/<ws>/conflicts?id=` lands on `~conflicts?id=`, which opens that conflict. Pure: the page applies the answer, then
 * takes the params it used out of the address (`withoutParams`), so a reload or Back does not ask again.
 */
import type { FileConflict } from "#lib/conflicts/conflicts.svelte.ts";

/** What the query asks for: the filter bar's text, a search in the contents, or neither (both null). */
export interface FilesAsk {
	/** The filter bar's text (`kind:doc plan`), null: leave the bar as it is. */
	filter: string | null;
	/** Open ⌘⇧F with this query, null: do not. */
	search: string | null;
	/** The params read, to take out of the address once applied. */
	used: string[];
}

/**
 * Everything's kind chips (its `?kind=`) as a Files filter token, for the kinds a folder's rows can be: a plain
 * folder, a plain file (`files`, `upload`), and the bundles Files shows (Docs, Prototypes, Items). Tags keep their
 * token. Kinds no folder row has (chats, monitors, a mod's kind, Messages) narrow nothing, so they are left out.
 */
const KIND_TOKENS: Readonly<Record<string, string>> = {
	folder: "kind:folder",
	files: "kind:upload",
	upload: "kind:upload",
	doc: "kind:doc",
	prototype: "kind:prototype",
	task: "kind:task",
	item: "kind:task",
};

export function kindToken(kind: string | null): string | null {
	if (!kind) return null;
	if (kind.startsWith("tag:") && kind.length > 4) return `tag:${kind.slice(4).replace(/\s+/g, "-")}`;
	return KIND_TOKENS[kind] ?? null;
}

/**
 * The ask of `params` on a folder (`path` "" is the project's top). A `kind` fills the filter bar with its token and
 * the words of `q`; `q` alone on a folder filters it by name; `q` alone on the top is the old Search: it searches the
 * project's contents, since the top's names alone rarely hold it.
 */
export function filesAsk(params: Pick<URLSearchParams, "get" | "has">, path: string): FilesAsk {
	const used = ["kind", "q"].filter((key) => params.has(key));
	const q = params.get("q")?.trim() || null;
	const kind = params.get("kind");
	const token = kindToken(kind);
	if (!q && !token) return { filter: null, search: null, used };
	if (q && !kind && !path) return { filter: null, search: q, used };
	return { filter: [token, q].filter(Boolean).join(" "), search: null, used };
}

/** The address without `keys`, everything else in it kept (a bare `?terminal` stays bare). */
export function withoutParams(url: Pick<URL, "pathname" | "search" | "hash">, keys: readonly string[]): string {
	const kept = url.search
		.replace(/^\?/, "")
		.split("&")
		.filter((part) => part && !keys.includes(decodeURIComponent(part.split("=")[0] ?? "")));
	return `${url.pathname}${kept.length ? `?${kept.join("&")}` : ""}${url.hash}`;
}

/** The conflict an address opens: `?conflict=<id>` anywhere in Files, or `~conflicts?id=<id>` (where the old `/conflicts?id=` lands). */
export function conflictOf(params: Pick<URLSearchParams, "get" | "has">, onConflicts: boolean): string | null {
	return params.get("conflict") || (onConflicts ? params.get("id") || null : null);
}

/** One row of `~conflicts`: the file, who wrote each side, where it came from and when. */
export interface ConflictRow {
	id: string;
	name: string;
	/** The folder it sits in, "" at the top. */
	folder: string;
	/** "Ana and agent fix-login", the two writers. */
	sides: string;
	/** Where it came from: "Two saves", "Sync". */
	source: string;
	kind: FileConflict["kind"];
	createdAt: string;
}

const SOURCE_WORDS: Record<FileConflict["source"], string> = {
	save: "Two saves",
	"sync-back": "Synced back",
	transfer: "A transfer",
	canvas: "Canvas",
	sync: "Sync between machines",
};

const sideName = (side: FileConflict["ours"]) => (side.kind === "agent" ? `agent ${side.name}` : side.name);

/** The open conflicts as rows, newest first. */
export function conflictRows(list: readonly FileConflict[]): ConflictRow[] {
	return list
		.filter((c) => c.status === "open")
		.map((c) => {
			const slash = c.path.lastIndexOf("/");
			return {
				id: c.id,
				name: c.title || (slash >= 0 ? c.path.slice(slash + 1) : c.path),
				folder: slash >= 0 ? c.path.slice(0, slash) : "",
				sides: `${sideName(c.ours)} and ${sideName(c.theirs)}`,
				source: SOURCE_WORDS[c.source] ?? c.source,
				kind: c.kind,
				createdAt: c.createdAt,
			};
		})
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
