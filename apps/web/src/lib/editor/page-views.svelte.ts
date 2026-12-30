/**
 * How a doc of a board draws the blocks placed in it: an embed (a `reference` of kind `block`) as the block itself
 * (`EmbedView`), and a `cards` node as a frame of them that wraps (`CardsView`). The nodes hold only block ids
 * (`@yard/shared/doc` schema); what they show is looked up on the board each time it changes. A reference to a
 * repository file, a repository or another doc reads as a typed card too. A question the agent asked in the doc is a
 * card to answer (`DocQuestion`); the pick is written in its place, marked `answered`, with "Change" under it.
 */
import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection, Plugin, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "@tiptap/pm/view";
import { mount, unmount, untrack } from "svelte";
import { decisionsAttrs, decisionsOf, moveIntoCards, questionAttrs, questionOf, referenceOf, type DecisionRow, type DocQuestion, type Reference } from "@yard/shared/doc";
import { DecisionsBlock, dragKinds, DocAnswered, DocQuestion as DocQuestionCard, type DocEmbedData, type DragItem } from "@yard/shared/ui";
import { relativeTime } from "#lib/workspace/time.ts";
import type { EditorFiles } from "./attachments.svelte.ts";
import type { CanvasPreviewState } from "#lib/canvas/canvas-preview.svelte.ts";
import type { RegisteredView } from "#lib/views/registry.svelte.ts";
import CanvasEmbedView from "./CanvasEmbedView.svelte";
import CardsView from "./CardsView.svelte";
import RefGroupView from "./RefGroupView.svelte";
import EmbedView from "./EmbedView.svelte";
import { ReferenceNodeView } from "./references.svelte.ts";
import type { EditorReferences } from "./reference-shown.ts";

/** What a top-level node of a page is, for its tick box. */
export interface PageNodeInfo {
	/** The node's type: `paragraph`, `heading`, `reference`, `cards`… */
	type: string;
	/** The heading's text, for a heading. */
	heading?: string;
	/** The blocks an embed or a Cards block places. */
	blockIds?: string[];
}

/** What a page editor needs from the board. */
export interface EditorPage {
	/** What a block placed in the page shows right now. Read inside an effect: the card follows the block. */
	embed(blockId: string): DocEmbedData;
	/** A placed block was opened. */
	open(blockId: string): void;
	/** A prototype's screen was marked not kept from its embed. */
	dropScreen?(blockId: string, screenId: string): void;
	/** A tick box per top-level node: whether it is ticked (read reactively) and what a click does. */
	ticked(node: PageNodeInfo, section: string): boolean;
	tick(node: PageNodeInfo, section: string): void;
	/** Files dropped or pasted into the page, to go into Uploads and be placed at this top-level index. */
	files?(files: File[], index: number): void;
	/** Blocks dragged in from the side nav (their ids), to be placed at this top-level index. */
	place?(blockIds: string[], index: number): void;
	/** Blocks dragged into a Cards block (at the Cards block's top-level index), before the card at `at`. */
	placeInCards?(blockIds: string[], cardsIndex: number, at: number): void;
	/** Files dropped on a Cards block, or pasted while it or one of its cards is selected: into Uploads, and placed among its cards before the card at `at`. */
	filesIntoCards?(files: File[], cardsIndex: number, at: number): void;
	/**
	 * What a reference on a line of its own that is not a placed block shows as a typed card (a repository file, a
	 * repository, another doc). Read inside an effect, like `embed`: the card follows what it points at.
	 */
	card?(ref: Reference): DocEmbedData;
	/** A quick view of a canvas placed in the page (`[[canvas:…]]`, `[[research:…]]`), made when it is expanded. */
	canvasPreview?(sheetId: string): CanvasPreviewState;
	/** A quick view counted a canvas's blocks: its row can say so. */
	canvasSeen?(sheetId: string, blocks: number): void;
	/** What the chat a question came from is called. Read inside an effect. */
	chatName?(chatId: string): string;
	/** A store entity (a chart, a task, a mod's kind) was dropped in as a live view block: record the doc as a place it is used. */
	entityPlaced?(key: string, label: string): void;
	/** Why a dragged object cannot be referenced in this page (a doc in itself), or null. */
	refuse?(item: DragItem): string | null;
	/** The directory name references use for a repository. */
	repoSlug?(repoId: string): string | undefined;
	/** The document the page is kept in (null: the workspace's own). A block of another document dropped in is a link card, not a placement. */
	sheetId?(): string | null;
	/** A message for the person (a drop that was refused). */
	notice?(message: string): void;
	/** A question the agent asked in the doc was answered: the pick is written in its place already. */
	answered?(question: DocQuestion, answer: string): void;
	/** Mods' views for docs (the `doc.block` slot), offered under Blocks. Read reactively. */
	blockViews?(): RegisteredView[];
}

/** A reference inside a group of them is a compact row. */
const inGroup = (view: EditorView, getPos: () => number | undefined): boolean => {
	const pos = getPos();
	return pos !== undefined && view.state.doc.resolve(pos).parent.type.name === "refgroup";
};
const isEmbed = (node: PmNode) => node.type.name === "reference" && node.attrs.kind === "block" && typeof node.attrs.target === "string";

class EmbedNodeView implements NodeView {
	readonly dom: HTMLElement;
	#node = $state.raw<PmNode | null>(null);
	#props = $state<{ data: DocEmbedData; size: "card" | "full"; onopen?: () => void; ondropscreen?: (id: string) => void; collapsed?: boolean; ontoggle?: (collapsed: boolean) => void }>({ data: { id: "", kind: "missing", icon: "file", label: "", title: "" }, size: "full" });
	readonly #view: Record<string, unknown>;
	readonly #stop: () => void;

	constructor(node: PmNode, view: EditorView, getPos: () => number | undefined, host: () => EditorPage | null) {
		this.#node = node;
		const pos = getPos();
		const inCards = pos !== undefined && view.state.doc.resolve(pos).parent.type.name === "cards";
		this.dom = document.createElement("div");
		this.dom.className = inCards ? "doc-card" : "doc-embed";
		this.dom.contentEditable = "false";
		// A card is dragged to another place among its cards with the pointer (the browser's own drag does not start
		// inside the editable page, and does not exist on touch screens).
		this.#dragCards(view, getPos, host);
		// Made inside a Cards block that is itself new, its place is not known yet: it is read from where it was put.
		queueMicrotask(() => this.#place());
		const draw = () => {
			const id = String(this.#node!.attrs.target);
			const page = host();
			this.#props.data = page?.embed(id) ?? { id, kind: "missing", icon: "file", label: "Block", title: String(this.#node!.attrs.title || "Not in this workspace") };
			this.#props.onopen = page ? () => page.open(id) : undefined;
			this.#props.ondropscreen = page?.dropScreen ? (screen: string) => page.dropScreen!(id, screen) : undefined;
			this.dom.dataset.embed = id;
			this.#props.collapsed = this.#props.size === "full" && !!this.#node!.attrs.collapsed;
			this.#props.ontoggle = view.editable && this.#props.size === "full" ? (collapsed: boolean) => this.#toggle(view, getPos, collapsed) : undefined;
		};
		draw();
		this.#view = mount(EmbedView, { target: this.dom, props: this.#props });
		this.#stop = $effect.root(() => {
			$effect(draw);
		});
	}

	/** Folds or unfolds the embed: written on the node, so it persists and syncs with the doc. */
	#toggle(view: EditorView, getPos: () => number | undefined, collapsed: boolean): void {
		const pos = getPos();
		if (pos === undefined) return;
		view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...view.state.doc.nodeAt(pos)!.attrs, collapsed }));
	}

	/** A card of a Cards block, or a block on its own: as the page has it now. */
	#place(): void {
		const inCards = !!this.dom.parentElement?.closest(".doc-cards-grid");
		// Toggled, not set: ProseMirror marks the chosen block with a class of its own.
		this.dom.classList.toggle("doc-card", inCards);
		this.dom.classList.toggle("doc-embed", !inCards);
		this.#props.size = inCards ? "card" : "full";
	}

	/**
	 * A placed block dragged with the pointer: a card to another place among its cards, or a card or a block on its own
	 * into a Cards block (any of the page's). A press that does not travel selects it, so what is pasted next goes there.
	 */
	#dragCards(view: EditorView, getPos: () => number | undefined, host: () => EditorPage | null): void {
		const dom = this.dom;
		dom.addEventListener("pointerdown", (down) => {
			if (down.button !== 0 || !view.editable) return;
			const card = dom.classList.contains("doc-card");
			// A card's buttons and links are its own; a block on its own may be picked up anywhere (its picture is a button).
			if ((down.target as HTMLElement).closest(card ? "button, a, input" : "a, input, [data-drop-screen]")) return;
			const start = { x: down.clientX, y: down.clientY };
			let dragging = false;
			let target: { cards: HTMLElement; card: HTMLElement | null; after: boolean } | null = null;
			const own = dom.closest(".doc-cards");
			const mark = (next: typeof target) => {
				target?.card?.classList.remove("doc-card-drop-before", "doc-card-drop-after");
				target?.cards.classList.remove("doc-cards-drop");
				target = next;
				if (!target) return;
				if (target.card) target.card.classList.add(target.after ? "doc-card-drop-after" : "doc-card-drop-before");
				else target.cards.classList.add("doc-cards-drop");
			};
			const move = (event: PointerEvent) => {
				if (!dragging && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return;
				if (!dragging) {
					dragging = true;
					dom.classList.add("doc-card-dragging");
				}
				event.preventDefault();
				const under = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
				const cards = under?.closest<HTMLElement>(".doc-cards");
				if (!cards || !view.dom.contains(cards)) return mark(null);
				const over = under?.closest<HTMLElement>(".doc-card");
				if (over === dom) return mark(null);
				if (!over || over.closest(".doc-cards") !== cards) return mark(cards === own ? null : { cards, card: null, after: true });
				const rect = over.getBoundingClientRect();
				mark({ cards, card: over, after: event.clientX > rect.left + rect.width / 2 });
			};
			const up = () => {
				window.removeEventListener("pointermove", move);
				window.removeEventListener("pointerup", up);
				window.removeEventListener("pointercancel", up);
				dom.classList.remove("doc-card-dragging");
				const at = target;
				mark(null);
				const pos = getPos();
				if (!dragging) {
					if (pos === undefined) return;
					view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
					view.focus();
					return;
				}
				// The press that carried the block is not also a click on what it was let go over (its picture opens).
				const swallow = (click: MouseEvent) => {
					click.preventDefault();
					click.stopPropagation();
				};
				window.addEventListener("click", swallow, { capture: true, once: true });
				setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
				if (!at || pos === undefined) return;
				const items = [...at.cards.querySelectorAll<HTMLElement>(":scope > .doc-cards-grid > .doc-card")];
				const index = at.card ? items.indexOf(at.card) + (at.after ? 1 : 0) : items.length;
				if (at.cards === own) {
					const page = host();
					if (page?.placeInCards) page.placeInCards([String(this.#node!.attrs.target)], view.state.doc.resolve(pos).index(0), index);
					return;
				}
				const cardsPos = cardsPosOf(view, at.cards);
				const change = cardsPos === null ? null : moveIntoCards(view.state.doc, pos, cardsPos, index);
				if (!change) return;
				const tr = view.state.tr;
				for (const step of change.tr.steps) tr.step(step);
				if (change.pos >= 0) tr.setSelection(NodeSelection.create(tr.doc, change.pos));
				view.dispatch(tr);
			};
			window.addEventListener("pointermove", move);
			window.addEventListener("pointerup", up);
			window.addEventListener("pointercancel", up);
		});
	}

	update(node: PmNode): boolean {
		if (!isEmbed(node)) return false;
		this.#node = node;
		this.#place();
		this.#props.collapsed = this.#props.size === "full" && !!node.attrs.collapsed;
		return true;
	}

	stopEvent(event: Event): boolean {
		return event.type === "click" || event.type === "mousedown" || event.type === "pointerdown" || event.type === "dragstart";
	}

	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		this.#stop();
		void unmount(this.#view);
	}
}

/** The reference kinds a page draws as typed cards when the host describes them (`EditorPage.card`). */
const TYPED_KINDS: readonly string[] = ["code", "repo", "doc", "canvas", "research"];
const isTyped = (node: PmNode) => TYPED_KINDS.includes(String(node.attrs.kind)) && referenceOf(node) !== null;
/** A canvas (or an investigation's tab) on a line of its own: a row that expands into its quick view. */
const isCanvas = (node: PmNode) => (node.attrs.kind === "canvas" || node.attrs.kind === "research") && referenceOf(node) !== null;

/**
 * A canvas placed in a doc: one row (`expanded` off, as it is put in), its quick view in place, or full screen. Whether
 * it is expanded is kept on the node, so it syncs with the doc and survives a reload.
 */
class CanvasNodeView implements NodeView {
	readonly dom: HTMLElement;
	#node = $state.raw<PmNode | null>(null);
	#props = $state<{ data: DocEmbedData; onopen?: () => void; collapsed: boolean; ontoggle?: (collapsed: boolean) => void; full: boolean; onfull?: (full: boolean) => void; view: CanvasPreviewState | null; oncount?: (count: number) => void }>({
		data: { id: "", kind: "missing", icon: "layout-grid", label: "", title: "" },
		collapsed: true,
		full: false,
		view: null,
	});
	/** Makes a quick view of the canvas; none where the canvas cannot be shown (a missing one). */
	#preview: (() => CanvasPreviewState) | undefined;
	#canPreview = $state(false);
	/** The canvas whose quick view is needed: expanded in place, or folded but shown full screen. */
	readonly #shownId = $derived.by(() => {
		const props = this.#props;
		return this.#canPreview && props.data.kind === "canvas" && (!props.collapsed || props.full) ? props.data.id : null;
	});
	readonly #view: Record<string, unknown>;
	readonly #stop: () => void;

	constructor(node: PmNode, view: EditorView, getPos: () => number | undefined, host: () => EditorPage | null, references: () => EditorReferences | null) {
		this.#node = node;
		this.dom = document.createElement("div");
		this.dom.className = "doc-embed";
		this.dom.contentEditable = "false";
		const draw = () => {
			const ref = referenceOf(this.#node!);
			if (!ref) return;
			const page = host();
			const data = page?.card?.(ref) ?? { id: ref.target, kind: "missing", icon: "layout-grid", label: "Canvas", tag: "Canvas", title: ref.title || "Canvas", meta: "Not available" };
			this.#props.data = data;
			const refs = references();
			this.#props.onopen = refs && data.kind !== "missing" ? () => refs.open(ref) : undefined;
			this.#props.collapsed = !this.#node!.attrs.expanded;
			// Folding is the doc's: only someone who may write it does it. The quick view is anyone's.
			this.#props.ontoggle = view.editable && data.kind !== "missing" ? (collapsed: boolean) => this.#toggle(view, getPos, collapsed) : undefined;
			this.#preview = page?.canvasPreview && data.kind !== "missing" ? () => page.canvasPreview!(ref.target) : undefined;
			this.#canPreview = !!this.#preview;
			this.#props.onfull = this.#preview && data.kind === "canvas" ? (full: boolean) => void (this.#props.full = full) : undefined;
			this.#props.oncount = page?.canvasSeen ? (count: number) => page.canvasSeen!(ref.target, count) : undefined;
			this.dom.dataset.reference = ref.kind;
			this.dom.dataset.target = ref.target;
		};
		draw();
		this.#view = mount(CanvasEmbedView, { target: this.dom, props: this.#props });
		this.#stop = $effect.root(() => {
			$effect(draw);
			// One quick view per canvas while it is shown: the node redraws often, the view is not made again for that.
			$effect(() => {
				if (!this.#shownId) return;
				const made = untrack(() => this.#preview?.());
				if (!made) return;
				this.#props.view = made;
				return () => {
					made.destroy();
					if (this.#props.view === made) this.#props.view = null;
				};
			});
		});
	}

	#toggle(view: EditorView, getPos: () => number | undefined, collapsed: boolean): void {
		const pos = getPos();
		if (pos === undefined) return;
		view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...view.state.doc.nodeAt(pos)!.attrs, expanded: !collapsed }));
	}

	update(node: PmNode): boolean {
		if (node.type.name !== "reference" || !isCanvas(node)) return false;
		this.#node = node;
		return true;
	}

	// Its buttons and its quick view (which pans) are its own: the editor neither selects nor drags from it.
	stopEvent(event: Event): boolean {
		return event.type === "click" || event.type === "mousedown" || event.type === "pointerdown" || event.type === "dragstart" || event.type.startsWith("pointer");
	}

	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		this.#stop();
		void unmount(this.#view);
	}
}

/** A repository file, a repository or another doc on a line of its own: a typed card, opened through the editor's references. */
class TypedNodeView implements NodeView {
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
class QuestionNodeView implements NodeView {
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
class DecisionsNodeView implements NodeView {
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
function answeredDecorations(doc: PmNode, page: () => EditorPage | null): DecorationSet {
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

/** Where the Cards block drawn as `element` is in the page, or null. */
export function cardsPosOf(view: EditorView, element: Element): number | null {
	let found: number | null = null;
	view.state.doc.forEach((node, offset) => {
		if (node.type.name === "cards" && view.nodeDOM(offset) === element) found = offset;
	});
	return found;
}

/** A group of references (the context box dropped as one): its head, then the references as rows. */
class RefGroupNodeView implements NodeView {
	readonly dom: HTMLElement;
	readonly contentDOM: HTMLElement;
	#node: PmNode;
	#props = $state<{ title: string; count: number; onexpand?: () => void; onopenall?: () => void }>({ title: "Context", count: 0 });
	readonly #head: Record<string, unknown>;

	constructor(node: PmNode, view: EditorView, getPos: () => number | undefined, references: () => EditorReferences | null) {
		this.#node = node;
		this.dom = document.createElement("div");
		this.dom.className = "doc-refgroup";
		this.dom.dataset.refgroup = "";
		const head = document.createElement("div");
		head.contentEditable = "false";
		this.dom.append(head);
		this.contentDOM = document.createElement("div");
		this.contentDOM.className = "doc-refgroup-rows";
		this.dom.append(this.contentDOM);
		this.#props.onexpand = view.editable
			? () => {
					const pos = getPos();
					if (pos === undefined) return;
					// The group gives way to its references, each a card of its own, where it was.
					view.dispatch(view.state.tr.replaceWith(pos, pos + this.#node.nodeSize, this.#node.content));
				}
			: undefined;
		this.#props.onopenall = () => void this.#openAll(references);
		this.#draw();
		this.#head = mount(RefGroupView, { target: head, props: this.#props });
	}

	#draw(): void {
		this.#props.title = String(this.#node.attrs.title || "Context");
		this.#props.count = this.#node.childCount;
	}

	/** Opens each reference in turn: every one becomes a tab, the last stays on screen. */
	async #openAll(references: () => EditorReferences | null): Promise<void> {
		const refs = references();
		if (!refs) return;
		const all: Reference[] = [];
		this.#node.forEach((child) => {
			const ref = referenceOf(child);
			if (ref) all.push(ref);
		});
		for (const ref of all) {
			refs.open(ref);
			await new Promise((done) => setTimeout(done, 120));
		}
	}

	update(node: PmNode): boolean {
		if (node.type.name !== "refgroup") return false;
		this.#node = node;
		this.#draw();
		return true;
	}

	// The head is not the editor's; the references inside are.
	ignoreMutation(mutation: MutationRecord | { type: "selection"; target: Node }): boolean {
		return mutation.type !== "selection" && !this.contentDOM.contains(mutation.target);
	}

	destroy(): void {
		void unmount(this.#head);
	}
}

class CardsNodeView implements NodeView {
	readonly dom: HTMLElement;
	readonly contentDOM: HTMLElement;
	#props = $state({ count: 0 });
	readonly #head: Record<string, unknown>;

	constructor(node: PmNode) {
		this.dom = document.createElement("div");
		this.dom.className = "doc-cards";
		this.dom.dataset.cards = "";
		const head = document.createElement("div");
		head.contentEditable = "false";
		this.dom.append(head);
		this.contentDOM = document.createElement("div");
		this.contentDOM.className = "doc-cards-grid";
		this.dom.append(this.contentDOM);
		this.#props.count = node.childCount;
		this.#head = mount(CardsView, { target: head, props: this.#props });
	}

	update(node: PmNode): boolean {
		if (node.type.name !== "cards") return false;
		this.#props.count = node.childCount;
		return true;
	}

	// The header is not the editor's; the cards inside are.
	ignoreMutation(mutation: MutationRecord | { type: "selection"; target: Node }): boolean {
		return mutation.type !== "selection" && !this.contentDOM.contains(mutation.target);
	}

	destroy(): void {
		void unmount(this.#head);
	}
}

/**
 * The top-level block a selection on a placed block stands in: an embed selected, or anything inside a Cards block.
 * Null when the selection is in text.
 */
function placedAround(state: EditorState): { pos: number; node: PmNode } | null {
	const sel = state.selection;
	const start = sel.$from;
	if (sel instanceof NodeSelection && sel.node.type.name !== "paragraph" && start.depth === 0 && (isEmbed(sel.node) || sel.node.type.name === "cards")) return { pos: sel.from, node: sel.node };
	for (let depth = start.depth; depth >= 1; depth--) {
		if (start.node(depth).type.name === "cards") return { pos: start.before(1), node: start.node(1) };
	}
	if (sel instanceof NodeSelection && start.parent.type.name === "cards") return { pos: start.before(start.depth), node: start.node(start.depth) };
	return null;
}

/**
 * The Cards block a selection is on, for files pasted there: its top-level index, and where among its cards they go
 * (after the selected card, else at the end). Null when the selection is not on a Cards block or a card of one.
 */
export function cardsAround(state: EditorState): { index: number; at: number } | null {
	const sel = state.selection;
	const from = sel.$from;
	if (sel instanceof NodeSelection && from.depth === 0 && sel.node.type.name === "cards") return { index: from.index(0), at: sel.node.childCount };
	if (sel instanceof NodeSelection && from.depth === 1 && from.parent.type.name === "cards") return { index: from.index(0), at: from.index(1) + 1 };
	for (let depth = from.depth; depth >= 1; depth--) {
		if (from.node(depth).type.name === "cards") return { index: from.index(0), at: from.node(depth).childCount };
	}
	return null;
}

/** A new line after a placed block, with the caret in it (and `text` typed there). */
function lineAfter(state: EditorState, at: { pos: number; node: PmNode }, text = ""): Transaction {
	const paragraph = state.schema.nodes.paragraph!;
	const end = at.pos + at.node.nodeSize;
	const next = state.doc.nodeAt(end);
	const tr = state.tr;
	let caret: number;
	if (next?.type === paragraph && next.content.size === 0) caret = end + 1;
	else {
		tr.insert(end, paragraph.create());
		caret = end + 1;
	}
	tr.setSelection(TextSelection.create(tr.doc, caret));
	if (text) tr.insertText(text);
	return tr.scrollIntoView();
}

/**
 * Keys on a placed block: Enter and typing go to a new line after it, never into it. Left to the editor, Enter on a
 * card would split its Cards block, and a letter typed over a selected card would replace the card.
 */
export const placedKeys = () =>
	Extension.create({
		name: "placedKeys",
		priority: 1100,
		addKeyboardShortcuts() {
			return {
				Enter: () => {
					const at = placedAround(this.editor.state);
					if (!at) return false;
					this.editor.view.dispatch(lineAfter(this.editor.state, at));
					return true;
				},
			};
		},
		addProseMirrorPlugins() {
			return [
				new Plugin({
					props: {
						// A row of the side nav carries its block's id as text too: the page places the block, the editor must not type the id.
						handleDrop: (_view, event) => dragKinds((event as DragEvent).dataTransfer?.types).items,
						handleTextInput: (view, _from, _to, text) => {
							const at = placedAround(view.state);
							if (!at) return false;
							view.dispatch(lineAfter(view.state, at, text));
							return true;
						},
					},
				}),
			];
		},
	});

/**
 * Draws a page's embeds and Cards blocks; other references still draw as reference cards. First among the editor's
 * node views (its priority), so an embed is not drawn as a plain reference.
 */
export const pageViews = (page: () => EditorPage | null, references: () => EditorReferences | null, files: () => EditorFiles | null) =>
	Extension.create({
		name: "pageViews",
		priority: 1000,
		addProseMirrorPlugins() {
			return [
				new Plugin({
					props: {
						nodeViews: {
							reference: (node, view, getPos) =>
								isEmbed(node)
									? new EmbedNodeView(node, view, getPos as () => number | undefined, page)
									: isCanvas(node) && page()?.card
										? new CanvasNodeView(node, view, getPos as () => number | undefined, page, references)
										: isTyped(node) && page()?.card
										? new TypedNodeView(node, page, references)
										: new ReferenceNodeView(node, references, files, inGroup(view, getPos as () => number | undefined)),
							cards: (node) => new CardsNodeView(node),
							refgroup: (node, view, getPos) => new RefGroupNodeView(node, view, getPos as () => number | undefined, references),
							question: (node, view, getPos) => new QuestionNodeView(node, view, getPos as () => number | undefined, page),
							decisions: (node, view, getPos) => new DecisionsNodeView(node, view, getPos as () => number | undefined),
						},
						decorations: (state) => answeredDecorations(state.doc, page),
					},
				}),
			];
		},
	});

/** The top-level nodes of a page with what their tick boxes stand for: the section each is in, by its heading. */
export function pageNodes(doc: PmNode): { index: number; pos: number; info: PageNodeInfo; section: string }[] {
	const out: { index: number; pos: number; info: PageNodeInfo; section: string }[] = [];
	let section = "";
	doc.forEach((node, offset, index) => {
		const type = node.type.name;
		if (type === "heading") section = node.textContent.trim();
		const blockIds = isEmbed(node) ? [String(node.attrs.target)] : type === "cards" ? node.content.content.filter(isEmbed).map((child) => String(child.attrs.target)) : undefined;
		out.push({ index, pos: offset, info: { type, ...(type === "heading" ? { heading: section } : {}), ...(blockIds ? { blockIds } : {}) }, section });
	});
	return out;
}
