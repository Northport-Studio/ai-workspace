import type { Node as PmNode } from "@tiptap/pm/model";
import { updateYFragment, yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap";
import type * as Y from "yjs";
import { docSchema } from "./schema.ts";
import { referencesAsText } from "./markdown-references.ts";
import { markdownToNode } from "./markdown-parse.ts";
import { nodeToMarkdown } from "./markdown-serialize.ts";

// Markdown for docs, split by direction: `markdown-parse.ts` reads, `markdown-serialize.ts` writes, and
// `markdown-references.ts` holds the reader they share and `[[kind:target]](title)` references. Import from here.
export { notePath, readReference, referencesAsText, writeReference } from "./markdown-references.ts";
export { markdownToNode } from "./markdown-parse.ts";
export { nodeToMarkdown } from "./markdown-serialize.ts";

/** Whether two Markdown texts say the same once read: what a spec seeded from a text reads back as after the editor held it. */
export function sameMarkdown(a: string, b: string): boolean {
	const read = (text: string) => nodeToMarkdown(markdownToNode(text)).trim();
	return read(a) === read(b);
}

/** The document a collaborative fragment (a note or a spec) holds right now. A fragment nothing was written to yet reads as an empty document. */
export function fragmentToNode(fragment: Y.XmlFragment): PmNode {
	const node = yXmlFragmentToProseMirrorRootNode(fragment, docSchema);
	return node.childCount === 0 ? docSchema.topNodeType.createAndFill()! : node;
}

/** The markdown a collaborative fragment (a note or a spec) materialises to. */
export function fragmentToMarkdown(fragment: Y.XmlFragment): string {
	return nodeToMarkdown(yXmlFragmentToProseMirrorRootNode(fragment, docSchema));
}

/**
 * Makes a fragment hold `node`, changing only what differs so open editors
 * keep their cursors. Runs inside the caller's transaction when there is one.
 */
export function applyNodeToFragment(fragment: Y.XmlFragment, node: PmNode, origin: unknown = "file"): void {
	const doc = fragment.doc;
	if (!doc) throw new Error("fragment is not attached to a document");
	doc.transact(() => {
		updateYFragment(doc, fragment, node, { mapping: new Map(), isOMark: new Map() });
	}, origin);
}

/**
 * Makes a fragment say what `markdown` says, changing only what differs so
 * open editors keep their cursors. Used when a file was edited on disk (by
 * an agent, or by hand in a terminal).
 */
export function applyMarkdownToFragment(fragment: Y.XmlFragment, markdown: string, origin: unknown = "file"): void {
	applyNodeToFragment(fragment, markdownToNode(markdown), origin);
}

/** A new note before anything is written in it: an empty title (`# `) and an empty line under it, where the placeholders show. */
export function emptyNoteNode(): PmNode {
	return docSchema.nodeFromJSON({ type: "doc", content: [{ type: "heading", attrs: { level: 1 } }, { type: "paragraph" }] });
}

/** Nothing is written in a note: no text at all, or only an empty title. */
export const isEmptyNote = (markdown: string): boolean => markdown.replace(/^#{1,6}[ \t]*$/gm, "").trim() === "";

/** First heading or line of text, for block titles. An empty heading (`# `) is no title. */
export function titleFromMarkdown(markdown: string, fallback = "Note"): string {
	for (const line of markdown.split("\n")) {
		// A reference is called by its label.
		const text = referencesAsText(line)
			.replace(/^#{1,6}(?:\s+|$)/, "")
			.replace(/^(?:[-*]|\d+[.)])\s+(\[[ xX]\]\s+)?/, "")
			// An attachment on its own line is called by its title.
			.replace(/^!?\[([^\]]*)\]\([^)]*\)$/, "$1")
			.trim();
		if (text) return text.slice(0, 80);
	}
	return fallback;
}
