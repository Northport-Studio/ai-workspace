/**
 * What a doc's selection menu offers besides formatting: Comment on the passage, make a Task of it, or Start a project
 * from it. Task and Start a project make the thing elsewhere and hand back a reference, which the editor puts as a card
 * on its own line under the selection, in one transaction (one Undo takes the card away, not the thing).
 */
import type { Reference } from "@yard/shared/doc";
import type { Node as PmNode } from "@tiptap/pm/model";

export interface SelectionActions {
	/** Comment on the selected passage. */
	comment?: (quote: string) => void;
	/** Quote it in the conversation docked beside the doc (offered only while one is docked). */
	quote?: (quote: string) => void;
	/** Ask an agent about it: Ask opens with the passage in its composer. */
	ask?: (quote: string) => void;
	/** Make a task of it. The task's reference, or null when nothing should be put in the doc. */
	task?: (quote: string) => Promise<Reference | null>;
	/** Start a project from it (a dialog asks first). Its reference, or null when it was cancelled or is not to be linked. */
	project?: (quote: string) => Promise<Reference | null>;
}

/** The longest passage taken as a quote: the rest of a long selection is left out. */
export const QUOTE_MAX = 300;

/** The selected text as a quote: white space folded, at most `QUOTE_MAX` characters. */
export function quoteOf(text: string): string {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > QUOTE_MAX ? `${flat.slice(0, QUOTE_MAX - 1)}…` : flat;
}

/**
 * Where a card goes for a selection ending at `pos`: right after the top-level block it ends in. The position is first
 * kept inside the doc, which may have shrunk while a dialog was open.
 */
export function cardPlace(doc: PmNode, pos: number): number {
	const at = Math.max(0, Math.min(pos, doc.content.size));
	const resolved = doc.resolve(at);
	return resolved.depth >= 1 ? resolved.after(1) : at;
}

/** A title for what a selection starts: its first line (a heading, when it starts with one), else its first words, at most 80 characters. */
export function titleOfSelection(text: string): string {
	const first = text.split("\n").map((line) => line.replace(/^#+\s*/, "").trim()).find(Boolean) ?? "";
	const words = first.split(/\s+/).slice(0, 8).join(" ").replace(/[.:;,!?]+$/, "");
	return words.length > 80 ? `${words.slice(0, 79)}…` : words;
}

/** The text of a task made from a doc's selection: where it came from (a reference, so the doc lists it), then the passage. */
export function taskBodyFrom(docId: string, docTitle: string, quote: string): string {
	const title = (docTitle || "Untitled").replace(/[[\]()]/g, "");
	return `From [[doc:${docId}]](${title}):\n\n${quote.split("\n").map((line) => `> ${line}`).join("\n")}\n`;
}
