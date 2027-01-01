/**
 * The cards a page draws for nodes that are not placed blocks: a reference to a repository file, a repository or
 * another doc as a typed card (`TypedNodeView`), a question the agent asked (`QuestionNodeView`, the card to answer),
 * a table of decisions (`DecisionsNodeView`), and the decorations of an answered question (where the pick came
 * from, and "Change"). `pageViews` (`page-views.svelte.ts`) puts them in the editor.
 */
import type { Node as PmNode } from "@tiptap/pm/model";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "@tiptap/pm/view";
import { mount, unmount } from "svelte";
import { decisionsAttrs, decisionsOf, questionAttrs, questionOf, referenceOf, type DecisionRow } from "@yard/shared/doc";
import { DecisionsBlock, DocAnswered, DocQuestion as DocQuestionCard, type DocEmbedData } from "@yard/shared/ui";
import { relativeTime } from "#lib/workspace/time.ts";
import EmbedView from "./EmbedView.svelte";
import type { EditorPage } from "./page-views.svelte.ts";
import type { EditorReferences } from "./reference-shown.ts";

/** The reference kinds a page draws as typed cards when the host describes them (`EditorPage.card`). */
const TYPED_KINDS: readonly string[] = ["code", "repo", "doc", "canvas", "research"];
export const isTyped = (node: PmNode) => TYPED_KINDS.includes(String(node.attrs.kind)) && referenceOf(node) !== null;
/** A canvas (or an investigation's tab) on a line of its own: a row that expands into its quick view. */
export const isCanvas = (node: PmNode) => (node.attrs.kind === "canvas" || node.attrs.kind === "research") && referenceOf(node) !== null;

/** A repository file, a repository or another doc on a line of its own: a typed card, opened through the editor's references. */
export class TypedNodeView implements NodeView {
	readonly dom: HTMLElement;
	#node = $state.raw<PmNode | null>(null);
	#props = $state<{ data: DocEmbedData; size: "full"; onopen?: () => void }>({ data: { id: "", kind: "missing", icon: "file", label: "", title: "" }, size: "full" });
	readonly #view: Record<string, unknown>;
	readonly #stop: () => void;

	constructor(node: PmNode, host: () => EditorPage | null, references: () => EditorReferences | null) {
		this.#node = node;
		this.dom = document.createElement("div");
		this.dom.className = "doc-embed";
		this.dom.contentEditable = "false";
		const draw = () => {
			const ref = referenceOf(this.#node!);
			if (!ref) return;
			this.#props.data = host()?.card?.(ref) ?? { id: ref.target, kind: "missing", icon: "file", label: "Reference", title: ref.title || ref.target };
			const refs = references();
			this.#props.onopen = refs ? () => refs.open(ref) : undefined;
			this.dom.dataset.reference = ref.kind;
			this.dom.dataset.target = ref.target;
		};
		draw();
		this.#view = mount(EmbedView, { target: this.dom, props: this.#props });
		this.#stop = $effect.root(() => {
			$effect(draw);
		});
	}

	update(node: PmNode): boolean {
		if (node.type.name !== "reference" || !isTyped(node) || isCanvas(node)) return false;
		this.#node = node;
		return true;
	}

	stopEvent(event: Event): boolean {
		return event.type === "click";
	}

	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		this.#stop();
		void unmount(this.#view);
	}
}

/** A question the agent asked in the doc: picking an option writes the pick in its place and tells the host. */
export class QuestionNodeView implements NodeView {
	readonly dom: HTMLElement;
	#node = $state.raw<PmNode | null>(null);
	#props = $state<{ data: { question: string; of: string; options: { label: string; hint: string }[] }; from: string; disabled: boolean; onpick: (answer: string) => void }>({
		data: { question: "", of: "", options: [] },
		from: "",
		disabled: true,
		onpick: () => {},
	});
	readonly #view: Record<string, unknown>;
	readonly #stop: () => void;

	constructor(node: PmNode, view: EditorView, getPos: () => number | undefined, host: () => EditorPage | null) {
		this.#node = node;
		this.dom = document.createElement("div");
		this.dom.className = "doc-embed";
		this.dom.contentEditable = "false";
		this.#props.onpick = (answer) => {
			const pos = getPos();
			const current = pos === undefined ? null : view.state.doc.nodeAt(pos);
			const question = current?.type.name === "question" ? questionOf(current.attrs) : null;
			if (pos === undefined || !current || !question || !view.editable) return;
			const schema = view.state.schema;
			const mark = schema.marks.answered!.create({ ...questionAttrs(question), at: new Date().toISOString() });
			view.dispatch(view.state.tr.replaceWith(pos, pos + current.nodeSize, schema.nodes.paragraph!.create(null, schema.text(answer, [mark]))));
			host()?.answered?.(question, answer);
		};
		const draw = () => {
			const question = questionOf(this.#node!.attrs);
			// One someone tampered with is shown as its words, and cannot be answered.
			this.#props.data = question ?? { question: String(this.#node!.attrs.question || "A question that cannot be read"), of: "", options: [] };
			this.#props.from = question ? (host()?.chatName?.(question.chat) ?? "the doc's chat") : "";
			this.#props.disabled = !question || !view.editable;
			this.dom.dataset.question = question?.id ?? "";
		};
		draw();
		this.#view = mount(DocQuestionCard, { target: this.dom, props: this.#props });
		this.#stop = $effect.root(() => {
			$effect(draw);
		});
	}

	update(node: PmNode): boolean {
		if (node.type.name !== "question") return false;
		this.#node = node;
		return true;
	}

	// Its options, field and buttons are its own: the editor neither selects nor types into it.
	stopEvent(event: Event): boolean {
		return !(event.type === "dragstart" || event.type === "drop");
	}

	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		this.#stop();
		void unmount(this.#view);
	}
}

/**
 * A table of decisions (`decisions.ts`): its rows are edited in place, and each edit (a cell left, a state picked, a
 * row added or removed) writes the node's `rows` in one transaction.
 */
export class DecisionsNodeView implements NodeView {
	readonly dom: HTMLElement;
	#node = $state.raw<PmNode | null>(null);
	#editable = $state(false);
	#props = $state<{ rows: DecisionRow[]; editable: boolean; onchange: (rows: DecisionRow[]) => void }>({ rows: [], editable: false, onchange: () => {} });
	readonly #view: Record<string, unknown>;
	readonly #stop: () => void;
	readonly #watch: MutationObserver;

	constructor(node: PmNode, view: EditorView, getPos: () => number | undefined) {
		this.#node = node;
		this.#editable = view.editable;
		this.dom = document.createElement("div");
		this.dom.className = "doc-embed";
		this.dom.contentEditable = "false";
		this.#props.onchange = (rows) => {
			const pos = getPos();
			const current = pos === undefined ? null : view.state.doc.nodeAt(pos);
			if (pos === undefined || current?.type.name !== "decisions" || !view.editable) return;
			view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, decisionsAttrs(rows)));
		};
		const draw = () => {
			const rows = decisionsOf(this.#node!.attrs);
			// Rows someone tampered with are not drawn as a table to edit: the Markdown keeps them as a code block.
			this.#props.rows = rows ?? [];
			this.#props.editable = !!rows && this.#editable;
		};
		draw();
		this.#view = mount(DecisionsBlock, { target: this.dom, props: this.#props });
		this.#stop = $effect.root(() => {
			$effect(draw);
		});
		// The editor turns editing on and off without redrawing its nodes: follow its own attribute.
		this.#watch = new MutationObserver(() => (this.#editable = view.editable));
		this.#watch.observe(view.dom, { attributes: true, attributeFilter: ["contenteditable"] });
	}

	update(node: PmNode): boolean {
		if (node.type.name !== "decisions") return false;
		this.#node = node;
		return true;
	}

	// Its cells, state menu and buttons are its own: the editor neither selects nor types into it.
	stopEvent(event: Event): boolean {
		return !(event.type === "dragstart" || event.type === "drop");
	}

	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		this.#watch.disconnect();
		this.#stop();
		void unmount(this.#view);
	}
}

/** The `answered` mark a top-level paragraph is a pick of: on its first text, with the question it keeps. */
function answeredMark(node: PmNode) {
	if (node.type.name !== "paragraph" || !node.firstChild) return null;
	const mark = node.firstChild.marks.find((m) => m.type.name === "answered");
	return mark && questionOf(mark.attrs) ? mark : null;
}

/** A pick written into the page: a bar at its left, and under it where it came from, when, and "Change". */
export function answeredDecorations(doc: PmNode, page: () => EditorPage | null): DecorationSet {
	const found: Decoration[] = [];
	doc.forEach((node, offset) => {
		const mark = answeredMark(node);
		if (!mark) return;
		const at = String(mark.attrs.at ?? "");
		found.push(Decoration.node(offset, offset + node.nodeSize, { class: "doc-answered" }));
		found.push(
			Decoration.widget(
				offset + node.nodeSize - 1,
				(view, getPos) => {
					const dom = document.createElement("span");
					dom.className = "doc-answered-note";
					const change = () => {
						const pos = getPos();
						if (pos === undefined || !view.editable) return;
						const resolved = view.state.doc.resolve(pos);
						const from = resolved.before(1);
						const paragraph = view.state.doc.nodeAt(from);
						const kept = paragraph ? answeredMark(paragraph) : null;
						const question = kept ? questionOf(kept.attrs) : null;
						if (!paragraph || !question) return;
						view.dispatch(view.state.tr.replaceWith(from, from + paragraph.nodeSize, view.state.schema.nodes.question!.create(questionAttrs(question))));
					};
					const shown = mount(DocAnswered, { target: dom, props: { age: relativeTime(at), onchange: view.editable && page() ? change : undefined } });
					(dom as HTMLElement & { unmountAnswered?: () => void }).unmountAnswered = () => void unmount(shown);
					return dom;
				},
				{
					side: 1,
					key: `answered:${String(mark.attrs.id)}:${at}`,
					ignoreSelection: true,
					stopEvent: () => true,
					destroy: (dom) => (dom as HTMLElement & { unmountAnswered?: () => void }).unmountAnswered?.(),
				},
			),
		);
	});
	return DecorationSet.create(doc, found);
}
