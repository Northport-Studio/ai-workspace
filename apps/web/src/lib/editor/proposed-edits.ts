/**
 * An edit an agent proposes to a doc, shown where it would land: the words it replaces struck through, its words after
 * them, and Keep and Undo under the block. Decorations only: nothing is written until someone keeps it.
 */
import { Extension } from "@tiptap/core";
import type { Node as ProseNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

export interface ProposedEdit {
	id: string;
	before: string;
	after: string;
	canDecide: boolean;
	busy: boolean;
	onkeep: () => void;
	onundo: () => void;
}

const key = new PluginKey<{ edits: readonly ProposedEdit[]; decorations: DecorationSet }>("proposedEdits");

/** Where `text` starts in the doc, within one block: its Markdown marks are not in the doc's text, so they are ignored. */
export function findText(doc: ProseNode, text: string): { from: number; to: number; blockEnd: number } | null {
	const wanted = text.replace(/[*_`#>]/g, "").trim();
	if (!wanted) return null;
	let found: { from: number; to: number; blockEnd: number } | null = null;
	doc.descendants((node, pos) => {
		if (found) return false;
		if (!node.isTextblock) return true;
		const at = node.textContent.indexOf(wanted);
		if (at >= 0) found = { from: pos + 1 + at, to: pos + 1 + at + wanted.length, blockEnd: pos + node.nodeSize };
		return false;
	});
	return found;
}

function button(label: string, data: string, busy: boolean, run: () => void): HTMLElement {
	const host = document.createElement("span");
	host.setAttribute(data, "");
	const el = document.createElement("button");
	el.type = "button";
	el.textContent = label;
	el.disabled = busy;
	el.className = "inline-flex h-7 items-center rounded-control border border-line-strong bg-surface px-2.5 text-small font-medium text-fg hover:bg-surface-hover disabled:opacity-60";
	el.addEventListener("mousedown", (event) => event.preventDefault());
	el.addEventListener("click", run);
	host.append(el);
	return host;
}

function actions(edit: ProposedEdit): HTMLElement {
	const row = document.createElement("div");
	row.contentEditable = "false";
	row.className = "my-2 flex flex-wrap items-center gap-2 font-sans";
	row.dataset.goalDocEdit = edit.id;
	if (edit.canDecide) row.append(button("Keep this edit", "data-goal-doc-keep", edit.busy, edit.onkeep), button("Undo", "data-goal-doc-undo", edit.busy, edit.onundo));
	const note = document.createElement("span");
	note.className = "text-small text-fg-muted";
	note.textContent = "Also a card on the board";
	row.append(note);
	return row;
}

function added(edit: ProposedEdit): HTMLElement {
	const el = document.createElement("ins");
	el.contentEditable = "false";
	el.className = "whitespace-pre-wrap bg-ok-bg text-fg no-underline";
	el.textContent = edit.after;
	return el;
}

function build(state: EditorState, edits: readonly ProposedEdit[]): DecorationSet {
	const found: Decoration[] = [];
	for (const edit of edits) {
		const place = findText(state.doc, edit.before);
		const signature = `${edit.id}:${edit.busy}:${edit.canDecide}`;
		if (place) {
			found.push(Decoration.inline(place.from, place.to, { nodeName: "del", class: "text-fg-muted" }));
			found.push(Decoration.widget(place.to, () => added(edit), { side: 1, key: `ins:${signature}` }));
			found.push(Decoration.widget(place.blockEnd, () => actions(edit), { side: 1, key: `row:${signature}` }));
		} else {
			// New words, or the text moved since: the edit still shows, after the doc.
			const end = state.doc.content.size;
			found.push(
				Decoration.widget(
					end,
					() => {
						const wrap = document.createElement("div");
						wrap.contentEditable = "false";
						const text = document.createElement("p");
						if (edit.before) {
							const gone = document.createElement("del");
							gone.className = "text-fg-muted";
							gone.textContent = `${edit.before} `;
							text.append(gone);
						}
						text.append(added(edit));
						wrap.append(text, actions(edit));
						return wrap;
					},
					{ side: 1, key: `end:${signature}` },
				),
			);
		}
	}
	return DecorationSet.create(state.doc, found);
}

export const ProposedEdits = Extension.create({
	name: "proposedEdits",
	addProseMirrorPlugins() {
		return [
			new Plugin<{ edits: readonly ProposedEdit[]; decorations: DecorationSet }>({
				key,
				state: {
					init: (_, state) => ({ edits: [], decorations: build(state, []) }),
					apply: (tr, value, _old, state) => {
						const edits = tr.getMeta(key) as readonly ProposedEdit[] | undefined;
						if (!edits && !tr.docChanged) return value;
						const next = edits ?? value.edits;
						return { edits: next, decorations: build(state, next) };
					},
				},
				props: { decorations: (state) => key.getState(state)?.decorations ?? null },
			}),
		];
	},
});

export function setProposedEdits(view: EditorView, edits: readonly ProposedEdit[]): void {
	view.dispatch(view.state.tr.setMeta(key, edits).setMeta("addToHistory", false));
}
