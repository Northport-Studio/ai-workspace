/**
 * What `RichEditor.svelte` does to its text when its host asks (folding embeds, taking references away, adding a
 * line at the end, putting a template in, scrolling to a heading) and the card a selection action puts under the
 * selection. Each takes the mounted editor; the component checks whether the person may write first.
 */
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { yUndoPluginKey } from "@tiptap/y-tiptap";
import { markdownToNode, referenceNode, type Reference } from "@yard/shared/doc";
import { APPEND, type AppendKind } from "./rich-editor-extensions.ts";
import { cardPlace } from "./selection-actions.ts";

/** Folds (or unfolds) every embedded prototype of the page: one change, so it is one undo. */
export function collapseEmbeds(instance: Editor, collapse: boolean): void {
	const tr = instance.state.tr;
	instance.state.doc.forEach((node, offset) => {
		if (node.type.name === "reference" && node.attrs.kind === "block" && !!node.attrs.collapsed !== collapse && instance.view.nodeDOM(offset) instanceof HTMLElement && (instance.view.nodeDOM(offset) as HTMLElement).querySelector('[data-doc-embed="prototype"]')) {
			tr.setNodeMarkup(offset, undefined, { ...node.attrs, collapsed: collapse });
		}
	});
	if (tr.steps.length) instance.view.dispatch(tr);
}

/**
 * Every card, embed and inline mention of the page that points at one of `refs` (`kind` and `target` as the nodes
 * keep them) goes, in one change, so one undo brings them all back. Returns how many went.
 */
export function removeReferences(instance: Editor, refs: readonly { kind: string; target: string }[]): number {
	const hits: { from: number; to: number }[] = [];
	instance.state.doc.descendants((node, pos) => {
		if (node.type.name !== "reference" && node.type.name !== "mention") return true;
		if (refs.some((ref) => ref.kind === node.attrs.kind && ref.target === node.attrs.target)) hits.push({ from: pos, to: pos + node.nodeSize });
		return false;
	});
	if (!hits.length) return 0;
	const tr = instance.state.tr;
	for (const hit of hits.reverse()) tr.delete(hit.from, hit.to);
	instance.view.dispatch(tr);
	return hits.length;
}

/** Adds an empty paragraph, heading, list or to-do at the end and puts the caret in it. */
export function appendBlock(instance: Editor, kind: AppendKind): void {
	const doc = instance.state.doc;
	const last = doc.lastChild;
	const end = doc.content.size;
	const blank = last?.type.name === "paragraph" && last.content.size === 0;
	if (blank && kind === "text") {
		instance.commands.focus("end");
		return;
	}
	instance
		.chain()
		.insertContentAt(blank && last ? { from: end - last.nodeSize, to: end } : end, APPEND[kind])
		.focus("end")
		.run();
}

/** The caret goes into the last line when it is an empty one, or into a new empty line added at the end. */
export function writeAtEnd(instance: Editor): void {
	const last = instance.state.doc.lastChild;
	if (last?.isTextblock && last.content.size === 0) {
		instance.commands.focus("end");
		return;
	}
	instance.chain().insertContentAt(instance.state.doc.content.size, { type: "paragraph" }).focus("end").scrollIntoView().run();
}

/** Scrolls a place of the text into view and puts the caret there (an outline's heading). */
export function scrollToPos(instance: Editor, pos: number): void {
	const at = Math.max(0, Math.min(pos + 1, instance.state.doc.content.size));
	const dom = instance.view.nodeDOM(pos);
	if (dom instanceof HTMLElement) dom.scrollIntoView({ block: "start", behavior: "smooth" });
	if (instance.isEditable) instance.chain().setTextSelection(at).focus(undefined, { scrollIntoView: false }).run();
}

/** Puts markdown in place of the whole doc (a template): one change, so one undo takes it away. */
export function setMarkdown(instance: Editor, markdown: string): void {
	// The shared parser has its own schema instance: rebuild the nodes in the editor's.
	const doc = instance.state.schema.nodeFromJSON(markdownToNode(markdown).toJSON());
	const tr = instance.state.tr.replaceWith(0, instance.state.doc.content.size, doc.content);
	instance.view.dispatch(tr.setSelection(TextSelection.atStart(tr.doc)).scrollIntoView());
	instance.view.focus();
}

/**
 * The card of a thing a selection action made, on its own line under the block the selection ended at `to`, in one
 * transaction, so one Undo takes the card away but not the thing.
 */
export function insertCardUnder(instance: Editor, ref: Reference, to: number): void {
	const card = referenceNode(instance.schema, ref);
	if (!card) return;
	// Under the block the selection ended in (`cardPlace` keeps it inside a doc that shrank while a dialog was open).
	const at = cardPlace(instance.state.doc, to);
	// Its own Undo step: typing just before must not be merged into it, so one Undo takes only the card away.
	yUndoPluginKey.getState(instance.state)?.undoManager?.stopCapturing();
	const tr = instance.state.tr.insert(at, card);
	instance.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(at + card.nodeSize, tr.doc.content.size)))).scrollIntoView());
	instance.view.focus();
}
