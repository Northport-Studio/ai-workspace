/**
 * A doc's page as its file says it (`docs/<id prefix>-<slug>.md`, below the `# Title` line): the Markdown of its
 * page, each embed line labelled with its block's current title. The runner writes the file from it; the API matches
 * an agent's edit (`yard doc edit --before`) against it, so text copied from the file is found.
 */
import type * as Y from "yjs";
import { fragmentToMarkdown, writeReference } from "../doc/markdown.ts";
import { titleOfBlock } from "../entity/blocks.ts";
import { hasNoteText, noteFragmentName } from "./model.ts";
import { pageFragment } from "./docs.ts";
import { readBlocks } from "./ops.ts";

/** What each block is called now, for the labels of its embeds in a doc's file (a note: its first line), whatever it was called when placed. */
export function embedTitles(doc: Y.Doc): Map<string, string> {
	return new Map(readBlocks(doc).map((b) => [b.id, titleOfBlock(b, hasNoteText(b) ? fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id))) : null)]));
}

/** Every embed line (`[[block:<id>]](label)`, alone or in a Cards fence) relabelled with its block's current title. */
export function labelEmbeds(markdown: string, titles: ReadonlyMap<string, string>): string {
	return markdown.replace(/^\[\[block:([A-Za-z0-9_-]{1,64})\]\]\((.*)\)$/gm, (line, id: string) => {
		const title = titles.get(id);
		return title === undefined ? line : (writeReference({ kind: "block", target: id, title }) ?? line);
	});
}

/** A doc's page as its file has it, below the title. */
export function docPageText(doc: Y.Doc, docId: string): string {
	return labelEmbeds(fragmentToMarkdown(pageFragment(doc, docId)), embedTitles(doc));
}
