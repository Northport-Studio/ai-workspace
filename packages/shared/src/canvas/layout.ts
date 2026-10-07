/**
 * Layouts of a canvas: where a new block goes (`placeNew`), and how the blocks already there are laid out on request
 * (`arrange`, the `yard-canvas layout` command). The canvas's layout is one of its settings (`CanvasSettings`), so
 * the web app placing what a person adds and the runner placing what an agent adds search the same way. Pure:
 * blocks in, positions out.
 */
import type { Block, CanvasLayout, Edge } from "./model.ts";
import { boxesTouch, boxOf, emptySpot, heightOf, nearestFreeSpot, PLACE_GAP, type BlockBox, type MeasureBlock } from "./ops.ts";

export interface Point {
	x: number;
	y: number;
}

/** Space between blocks a layout puts side by side, and between the columns of a tree. */
const GAP = 40;
const TREE_COLUMN_GAP = 80;

interface PlaceOptions {
	/** Where the block should go when the layout leaves a choice (`free`): next to what it came from, or the view's middle. */
	near?: Point;
	measure?: MeasureBlock;
	/** Blocks that take no room (they are about to move into a group, or it is the block being placed). */
	without?: ReadonlySet<string>;
	gap?: number;
}

/**
 * Where a new block of `w`×`h` goes on a canvas laid out as `layout`, covering nothing: `free` takes the free place
 * nearest `near` (or the first gap in the area the canvas uses); `grid` the next free cell of its rows; `column` the
 * first free place under the others; `radial` the nearest free place on rings around the middle; `tree` a free
 * place in a new column to the right.
 */
export function placeNew(blocks: readonly Block[], w: number, h: number, layout: CanvasLayout, opts: PlaceOptions = {}): Point {
	const gap = opts.gap ?? PLACE_GAP;
	const top = blocks.filter((b) => !b.parent && !opts.without?.has(b.id));
	if (layout === "free" || top.length === 0) {
		if (top.length === 0) return opts.near ? { x: Math.round(opts.near.x), y: Math.round(opts.near.y) } : { x: 60, y: 60 };
		return opts.near ? nearestFreeSpot(top, w, h, opts.near, { measure: opts.measure, gap }) : emptySpot(top, w, h, opts.measure);
	}
	const boxes = top.map((b) => boxOf(b, opts.measure));
	const free = (p: Point) => !boxes.some((b) => boxesTouch({ ...p, w, h }, b, gap));
	const area = bounds(boxes);
	for (const p of candidates(layout, area, boxes, w, h)) {
		const spot = { x: Math.round(p.x), y: Math.round(p.y) };
		if (free(spot)) return spot;
	}
	return nearestFreeSpot(top, w, h, opts.near ?? { x: area.x, y: area.y + area.h + gap }, { measure: opts.measure, gap });
}

function* candidates(layout: Exclude<CanvasLayout, "free">, area: BlockBox, boxes: BlockBox[], w: number, h: number): Generator<Point> {
	switch (layout) {
		case "grid": {
			const cellW = Math.max(w, ...boxes.map((b) => b.w)) + GAP;
			const cellH = Math.max(h, ...boxes.map((b) => b.h)) + GAP;
			const columns = Math.max(3, Math.ceil(Math.sqrt(boxes.length + 1)));
			for (let i = 0; i < (boxes.length + columns) * 4; i++) yield { x: area.x + (i % columns) * cellW, y: area.y + Math.floor(i / columns) * cellH };
			return;
		}
		case "column":
			for (let y = area.y; y <= area.y + area.h + h + GAP * 2; y += 20) yield { x: area.x, y };
			return;
		case "tree": {
			const x = area.x + area.w + TREE_COLUMN_GAP;
			for (let y = area.y; y <= area.y + area.h + h; y += 20) yield { x, y };
			return;
		}
		case "radial": {
			const centre = { x: area.x + area.w / 2, y: area.y + area.h / 2 };
			const step = Math.max(w, h) + GAP;
			for (let ring = 1; ring <= 30; ring++) {
				const r = ring * step;
				const count = Math.max(6, Math.ceil((2 * Math.PI * r) / (Math.min(w, h) + GAP)));
				for (let i = 0; i < count; i++) {
					const a = (i / count) * 2 * Math.PI - Math.PI / 2;
					yield { x: centre.x + r * Math.cos(a) - w / 2, y: centre.y + r * Math.sin(a) - h / 2 };
				}
			}
			return;
		}
	}
}

/** The box around these boxes. */
function bounds(boxes: readonly BlockBox[]): BlockBox {
	const x = Math.min(...boxes.map((b) => b.x));
	const y = Math.min(...boxes.map((b) => b.y));
	return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** Reading order: top to bottom, then left to right (a block is on the same row as one up to 40 px higher). */
const reading = (a: Block, b: Block) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x) || a.id.localeCompare(b.id);

export interface Move {
	id: string;
	x: number;
	y: number;
}

export interface TreeArrangement {
	moves: Move[];
	/** Parent → child pairs of the tree, for connectors where there are none yet. */
	links: { from: string; to: string }[];
}

/**
 * New places for the blocks on the canvas itself (not inside groups), laid out from where the first of them (in
 * reading order) is: `grid` in rows of about √n, `column` one under the other, `radial` the first in the middle and
 * the rest on rings around it. `tree` is `arrangeTree`. Blocks keep their size.
 */
export function arrange(blocks: readonly Block[], layout: Exclude<CanvasLayout, "free" | "tree">, measure?: MeasureBlock): Move[] {
	const top = blocks.filter((b) => !b.parent).sort(reading);
	if (!top.length) return [];
	const origin = { x: Math.min(...top.map((b) => b.x)), y: Math.min(...top.map((b) => b.y)) };
	const height = (b: Block) => heightOf(b, measure);
	const moves: Move[] = [];
	if (layout === "column") {
		let y = origin.y;
		for (const b of top) {
			moves.push({ id: b.id, x: origin.x, y });
			y += height(b) + GAP;
		}
		return moves;
	}
	if (layout === "grid") {
		const columns = Math.max(1, Math.ceil(Math.sqrt(top.length)));
		const widths = Array.from({ length: columns }, (_, c) => Math.max(0, ...top.filter((_, i) => i % columns === c).map((b) => b.w)));
		let y = origin.y;
		for (let row = 0; row * columns < top.length; row++) {
			const items = top.slice(row * columns, row * columns + columns);
			let x = origin.x;
			items.forEach((b, c) => {
				moves.push({ id: b.id, x, y });
				x += widths[c]! + GAP;
			});
			y += Math.max(...items.map(height)) + GAP;
		}
		return moves;
	}
	// Radial: the first in the middle, the others on rings around it, each ring as far out as its largest block needs.
	const [first, ...rest] = top;
	const centre = { x: origin.x + first!.w / 2, y: origin.y + height(first!) / 2 };
	moves.push({ id: first!.id, x: origin.x, y: origin.y });
	let radius = Math.max(first!.w, height(first!)) / 2;
	let left = rest;
	while (left.length) {
		const size = Math.max(...left.slice(0, 8).map((b) => Math.max(b.w, height(b))));
		radius += size / 2 + GAP + size / 2;
		const fits = Math.max(4, Math.floor((2 * Math.PI * radius) / (size + GAP)));
		const ring = left.slice(0, fits);
		left = left.slice(fits);
		ring.forEach((b, i) => {
			const a = (i / ring.length) * 2 * Math.PI - Math.PI / 2;
			moves.push({ id: b.id, x: Math.round(centre.x + radius * Math.cos(a) - b.w / 2), y: Math.round(centre.y + radius * Math.sin(a) - height(b) / 2) });
		});
	}
	return moves;
}

/**
 * A hierarchy laid out left to right: each level a column, each parent level with the middle of its children, every
 * subtree below the one before. The tree comes from the connectors: those out of `root` (followed either way round),
 * or, without one, the blocks no connector points at as roots and each connector from parent to child. A block in a
 * group stands for its group. Without connectors, it comes from the groups: each top-level group is a parent whose
 * members are its children (`links` then names the connectors to draw; the caller takes the members out of the group).
 * Blocks the tree does not reach stay where they are.
 */
export function arrangeTree(blocks: readonly Block[], edges: readonly Edge[], opts: { root?: string; measure?: MeasureBlock } = {}): TreeArrangement {
	const byId = new Map(blocks.map((b) => [b.id, b]));
	/** The block itself on the canvas, or the outermost group it sits in. */
	const shown = (id: string): string | null => {
		const seen = new Set<string>();
		let b = byId.get(id);
		while (b?.parent && !seen.has(b.id)) {
			seen.add(b.id);
			b = byId.get(b.parent);
		}
		return b && !b.parent ? b.id : null;
	};
	const children = new Map<string, string[]>();
	const add = (from: string, to: string) => {
		const list = children.get(from) ?? [];
		if (!list.includes(to)) list.push(to);
		children.set(from, list);
	};
	let roots: string[] = [];
	const links: { from: string; to: string }[] = [];
	const pairs = edges.flatMap((e) => {
		const from = shown(e.from);
		const to = shown(e.to);
		return from && to && from !== to ? [{ from, to }] : [];
	});
	if (opts.root) {
		const root = shown(opts.root);
		if (!root) return { moves: [], links: [] };
		roots = [root];
		// Followed either way round, breadth first: each block hangs off the first block that reaches it.
		const reached = new Set([root]);
		for (let queue = [root]; queue.length; ) {
			const next: string[] = [];
			for (const id of queue) {
				const near = pairs.flatMap((p) => (p.from === id ? [p.to] : p.to === id ? [p.from] : [])).sort((a, b) => reading(byId.get(a)!, byId.get(b)!));
				for (const other of near) {
					if (reached.has(other)) continue;
					reached.add(other);
					add(id, other);
					next.push(other);
				}
			}
			queue = next;
		}
	} else if (pairs.length) {
		const targets = new Set(pairs.map((p) => p.to));
		const inTree = [...new Set(pairs.flatMap((p) => [p.from, p.to]))];
		roots = inTree.filter((id) => !targets.has(id)).sort((a, b) => reading(byId.get(a)!, byId.get(b)!));
		// Only cycles: the first in reading order starts it.
		if (!roots.length) roots = [inTree.sort((a, b) => reading(byId.get(a)!, byId.get(b)!))[0]!];
		const reached = new Set(roots);
		for (let queue = [...roots]; queue.length; ) {
			const next: string[] = [];
			for (const id of queue) {
				for (const p of pairs.filter((p) => p.from === id).sort((a, b) => reading(byId.get(a.to)!, byId.get(b.to)!))) {
					if (reached.has(p.to)) continue;
					reached.add(p.to);
					add(id, p.to);
					next.push(p.to);
				}
			}
			queue = next;
		}
	} else {
		const groups = blocks.filter((b) => b.type === "context" && !b.parent).sort(reading);
		for (const group of groups) {
			const members = blocks.filter((b) => b.parent === group.id).sort(reading);
			roots.push(group.id);
			for (const m of members) {
				add(group.id, m.id);
				links.push({ from: group.id, to: m.id });
			}
		}
	}
	if (!roots.length) return { moves: [], links };

	const nodes = new Set<string>();
	const walk = (id: string) => {
		nodes.add(id);
		for (const c of children.get(id) ?? []) walk(c);
	};
	roots.forEach(walk);
	/** Members taken out of their group sit at their group's place until moved: measured as the blocks they will be. */
	const node = (id: string) => byId.get(id)!;
	const height = (id: string) => heightOf(node(id), opts.measure);
	const depthOf = new Map<string, number>();
	const setDepth = (id: string, d: number) => {
		depthOf.set(id, d);
		for (const c of children.get(id) ?? []) setDepth(c, d + 1);
	};
	roots.forEach((r) => setDepth(r, 0));
	const columns: number[] = [];
	for (const id of nodes) {
		const d = depthOf.get(id)!;
		columns[d] = Math.max(columns[d] ?? 0, node(id).w);
	}
	const columnX: number[] = [];
	const placedRoots = roots.map((r) => node(r));
	const origin = { x: Math.min(...placedRoots.map((b) => b.x)), y: Math.min(...placedRoots.map((b) => b.y)) };
	columns.forEach((w, d) => (columnX[d] = d === 0 ? origin.x : columnX[d - 1]! + columns[d - 1]! + TREE_COLUMN_GAP));

	const moves: Move[] = [];
	let cursor = origin.y;
	/** Lays out a subtree from `cursor` down; returns the top of the node itself. */
	const place = (id: string): number => {
		const kids = children.get(id) ?? [];
		const h = height(id);
		let y: number;
		if (!kids.length) {
			y = cursor;
			cursor += h + GAP / 2;
		} else {
			const start = cursor;
			const tops = kids.map(place);
			const last = kids.at(-1)!;
			const span = { top: tops[0]!, bottom: tops.at(-1)! + height(last) };
			y = Math.max(start, Math.round((span.top + span.bottom) / 2 - h / 2));
			cursor = Math.max(cursor, y + h + GAP / 2);
		}
		moves.push({ id, x: columnX[depthOf.get(id)!]!, y });
		return y;
	};
	for (const r of roots) {
		place(r);
		cursor += GAP;
	}
	return { moves, links };
}
