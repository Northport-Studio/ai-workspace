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
import { DocMeta, docFilePrefix, docSlugs, type DocMeta as DocMetaT } from "@yard/shared/canvas";
import { z } from "zod";

export const DOCS_DIR = "docs";
export const DOCS_INDEX = ".yard/docs.json";
/** How many paths a doc had before its renames are still watched. */
export const FORMER_FILES = 5;

/** One line of `.yard/docs.json`. */
const DocFile = z.string().regex(/^docs\/[a-z0-9-]{1,80}\.md$/);
export const DocIndexEntry = DocMeta.extend({ file: DocFile, formerFiles: z.array(DocFile).max(FORMER_FILES).optional() });
export type DocIndexEntry = z.infer<typeof DocIndexEntry>;

/** The file each doc is written to. */
export function docFiles(docs: readonly DocMetaT[]): Map<string, string> {
	return new Map([...docSlugs(docs)].map(([id, slug]) => [id, `${DOCS_DIR}/${slug}.md`]));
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
