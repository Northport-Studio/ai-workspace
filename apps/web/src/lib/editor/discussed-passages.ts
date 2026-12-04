/**
 * The passages of a doc a conversation discusses: each one quoted in a message ("Quote in chat", kept on the message's
 * link as its `quote`) is marked in the text, with a pill after it ("2 in #frontend") that opens the conversation at
 * that message. They are decorations, not part of the document: nothing is written, and a passage edited away loses
 * its mark.
 */
import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/** One discussed passage: the quote, what its pill says, and what a click on it opens. */
export interface DiscussedPassage {
	quote: string;
	/** "2 in #frontend" */
	label: string;
	onopen: () => void;
}

type DiscussedState = { passages: readonly DiscussedPassage[]; decorations: DecorationSet };
export const discussedKey = new PluginKey<DiscussedState>("discussedPassages");

/** Text folded the way a quote was: white space as one space. */
const fold = (text: string) => text.replace(/\s+/g, " ");

/**
 * Where a quote is in a block's text, as character offsets, or null. A quote cut short (`…`) or running past the block
 * (a passage over two paragraphs) is found by its start, and marked to the block's end.
 */
export function findPassage(text: string, quote: string): { from: number; to: number } | null {
	const wanted = fold(quote).replace(/…$/, "").trim();
	if (wanted.length < 3) return null;
	const folded = fold(text);
	// Folding only ever shortens runs of white space; offsets are mapped back through the original.
	const head = wanted.slice(0, 60);
	let at = folded.indexOf(head);
	// A passage running into the next paragraph: this block ends with its start.
	for (let k = Math.min(wanted.length, folded.length); at < 0 && k >= 12; k--) if (folded.endsWith(wanted.slice(0, k).trimEnd())) at = folded.length - wanted.slice(0, k).trimEnd().length;
	if (at < 0) return null;
	const map: number[] = [];
	for (let i = 0, j = 0; i < text.length; i++) {
		if (/\s/.test(text[i]!) && i > 0 && /\s/.test(text[i - 1]!)) continue;
		map[j++] = i;
	}
	const end = Math.min(at + wanted.length, folded.length);
	return { from: map[at] ?? at, to: (map[end - 1] ?? end - 1) + 1 };
}

/** The document positions of each character of a textblock's text (inline atoms take a position and no text). */
function positions(block: PmNode, start: number): { text: string; pos: number[] } {
	let text = "";
	const pos: number[] = [];
	block.forEach((child, offset) => {
		if (child.isText) {
			for (let i = 0; i < child.text!.length; i++) pos.push(start + offset + i);
			text += child.text;
		}
	});
	return { text, pos };
}

function build(state: EditorState, passages: readonly DiscussedPassage[]): DecorationSet {
	if (!passages.length) return DecorationSet.empty;
	const found: Decoration[] = [];
	const left = new Set(passages);
	state.doc.descendants((node, at) => {
		if (!left.size) return false;
		if (!node.isTextblock) return true;
		const { text, pos } = positions(node, at + 1);
		for (const passage of [...left]) {
			const range = findPassage(text, passage.quote);
			if (!range) continue;
			left.delete(passage);
			const from = pos[range.from]!;
			const to = pos[range.to - 1]! + 1;
			found.push(Decoration.inline(from, to, { class: "discussed-passage", "data-discussed": passage.label }));
			found.push(Decoration.node(at, at + node.nodeSize, { class: "discussed-block" }));
			found.push(
				Decoration.widget(at + node.nodeSize - 1, () => pill(passage), {
					side: 1,
					key: `discussed|${passage.label}|${passage.quote}`,
					ignoreSelection: true,
					stopEvent: () => true,
				}),
			);
		}
		return false;
	});
	return DecorationSet.create(state.doc, found);
}

function pill(passage: DiscussedPassage): HTMLElement {
	const button = document.createElement("button");
	button.type = "button";
	button.contentEditable = "false";
	button.className = "discussed-pill";
	button.dataset.discussedPill = "";
	button.title = "Open the conversation at this passage";
	button.textContent = `💬 ${passage.label}`;
	button.addEventListener("mousedown", (event) => event.preventDefault());
	button.addEventListener("click", (event) => {
		event.preventDefault();
		passage.onopen();
	});
	return button;
}

export const DiscussedPassages = Extension.create({
	name: "discussedPassages",
	addProseMirrorPlugins() {
		return [
			new Plugin({
				key: discussedKey,
				state: {
					init: (): DiscussedState => ({ passages: [], decorations: DecorationSet.empty }),
					apply: (tr, value, _old, state): DiscussedState => {
						const meta = tr.getMeta(discussedKey) as readonly DiscussedPassage[] | undefined;
						if (!meta && !tr.docChanged) return value;
						const passages = meta ?? value.passages;
						return { passages, decorations: build(state, passages) };
					},
				},
				props: {
					decorations: (state) => discussedKey.getState(state)?.decorations ?? null,
				},
			}),
		];
	},
});

/** Gives the editor the passages to mark. */
export function setDiscussedPassages(view: { state: EditorState; dispatch: (tr: EditorState["tr"]) => void }, passages: readonly DiscussedPassage[]): void {
	view.dispatch(view.state.tr.setMeta(discussedKey, passages).setMeta("addToHistory", false));
}
