/**
 * A document's docs as files: each doc is `docs/<slug>.md` (its title as the `# heading`, then the page, embeds as
 * `[[block:<id>]](label)` lines and Cards as a ```cards fence of them, other docs as `[[doc:<id>]](title)`, the
 * agent's questions as ```question fences, answered ones with their `answer:` line), and `.yard/docs.json` lists them
 * with their ids, so an agent can read a doc, or edit it, as plain Markdown.
 */
import { DocMeta, docSlugs, type DocMeta as DocMetaT } from "@yard/shared/canvas";
import { z } from "zod";

export const DOCS_DIR = "docs";
export const DOCS_INDEX = ".yard/docs.json";

/** One line of `.yard/docs.json`. */
export const DocIndexEntry = DocMeta.extend({ file: z.string().regex(/^docs\/[a-z0-9-]{1,70}\.md$/) });
export type DocIndexEntry = z.infer<typeof DocIndexEntry>;

/** The file each doc is written to. */
export function docFiles(docs: readonly DocMetaT[]): Map<string, string> {
	return new Map([...docSlugs(docs)].map(([id, slug]) => [id, `${DOCS_DIR}/${slug}.md`]));
}

/** What `docs/<slug>.md` holds: the title as a heading, a blank line, the page. */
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
