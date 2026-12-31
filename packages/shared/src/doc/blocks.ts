/**
 * A document as an ordered list of blocks, and the changes the block handle
 * makes to it: move, turn into another kind, duplicate, delete.
 *
 * A block is a node of the document itself (a paragraph, heading, quote,
 * code block, table, divider or attachment), or one item of a list: lists are only
 * the wrapping, as in Notion, so a single item can be moved or turned into
 * text. Everything here is a pure function from a document to a change
 * (`Transform`), so the same code moves a block inside an open editor (as
 * one ProseMirror transaction) and between a note and the canvas (applied
 * to the collaborative fragment).
 */
import { Fragment, type Node as PmNode, type NodeType } from "@tiptap/pm/model";
import { Transform } from "@tiptap/pm/transform";
import { baseName, isReferenceTarget, isWebUrl, referenceLabel, referenceOf, type Reference } from "./schema.ts";

const ITEM_OF: Record<string, string> = { bulletList: "listItem", orderedList: "listItem", taskList: "taskItem" };

export const isList = (node: PmNode): boolean => node.type.name in ITEM_OF;
const isItem = (node: PmNode): boolean => node.type.name === "listItem" || node.type.name === "taskItem";
const children = (node: PmNode): PmNode[] => {
	const out: PmNode[] = [];
	node.forEach((child) => out.push(child));
	return out;
};

export interface BlockRef {
	/** Position just before the block. */
	pos: number;
	node: PmNode;
	/** How many lists it is inside: 0 for a block of the document itself, 1 for an item of a list there, 2 for an item nested under that. */
	depth: number;
}

/** Every block, in document order. A nested item comes after the item it is under. */
export function blocksOf(doc: PmNode): BlockRef[] {
	const out: BlockRef[] = [];
	const items = (list: PmNode, listPos: number, depth: number) => {
		list.forEach((item, offset) => {
			const pos = listPos + 1 + offset;
			out.push({ pos, node: item, depth });
			item.forEach((child, childOffset) => {
				if (isList(child)) items(child, pos + 1 + childOffset, depth + 1);
			});
		});
	};
	doc.forEach((node, offset) => {
		if (isList(node)) items(node, offset, 1);
		else out.push({ pos: offset, node, depth: 0 });
	});
	return out;
}

export const blockAt = (doc: PmNode, pos: number): BlockRef | null => blocksOf(doc).find((block) => block.pos === pos) ?? null;

/** The innermost block a position is in. */
export function blockAround(doc: PmNode, pos: number): BlockRef | null {
	let found: BlockRef | null = null;
	for (const block of blocksOf(doc)) if (block.pos <= pos && pos < block.pos + block.node.nodeSize) found = block;
	return found ?? blocksOf(doc).pop() ?? null;
}

/**
 * Finds a block again after the document changed under it. Changes from
 * other people replace the editor's whole content, so positions cannot be
 * mapped; the node itself is looked for instead (an untouched block keeps
 * its node), then one that reads the same, nearest to where it was.
 */
export function relocate(doc: PmNode, was: { pos: number; node: PmNode }): BlockRef | null {
	const blocks = blocksOf(doc);
	const nearest = (list: BlockRef[]) => list.sort((a, b) => Math.abs(a.pos - was.pos) - Math.abs(b.pos - was.pos))[0] ?? null;
	return nearest(blocks.filter((block) => block.node === was.node)) ?? nearest(blocks.filter((block) => block.node.eq(was.node)));
}

/**
 * Places a block can be dropped: between the blocks of the document, and
 * between the items of a list there. (Before the first and after the last
 * item is the same place as before and after the list.)
 */
export function gapsOf(doc: PmNode): number[] {
	const out = [0];
	doc.forEach((node, offset) => {
		if (isList(node))
			node.forEach((_item, itemOffset, index) => {
				if (index > 0) out.push(offset + 1 + itemOffset);
			});
		out.push(offset + node.nodeSize);
	});
	return out;
}

/** The gap just below a block; for a nested item, below the top-level list it is in. */
export function gapAfter(doc: PmNode, pos: number): number {
	const $pos = doc.resolve(pos);
	return $pos.depth <= 1 ? pos + (doc.nodeAt(pos)?.nodeSize ?? 0) : $pos.after(1);
}

/**
 * The gap just below `node`, looked for by identity and then by content (a
 * change from someone else replaces the editor's nodes). An upload remembers
 * the block it goes under this way while its bytes travel. Null stands for
 * the very top; a node that is gone, for the end.
 */
export function gapBelow(doc: PmNode, node: PmNode | null): number {
	if (!node) return 0;
	let same = -1;
	let alike = -1;
	const look = (child: PmNode, end: number) => {
		if (child === node) same = end;
		else if (alike < 0 && child.eq(node)) alike = end;
	};
	doc.forEach((child, offset) => {
		look(child, offset + child.nodeSize);
		if (isList(child))
			child.forEach((item, itemOffset, index) => {
				// Below the last item is below the list.
				if (index < child.childCount - 1) look(item, offset + 1 + itemOffset + item.nodeSize);
			});
	});
	return same >= 0 ? same : alike >= 0 ? alike : doc.content.size;
}

/** Nothing written yet: one empty paragraph. */
export const isBlank = (doc: PmNode): boolean => doc.childCount === 0 || (doc.childCount === 1 && doc.firstChild!.type.name === "paragraph" && doc.firstChild!.content.size === 0);

/** Two lists of one kind side by side read as a single list in markdown, so they are made one. */
function joinLists(tr: Transform): void {
	for (let guard = 0; guard < 500; guard++) {
		let at = -1;
		tr.doc.descendants((node, pos, parent, index) => {
			if (at >= 0) return false;
			if (isList(node) && parent && index > 0 && parent.child(index - 1).type === node.type) {
				at = pos;
				return false;
			}
			return isList(node) || isItem(node);
		});
		if (at < 0) return;
		tr.join(at);
	}
}

/** Where the first block of `node` is once `node` stands at `at`: inside it when it is a list. */
const firstBlock = (at: number, node: PmNode | undefined): number => (node && isList(node) ? at + 1 : at);

const attempt = <T>(run: () => T | null): T | null => {
	try {
		return run();
	} catch {
		// A change the schema does not allow (it can only come from a document that changed underneath) is not made.
		return null;
	}
};

export interface BlockChange {
	tr: Transform;
	/** Where the block that was moved, made or changed is afterwards; -1 when there is none. */
	pos: number;
}

/**
 * Removes the block at `pos`. `nodes` is the block as something that can
 * stand in a document on its own: a list item comes wrapped in a list of
 * its kind.
 */
export function takeBlock(doc: PmNode, pos: number): { tr: Transform; nodes: PmNode[] } | null {
	return attempt(() => {
		const node = doc.nodeAt(pos);
		if (!node) return null;
		const $pos = doc.resolve(pos);
		const parent = $pos.parent;
		const tr = new Transform(doc);
		let nodes: PmNode[];
		if (isItem(node) && isList(parent)) {
			nodes = [parent.type.create(null, node)];
			if (parent.childCount > 1) tr.delete(pos, pos + node.nodeSize);
			else if ($pos.depth === 1 && doc.childCount === 1) tr.replaceWith(0, doc.content.size, doc.type.schema.nodes.paragraph!.create());
			else tr.delete($pos.before(), $pos.after());
		} else if ($pos.depth === 0) {
			nodes = [node];
			if (doc.childCount === 1) tr.replaceWith(0, doc.content.size, doc.type.schema.nodes.paragraph!.create());
			else tr.delete(pos, pos + node.nodeSize);
		} else return null;
		joinLists(tr);
		return { tr, nodes };
	});
}

/**
 * Puts blocks at a gap (see `gapsOf`). Lists dropped between the items of a
 * list become items of it; anything else dropped there splits the list.
 */
export function insertBlocks(doc: PmNode, gap: number, nodes: PmNode[]): BlockChange | null {
	if (nodes.length === 0) return null;
	return attempt(() => {
		const schema = doc.type.schema;
		const tr = new Transform(doc);
		if (isBlank(doc)) {
			tr.replaceWith(0, doc.content.size, nodes);
			return { tr, pos: firstBlock(0, nodes[0]) };
		}
		const $gap = doc.resolve(gap);
		let pos: number;
		if ($gap.depth === 0) {
			tr.insert(gap, nodes);
			pos = firstBlock(gap, nodes[0]);
		} else if ($gap.depth === 1 && isList($gap.parent)) {
			const list = $gap.parent;
			const index = $gap.index();
			if (nodes.every(isList)) {
				const itemType = schema.nodes[ITEM_OF[list.type.name]!]!;
				tr.insert(gap, nodes.flatMap((node) => children(node).map((item) => (item.type === itemType ? item : itemType.create(null, item.content)))));
				pos = gap;
			} else if (index === 0 || index === list.childCount) {
				const at = index === 0 ? $gap.before() : $gap.after();
				tr.insert(at, nodes);
				pos = firstBlock(at, nodes[0]);
			} else {
				tr.split(gap, 1);
				// A numbered list goes on counting after what was put in its middle.
				if (list.type.name === "orderedList") tr.setNodeMarkup(gap + 1, null, { ...list.attrs, start: (Number(list.attrs.start) || 1) + index });
				tr.insert(gap + 1, nodes);
				pos = firstBlock(gap + 1, nodes[0]);
			}
		} else return null;
		const before = tr.steps.length;
		joinLists(tr);
		return { tr, pos: tr.mapping.slice(before).map(pos, 1) };
	});
}

const append = (tr: Transform, other: Transform): void => {
	for (const step of other.steps) tr.step(step);
};

/** Moves the block at `pos` to a gap. Null when that is where it already is. */
export function moveBlock(doc: PmNode, pos: number, gap: number): BlockChange | null {
	const node = doc.nodeAt(pos);
	if (!node || (gap >= pos && gap <= pos + node.nodeSize)) return null;
	const taken = takeBlock(doc, pos);
	if (!taken) return null;
	const put = insertBlocks(taken.tr.doc, taken.tr.mapping.map(gap, gap < pos ? -1 : 1), taken.nodes);
	if (!put) return null;
	return attempt(() => {
		append(taken.tr, put.tr);
		return taken.tr.doc.eq(doc) ? null : { tr: taken.tr, pos: put.pos };
	});
}

const isPlaced = (node: PmNode): boolean => node.type.name === "reference" && node.attrs.kind === "block" && typeof node.attrs.target === "string";

/**
 * Puts a placed block of a page (a block on its own, or a card of another
 * Cards block) into the Cards block at `cardsPos`, before its card number
 * `at`. A block those cards already hold is not added twice: the one moved
 * in is only taken away. A Cards block left empty stays, for more to be
 * dropped into. Reordering within one Cards block is not this.
 */
export function moveIntoCards(doc: PmNode, pos: number, cardsPos: number, at: number): BlockChange | null {
	const node = doc.nodeAt(pos);
	const cards = doc.nodeAt(cardsPos);
	if (!node || !cards || cards.type.name !== "cards" || !isPlaced(node)) return null;
	if (pos > cardsPos && pos < cardsPos + cards.nodeSize) return null;
	return attempt(() => {
		const tr = new Transform(doc);
		const held = children(cards).some((card) => isPlaced(card) && card.attrs.target === node.attrs.target);
		let into = cardsPos + 1;
		for (let i = 0; i < Math.max(0, Math.min(at, cards.childCount)); i++) into += cards.child(i).nodeSize;
		if (!held) tr.insert(into, node.type.create(node.attrs));
		const from = tr.mapping.map(pos);
		tr.delete(from, from + node.nodeSize);
		return { tr, pos: held ? -1 : tr.mapping.slice(tr.steps.length - 1).map(into) };
	});
}

/** One place up (`-1`) or down (`1`): the nearest gap in that direction that changes anything. */
export function stepBlock(doc: PmNode, pos: number, direction: -1 | 1): BlockChange | null {
	const block = blockAt(doc, pos);
	if (!block) return null;
	if (block.depth > 1) {
		// A nested item trades places with the item beside it.
		return attempt(() => {
			const $pos = doc.resolve(pos);
			const index = $pos.index();
			const list = $pos.parent;
			if (direction < 0 ? index === 0 : index === list.childCount - 1) return null;
			const tr = new Transform(doc);
			const target = direction < 0 ? pos - list.child(index - 1).nodeSize : pos + list.child(index + 1).nodeSize;
			tr.delete(pos, pos + block.node.nodeSize);
			tr.insert(target, block.node);
			return { tr, pos: target };
		});
	}
	const gaps = gapsOf(doc);
	const candidates = direction < 0 ? gaps.filter((gap) => gap < pos).reverse() : gaps.filter((gap) => gap > pos + block.node.nodeSize);
	for (const gap of candidates) {
		const moved = moveBlock(doc, pos, gap);
		if (moved) return moved;
	}
	return null;
}

export function duplicateBlock(doc: PmNode, pos: number): BlockChange | null {
	return attempt(() => {
		const node = doc.nodeAt(pos);
		if (!node || !blockAt(doc, pos)) return null;
		const tr = new Transform(doc);
		tr.insert(pos + node.nodeSize, node);
		return { tr, pos: pos + node.nodeSize };
	});
}

export function deleteBlock(doc: PmNode, pos: number): BlockChange | null {
	const taken = blockAt(doc, pos) ? takeBlock(doc, pos) : null;
	return taken ? { tr: taken.tr, pos: -1 } : null;
}

// ── Kinds ─────────────────────────────────────────────────────────────────

/** What "Turn into" offers. */
export const TEXT_KINDS = ["paragraph", "heading1", "heading2", "heading3", "bulletList", "orderedList", "taskList", "blockquote", "callout", "codeBlock", "math", "table"] as const;
export type TextKind = (typeof TEXT_KINDS)[number];

export const KIND_LABEL: Record<TextKind, string> = {
	paragraph: "Text",
	heading1: "Heading 1",
	heading2: "Heading 2",
	heading3: "Heading 3",
	bulletList: "Bulleted list",
	orderedList: "Numbered list",
	taskList: "To-do",
	blockquote: "Quote",
	callout: "Callout",
	codeBlock: "Code",
	math: "Math",
	table: "Table",
};

/** A small mark for each kind, the way such a block starts. */
export const KIND_GLYPH: Record<TextKind, string> = {
	paragraph: "T",
	heading1: "H1",
	heading2: "H2",
	heading3: "H3",
	bulletList: "•",
	orderedList: "1.",
	taskList: "☐",
	blockquote: "❝",
	callout: "!",
	codeBlock: "</>",
	math: "∑",
	table: "▦",
};

/** The kind a block is now, or null for one that cannot be turned into another (a divider, an attachment, a table). */
export function kindOf(doc: PmNode, pos: number): TextKind | null {
	const node = doc.nodeAt(pos);
	if (!node) return null;
	if (isItem(node)) {
		const list = doc.resolve(pos).parent.type.name;
		return list === "bulletList" || list === "orderedList" || list === "taskList" ? list : null;
	}
	switch (node.type.name) {
		case "paragraph":
		case "blockquote":
		case "callout":
		case "codeBlock":
			return node.type.name;
		case "mathBlock":
			return "math";
		case "heading":
			return `heading${Math.min(3, Math.max(1, Number(node.attrs.level) || 1))}` as TextKind;
		default:
			return null;
	}
}

/** A heading deeper than the three levels on offer still is a heading; turning it into "Heading 3" changes it. */
const isExactly = (node: PmNode, kind: TextKind): boolean => node.type.name !== "heading" || `heading${String(node.attrs.level)}` === kind;

function inlineOf(piece: PmNode): Fragment {
	if (!piece.type.spec.code) return piece.content;
	// Code has line breaks as characters; text has them as nodes.
	const schema = piece.type.schema;
	const out: PmNode[] = [];
	piece.textContent.split("\n").forEach((line, i) => {
		if (i > 0) out.push(schema.nodes.hardBreak!.create());
		if (line) out.push(schema.text(line));
	});
	return Fragment.from(out);
}

/** A math block's TeX as a code block, to be turned into text: its lines stay lines. */
function mathAsCode(math: PmNode): PmNode {
	const latex = String(math.attrs.latex ?? "");
	return math.type.schema.nodes.codeBlock!.create(null, latex ? math.type.schema.text(latex) : null);
}

function textAs(piece: PmNode, kind: TextKind): PmNode {
	const nodes = piece.type.schema.nodes as Record<string, NodeType>;
	const schema = piece.type.schema;
	if (kind === "math") {
		// The text becomes the TeX: a line of `x^2` turns into the formula.
		const latex = piece.textBetween(0, piece.content.size, "\n", (leaf) => (leaf.type.name === "hardBreak" ? "\n" : leaf.type.name === "mathInline" ? String(leaf.attrs.latex ?? "") : leaf.type.name === "mention" ? referenceLabel(leaf.attrs) : ""));
		return nodes.mathBlock!.create({ latex });
	}
	if (kind === "codeBlock") {
		// Code holds text only: a mention stays as its label.
		const text = piece.textBetween(0, piece.content.size, "\n", (leaf) => (leaf.type.name === "hardBreak" ? "\n" : leaf.type.name === "mention" ? referenceLabel(leaf.attrs) : ""));
		return nodes.codeBlock!.create(null, text ? schema.text(text) : null);
	}
	const inline = inlineOf(piece);
	if (kind === "heading1" || kind === "heading2" || kind === "heading3") return nodes.heading!.create({ level: Number(kind.slice(-1)) }, inline);
	const paragraph = nodes.paragraph!.create(null, inline);
	if (kind === "paragraph") return paragraph;
	if (kind === "table") return newTable(schema, [[paragraph, null, null], [null, null, null], [null, null, null]]);
	if (kind === "blockquote") return nodes.blockquote!.create(null, paragraph);
	if (kind === "callout") return nodes.callout!.create({ tone: "note" }, paragraph);
	return nodes[kind]!.create(null, nodes[ITEM_OF[kind]!]!.create(null, paragraph));
}

/** Lists and quotes made one after another are one list, one quote. */
function merged(nodes: PmNode[]): PmNode[] {
	const out: PmNode[] = [];
	for (const node of nodes) {
		const last = out[out.length - 1];
		if (last && last.type === node.type && (isList(node) || node.type.name === "blockquote" || node.type.name === "callout")) out[out.length - 1] = last.copy(last.content.append(node.content));
		else out.push(node);
	}
	return out;
}

/** Replaces a block by other blocks. A list item's place is between the two halves of its list. */
function replaceBlock(tr: Transform, pos: number, nodes: PmNode[]): number {
	const doc = tr.doc;
	const node = doc.nodeAt(pos)!;
	const $pos = doc.resolve(pos);
	const list = $pos.parent;
	if (!isItem(node) || !isList(list)) {
		tr.replaceWith(pos, pos + node.nodeSize, nodes);
		return firstBlock(pos, nodes[0]);
	}
	const index = $pos.index();
	const items = children(list);
	const before = index > 0 ? list.copy(Fragment.from(items.slice(0, index))) : null;
	const after = index < items.length - 1 ? list.type.create(list.type.name === "orderedList" ? { ...list.attrs, start: (Number(list.attrs.start) || 1) + index + 1 } : list.attrs, items.slice(index + 1)) : null;
	const listPos = $pos.before();
	tr.replaceWith(listPos, listPos + list.nodeSize, [...(before ? [before] : []), ...nodes, ...(after ? [after] : [])]);
	return firstBlock(listPos + (before?.nodeSize ?? 0), nodes[0]);
}

/**
 * Turns the block at `pos` into another kind. A quote or a list item gives
 * up its wrapping first, so a quote of three paragraphs becomes three list
 * items, and a list item with a nested list under it keeps that list.
 */
export function turnInto(doc: PmNode, pos: number, kind: TextKind): BlockChange | null {
	return attempt(() => {
		const block = blockAt(doc, pos);
		const current = kindOf(doc, pos);
		if (!block || !current || (current === kind && isExactly(block.node, kind))) return null;
		const nodes = doc.type.schema.nodes as Record<string, NodeType>;
		let next: PmNode[];
		if (block.depth > 0 && kind in ITEM_OF) {
			// An item stays an item, with everything under it.
			next = [nodes[kind]!.create(null, nodes[ITEM_OF[kind]!]!.create(null, block.node.content))];
		} else {
			const wrapper = block.node.type.name === "blockquote" || block.node.type.name === "callout";
			const pieces = block.depth > 0 || wrapper ? children(block.node) : [block.node];
			next = merged(pieces.map((piece) => (piece.isTextblock ? textAs(piece, kind) : piece.type.name === "mathBlock" ? textAs(mathAsCode(piece), kind) : piece)));
		}
		const tr = new Transform(doc);
		const at = replaceBlock(tr, pos, next);
		const before = tr.steps.length;
		joinLists(tr);
		return tr.doc.eq(doc) ? null : { tr, pos: tr.mapping.slice(before).map(at, 1) };
	});
}

// ── Tables ────────────────────────────────────────────────────────────────

/** A table of these rows, the first one the header. A cell is a paragraph, or null for an empty one. */
function newTable(schema: PmNode["type"]["schema"], rows: (PmNode | null)[][]): PmNode {
	const nodes = schema.nodes as Record<string, NodeType>;
	return nodes.table!.create(
		null,
		rows.map((cells, index) =>
			nodes.tableRow!.create(
				null,
				cells.map((cell) => nodes[index === 0 ? "tableHeader" : "tableCell"]!.create(null, cell ?? nodes.paragraph!.create())),
			),
		),
	);
}

/** The cells of a line typed as a table row (`| Name | Role |`), or null for a line that is not one. */
function pipeCells(text: string): string[] | null {
	const line = text.trim();
	if (!/^\|.*\|$/.test(line) || line.length < 3) return null;
	const cells = line
		.slice(1, -1)
		.split(/(?<!\\)\|/)
		.map((cell) => cell.replace(/\\\|/g, "|").trim());
	return cells.length >= 2 && cells.some(Boolean) ? cells : null;
}

/**
 * A paragraph of the document itself that was typed as a table row
 * (`| Name | Role |`) becomes a table with that row as its header and one
 * empty row under it. `pos` afterwards is the table; null for any other block.
 */
export function tableFromLine(doc: PmNode, pos: number): BlockChange | null {
	return attempt(() => {
		const node = doc.nodeAt(pos);
		if (!node || node.type.name !== "paragraph" || doc.resolve(pos).depth !== 0) return null;
		// Only plain text: a row with a mention or a line break in it is not rebuilt from its letters.
		let plain = true;
		node.forEach((child) => (plain &&= child.isText));
		const cells = plain ? pipeCells(node.textContent) : null;
		if (!cells) return null;
		const schema = doc.type.schema;
		const paragraph = (text: string) => (text ? schema.nodes.paragraph!.create(null, schema.text(text)) : null);
		const tr = new Transform(doc);
		tr.replaceWith(pos, pos + node.nodeSize, newTable(schema, [cells.map(paragraph), cells.map(() => null)]));
		return { tr, pos };
	});
}

export type TableEdit = "addRow" | "addColumn" | "deleteRow" | "deleteColumn";

/** How many rows and columns the table at `pos` has; null when there is no table there. */
export function tableSize(doc: PmNode, pos: number): { rows: number; columns: number } | null {
	const table = doc.nodeAt(pos);
	if (!table || table.type.name !== "table") return null;
	let columns = 0;
	table.forEach((row) => (columns = Math.max(columns, row.childCount)));
	return { rows: table.childCount, columns };
}

/**
 * Adds a row or a column at the end of the table at `pos`, or removes the
 * last one. The header row and the last column stay: a table has at least
 * one of each.
 */
export function editTable(doc: PmNode, pos: number, edit: TableEdit): BlockChange | null {
	return attempt(() => {
		const table = doc.nodeAt(pos);
		const size = tableSize(doc, pos);
		if (!table || !size) return null;
		const nodes = doc.type.schema.nodes as Record<string, NodeType>;
		const empty = (type: NodeType, attrs: PmNode["attrs"] | null = null) => type.create(attrs, nodes.paragraph!.create());
		const rows = children(table);
		let next: PmNode[];
		if (edit === "addRow") {
			// Each new cell keeps the alignment of its column.
			const header = children(rows[0]!);
			next = [...rows, nodes.tableRow!.create(null, Array.from({ length: size.columns }, (_, i) => empty(nodes.tableCell!, header[i] ? { align: header[i]!.attrs.align as unknown } : null)))];
		} else if (edit === "deleteRow") {
			if (size.rows < 2) return null;
			next = rows.slice(0, -1);
		} else if (edit === "addColumn") {
			next = rows.map((row, index) => row.copy(row.content.addToEnd(empty(nodes[index === 0 ? "tableHeader" : "tableCell"]!))));
		} else {
			if (size.columns < 2) return null;
			next = rows.map((row) => (row.childCount < size.columns ? row : row.copy(Fragment.from(children(row).slice(0, -1)))));
		}
		const tr = new Transform(doc);
		tr.replaceWith(pos, pos + table.nodeSize, table.copy(Fragment.from(next)));
		return { tr, pos };
	});
}

// ── Attachments ───────────────────────────────────────────────────────────

/** The web address of a paragraph that is nothing but one link: it can be shown as a card instead. */
export function soleLink(node: PmNode): { url: string; title: string } | null {
	if (node.type.name !== "paragraph" || node.childCount !== 1 || !node.firstChild!.isText) return null;
	const href = node.firstChild!.marks.find((mark) => mark.type.name === "link")?.attrs.href as unknown;
	return isWebUrl(href) ? { url: href, title: node.textContent } : null;
}

/** A link paragraph becomes a link card, and a link card a paragraph with that link. */
export function toggleLinkCard(doc: PmNode, pos: number): BlockChange | null {
	return attempt(() => {
		const node = doc.nodeAt(pos);
		const schema = doc.type.schema;
		if (!node || doc.resolve(pos).depth !== 0) return null;
		const tr = new Transform(doc);
		if (node.type.name === "noteLink") {
			const url = String(node.attrs.url ?? "");
			if (!isWebUrl(url)) return null;
			tr.replaceWith(pos, pos + node.nodeSize, schema.nodes.paragraph!.create(null, schema.text(String(node.attrs.title || url), [schema.marks.link!.create({ href: url })])));
		} else {
			const link = soleLink(node);
			if (!link) return null;
			tr.replaceWith(pos, pos + node.nodeSize, schema.nodes.noteLink!.create({ url: link.url, title: link.title === link.url ? link.url.replace(/^https?:\/\//i, "").replace(/\/$/, "") : link.title }));
		}
		return { tr, pos };
	});
}

// ── References ────────────────────────────────────────────────────────────

/** The node for a reference: a card of its own, or (`inline`) a chip for inside text. Null when the target is not allowed. */
export function referenceNode(schema: PmNode["type"]["schema"], ref: Reference, inline = false): PmNode | null {
	if (!isReferenceTarget(ref.kind, ref.target)) return null;
	return schema.nodes[inline ? "mention" : "reference"]!.create({ kind: ref.kind, target: ref.target, title: ref.title.replace(/\s+/g, " ").trim() });
}

/** The reference of a paragraph that is nothing but one mention (white space aside): it can be shown as a card instead. */
export function soleMention(node: PmNode): Reference | null {
	if (node.type.name !== "paragraph") return null;
	let found: PmNode | null = null;
	let other = false;
	node.forEach((child) => {
		if (child.type.name === "mention" && !found) found = child;
		else if (!child.isText || child.text!.trim() !== "") other = true;
	});
	return found && !other ? referenceOf(found) : null;
}

/** A reference card becomes a paragraph with that reference in it (text can then be written around it), and such a paragraph a card. */
export function toggleReferenceCard(doc: PmNode, pos: number): BlockChange | null {
	return attempt(() => {
		const node = doc.nodeAt(pos);
		const schema = doc.type.schema;
		if (!node || doc.resolve(pos).depth !== 0) return null;
		const ref = node.type.name === "reference" ? referenceOf(node) : soleMention(node);
		if (!ref) return null;
		const tr = new Transform(doc);
		const chip = node.type.name === "reference" ? referenceNode(schema, ref, true) : null;
		tr.replaceWith(pos, pos + node.nodeSize, chip ? schema.nodes.paragraph!.create(null, [chip, schema.text(" ")]) : referenceNode(schema, ref)!);
		return { tr, pos };
	});
}

/** A few words that say which block this is: the drag ghost, the title of a note made from it. */
export function blockLabel(node: PmNode): string {
	switch (node.type.name) {
		case "noteImage":
		case "noteFile":
			return String(node.attrs.title || baseName(String(node.attrs.path ?? ""))) || "Attachment";
		case "noteLink":
			return String(node.attrs.title || node.attrs.url || "Link");
		case "reference":
			return referenceLabel(node.attrs);
		case "horizontalRule":
			return "Divider";
		default: {
			// A mention reads as its label.
			const text = node.textBetween(0, node.content.size, " ", (leaf) => (leaf.type.name === "mention" ? referenceLabel(leaf.attrs) : " ")).replace(/\s+/g, " ").trim();
			return text ? (text.length > 60 ? `${text.slice(0, 59)}…` : text) : "Empty block";
		}
	}
}
