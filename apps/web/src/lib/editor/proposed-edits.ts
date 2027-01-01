/**
 * An edit an agent proposes to a doc, shown where it would land as one card: who suggests it and why, Accept and
 * Discard, and the change itself (the words it replaces struck through, its words after them). The block it changes
 * gives way to the card while the edit waits. Decorations only: nothing is written until someone accepts it.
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
	/** Who suggests it: "Claude Code". */
	by?: string;
	/** Why: "From Sam's comment on the Bulk bar prototype". */
	why?: string;
	onkeep: () => void;
	onundo: () => void;
}

const key = new PluginKey<{ edits: readonly ProposedEdit[]; decorations: DecorationSet }>("proposedEdits");

/** Where `text` starts in the doc, within one block: its Markdown marks are not in the doc's text, so they are ignored. */
export function findText(doc: ProseNode, text: string): { from: number; to: number; blockFrom: number; blockEnd: number; blockText: string } | null {
	const wanted = text.replace(/[*_`#>]/g, "").trim();
	if (!wanted) return null;
	let found: { from: number; to: number; blockFrom: number; blockEnd: number; blockText: string } | null = null;
	doc.descendants((node, pos) => {
		if (found) return false;
		if (!node.isTextblock) return true;
		const at = node.textContent.indexOf(wanted);
		if (at >= 0) found = { from: pos + 1 + at, to: pos + 1 + at + wanted.length, blockFrom: pos, blockEnd: pos + node.nodeSize, blockText: node.textContent };
		return false;
	});
	return found;
}

const BUTTON = "inline-flex h-8 items-center rounded-(--r-2) border px-3 text-(length:--text-sm)/(--lh) transition-colors disabled:opacity-50";

function button(label: string, data: string, tone: "primary" | "secondary", busy: boolean, run: () => void): HTMLElement {
	const host = document.createElement("span");
	host.setAttribute(data, "");
	const el = document.createElement("button");
	el.type = "button";
	el.textContent = label;
	el.disabled = busy;
	el.className = `${BUTTON} ${tone === "primary" ? "border-accent bg-accent font-semibold text-accent-contrast hover:bg-accent-hover" : "border-line-strong bg-(--panel) font-medium text-fg hover:bg-(--hover)"}`;
	el.addEventListener("mousedown", (event) => event.preventDefault());
	el.addEventListener("click", run);
	host.append(el);
	return host;
}

/** The change itself: what stays, the words that go struck through, the words that come. */
function change(edit: ProposedEdit, around?: { before: string; after: string }): HTMLElement {
	const text = document.createElement("p");
	text.className = "m-0 whitespace-pre-wrap";
	if (around?.before) text.append(around.before);
	if (edit.before) {
		const gone = document.createElement("del");
		gone.className = "bg-danger-bg text-danger-text line-through";
		gone.textContent = edit.before;
		text.append(gone, " ");
	}
	const added = document.createElement("ins");
	added.className = "border-b-2 border-ok bg-ok-bg text-fg no-underline";
	added.textContent = edit.after;
	text.append(added);
	if (around?.after) text.append(around.after);
	return text;
}

function card(edit: ProposedEdit, around?: { before: string; after: string }): HTMLElement {
	const box = document.createElement("div");
	box.contentEditable = "false";
	box.className = "my-2 flex flex-col gap-2 rounded-(--r-3) border border-line-strong bg-(--panel) p-3 font-sans";
	box.setAttribute("role", "group");
	box.setAttribute("aria-label", "Suggested change");
	box.dataset.goalDocEdit = edit.id;
	const head = document.createElement("div");
	head.className = "flex flex-wrap items-center gap-2 text-(length:--text-sm)/(--lh)";
	const who = document.createElement("span");
	who.className = "min-w-0 flex-1";
	const name = document.createElement("b");
	name.textContent = edit.by ?? "The agent";
	who.append(name, " suggests a change");
	head.append(who);
	if (edit.canDecide) head.append(button("Accept", "data-goal-doc-keep", "primary", edit.busy, edit.onkeep), button("Discard", "data-goal-doc-undo", "secondary", edit.busy, edit.onundo));
	const why = document.createElement("span");
	why.className = "text-(length:--text-sm)/(--lh) text-(--text-2)";
	why.textContent = edit.why ?? "Also a card on the board";
	box.append(head, why, change(edit, around));
	return box;
}

function build(state: EditorState, edits: readonly ProposedEdit[]): DecorationSet {
	const found: Decoration[] = [];
	for (const edit of edits) {
		const place = findText(state.doc, edit.before);
		const signature = `${edit.id}:${edit.busy}:${edit.canDecide}`;
		if (place) {
			// The block gives way to the card, which shows it with the change in it.
			const at = place.from - place.blockFrom - 1;
			const around = { before: place.blockText.slice(0, at), after: place.blockText.slice(at + (place.to - place.from)) };
			found.push(Decoration.node(place.blockFrom, place.blockEnd, { class: "hidden" }));
			found.push(Decoration.widget(place.blockEnd, () => card(edit, around), { side: 1, key: `card:${signature}` }));
		} else {
			// New words, or the text moved since: the edit still shows, after the doc.
			found.push(Decoration.widget(state.doc.content.size, () => card(edit), { side: 1, key: `end:${signature}` }));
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
