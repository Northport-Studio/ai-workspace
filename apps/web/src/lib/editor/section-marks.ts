/**
 * A goal's goal.md: each section its agent added from a person's message is marked, a tinted band down its left and
 * "Added by the goal agent from your message · Undo" under its heading. The sections come from the goal's changes
 * (`kind: "section"`, not undone) and are matched to headings by their text. They are decorations, not part of the
 * document: nothing is written. A section a person adds has no change, so no mark.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/** A section to mark: its heading's text, and what Undo does. */
export interface SectionMark {
	heading: string;
	onundo: () => void;
}

export const sectionMarksKey = new PluginKey<{ marks: Map<string, SectionMark>; decorations: DecorationSet }>("sectionMarks");

const keyOf = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

function note(mark: SectionMark): HTMLElement {
	const dom = document.createElement("div");
	dom.className = "goal-added-note";
	dom.contentEditable = "false";
	dom.dataset.goalAdded = mark.heading;
	const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	icon.setAttribute("viewBox", "0 0 24 24");
	icon.setAttribute("width", "14");
	icon.setAttribute("height", "14");
	icon.setAttribute("aria-hidden", "true");
	icon.innerHTML = `<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
	const text = document.createElement("span");
	text.textContent = "Added by the goal agent from your message ·";
	const undo = document.createElement("button");
	undo.type = "button";
	undo.textContent = "Undo";
	undo.dataset.goalAddedUndo = "";
	undo.addEventListener("click", (event) => {
		event.preventDefault();
		mark.onundo();
	});
	dom.append(icon, text, undo);
	return dom;
}

function build(state: EditorState, marks: Map<string, SectionMark>): DecorationSet {
	if (marks.size === 0) return DecorationSet.empty;
	const found: Decoration[] = [];
	let marking: { level: number } | null = null;
	state.doc.forEach((node, pos) => {
		if (node.type.name === "heading") {
			const level = Number(node.attrs.level ?? 1);
			if (marking && level <= marking.level) marking = null;
			const mark = marks.get(keyOf(node.textContent));
			if (mark && !marking) {
				marking = { level };
				found.push(Decoration.node(pos, pos + node.nodeSize, { class: "goal-added goal-added-head" }));
				found.push(Decoration.widget(pos + node.nodeSize, () => note(mark), { side: -1, key: `goal-added:${keyOf(mark.heading)}`, ignoreSelection: true, stopEvent: () => true }));
				return;
			}
		}
		if (marking) found.push(Decoration.node(pos, pos + node.nodeSize, { class: "goal-added" }));
	});
	return DecorationSet.create(state.doc, found);
}

/** The extension; `setSectionMarks` gives it the sections to mark. */
export const SectionMarks = Extension.create({
	name: "sectionMarks",
	addProseMirrorPlugins() {
		return [
			new Plugin({
				key: sectionMarksKey,
				state: {
					init: (_, state) => ({ marks: new Map<string, SectionMark>(), decorations: build(state, new Map()) }),
					apply: (tr, value, _old, state) => {
						const meta = tr.getMeta(sectionMarksKey) as { marks: Map<string, SectionMark> } | undefined;
						if (!meta && !tr.docChanged) return value;
						const marks = meta?.marks ?? value.marks;
						return { marks, decorations: build(state, marks) };
					},
				},
				props: { decorations: (state) => sectionMarksKey.getState(state)?.decorations ?? null },
			}),
		];
	},
});

export function setSectionMarks(view: { state: EditorState; dispatch: (tr: EditorState["tr"]) => void }, sections: readonly SectionMark[]): void {
	const marks = new Map<string, SectionMark>();
	for (const s of sections) marks.set(keyOf(s.heading), s);
	view.dispatch(view.state.tr.setMeta(sectionMarksKey, { marks }).setMeta("addToHistory", false));
}
