/**
 * A document's docs as files: each doc is `docs/<id prefix>-<slug>.md` (its title as the `# heading`, then the page, embeds as
 * `[[block:<id>]](label)` lines and Cards as a ```cards fence of them, other docs as `[[doc:<id>]](title)`, the
 * agent's questions as ```question fences, answered ones with their `answer:` line), and `.yard/docs.json` lists them
 * with their ids, so an agent can read a doc, or edit it, as plain Markdown.
 *
 * A doc's file is `docs/<id prefix>-<slug>.md`: the slug follows its title, so a rename moves it, and the prefix stays.
 * An agent given the old path a moment earlier may still write there; what it writes is taken into the doc (see
 * `pollDocs`), found by the prefix, or by the paths the index lists as `formerFiles` for names from before the prefix.
 */
import { DocMeta, docBundles, docFilePaths, docFilePrefix, type DocMeta as DocMetaT } from "@yard/shared/canvas";
import { z } from "zod";
import { bundleMetaPath, isValidBundleName, type LayoutVersion } from "../fs/layout.ts";

export const DOCS_DIR = "docs";
export const DOCS_INDEX = ".yard/docs.json";
/** Layout v2: each doc is a bundle `.yard/docs/<slug>.ydoc/` with its page in `index.md`. */
export const DOC_BUNDLES_DIR = ".yard/docs";
export const DOC_PAGE = "index.md";
/** How many paths a doc had before its renames are still watched. */
export const FORMER_FILES = 5;

/** One line of `.yard/docs.json`: a v1 file `docs/<prefix>-<slug>.md`, or a v2 bundle's `index.md`. */
const V2_DOC_FILE = /^\.yard\/docs\/([A-Za-z0-9][A-Za-z0-9._-]{0,99}\.ydoc)\/index\.md$/;
const DocFile = z.string().refine((path) => /^docs\/[a-z0-9-]{1,80}\.md$/.test(path) || bundleOfDocFile(path) !== null, "not a doc file");
export const DocIndexEntry = DocMeta.extend({ file: DocFile, formerFiles: z.array(DocFile).max(FORMER_FILES).optional() });
export type DocIndexEntry = z.infer<typeof DocIndexEntry>;

/** The bundle path (`.yard/docs/<slug>.ydoc`) a v2 doc file is in, or null for any other path. */
export function bundleOfDocFile(path: string): string | null {
	const match = V2_DOC_FILE.exec(path);
	return match && isValidBundleName(match[1]!) ? `${DOC_BUNDLES_DIR}/${match[1]}` : null;
}

/** What a doc bundle's `.meta/meta.json` says of it, for one brought back (the Trash, a copy); null when it says no valid id. */
export function readDocMeta(text: string | null): Pick<DocMetaT, "id" | "archived" | "movedTo"> | null {
	try {
		const parsed = DocMeta.safeParse(JSON.parse(text ?? "null"));
		return parsed.success ? { id: parsed.data.id, ...(parsed.data.archived ? { archived: true } : {}), ...(parsed.data.movedTo ? { movedTo: parsed.data.movedTo } : {}) } : null;
	} catch {
		return null;
	}
}

/** A doc bundle's `.meta/meta.json`: who the bundle is, for a reader that finds the folder without the index. */
export const docMetaFile = (file: string): string | null => {
	const bundle = bundleOfDocFile(file);
	return bundle ? bundleMetaPath(bundle, "meta.json") : null;
};

export const docMetaText = (meta: DocMetaT): string =>
	`${JSON.stringify({ schema: "yard/doc@1", id: meta.id, title: meta.title || "Untitled", ...(meta.archived ? { archived: true } : {}), ...(meta.archived && meta.movedTo ? { movedTo: meta.movedTo } : {}) }, null, 2)}\n`;

/**
 * A v2 bundle name per doc: the slug of its title, `-2`, `-3` on a clash. A doc that has a bundle already keeps it, so
 * a rename never moves its folder.
 */
export function docBundleNames(docs: readonly DocMetaT[], index: readonly DocIndexEntry[] = []): Map<string, string> {
	return docBundles(docs, new Map(index.flatMap((e): [string, string][] => { const bundle = bundleOfDocFile(e.file); return bundle ? [[e.id, bundle]] : []; })));
}

/** The file each doc is written to: `docs/<prefix>-<slug>.md` on layout v1, its bundle's `index.md` on v2. */
export function docFiles(docs: readonly DocMetaT[], version: LayoutVersion = 1, index: readonly DocIndexEntry[] = []): Map<string, string> {
	return version === 2 ? new Map([...docBundleNames(docs, index)].map(([id, bundle]) => [id, `${bundle}/${DOC_PAGE}`])) : docFilePaths(docs, 1);
}

/**
 * The paths a doc's file had before, newest first, for its line of the index: the file it was last written to when that
 * is not its file now, then the ones listed before. A path another doc's file now has is no longer this doc's.
 */
export function formerFiles(previous: DocIndexEntry | undefined, file: string, taken: ReadonlySet<string>): string[] {
	if (!previous) return [];
	const paths = [...new Set([previous.file, ...(previous.formerFiles ?? [])])];
	return paths.filter((path) => path !== file && !taken.has(path)).slice(0, FORMER_FILES);
}

/** The doc a file of `docs/` belongs to by its name's prefix (`docs/hhfs2a83-anything.md`), when it is one of `docs`. */
export function docOfFile(path: string, docs: readonly DocMetaT[]): DocMetaT | null {
	const name = /^docs\/([a-z0-9]{8})(?:-[a-z0-9-]*)?\.md$/.exec(path);
	if (!name) return null;
	const owners = docs.filter((meta) => docFilePrefix(meta.id) === name[1]);
	return owners.length === 1 ? owners[0]! : null;
}

/** What `docs/<id prefix>-<slug>.md` holds: the title as a heading, a blank line, the page. */
export function docFileText(meta: DocMetaT, page: string): string {
	return `# ${meta.title || "Untitled"}\n\n${page}`;
}

/** A doc file read back: the title from its first `# ` line (when it has one), the rest as the page. */
export function readDocFile(text: string): { title: string | null; page: string } {
	const normalized = text.replace(/\r\n/g, "\n");
	const first = /^# (.*)\n?/.exec(normalized);
	if (!first) return { title: null, page: normalized };
	return { title: first[1]!.trim() || null, page: normalized.slice(first[0].length).replace(/^\n/, "") };
}

/** `.yard/docs.json` as read: the entries that pass validation, or null for no file or a broken one. */
export function parseDocIndex(text: string | null): DocIndexEntry[] | null {
	if (text === null) return null;
	try {
		const parsed: unknown = JSON.parse(text);
		if (!Array.isArray(parsed)) return null;
		return parsed.flatMap((e) => {
			const r = DocIndexEntry.safeParse(e);
			return r.success ? [r.data] : [];
		});
	} catch {
		return null;
	}
}
