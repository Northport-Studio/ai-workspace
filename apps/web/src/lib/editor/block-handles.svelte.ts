/**
 * The blocks of a `RichEditor`: the handle beside each, its menu, dragging blocks within and between editors, a doc's
 * tick boxes, and what is dropped, pasted or uploaded into the text. The editor component makes one and draws it.
 */
import { tick } from "svelte";
import type { Editor } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection, Selection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type * as Y from "yjs";
import { blockAround, blockAt, blockLabel, gapAfter, gapBelow, insertBlocks, kindOf, moveBlock, moveIntoCards, referenceNode, referenceOf, relocate, soleLink, soleMention, stepBlock, tableSize, viewBlockAttrs, viewBlockOf, type BlockChange, type Reference } from "@yard/shared/doc";
import { baseType, carriesItems, CONTEXT_ITEM, docNodeOf, dragKinds, itemOfWorkRef, readDrop, refsOfContext, type DocNodeDraft, type DragItem } from "@yard/shared/ui";
import { attachmentFor, type EditorFiles } from "./attachments.svelte.ts";
import type { BlockDnd, BlockZone, ScreenPoint } from "./block-dnd.svelte.ts";
import { blockAtPoint, firstLineHeight, nearestGap, type BlockBox } from "./block-view.ts";
import type { BlockMenuTarget } from "./BlockMenu.svelte";
import { cardsAround, cardsPosOf, pageNodes, type EditorPage, type PageNodeInfo } from "./page-views.svelte.ts";
import type { EditorReferences } from "./references.svelte.ts";
import { BLOCK_OP, blockMark, carriesFiles } from "./rich-editor-extensions.ts";

/** What the blocks of an editor read from it: its props, its elements and the editor widget. */
export interface EditorHost {
	readonly editor: Editor | null;
	readonly wrapper: HTMLDivElement | undefined;
	readonly grip: HTMLButtonElement | undefined;
	readonly picker: HTMLInputElement | undefined;
	readonly fragment: Y.XmlFragment;
	readonly editable: boolean;
	readonly compact: boolean;
	readonly page: EditorPage | null;
	readonly files: EditorFiles | null;
	readonly references: EditorReferences | null;
	readonly canWrite: boolean;
	readonly canAttach: boolean;
	readonly canReference: boolean;
	readonly showBlocks: boolean;
	/** Room left of the text for the handle (and the "+"). */
	readonly gutter: number;
	readonly gripSize: { w: number; h: number; icon: number };
	readonly drags: BlockDnd;
	onactivate(): void;
	onfilesover(): void;
}

interface Held {
	pos: number;
	node: PmNode;
}

/** A doc's tick box sits between the handle and the text. */
export const TICK = 24;

export class BlockHandles {
	readonly #host: EditorHost;
	/** No hover on this device (a touch screen): the handle follows the caret instead. */
	readonly touch = typeof matchMedia === "function" && matchMedia("(hover: none)").matches;

	/** Where the handle is (px inside the wrapper) and which block it is beside. */
	handle = $state.raw<(Held & { top: number; left: number }) | null>(null);
	/** The block whose menu is open or that is being dragged; the handle stays with it. */
	held = $state.raw<Held | null>(null);
	menuOpen = $state(false);
	/** The dragged block's label, following the pointer (viewport px). */
	ghost = $state.raw<{ x: number; y: number; label: string } | null>(null);
	/** The drop line (px from the wrapper's top). */
	line = $state.raw<{ top: number } | null>(null);
	/** Files on their way into this document. */
	uploads = $state.raw<{ id: number; name: string; progress: number }[]>([]);
	#uploadSeq = 0;
	/** Measured rows of a doc's tick column. */
	tickRows = $state.raw<{ index: number; pos: number; top: number; info: PageNodeInfo; section: string }[]>([]);
	#tickFrame = 0;
	/** Where a card dragged over a Cards block goes: before which card, and the line drawn there (px in the wrapper). */
	cardLine = $state.raw<{ left: number; top: number; height: number } | null>(null);
	/** A Cards block held over with no card to draw the line by (it has none yet): drawn as taking it. */
	#cardsLit: HTMLElement | null = null;

	/** The last place the pointer was over the editor, while it is hovering (typing ends that). */
	pointer: ScreenPoint | null = null;
	#hoverFrame = 0;
	#scrollFrame = 0;
	#press: { id: number; x: number; y: number; dragging: boolean } | null = null;
	/** Where files chosen in the picker go. */
	pickerGap: number | null = null;

	readonly zone: BlockZone;

	constructor(host: EditorHost) {
		this.#host = host;
		const self = this;
		this.zone = {
			get element() {
				return host.wrapper!;
			},
			get fragment() {
				return host.fragment;
			},
			// Without handles (a note shown read-only on the canvas) blocks can still be dropped in, by whoever may write.
			accepts: () => host.canWrite && !!host.editor,
			aim(point) {
				const frame = self.#frameOf();
				const gap = host.editor && frame ? nearestGap(host.editor.view, point.y) : null;
				if (!gap || !frame) return null;
				self.line = { top: (gap.y - frame.top) / frame.scale };
				return gap.pos;
			},
			clear() {
				self.line = null;
			},
			get references() {
				return host.canReference;
			},
			put(gap, nodes) {
				const instance = host.editor;
				if (!instance) return false;
				try {
					// The nodes were made with the shared schema; this editor has its own copy of it.
					return self.apply(insertBlocks(instance.state.doc, gap, nodes.map((node) => instance.schema.nodeFromJSON(node.toJSON()))));
				} catch {
					return false;
				}
			},
		};
	}

	/** The wrapper's place on screen. The canvas may be zoomed, so screen px are not CSS px: `scale` converts. */
	#frameOf(): { left: number; top: number; scale: number } | null {
		const wrapper = this.#host.wrapper;
		if (!wrapper) return null;
		const frame = wrapper.getBoundingClientRect();
		return { left: frame.left, top: frame.top, scale: frame.width / wrapper.offsetWidth || 1 };
	}

	#place(instance: Editor, box: BlockBox): void {
		const frame = this.#frameOf();
		if (!frame) return;
		const { compact, gripSize, gutter, page } = this.#host;
		const first = firstLineHeight(instance.view, box);
		// Blocks of the document and the items of its lists share the margin; a nested item's handle sits beside the item.
		const left = box.depth > 1 ? Math.max(0, (box.rect.left - frame.left) / frame.scale - gripSize.w - (compact ? 0 : 18)) : gutter - gripSize.w - (page ? TICK : 0);
		this.handle = { pos: box.pos, node: box.node, top: (box.rect.top - frame.top + first / 2) / frame.scale - gripSize.h / 2, left };
	}

	/** Puts the handle beside the block under the pointer; on a touch screen, beside the block the caret is in. */
	follow(instance: Editor): void {
		if (!this.#host.showBlocks) {
			this.handle = null;
			return;
		}
		if (this.held) {
			this.#syncHeld(instance);
			return;
		}
		if (this.#host.drags.active) return;
		cancelAnimationFrame(this.#hoverFrame);
		this.#hoverFrame = requestAnimationFrame(() => {
			if (this.held || this.#host.editor !== instance || instance.isDestroyed) return;
			if (this.pointer) {
				const box = blockAtPoint(instance.view, this.pointer.y);
				if (box) this.#place(instance, box);
				else this.handle = null;
			} else if (this.touch && instance.isEditable && instance.isFocused) {
				const block = blockAround(instance.state.doc, instance.state.selection.head);
				const dom = block ? instance.view.nodeDOM(block.pos) : null;
				if (block && dom instanceof HTMLElement) this.#place(instance, { ...block, rect: dom.getBoundingClientRect() });
			} else this.handle = null;
		});
	}

	/** The held block after the document changed: found again, or let go when it is gone. */
	#syncHeld(instance: Editor): void {
		const was = this.held;
		if (!was) return;
		const doc = instance.state.doc;
		const at = was.pos < doc.content.size && doc.nodeAt(was.pos) === was.node ? was : relocate(doc, was);
		if (!at) {
			queueMicrotask(this.release);
			return;
		}
		if (at.pos === was.pos && at.node === was.node) return;
		this.held = { pos: at.pos, node: at.node };
		const mode = blockMark.getState(instance.state)?.mode ?? "menu";
		// Not inside the dispatch that brought the change.
		queueMicrotask(() => {
			const held = this.held;
			if (held && !instance.isDestroyed) instance.view.dispatch(instance.state.tr.setMeta(blockMark, { pos: held.pos, mode }));
		});
	}

	#mark(mode: "menu" | "drag" | null): void {
		const instance = this.#host.editor;
		if (!instance || instance.isDestroyed) return;
		instance.view.dispatch(instance.state.tr.setMeta(blockMark, mode && this.held ? { pos: this.held.pos, mode } : null));
	}

	/** Lets go of the held block: the menu closes, a drag ends without a drop. */
	release = (): void => {
		const dragging = this.#press?.dragging || this.ghost !== null;
		const marked = this.held !== null;
		this.#press = null;
		this.menuOpen = false;
		this.held = null;
		this.ghost = null;
		if (dragging) {
			// Only what this editor started: another one may be in the middle of a drag of its own.
			this.#host.drags.active = false;
			this.#host.drags.clear();
		}
		cancelAnimationFrame(this.#scrollFrame);
		window.removeEventListener("keydown", this.#dragKey, true);
		if (marked) this.#mark(null);
		const editor = this.#host.editor;
		if (editor && !editor.isDestroyed) this.follow(editor);
	};

	/**
	 * Makes a change that came from a block handle, a drop or an upload: one
	 * transaction, so it reaches everyone as one step and undoes as one.
	 * With `select` the caret goes to the block afterwards and, where the text
	 * was not being edited, editing starts (that is where its undo lives).
	 */
	apply(change: BlockChange | null, select = true, caret: "start" | "end" = "start"): boolean {
		const instance = this.#host.editor;
		if (!instance || !change || !this.#host.canWrite) return false;
		const tr = instance.state.tr;
		try {
			for (const step of change.tr.steps) tr.step(step);
		} catch {
			// The document changed between working the change out and making it.
			return false;
		}
		instance.view.dispatch(tr.setMeta(BLOCK_OP, true));
		if (!select) return true;
		if (!this.#host.editable) this.#host.onactivate();
		void tick().then(() => {
			if (instance.isDestroyed || !instance.isEditable) return;
			const doc = instance.state.doc;
			if (change.pos >= 0 && change.pos < doc.content.size) {
				const node = doc.nodeAt(change.pos);
				const selection =
					node && node.isAtom && NodeSelection.isSelectable(node)
						? NodeSelection.create(doc, change.pos)
						: node && caret === "end" && node.isTextblock
							? Selection.near(doc.resolve(change.pos + node.nodeSize - 1), -1)
							: Selection.near(doc.resolve(change.pos + 1), 1);
				instance.view.dispatch(instance.state.tr.setSelection(selection));
			}
			instance.view.focus();
		});
		return true;
	}

	hover = (event: PointerEvent): void => {
		const editor = this.#host.editor;
		if (event.pointerType === "touch" || !editor) return;
		this.pointer = { x: event.clientX, y: event.clientY };
		this.follow(editor);
	};

	unhover = (): void => {
		this.pointer = null;
		if (!this.held && !this.touch) this.handle = null;
	};

	/** Typing: the handle gets out of the way until the pointer moves again. */
	typing = (): void => {
		this.pointer = null;
		if (!this.held && !this.touch) this.handle = null;
	};

	/** "Mod-/": the menu of the block the caret is in. */
	menuKey(instance: Editor): boolean {
		const block = this.#host.showBlocks ? blockAround(instance.state.doc, instance.state.selection.head) : null;
		const dom = block ? instance.view.nodeDOM(block.pos) : null;
		if (!block || !(dom instanceof HTMLElement)) return false;
		this.pointer = null;
		this.#place(instance, { ...block, rect: dom.getBoundingClientRect() });
		this.held = { pos: block.pos, node: block.node };
		this.menuOpen = true;
		this.#mark("menu");
		return true;
	}

	/** "Mod-Shift-ArrowUp/Down": the block the caret is in moves. */
	stepKey(instance: Editor, direction: -1 | 1): boolean {
		const state = instance.state;
		const block = this.#host.showBlocks ? blockAround(state.doc, state.selection.head) : null;
		return !!block && this.apply(stepBlock(state.doc, block.pos, direction));
	}

	// ── A doc: a tick box beside each top-level block, and what is dragged in from the side ──

	measureTicks(instance: Editor): void {
		if (!this.#host.page) return;
		cancelAnimationFrame(this.#tickFrame);
		this.#tickFrame = requestAnimationFrame(() => {
			const frame = this.#frameOf();
			if (instance.isDestroyed || !frame) return;
			const rows: typeof this.tickRows = [];
			for (const entry of pageNodes(instance.state.doc)) {
				const dom = instance.view.nodeDOM(entry.pos);
				const node = instance.state.doc.nodeAt(entry.pos);
				if (!(dom instanceof HTMLElement) || !node) continue;
				const rect = dom.getBoundingClientRect();
				if (!rect.height) continue;
				const first = node.isAtom || node.type.name === "cards" ? 28 : firstLineHeight(instance.view, { pos: entry.pos, node, depth: 0, rect });
				rows.push({ ...entry, top: (rect.top - frame.top + first / 2) / frame.scale - 9 });
			}
			this.tickRows = rows;
		});
	}

	/** The top-level index a gap (a document position between blocks) is at. */
	#indexAt(gap: number): number {
		let index = 0;
		this.#host.editor?.state.doc.forEach((_node, offset, i) => {
			if (offset < gap) index = i + 1;
		});
		return index;
	}

	/** What a dropped item becomes in this page (`becomes.docNode`): a block of this page's document is placed, one of another is a link card. */
	#docNodeHere = (item: DragItem) => (item.file ? null : docNodeOf(item, { sheetId: this.#host.page?.sheetId?.(), slugOf: (repoId) => this.#host.page?.repoSlug?.(repoId) }));
	/** Block ids a drop carries that are placed as themselves (a block, or a prototype, of this page's document). */
	#blockIdsOf = (data: DataTransfer | null): string[] => readDrop(data).flatMap((item) => (placed(this.#docNodeHere(item)) ? [item.id] : []));

	#lightCards(cards: HTMLElement | null): void {
		if (this.#cardsLit === cards) return;
		this.#cardsLit?.classList.remove("doc-cards-drop");
		this.#cardsLit = cards;
		this.#cardsLit?.classList.add("doc-cards-drop");
	}
	#clearCards(): void {
		this.cardLine = null;
		this.#lightCards(null);
	}
	/** The Cards block of this page `under` is in, which card a drop at `point` goes before, and the line that shows it. */
	#cardsTarget(point: ScreenPoint, under: Element | null): { cards: HTMLElement; index: number; at: number } | null {
		const cards = under?.closest<HTMLElement>(".doc-cards") ?? null;
		const instance = this.#host.editor;
		if (!cards || !instance || !this.#host.wrapper?.contains(cards)) {
			this.#clearCards();
			return null;
		}
		const frame = this.#frameOf();
		const items = [...cards.querySelectorAll<HTMLElement>(":scope > .doc-cards-grid > .doc-card")];
		let at = items.length;
		for (const [i, item] of items.entries()) {
			const r = item.getBoundingClientRect();
			if (point.y < r.bottom && point.x < r.left + r.width / 2) {
				at = i;
				break;
			}
			if (point.y < r.top) {
				at = i;
				break;
			}
		}
		const before = items[at] ?? items.at(-1);
		if (frame && before) {
			const r = before.getBoundingClientRect();
			const x = items[at] ? r.left - 5 : r.right + 4;
			this.cardLine = { left: (x - frame.left) / frame.scale, top: (r.top - frame.top) / frame.scale, height: r.height / frame.scale };
		} else this.cardLine = null;
		this.#lightCards(before ? null : cards);
		let index = -1;
		instance.state.doc.forEach((node, offset, i) => {
			if (node.type.name === "cards" && instance.view.nodeDOM(offset) === cards) index = i;
		});
		if (index < 0) this.#clearCards();
		return index < 0 ? null : { cards, index, at };
	}

	gripDown = (event: PointerEvent): void => {
		const handle = this.handle;
		if (event.button !== 0 || !handle || !this.#host.editor) return;
		// The editor keeps its focus and its selection.
		event.preventDefault();
		this.#press = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
		if (!this.held || this.held.pos !== handle.pos) {
			this.menuOpen = false;
			this.held = { pos: handle.pos, node: handle.node };
		}
		try {
			this.#host.grip?.setPointerCapture(event.pointerId);
		} catch {
			// The pointer is already gone.
		}
	};

	/** What scrolls the editor (the expanded note's page, a note with a fixed height), if anything does. */
	#scroller(): HTMLElement | null {
		for (let el = this.#host.wrapper?.parentElement ?? null; el && el !== document.body; el = el.parentElement) {
			if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
		}
		return null;
	}

	/** While a block is held near the top or bottom edge of a long note, the note scrolls under it. */
	#edgeScroll = (): void => {
		cancelAnimationFrame(this.#scrollFrame);
		const at = this.ghost;
		const box = at && this.#press?.dragging ? this.#scroller() : null;
		if (!at || !box) return;
		const frame = box.getBoundingClientRect();
		const reach = 40;
		const speed = at.y < frame.top + reach ? -Math.ceil((frame.top + reach - at.y) / 4) : at.y > frame.bottom - reach ? Math.ceil((at.y - (frame.bottom - reach)) / 4) : 0;
		if (speed !== 0 && at.x >= frame.left && at.x <= frame.right) {
			const before = box.scrollTop;
			box.scrollTop += Math.max(-14, Math.min(14, speed));
			if (box.scrollTop !== before) this.#aimAt(at);
		}
		this.#scrollFrame = requestAnimationFrame(this.#edgeScroll);
	};

	/** The Cards block of this page a held block on its own (an embed) would go into at `point`, if any. */
	#cardsForHeld(point: ScreenPoint): { cards: HTMLElement; index: number; at: number } | null {
		const instance = this.#host.editor;
		const block = this.held;
		const embed = !!block && block.node.type.name === "reference" && block.node.attrs.kind === "block" && !!instance && instance.state.doc.resolve(block.pos).depth === 0;
		if (!this.#host.page || !embed) return null;
		// The ghost by the pointer lets the pointer through: what is under it is the page.
		return this.#cardsTarget(point, document.elementFromPoint(point.x, point.y));
	}

	#aimAt(point: ScreenPoint): void {
		const drags = this.#host.drags;
		if (this.#cardsForHeld(point)) {
			drags.clear();
			return;
		}
		this.#clearCards();
		const target = drags.aim(point);
		const held = this.held;
		// No line where letting go would leave the block in its place.
		if (held && target?.zone === this.zone && target.gap >= held.pos && target.gap <= held.pos + held.node.nodeSize) this.zone.clear();
	}

	#dragKey = (event: KeyboardEvent): void => {
		if (event.key !== "Escape") return;
		event.preventDefault();
		event.stopPropagation();
		this.release();
	};

	gripMove = (event: PointerEvent): void => {
		const press = this.#press;
		if (!press || event.pointerId !== press.id || !this.held || !this.#host.editor) return;
		const point = { x: event.clientX, y: event.clientY };
		if (!press.dragging) {
			if (Math.hypot(point.x - press.x, point.y - press.y) < 4) return;
			press.dragging = true;
			this.menuOpen = false;
			this.#host.drags.active = true;
			this.#mark("drag");
			window.addEventListener("keydown", this.#dragKey, true);
			this.#scrollFrame = requestAnimationFrame(this.#edgeScroll);
		}
		this.ghost = { ...point, label: blockLabel(this.held.node) };
		this.#aimAt(point);
	};

	gripUp = (event: PointerEvent): void => {
		const pressed = this.#press;
		if (!pressed || event.pointerId !== pressed.id) return;
		this.#press = null;
		const block = this.held;
		if (!pressed.dragging) {
			// A press that did not travel opens (or closes) the block's options.
			if (!block) return;
			if (this.menuOpen) this.release();
			else {
				this.menuOpen = true;
				this.#mark("menu");
			}
			return;
		}
		const point = { x: event.clientX, y: event.clientY };
		const into = this.#cardsForHeld(point);
		this.#clearCards();
		const { drags, wrapper, fragment } = this.#host;
		const target = into ? null : drags.aim(point);
		const instance = this.#host.editor;
		this.release();
		if (!block || !instance) return;
		if (into) {
			const cardsPos = cardsPosOf(instance.view, into.cards);
			if (cardsPos !== null) this.apply(moveIntoCards(instance.state.doc, block.pos, cardsPos, into.at));
			return;
		}
		if (target?.zone === this.zone) this.apply(moveBlock(instance.state.doc, block.pos, target.gap));
		else if (target) drags.hooks.transfer?.({ element: wrapper!, fragment, pos: block.pos }, { fragment: target.zone.fragment, gap: target.gap });
		else if (wrapper) drags.hooks.outside?.({ element: wrapper, fragment, pos: block.pos }, point);
	};

	/** Enter or Space on the handle: the same as a click. */
	gripClick = (event: MouseEvent): void => {
		const handle = this.handle;
		if (event.detail !== 0 || !handle) return;
		this.held = { pos: handle.pos, node: handle.node };
		this.menuOpen = true;
		this.#mark("menu");
	};

	readonly menuTarget = $derived.by((): BlockMenuTarget | null => {
		const instance = this.#host.editor;
		const block = this.held;
		if (!this.menuOpen || !instance || !block) return null;
		const doc = instance.state.doc;
		if (!blockAt(doc, block.pos)) return null;
		const type = block.node.type.name;
		return {
			kind: kindOf(doc, block.pos),
			table: tableSize(doc, block.pos),
			attachment: type === "noteImage" ? "image" : type === "noteFile" ? "file" : type === "noteLink" ? "link" : type === "reference" && this.#host.references && referenceOf(block.node) ? "reference" : null,
			reference: doc.resolve(block.pos).depth !== 0 ? null : type === "reference" && referenceOf(block.node) ? "card" : soleMention(block.node) ? "inline" : null,
			linkOnly: soleLink(block.node) !== null && doc.resolve(block.pos).depth === 0,
			canMoveUp: stepBlock(doc, block.pos, -1) !== null,
			canMoveDown: stepBlock(doc, block.pos, 1) !== null,
			canAttach: this.#host.canAttach,
			canReference: this.#host.canReference,
		};
	});

	/** Runs one of the menu's choices on the block it was opened for. */
	act(change: (doc: PmNode, pos: number) => BlockChange | null): void {
		const instance = this.#host.editor;
		const block = this.held;
		this.release();
		if (instance && block && blockAt(instance.state.doc, block.pos)) this.apply(change(instance.state.doc, block.pos));
	}

	addBelow = (): void => {
		const instance = this.#host.editor;
		const block = this.handle;
		if (!instance || !block) return;
		this.release();
		this.apply(insertBlocks(instance.state.doc, gapAfter(instance.state.doc, block.pos), [instance.schema.nodes.paragraph!.create()]));
	};

	/** Opens the file picker; what is chosen goes below the block the caret is in, or at the end. */
	attach = (): void => {
		const instance = this.#host.editor;
		if (!instance || !this.#host.canAttach) return;
		const block = instance.isFocused ? blockAround(instance.state.doc, instance.state.selection.from) : null;
		this.pickerGap = block ? gapAfter(instance.state.doc, block.pos) : instance.state.doc.content.size;
		this.#host.picker?.click();
	};

	attachBelow = (): void => {
		const instance = this.#host.editor;
		const block = this.held;
		this.release();
		if (!instance || !block) return;
		this.pickerGap = gapAfter(instance.state.doc, block.pos);
		this.#host.picker?.click();
	};

	picked = (event: Event & { currentTarget: HTMLInputElement }): void => {
		const list = [...(event.currentTarget.files ?? [])];
		// Cleared so choosing the same file again fires `change`.
		event.currentTarget.value = "";
		const instance = this.#host.editor;
		if (list.length && instance) void this.#addFiles(list, this.pickerGap ?? instance.state.doc.content.size);
		this.pickerGap = null;
	};

	/**
	 * Uploads files and puts each into the document as a block, in order,
	 * starting at `gap`. The place is remembered as "below this block", so it
	 * holds while the bytes travel and other people keep writing.
	 */
	async #addFiles(list: File[], gap: number): Promise<void> {
		const instance = this.#host.editor;
		const host = this.#host.files;
		const references = this.#host.references;
		if (!instance || !host || !this.#host.canAttach) return;
		const doc = instance.state.doc;
		let above: PmNode | null = doc.resolve(Math.min(Math.max(0, gap), doc.content.size)).nodeBefore;
		for (const file of list) {
			const id = ++this.#uploadSeq;
			const name = file.name || "file";
			this.uploads = [...this.uploads, { id, name, progress: 0 }];
			try {
				const uploaded = await host.upload(file, (fraction) => (this.uploads = this.uploads.map((upload) => (upload.id === id ? { ...upload, progress: fraction } : upload))));
				if (instance.isDestroyed) return;
				// Beside a canvas the document points at the file; a note holds it.
				const node = references ? referenceNode(instance.schema, { kind: file.type.startsWith("image/") ? "image" : "file", target: uploaded.path, title: name }) : attachmentFor(instance.schema, file, uploaded);
				if (!node) throw new Error("The file did not arrive in the workspace.");
				references?.uploaded?.(uploaded.path, uploaded.size);
				if (!this.apply(insertBlocks(instance.state.doc, gapBelow(instance.state.doc, above), [node]), false)) throw new Error("The note can no longer be changed.");
				above = node;
			} catch (err) {
				host.failed?.(name, err);
			} finally {
				this.uploads = this.uploads.filter((upload) => upload.id !== id);
			}
		}
	}

	/** Files pasted into the text become attachments below the block the caret is in. */
	paste = (view: EditorView, event: ClipboardEvent): boolean => {
		const { page, canWrite, canAttach } = this.#host;
		const data = event.clipboardData;
		// A thing copied in the app (a row, a tab, a block) lands after the caret's block as its drop would.
		if (data && page && canWrite && carriesItems(data)) {
			const block = blockAround(view.state.doc, view.state.selection.from);
			const gap = block ? gapAfter(view.state.doc, block.pos) : view.state.doc.content.size;
			const ids = this.#blockIdsOf(data);
			if (ids.length) page.place?.(ids, this.#indexAt(gap));
			if (this.#takeReferences(data, gap) || ids.length) {
				event.preventDefault();
				return true;
			}
		}
		const list = [...(data?.files ?? [])];
		// Text copied from an office document comes with a picture of itself; the text is what was meant.
		if (!data || list.length === 0 || !(canAttach || page?.files) || data.getData("text/plain") || data.getData("text/html")) return false;
		event.preventDefault();
		// A Cards block, or a card of one, is selected: the files go in among its cards.
		const into = page?.filesIntoCards ? cardsAround(view.state) : null;
		if (into) {
			page!.filesIntoCards!(list, into.index, into.at);
			return true;
		}
		const block = blockAround(view.state.doc, view.state.selection.from);
		if (page?.files) {
			page.files(list, this.#indexAt(block ? gapAfter(view.state.doc, block.pos) : view.state.doc.content.size));
			return true;
		}
		void this.#addFiles(list, block ? gapAfter(view.state.doc, block.pos) : view.state.doc.content.size);
		return true;
	};

	filesOver = (event: DragEvent): void => {
		const { page, canWrite, canAttach, editor } = this.#host;
		if (page && canWrite && editor && carriesBlocks(event)) {
			event.preventDefault();
			event.stopPropagation();
			if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
			if (this.#cardsTarget(dropPoint(event), event.target as Element | null)) this.line = null;
			else this.zone.aim(dropPoint(event));
			return;
		}
		if (!carriesFiles(event) || !(canAttach || (page?.files && canWrite)) || !editor) return;
		// Taken here: whatever is around the editor (the canvas) does not also take them.
		event.preventDefault();
		event.stopPropagation();
		if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
		this.#host.onfilesover();
		// Over a Cards block of a page, files go in among its cards.
		if (page?.filesIntoCards && this.#cardsTarget(dropPoint(event), event.target as Element | null)) this.line = null;
		else this.zone.aim(dropPoint(event));
	};

	filesLeft = (event: DragEvent): void => {
		if (event.relatedTarget instanceof Node && this.#host.wrapper?.contains(event.relatedTarget)) return;
		this.line = null;
		this.#clearCards();
	};

	/** The other objects a drop carries (a project, a doc, a canvas, a file, a branch): written in as reference cards, each refused with a reason when it cannot be. */
	#referencesOf(data: DataTransfer | null): { nodes: PmNode[]; refused: string[] } {
		const instance = this.#host.editor;
		const page = this.#host.page;
		const nodes: PmNode[] = [];
		const refused: string[] = [];
		if (!instance) return { nodes, refused };
		for (const item of readDrop(data)) {
			if (item.file) continue;
			// The context box dropped as one: a group of its references, as they are now (a snapshot).
			if (baseType(item.type) === CONTEXT_ITEM) {
				const rows = refsOfContext(item).flatMap((ref) => {
					const draft = this.#docNodeHere({ ...itemOfWorkRef(ref), data: { ...(itemOfWorkRef(ref).data ?? {}), ...(ref.ref ? { ref: ref.ref } : {}) } });
					const node = draft?.node === "reference" ? referenceNode(instance.schema, draft.attrs as unknown as Reference) : null;
					if (!node) refused.push(`${ref.label || "This"} cannot be referenced in a doc.`);
					return node ? [node] : [];
				});
				if (rows.length) nodes.push(instance.schema.nodes.refgroup!.create({ title: "Context" }, rows));
				continue;
			}
			// A store entity (a chart, a task, a mod's kind): drawn live in the doc, which becomes a place it is used.
			if (baseType(item.type) === "entity") {
				const kind = item.id.includes(":") ? item.id.slice(0, item.id.indexOf(":")) : "";
				const block = viewBlockOf({ entity: item.id, kind, label: item.label });
				if (block) {
					nodes.push(instance.schema.nodes.viewBlock!.create(viewBlockAttrs(block)));
					page?.entityPlaced?.(item.id, item.label);
				} else refused.push(`${item.label || "This"} cannot be shown in a doc.`);
				continue;
			}
			const draft = this.#docNodeHere(item);
			if (placed(draft)) continue;
			const why = page?.refuse?.(item) ?? null;
			if (why) {
				refused.push(why);
				continue;
			}
			const node = draft?.node === "reference" ? referenceNode(instance.schema, draft.attrs as unknown as Reference) : null;
			if (node) nodes.push(node);
			else refused.push(`${item.label || "This"} cannot be referenced in a doc.`);
		}
		return { nodes, refused };
	}

	/** Puts a drop's reference cards at `gap` and tells why the others were not. Whether anything was taken. */
	#takeReferences(data: DataTransfer | null, gap: number): boolean {
		const instance = this.#host.editor;
		const { nodes, refused } = this.#referencesOf(data);
		for (const why of refused) this.#host.page?.notice?.(why);
		if (!instance || !nodes.length) return false;
		return this.apply(insertBlocks(instance.state.doc, gap, nodes));
	}

	/** A drop that landed below the page (the empty space under the content): appended at the end. */
	dropAtEnd = (event: DragEvent): boolean => {
		const { page, canWrite, editor } = this.#host;
		if (!page || !canWrite || !editor || !carriesBlocks(event)) return false;
		event.preventDefault();
		event.stopPropagation();
		const end = editor.state.doc.content.size;
		const ids = this.#blockIdsOf(event.dataTransfer);
		if (ids.length) page.place?.(ids, editor.state.doc.childCount);
		return this.#takeReferences(event.dataTransfer, end) || ids.length > 0;
	};

	filesDropped = (event: DragEvent): void => {
		const { page, canWrite, canAttach, editor } = this.#host;
		const ids = page && canWrite && editor && carriesBlocks(event) ? this.#blockIdsOf(event.dataTransfer) : [];
		if (page && canWrite && editor && carriesBlocks(event) && !ids.length) {
			const gap = this.zone.aim(dropPoint(event));
			this.line = null;
			if (this.#referencesOf(event.dataTransfer).nodes.length || readDrop(event.dataTransfer).length) {
				event.preventDefault();
				event.stopPropagation();
				this.#takeReferences(event.dataTransfer, gap ?? editor.state.doc.content.size);
				return;
			}
		}
		if (page && editor && ids.length) {
			event.preventDefault();
			event.stopPropagation();
			const into = this.#cardsTarget(dropPoint(event), event.target as Element | null);
			this.#clearCards();
			if (into && page.placeInCards) page.placeInCards(ids, into.index, into.at);
			else {
				const gap = this.zone.aim(dropPoint(event));
				this.line = null;
				page.place?.(ids, this.#indexAt(gap ?? editor.state.doc.content.size));
				// What else came with the blocks is written in beside them.
				this.#takeReferences(event.dataTransfer, gap ?? editor.state.doc.content.size);
			}
			return;
		}
		if (!carriesFiles(event) || !(canAttach || (page?.files && canWrite)) || !editor) return;
		event.preventDefault();
		event.stopPropagation();
		const list = [...(event.dataTransfer?.files ?? [])];
		const into = page?.filesIntoCards ? this.#cardsTarget(dropPoint(event), event.target as Element | null) : null;
		this.#clearCards();
		if (into && page?.filesIntoCards) {
			this.line = null;
			if (list.length) page.filesIntoCards(list, into.index, into.at);
			return;
		}
		const gap = this.zone.aim(dropPoint(event));
		this.line = null;
		if (page?.files) {
			if (list.length) page.files(list, this.#indexAt(gap ?? editor.state.doc.content.size));
			return;
		}
		if (list.length) void this.#addFiles(list, gap ?? editor.state.doc.content.size);
	};

	/** The editor is gone: nothing it scheduled runs any more. */
	destroy(): void {
		cancelAnimationFrame(this.#hoverFrame);
		cancelAnimationFrame(this.#scrollFrame);
		window.removeEventListener("keydown", this.#dragKey, true);
	}
}

const placed = (node: DocNodeDraft | null): boolean => node?.node === "reference" && node.attrs.kind === "block";
const carriesBlocks = (event: DragEvent): boolean => dragKinds(event.dataTransfer?.types).items;
const dropPoint = (event: DragEvent) => ({ x: event.clientX, y: event.clientY });
