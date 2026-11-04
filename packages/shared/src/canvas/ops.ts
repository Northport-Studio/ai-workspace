/** Pure operations on a canvas document. Shared by the web app and the runner. */
import * as Y from "yjs";
import type { z } from "zod";
import { newId } from "../ids.ts";
import { Block, CanvasSettings, DEFAULT_HEIGHT, DEFAULT_WIDTH, Edge as StoredEdge, NEW_HEIGHT, noteFragmentName, treeNodes, upgradeBlock, type CanvasLayout, type TreeNode } from "./model.ts";

export const blocksMap = (doc: Y.Doc): Y.Map<Block> => doc.getMap<Block>("blocks");
/** The connectors of a canvas, by id (see `Edge` in the model). */
export const edgesMap = (doc: Y.Doc): Y.Map<StoredEdge> => doc.getMap<StoredEdge>("edges");
/** The canvas's own settings (`CanvasSettings`): one value per key. */
export const settingsMap = (doc: Y.Doc): Y.Map<unknown> => doc.getMap<unknown>("settings");

/** Connectors that pass validation and join two blocks the document has. */
export function readEdges(doc: Y.Doc): StoredEdge[] {
	const blocks = blocksMap(doc);
	const out: StoredEdge[] = [];
	for (const value of edgesMap(doc).values()) {
		const parsed = StoredEdge.safeParse(value);
		if (parsed.success && blocks.has(parsed.data.from) && blocks.has(parsed.data.to)) out.push(parsed.data);
	}
	return out;
}

/**
 * Connects two blocks: one connector per pair, whichever way round, so connecting again only changes its label.
 * Returns the connector, or null when either block is missing or they are the same block.
 */
export function connectBlocks(doc: Y.Doc, from: string, to: string, input: { label?: string; by?: string; byId?: string; id?: string } = {}, origin?: unknown): StoredEdge | null {
	if (from === to || !getBlock(doc, from) || !getBlock(doc, to)) return null;
	const existing = readEdges(doc).find((e) => (e.from === from && e.to === to) || (e.from === to && e.to === from));
	const label = input.label?.trim() || undefined;
	const edge = StoredEdge.parse(existing ? { ...existing, label: input.label === undefined ? existing.label : label } : { id: input.id ?? newId("edg"), from, to, label, by: input.by, byId: input.byId, createdAt: new Date().toISOString() });
	doc.transact(() => edgesMap(doc).set(edge.id, edge), origin);
	return edge;
}

/** Removes connectors: by id, or every one between two blocks. Returns how many went. */
export function disconnect(doc: Y.Doc, which: string | { from: string; to: string }, origin?: unknown): number {
	const map = edgesMap(doc);
	const ids =
		typeof which === "string"
			? map.has(which)
				? [which]
				: []
			: [...map.entries()].filter(([, e]) => (e.from === which.from && e.to === which.to) || (e.from === which.to && e.to === which.from)).map(([id]) => id);
	if (ids.length) doc.transact(() => ids.forEach((id) => map.delete(id)), origin);
	return ids.length;
}

/** The canvas's settings, with defaults for what is not set. */
export function readSettings(doc: Y.Doc): CanvasSettings {
	return CanvasSettings.parse(Object.fromEntries(settingsMap(doc).entries()));
}

/** How new blocks are placed on this canvas. */
export function setLayout(doc: Y.Doc, layout: CanvasLayout, origin?: unknown): void {
	if (readSettings(doc).layout !== layout) doc.transact(() => settingsMap(doc).set("layout", layout), origin);
}

/**
 * Blocks in the document that pass validation; anything malformed is skipped rather than crashing a canvas.
 * A block of a shape that is no longer made is read as what it is today (`upgradeBlock`).
 */
export function readBlocks(doc: Y.Doc): Block[] {
	const out: Block[] = [];
	for (const value of blocksMap(doc).values()) {
		const parsed = Block.safeParse(value);
		if (parsed.success) out.push(upgradeBlock(parsed.data));
	}
	return out;
}

export function getBlock(doc: Y.Doc, id: string): Block | null {
	const parsed = Block.safeParse(blocksMap(doc).get(id));
	return parsed.success ? upgradeBlock(parsed.data) : null;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A block to add: any block shape, with the id and width optional (defaults come from the design). */
export type NewBlock = DistributiveOmit<z.input<typeof Block>, "id" | "w"> & { id?: string; w?: number };

export function addBlock(doc: Y.Doc, input: NewBlock, origin?: unknown): Block {
	const id = input.id ?? newId("blk");
	const block = Block.parse({ w: DEFAULT_WIDTH[input.type], h: DEFAULT_HEIGHT[input.type] ?? NEW_HEIGHT[input.type], createdAt: new Date().toISOString(), ...input, id });
	doc.transact(() => blocksMap(doc).set(id, block), origin);
	return block;
}

/** Shallow-merges `patch` into a block. Blocks are replaced whole, so concurrent edits to one block are last-writer-wins. */
export function updateBlock(doc: Y.Doc, id: string, patch: Partial<Block>, origin?: unknown): Block | null {
	const current = getBlock(doc, id);
	if (!current) return null;
	const next = Block.safeParse({ ...current, ...patch, id: current.id, type: current.type });
	if (!next.success) return null;
	doc.transact(() => blocksMap(doc).set(id, next.data), origin);
	return next.data;
}

export function moveBlocks(doc: Y.Doc, moves: { id: string; x: number; y: number }[], origin?: unknown): void {
	doc.transact(() => {
		for (const move of moves) {
			const block = getBlock(doc, move.id);
			if (block) blocksMap(doc).set(move.id, { ...block, x: Math.round(move.x), y: Math.round(move.y) });
		}
	}, origin);
}

/**
 * Deletes blocks. Everything inside a deleted group goes with it (groups in
 * it included), code blocks go with their repo, and container links to
 * deleted blocks are dropped.
 */
export function deleteBlocks(doc: Y.Doc, ids: string[], origin?: unknown): string[] {
	const map = blocksMap(doc);
	const doomed = new Set(ids);
	const all = readBlocks(doc);
	// Until nothing more goes: a group inside a group takes its own members along.
	for (let grew = true; grew; ) {
		grew = false;
		for (const block of all) {
			if (doomed.has(block.id)) continue;
			if ((block.parent && doomed.has(block.parent)) || (block.type === "code" && doomed.has(block.repoBlockId))) {
				doomed.add(block.id);
				grew = true;
			}
		}
	}
	doc.transact(() => {
		for (const id of doomed) {
			map.delete(id);
			const fragment = doc.getXmlFragment(noteFragmentName(id));
			if (fragment.length > 0) fragment.delete(0, fragment.length);
		}
		for (const block of readBlocks(doc)) {
			if (block.type === "container" && block.links.some((l) => doomed.has(l))) {
				map.set(block.id, { ...block, links: block.links.filter((l) => !doomed.has(l)) });
			}
		}
		// Connectors go with either of their blocks.
		const edges = edgesMap(doc);
		for (const [id, edge] of [...edges.entries()]) if (doomed.has(edge.from) || doomed.has(edge.to)) edges.delete(id);
	}, origin);
	return [...doomed];
}

/** A block that can live inside a group: anything but a placeholder or a chat log (or the project frame of an older document). */
export const isGroupable = (block: Block): boolean => block.type !== "container" && block.type !== "setup" && block.type !== "chatlog";

/** The groups a block sits in, nearest first. Stops at a loop, should a broken document hold one. */
export function ancestorsOf(doc: Y.Doc, id: string): string[] {
	const out: string[] = [];
	for (let parent = getBlock(doc, id)?.parent; parent && !out.includes(parent) && parent !== id; parent = getBlock(doc, parent)?.parent) out.push(parent);
	return out;
}

/**
 * Moves blocks into a group (a `context` block): they leave the canvas and
 * show inside it. A group may go into a group, never into itself or into
 * one of its own members, so no loop can form. Returns how many moved.
 */
export function moveIntoContext(doc: Y.Doc, ids: string[], contextId: string, origin?: unknown): number {
	const context = getBlock(doc, contextId);
	if (context?.type !== "context") return 0;
	// The group itself and every group it sits in: none of those may move into it.
	const above = new Set([contextId, ...ancestorsOf(doc, contextId)]);
	let moved = 0;
	doc.transact(() => {
		for (const id of ids) {
			const block = getBlock(doc, id);
			if (!block || above.has(block.id) || !isGroupable(block) || block.parent === contextId) continue;
			blocksMap(doc).set(id, { ...block, parent: contextId });
			moved++;
		}
	}, origin);
	return moved;
}

/** Takes a block back out of its group and places it at `x`,`y`. */
export function moveOutOfContext(doc: Y.Doc, id: string, x: number, y: number, origin?: unknown): void {
	const block = getBlock(doc, id);
	if (!block?.parent) return;
	const { parent: _parent, ...rest } = block;
	doc.transact(() => blocksMap(doc).set(id, { ...rest, x: Math.round(x), y: Math.round(y) } as Block), origin);
}

/** How large a new group is drawn for `count` members: up to three tiles a row, and no taller than a few rows (it scrolls). */
export function groupSize(count: number): { w: number; h: number } {
	const columns = Math.min(3, Math.max(2, count));
	const rows = Math.ceil(Math.max(1, count) / columns);
	return { w: Math.max(DEFAULT_WIDTH.context, 36 + columns * 124), h: Math.min(420, Math.max(DEFAULT_HEIGHT.context ?? 220, 92 + rows * 96)) };
}

/**
 * Groups blocks: a new group takes the place of the top-left one (or goes
 * to `x`,`y`) and the blocks move into it. Returns the group, or null when nothing in `ids` can
 * be grouped. Blocks keep their own coordinates, so they are not lost if the
 * group is read by an older client.
 */
export function groupBlocks(doc: Y.Doc, ids: string[], input: { title?: string; by?: string; byId?: string; id?: string; x?: number; y?: number } = {}, origin?: unknown): Block | null {
	const members = [...new Set(ids)].flatMap((id) => getBlock(doc, id) ?? []).filter((block) => isGroupable(block) && !block.parent);
	if (members.length === 0) return null;
	const size = groupSize(members.length);
	let group!: Block;
	doc.transact(() => {
		group = addBlock(doc, { type: "context", id: input.id, title: input.title?.trim() || "Group", by: input.by, byId: input.byId, x: Math.round(input.x ?? Math.min(...members.map((b) => b.x))), y: Math.round(input.y ?? Math.min(...members.map((b) => b.y))), ...size }, origin);
		moveIntoContext(
			doc,
			members.map((b) => b.id),
			group.id,
			origin,
		);
	}, origin);
	return group;
}

/**
 * Ungroups: the members go back to where the group sits (the canvas, or the
 * group around it), laid out in rows from the group's top-left corner, and
 * the group itself is removed. Returns the ids of the members.
 */
export function ungroupBlocks(doc: Y.Doc, groupId: string, origin?: unknown, heightFor: (block: Block) => number = heightOf): string[] {
	const group = getBlock(doc, groupId);
	if (group?.type !== "context") return [];
	const members = readBlocks(doc)
		.filter((block) => block.parent === groupId)
		.sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id));
	const gap = 24;
	const rowWidth = Math.max(group.w, 640);
	let x = group.x;
	let y = group.y;
	let rowHeight = 0;
	doc.transact(() => {
		for (const member of members) {
			if (x > group.x && x + member.w > group.x + rowWidth) {
				x = group.x;
				y += rowHeight + gap;
				rowHeight = 0;
			}
			const { parent: _parent, ...rest } = member;
			blocksMap(doc).set(member.id, (group.parent ? { ...rest, parent: group.parent } : { ...rest, x: Math.round(x), y: Math.round(y) }) as Block);
			x += member.w + gap;
			rowHeight = Math.max(rowHeight, heightFor(member));
		}
		blocksMap(doc).delete(groupId);
	}, origin);
	return members.map((member) => member.id);
}

/**
 * Old documents only (a project's frame on the workspace canvas held its links; they are `Container.links` on the
 * API now, and no canvas calls this). Links blocks to a container block. Returns how many were newly linked.
 */
export function linkToContainer(doc: Y.Doc, containerBlockId: string, ids: string[], origin?: unknown): number {
	const container = getBlock(doc, containerBlockId);
	if (container?.type !== "container") return 0;
	const add = ids.filter((id) => {
		const block = getBlock(doc, id);
		return block && block.type !== "container" && block.type !== "setup" && block.type !== "chatlog" && !container.links.includes(id);
	});
	if (add.length) doc.transact(() => blocksMap(doc).set(containerBlockId, { ...container, links: [...container.links, ...add] }), origin);
	return add.length;
}

/** Old documents only, like `linkToContainer`. */
export function unlinkFromContainer(doc: Y.Doc, containerBlockId: string, id: string, origin?: unknown): void {
	const container = getBlock(doc, containerBlockId);
	if (container?.type !== "container") return;
	doc.transact(() => blocksMap(doc).set(containerBlockId, { ...container, links: container.links.filter((l) => l !== id) }), origin);
}

/** A line to draw between two blocks: `source` ties an excerpt to its repo block, `link` is a stored connector. */
export interface DrawnEdge {
	id: string;
	kind: "source" | "link";
	from: string;
	to: string;
	label?: string;
}

/**
 * Connector lines to draw between blocks on the canvas itself: a code block is tied to its repo block, and each stored
 * connector (`stored`) joins its two blocks. A block inside a group is drawn as its group, so a connector to it ends there.
 */
export function edgesFor(blocks: Block[], stored: readonly StoredEdge[] = []): DrawnEdge[] {
	const all = new Map(blocks.map((b) => [b.id, b]));
	const visible = new Map(blocks.filter((b) => !b.parent).map((b) => [b.id, b]));
	const edges: DrawnEdge[] = [];
	for (const block of visible.values()) {
		if (block.type === "code" && visible.has(block.repoBlockId)) edges.push({ id: `s:${block.id}`, kind: "source", from: block.repoBlockId, to: block.id });
	}
	/** The block itself when it is on the canvas, else the outermost group it sits in. */
	const shown = (id: string): string | null => {
		const seen = new Set<string>();
		let block = all.get(id);
		while (block?.parent && !seen.has(block.id)) {
			seen.add(block.id);
			block = all.get(block.parent);
		}
		return block && visible.has(block.id) ? block.id : null;
	};
	for (const edge of stored) {
		const from = shown(edge.from);
		const to = shown(edge.to);
		if (from && to && from !== to) edges.push({ id: `l:${edge.id}`, kind: "link", from, to, ...(edge.label ? { label: edge.label } : {}) });
	}
	return edges;
}

/**
 * How many projects use each block: `links` is what each project links (`Container.links` on the API). With `blocks`
 * (the canvas's blocks), a block inside a linked group counts as used too, at any depth: the project got a copy of it
 * with its group. A project counts once per block, however it reaches it.
 */
export function usageCounts(projects: Iterable<{ links: readonly string[] }>, blocks: Iterable<Pick<Block, "id" | "parent">> = []): Map<string, number> {
	const children = new Map<string, string[]>();
	for (const block of blocks) {
		if (!block.parent) continue;
		const list = children.get(block.parent);
		if (list) list.push(block.id);
		else children.set(block.parent, [block.id]);
	}
	const counts = new Map<string, number>();
	for (const project of projects) {
		const used = new Set<string>();
		const walk = (id: string) => {
			if (used.has(id)) return;
			used.add(id);
			for (const child of children.get(id) ?? []) walk(child);
		};
		for (const id of project.links) walk(id);
		for (const id of used) counts.set(id, (counts.get(id) ?? 0) + 1);
	}
	return counts;
}

/** A free spot for a new block near `x`,`y`: steps down and right until it does not sit exactly on another block. */
export function freeSpot(blocks: Block[], x: number, y: number): { x: number; y: number } {
	let spot = { x: Math.round(x), y: Math.round(y) };
	const taken = (p: { x: number; y: number }) => blocks.some((b) => !b.parent && Math.abs(b.x - p.x) < 24 && Math.abs(b.y - p.y) < 24);
	for (let i = 0; i < 40 && taken(spot); i++) spot = { x: spot.x + 28, y: spot.y + 28 };
	return spot;
}

/** Height to assume for a block that sizes itself to its content. */
const ASSUMED_HEIGHT: Partial<Record<Block["type"], number>> = { note: 220, image: 200, code: 220, repo: 240, link: 90, file: 90, chatlog: 110, setup: 220, tree: 240, flow: 300, cron: 200, insight: 220, environment: 220, goal: 260 };
/** A better guess at the height of a block that sizes itself, where the caller knows one (a note's text). Undefined: use the assumed height. */
export type MeasureBlock = (b: Block) => number | undefined;
export function heightOf(b: Block, measure?: MeasureBlock): number {
	return b.h ?? DEFAULT_HEIGHT[b.type] ?? measure?.(b) ?? (b.type === "code" ? codeHeightFor(b.from, b.to) : b.type === "tree" ? treeHeightFor(b.nodes) : undefined) ?? ASSUMED_HEIGHT[b.type] ?? 160;
}

/** About how tall a tree block is drawn: its title row and one row per node that is not folded away, up to a scrolling limit. */
export function treeHeightFor(nodes: readonly TreeNode[]): number {
	const shown = (list: readonly TreeNode[]): number => list.reduce((n, node) => n + 1 + (node.collapsed ? 0 : shown(node.children)), 0);
	return Math.min(NOTE_MAX_HEIGHT, 52 + Math.max(1, shown(nodes)) * 26);
}

/** About how tall a code block is drawn: its header and up to the eight lines of the excerpt it previews. A whole file shows all eight. */
export function codeHeightFor(from?: number, to?: number): number {
	const lines = from === undefined ? 8 : Math.min(8, Math.max(1, (to ?? from) - from + 1));
	return 90 + lines * 16;
}

/** A block's box on the canvas, with its height as drawn or as best guessed. */
export interface BlockBox {
	x: number;
	y: number;
	w: number;
	h: number;
}

export function boxOf(b: Block, measure?: MeasureBlock): BlockBox {
	return { x: b.x, y: b.y, w: b.w, h: heightOf(b, measure) };
}

/** Space kept between a block placed for an agent (or the runner) and its neighbours. */
export const PLACE_GAP = 28;

/** Whether `box`, grown by `gap` on every side, touches a block on the canvas itself (not one inside a group), other than those in `without`. */
export function overlapsAny(box: BlockBox, blocks: readonly Block[], gap = 0, measure?: MeasureBlock, without?: ReadonlySet<string>): boolean {
	return blocks.some((b) => !b.parent && !without?.has(b.id) && boxesTouch(box, boxOf(b, measure), gap));
}

/** Whether two boxes come closer than `gap`. */
export const boxesTouch = (a: BlockBox, b: BlockBox, gap: number) => a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;

/**
 * The free place nearest `near` for a block of `w`×`h`: the closest position, on a 20 px grid around `near`, whose
 * box keeps `gap` clear of every block on the canvas itself outside `without` (blocks about to move into a group, the
 * block being moved). Searched in square rings outward, up to about 2000 px away; past that, `emptySpot`. The
 * runner's counterpart of the web app's `#spot`, without a viewport.
 */
export function nearestFreeSpot(blocks: readonly Block[], w: number, h: number, near: { x: number; y: number }, opts: { measure?: MeasureBlock; without?: ReadonlySet<string>; gap?: number } = {}): { x: number; y: number } {
	const gap = opts.gap ?? PLACE_GAP;
	const others = blocks.filter((b) => !b.parent && !opts.without?.has(b.id));
	const taken = others.map((b) => boxOf(b, opts.measure));
	const origin = { x: Math.round(near.x), y: Math.round(near.y) };
	const free = (x: number, y: number) => !taken.some((t) => boxesTouch({ x, y, w, h }, t, gap));
	const step = 20;
	const rings = 100;
	let best: { x: number; y: number } | null = null;
	let bestDistance = Infinity;
	for (let r = 0; r <= rings; r++) {
		// Every place on a later ring is at least r steps away: once that is further than the best found, stop.
		if (r * step > bestDistance) break;
		for (let i = -r; i <= r; i++) {
			for (let j = -r; j <= r; j++) {
				if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
				const x = origin.x + i * step;
				const y = origin.y + j * step;
				const distance = Math.hypot(i * step, j * step);
				if (distance > bestDistance || (distance === bestDistance && best && (y > best.y || (y === best.y && x >= best.x)))) continue;
				if (free(x, y)) {
					best = { x, y };
					bestDistance = distance;
				}
			}
		}
	}
	return best ?? emptySpot(others, w, h, opts.measure);
}

/** Notes never open taller than this by themselves: the rest of the text scrolls. */
export const NOTE_MAX_HEIGHT = 560;

/**
 * About how tall a note of this markdown is drawn `w` wide: its lines wrapped at the note's text size, headings a
 * little taller, pictures at the width of the note. A guess for placing and sizing, not a measurement.
 */
export function noteHeightFor(markdown: string, w: number): number {
	const perLine = Math.max(16, Math.floor((w - 28) / 7));
	let height = 40;
	let fenced = false;
	for (const raw of markdown.split("\n")) {
		const line = raw.trimEnd();
		if (line.startsWith("```")) {
			fenced = !fenced;
			height += 18;
		} else if (fenced) height += 18;
		else if (/^\s*!\[[^\]]*\]\([^)]+\)\s*$/.test(line)) height += Math.round((w - 28) * 0.6) + 8;
		else if (/^#{1,6}\s/.test(line)) height += 30;
		else if (line === "") height += 6;
		else height += 20 * Math.ceil(line.length / perLine);
	}
	return height;
}

/**
 * The size a note an agent wrote opens at, from its markdown: wider when it holds pictures, tables, code or long
 * lines, so it does not come out as a narrow column; a height only when it would otherwise grow past
 * `NOTE_MAX_HEIGHT` (it then scrolls). A short note keeps the default width and sizes itself.
 */
export function noteSizeFor(markdown: string): { w: number; h?: number } {
	const lines = markdown.split("\n");
	const images = lines.filter((l) => /^\s*!\[[^\]]*\]\([^)]+\)\s*$/.test(l)).length;
	const tables = lines.filter((l, i) => /^\s*\|/.test(l) && !/^\s*\|/.test(lines[i - 1] ?? "")).length;
	const code = lines.some((l) => l.trimStart().startsWith("```"));
	const longest = Math.max(0, ...lines.map((l) => l.length));
	let w = DEFAULT_WIDTH.note;
	if (images + tables >= 2) w = 560;
	else if (images || tables || code || longest > 70) w = 480;
	else if (markdown.length > 600) w = 360;
	const height = noteHeightFor(markdown, w);
	return height > NOTE_MAX_HEIGHT ? { w, h: NOTE_MAX_HEIGHT } : { w };
}

/**
 * A place for a new block of the given size that covers nothing: the first
 * gap inside the area the canvas already uses, scanning row by row, or else
 * just to the right of everything. For blocks nobody positioned by hand
 * (a note an agent wrote, a screenshot, a new container).
 */
export function emptySpot(blocks: readonly Block[], w = 280, h = 200, measure?: MeasureBlock): { x: number; y: number } {
	const top = blocks.filter((b) => !b.parent);
	if (top.length === 0) return { x: 60, y: 60 };
	const hits = (x: number, y: number) => overlapsAny({ x, y, w, h }, top, PLACE_GAP, measure);
	const minX = Math.min(...top.map((b) => b.x));
	const minY = Math.min(...top.map((b) => b.y));
	const maxRight = Math.max(...top.map((b) => b.x + b.w));
	const maxBottom = Math.max(...top.map((b) => b.y + heightOf(b, measure)));
	for (let y = minY; y + h <= maxBottom; y += 20) {
		for (let x = minX; x + w <= maxRight; x += 20) if (!hits(x, y)) return { x, y };
	}
	return { x: maxRight + 40, y: minY };
}

/** A free spot for a block beside `anchor` (to its right, moving down), or `emptySpot` when that column is full or the anchor sits in a group. */
export function spotBeside(blocks: Block[], anchor: Block, w = 280, h = 200, measure?: MeasureBlock): { x: number; y: number } {
	if (anchor.parent) return emptySpot(blocks, w, h, measure);
	const hits = (x: number, y: number) => overlapsAny({ x, y, w, h }, blocks, PLACE_GAP, measure);
	const x = anchor.x + anchor.w + 40;
	for (let y = anchor.y + 20; y < anchor.y + 2020; y += 20) if (!hits(x, y)) return { x, y };
	return emptySpot(blocks, w, h, measure);
}

/**
 * Trees went: a tree block becomes a note holding its outline, at the same place and with the same id, so what points
 * at it still finds it. `write` puts the Markdown into the note's text (a fragment of this document). True when any changed.
 */
export function treesToNotes(doc: Y.Doc, write: (noteId: string, markdown: string) => void, origin?: unknown): boolean {
	const blocks = blocksMap(doc);
	const trees = readBlocks(doc).filter((b): b is Extract<Block, { type: "tree" }> => b.type === "tree");
	if (!trees.length) return false;
	doc.transact(() => {
		for (const tree of trees) {
			const outline = treeNodes(tree.nodes)
				.map(({ node, depth }) => `${"  ".repeat(depth)}- ${node.title}`)
				.join("\n");
			const { nodes: _nodes, source: _source, ...rest } = tree;
			blocks.set(tree.id, Block.parse({ ...rest, type: "note" }));
			write(tree.id, `${tree.title ? `# ${tree.title}\n\n` : ""}${outline}\n`);
		}
	}, origin);
	return true;
}
