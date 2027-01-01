/**
 * Math in the editor (`@yard/shared/doc`'s `mathInline` and `mathBlock`): drawn with KaTeX, which is loaded the first
 * time a doc shows math. Selecting it while editing opens its TeX in a field with the drawing below, live; leaving the
 * field (Escape, Enter for math in a line, ⌘Enter for a block, a click elsewhere) writes it. Reading shows the drawing.
 *
 * Typed shortcuts: `$x^2$` and then a space or a mark writes math in the line (a digit after the `$` keeps it text, as
 * `$5-$10` is money); `$$` and a space on an empty line makes a block.
 */
import { Extension, InputRule } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection, Plugin, Selection, TextSelection } from "@tiptap/pm/state";
import type { EditorView, NodeView } from "@tiptap/pm/view";

type MathModule = typeof import("@yard/shared/math");

let loading: Promise<MathModule> | null = null;

/** KaTeX and its stylesheet, once for the whole app. */
function loadMath(): Promise<MathModule> {
	loading ??= Promise.all([import("@yard/shared/math"), import("@yard/shared/math-style")]).then(([math]) => math);
	return loading;
}

class MathNodeView implements NodeView {
	readonly dom: HTMLElement;
	readonly #out: HTMLElement;
	readonly #display: boolean;
	readonly #view: EditorView;
	readonly #getPos: () => number | undefined;
	#node: PmNode;
	#field: HTMLInputElement | HTMLTextAreaElement | null = null;
	#preview: HTMLElement | null = null;
	#drawn = 0;
	#gone = false;

	constructor(node: PmNode, view: EditorView, getPos: () => number | undefined) {
		this.#node = node;
		this.#view = view;
		this.#getPos = getPos;
		this.#display = node.type.name === "mathBlock";
		this.dom = document.createElement(this.#display ? "div" : "span");
		this.dom.className = this.#display ? "doc-math doc-math-block" : "doc-math doc-math-inline";
		this.dom.contentEditable = "false";
		this.#out = document.createElement(this.#display ? "div" : "span");
		this.#out.className = "doc-math-out";
		this.dom.append(this.#out);
		this.#draw(this.#out, this.#latex);
	}

	get #latex(): string {
		return String(this.#node.attrs.latex ?? "");
	}

	/** Draws `latex` into `into`; a later drawing wins over one still loading. */
	#draw(into: HTMLElement, latex: string): void {
		const turn = ++this.#drawn;
		if (!latex.trim()) {
			into.replaceChildren();
			into.dataset.empty = this.#display ? "Empty math block" : "Empty math";
			into.removeAttribute("title");
			return;
		}
		delete into.dataset.empty;
		if (!into.firstChild) into.textContent = latex;
		void loadMath().then((math) => {
			if (this.#gone || turn !== this.#drawn) return;
			const { html, error } = math.renderMath(latex, { display: this.#display });
			into.innerHTML = html;
			into.classList.toggle("doc-math-error", !!error);
			if (error) into.title = error;
			else into.removeAttribute("title");
		});
	}

	update(node: PmNode): boolean {
		if (node.type !== this.#node.type) return false;
		const changed = node.attrs.latex !== this.#node.attrs.latex;
		this.#node = node;
		if (changed && !this.#field) this.#draw(this.#out, this.#latex);
		return true;
	}

	selectNode(): void {
		this.dom.classList.add("ProseMirror-selectednode");
		if (this.#view.editable) this.#open();
	}

	deselectNode(): void {
		this.dom.classList.remove("ProseMirror-selectednode");
		if (!this.#field) return;
		const value = this.#field.value;
		this.#close();
		// Not inside the editor's own update: write once it is done.
		queueMicrotask(() => this.#write(value, true));
	}

	#open(): void {
		if (this.#field) return;
		const field = this.#display ? document.createElement("textarea") : document.createElement("input");
		field.className = "doc-math-source";
		field.value = this.#latex;
		field.spellcheck = false;
		field.setAttribute("aria-label", this.#display ? "Math block, as TeX" : "Math, as TeX");
		field.placeholder = this.#display ? "TeX, e.g. \\int_0^1 x^2\\,dx" : "TeX, e.g. e^{i\\pi}";
		if (field instanceof HTMLTextAreaElement) field.rows = Math.max(2, field.value.split("\n").length);
		const preview = document.createElement(this.#display ? "div" : "span");
		preview.className = "doc-math-preview";
		preview.setAttribute("aria-live", "polite");
		field.addEventListener("input", () => {
			if (field instanceof HTMLTextAreaElement) field.rows = Math.max(2, field.value.split("\n").length);
			this.#draw(preview, field.value);
		});
		field.addEventListener("keydown", (event) => this.#key(event as KeyboardEvent, field));
		field.addEventListener("blur", () => this.#write(field.value, false));
		this.#field = field;
		this.#preview = preview;
		this.dom.classList.add("doc-math-editing");
		this.#out.hidden = true;
		this.dom.append(field, preview);
		this.#draw(preview, field.value);
		// After the editor has put its own focus back (a menu that made this node selects it, then focuses the editor).
		requestAnimationFrame(() => {
			if (this.#field !== field) return;
			field.focus();
			field.setSelectionRange(field.value.length, field.value.length);
		});
	}

	#close(): void {
		this.#field?.remove();
		this.#preview?.remove();
		this.#field = null;
		this.#preview = null;
		this.dom.classList.remove("doc-math-editing");
		this.#out.hidden = false;
	}

	#key(event: KeyboardEvent, field: HTMLInputElement | HTMLTextAreaElement): void {
		const atStart = field.selectionStart === 0 && field.selectionEnd === 0;
		const atEnd = field.selectionStart === field.value.length && field.selectionEnd === field.value.length;
		const done =
			event.key === "Escape" ||
			(event.key === "Enter" && (!this.#display || event.metaKey || event.ctrlKey)) ||
			(!this.#display && event.key === "ArrowRight" && atEnd) ||
			(this.#display && event.key === "ArrowDown" && atEnd);
		const back = (!this.#display && event.key === "ArrowLeft" && atStart) || (this.#display && event.key === "ArrowUp" && atStart);
		if (!done && !back) return;
		event.preventDefault();
		this.#leave(back ? -1 : 1);
	}

	/** Writes the field and puts the caret in the text before or after the math. */
	#leave(side: -1 | 1): void {
		const value = this.#field?.value ?? this.#latex;
		this.#close();
		const pos = this.#write(value, true);
		const view = this.#view;
		if (pos === null) {
			view.focus();
			return;
		}
		const { state } = view;
		const node = state.doc.nodeAt(pos);
		const at = side < 0 || !node ? pos : pos + node.nodeSize;
		const text = Selection.findFrom(state.doc.resolve(at), side, true);
		const paragraph = state.schema.nodes.paragraph;
		if (!text && this.#display && side > 0 && paragraph) {
			// A block at the end of the document: a line after it to go on writing.
			const tr = state.tr.insert(at, paragraph.create());
			view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
		} else view.dispatch(state.tr.setSelection(text ?? Selection.near(state.doc.resolve(at), side)).scrollIntoView());
		view.focus();
	}

	/** Writes `latex` when it changed; `final`: empty math in a line goes. Where the node is after, or null when it went. */
	#write(latex: string, final: boolean): number | null {
		const view = this.#view;
		const pos = this.#gone ? undefined : this.#getPos();
		if (pos === undefined || !view.editable) return null;
		const current = view.state.doc.nodeAt(pos);
		if (current?.type !== this.#node.type) return null;
		if (final && !this.#display && !latex.trim()) {
			view.dispatch(view.state.tr.delete(pos, pos + current.nodeSize));
			return null;
		}
		if (current.attrs.latex !== latex) view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, latex }));
		if (!this.#field) this.#draw(this.#out, latex);
		return pos;
	}

	// The field is its own: the editor neither selects nor types into it. A click on the drawing selects the node.
	stopEvent(event: Event): boolean {
		const target = event.target as Node | null;
		return !!this.#field && !!target && (target === this.#field || this.#field.contains(target));
	}

	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		this.#gone = true;
		this.#close();
	}
}

/** `$tex$` then a character that is not a digit, after a space or the start of the line. */
const INLINE = /(^|[\s([{"'“‘])\$([^\s$](?:[^$]*[^\s$\\])?)\$([^\d$])$/;
/** `$$` and a space, alone on a line. */
const BLOCK = /^\$\$\s$/;

export const mathViews = () =>
	Extension.create({
		name: "mathViews",
		addInputRules() {
			const { mathInline, mathBlock } = this.editor.schema.nodes;
			return [
				new InputRule({
					find: INLINE,
					handler: ({ state, range, match }) => {
						if (!mathInline || state.selection.$from.parent.type.spec.code || state.selection.$from.marks().some((mark) => mark.type.spec.code)) return null;
						const start = range.from + (match[1] ?? "").length;
						state.tr.replaceWith(start, range.to, [mathInline.create({ latex: match[2] ?? "" }), state.schema.text(match[3] ?? " ")]);
					},
				}),
				new InputRule({
					find: BLOCK,
					handler: ({ state, range }) => {
						const $from = state.doc.resolve(range.from);
						if (!mathBlock || $from.parent.type.name !== "paragraph" || $from.parent.textContent !== "$$") return null;
						const at = $from.before();
						if (!$from.node(-1).canReplaceWith($from.index(-1), $from.index(-1) + 1, mathBlock)) return null;
						state.tr.replaceWith(at, $from.after(), mathBlock.create());
						state.tr.setSelection(NodeSelection.create(state.tr.doc, at));
					},
				}),
			];
		},
		addProseMirrorPlugins() {
			const view = (node: PmNode, editor: EditorView, getPos: () => number | undefined) => new MathNodeView(node, editor, getPos);
			return [new Plugin({ props: { nodeViews: { mathInline: (node, editor, getPos) => view(node, editor, getPos as () => number | undefined), mathBlock: (node, editor, getPos) => view(node, editor, getPos as () => number | undefined) } } })];
		},
	});
