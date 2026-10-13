/**
 * How a doc of a board draws the blocks placed in it: an embed (a `reference` of kind `block`) as the block itself
 * (`EmbedView`), and a `cards` node as a frame of them that wraps (`CardsView`). The nodes hold only block ids
 * (`@yard/shared/doc` schema); what they show is looked up on the board each time it changes.
 */
import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection, Plugin, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView, NodeView } from "@tiptap/pm/view";
import { mount, unmount } from "svelte";
import { BLOCK_DRAG_TYPE, type DocEmbedData } from "@yard/shared/ui";
import type { EditorFiles } from "./attachments.svelte.ts";
import CardsView from "./CardsView.svelte";
import EmbedView from "./EmbedView.svelte";
import { ReferenceNodeView, type EditorReferences } from "./references.svelte.ts";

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
}

const isEmbed = (node: PmNode) => node.type.name === "reference" && node.attrs.kind === "block" && typeof node.attrs.target === "string";

class EmbedNodeView implements NodeView {
	readonly dom: HTMLElement;
	#node = $state.raw<PmNode | null>(null);
	#props = $state<{ data: DocEmbedData; size: "card" | "full"; onopen?: () => void; ondropscreen?: (id: string) => void }>({ data: { id: "", kind: "missing", icon: "file", label: "", title: "" }, size: "full" });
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
			this.#props.data = page?.embed(id) ?? { id, kind: "missing", icon: "file", label: "Block", title: String(this.#node!.attrs.title || "Not on this board") };
			this.#props.onopen = page ? () => page.open(id) : undefined;
			this.#props.ondropscreen = page?.dropScreen ? (screen: string) => page.dropScreen!(id, screen) : undefined;
			this.dom.dataset.embed = id;
		};
		draw();
		this.#view = mount(EmbedView, { target: this.dom, props: this.#props });
		this.#stop = $effect.root(() => {
			$effect(draw);
		});
	}

	/** A card of a Cards block, or a block on its own: as the page has it now. */
	#place(): void {
		const inCards = !!this.dom.parentElement?.closest(".doc-cards-grid");
		this.dom.className = inCards ? "doc-card" : "doc-embed";
		this.#props.size = inCards ? "card" : "full";
	}

	#dragCards(view: EditorView, getPos: () => number | undefined, host: () => EditorPage | null): void {
		const dom = this.dom;
		dom.addEventListener("pointerdown", (down) => {
			if (!dom.classList.contains("doc-card") || down.button !== 0 || (down.target as HTMLElement).closest("button, a, input")) return;
			const start = { x: down.clientX, y: down.clientY };
			let dragging = false;
			let target: { card: HTMLElement; after: boolean } | null = null;
			const cards = dom.closest(".doc-cards");
			const mark = (next: typeof target) => {
				target?.card.classList.remove("doc-card-drop-before", "doc-card-drop-after");
				target = next;
				target?.card.classList.add(target.after ? "doc-card-drop-after" : "doc-card-drop-before");
			};
			const move = (event: PointerEvent) => {
				if (!dragging && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return;
				if (!dragging) {
					dragging = true;
					dom.classList.add("doc-card-dragging");
				}
				event.preventDefault();
				const over = (document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null)?.closest<HTMLElement>(".doc-card");
				if (!over || over === dom || over.closest(".doc-cards") !== cards) return mark(null);
				const rect = over.getBoundingClientRect();
				mark({ card: over, after: event.clientX > rect.left + rect.width / 2 });
			};
			const up = () => {
				window.removeEventListener("pointermove", move);
				window.removeEventListener("pointerup", up);
				window.removeEventListener("pointercancel", up);
				dom.classList.remove("doc-card-dragging");
				const at = target;
				mark(null);
				if (!dragging || !at || !cards) return;
				const items = [...cards.querySelectorAll<HTMLElement>(":scope > .doc-cards-grid > .doc-card")];
				const index = items.indexOf(at.card) + (at.after ? 1 : 0);
				const pos = getPos();
				const page = host();
				if (pos === undefined || !page?.placeInCards) return;
				page.placeInCards([String(this.#node!.attrs.target)], view.state.doc.resolve(pos).index(0), index);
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
						handleDrop: (_view, event) => [...((event as DragEvent).dataTransfer?.types ?? [])].includes(BLOCK_DRAG_TYPE),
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
							reference: (node, view, getPos) => (isEmbed(node) ? new EmbedNodeView(node, view, getPos as () => number | undefined, page) : new ReferenceNodeView(node, references, files, false)),
							cards: (node) => new CardsNodeView(node),
						},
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
