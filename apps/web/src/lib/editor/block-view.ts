/**
 * Where the blocks of an open editor are on screen: which block the pointer
 * is over, and which gap between blocks a drop would go into. All
 * coordinates are client (viewport) pixels, so they hold at any canvas zoom.
 */
import type { EditorView } from "@tiptap/pm/view";
import { blocksOf, gapsOf, type BlockRef } from "@yard/shared/doc";

export interface BlockBox extends BlockRef {
	rect: DOMRect;
}

/** Where a node is drawn; null for one that is not (the empty last paragraph of a note that is not being edited is hidden). */
const rectOf = (view: EditorView, pos: number): DOMRect | null => {
	const dom = view.nodeDOM(pos);
	if (!(dom instanceof HTMLElement)) return null;
	const rect = dom.getBoundingClientRect();
	return rect.width === 0 && rect.height === 0 ? null : rect;
};

export function blockBoxes(view: EditorView): BlockBox[] {
	const out: BlockBox[] = [];
	for (const block of blocksOf(view.state.doc)) {
		const rect = rectOf(view, block.pos);
		if (rect) out.push({ ...block, rect });
	}
	return out;
}

/** The block at a height on screen: the innermost one whose box spans it, else the nearest. */
export function blockAtPoint(view: EditorView, y: number): BlockBox | null {
	const boxes = blockBoxes(view);
	let inside: BlockBox | null = null;
	for (const box of boxes) {
		// An item with a list nested under it is only "under the pointer" on its own lines: the nested items come later and win.
		if (y >= box.rect.top && y <= box.rect.bottom) inside = box;
	}
	if (inside) return inside;
	let best: BlockBox | null = null;
	let distance = Infinity;
	for (const box of boxes) {
		const d = y < box.rect.top ? box.rect.top - y : y - box.rect.bottom;
		if (d < distance) {
			distance = d;
			best = box;
		}
	}
	return best;
}

/** Height of the first line of a block, for centring its handle on it. */
export function firstLineHeight(view: EditorView, box: BlockBox): number {
	const dom = view.nodeDOM(box.pos);
	if (!(dom instanceof HTMLElement) || box.node.isAtom) return Math.min(box.rect.height, 20);
	// The text of a list item sits in its first paragraph; measure there.
	const text = box.depth > 0 ? (dom.querySelector("p, h1, h2, h3, pre") ?? dom) : dom;
	const style = getComputedStyle(text);
	const scale = dom.offsetHeight ? box.rect.height / dom.offsetHeight : 1;
	const line = (parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5 || 20) * scale;
	const lead = (parseFloat(style.paddingTop) || 0) * scale + (text === dom ? 0 : text.getBoundingClientRect().top - box.rect.top);
	return Math.min(box.rect.height, lead * 2 + line);
}

export interface GapBox {
	/** Document position of the gap (see `gapsOf`). */
	pos: number;
	/** Where the drop line goes. */
	y: number;
}

/** Every place a block can be dropped, with the height on screen of the line that marks it. */
export function gapBoxes(view: EditorView): GapBox[] {
	const doc = view.state.doc;
	const frame = view.dom.getBoundingClientRect();
	const out: GapBox[] = [];
	for (const pos of gapsOf(doc)) {
		const $pos = doc.resolve(pos);
		const before = $pos.nodeBefore ? rectOf(view, pos - $pos.nodeBefore.nodeSize) : null;
		const after = $pos.nodeAfter ? rectOf(view, pos) : null;
		// Between two blocks the line sits in the middle of the space between them; at either end, just outside.
		// Beside a block that is not drawn it is where the gap before it is, and that one (the earlier) is the one taken.
		const y = before && after ? (before.bottom + after.top) / 2 : after ? Math.max(frame.top, after.top - 3) : before ? before.bottom + 3 : (out[out.length - 1]?.y ?? frame.top);
		out.push({ pos, y });
	}
	return out;
}

export function nearestGap(view: EditorView, y: number): GapBox | null {
	let best: GapBox | null = null;
	for (const gap of gapBoxes(view)) if (!best || Math.abs(gap.y - y) < Math.abs(best.y - y)) best = gap;
	return best;
}
