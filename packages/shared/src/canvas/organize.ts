/**
 * "Organize…" on a canvas: where every block on the canvas itself would go. Pure layout, no document: the canvas
 * passes the blocks with the heights it measured and writes the moves back as one change.
 *
 *   by type        One tidy grid section per kind (notes, images, files, links, repos with their code excerpts
 *                  beside them, groups, the rest), shelved left to right from the top-left of what is there.
 *   by proximity   Blocks that lie within `distance` of each other form an island. Each island is tidied by type
 *                  where it is, around its own centre; islands that would then overlap are pushed apart. Blocks
 *                  that belong to no island are collected into one tidy area of their own, beside the islands.
 *
 * Blocks inside groups are not passed in and so never move: they stay inside their group.
 */
import type { BlockType } from "./model.ts";

export type OrganizeMode = "type" | "proximity";

/** The sections a canvas is organized into, in the order they are laid out. */
export const ORGANIZE_KINDS = ["note", "image", "file", "link", "repo", "group", "other"] as const;
export type OrganizeKind = (typeof ORGANIZE_KINDS)[number];

export const ORGANIZE_LABELS: Record<OrganizeKind, string> = { note: "notes", image: "images", file: "files", link: "links", repo: "repos", group: "groups", other: "other" };

/** A block on the canvas itself, with the box it takes up (its measured height when it sizes to its content). */
export interface OrganizeItem {
	id: string;
	type: BlockType;
	x: number;
	y: number;
	w: number;
	h: number;
	/** A code block: the repo block it was extracted from. It is laid out beside that repo. */
	repoBlockId?: string;
}

export interface OrganizeOptions {
	mode: OrganizeMode;
	/** By proximity: blocks whose boxes are at most this far apart (canvas px) are one island. */
	distance?: number;
	/** Between blocks of a section. */
	gap?: number;
	/** Between sections, and between islands. */
	sectionGap?: number;
}

export interface OrganizedRect {
	id: string;
	kind: OrganizeKind;
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface OrganizePlan {
	/** Where each block goes; only the ones that change place. */
	moves: { id: string; x: number; y: number }[];
	/** Every block's box afterwards, for a preview. */
	after: OrganizedRect[];
	/** Every block's box now. */
	before: OrganizedRect[];
	total: number;
	/** By proximity: how many islands were found, and how many blocks are in them. Zero by type. */
	islands: number;
	inIslands: number;
	/** By proximity: blocks that were near nothing. */
	loose: number;
	/** How many blocks of each kind there are. */
	counts: Partial<Record<OrganizeKind, number>>;
	/** Of the `repo` kind, how many are code excerpts (the rest are repo blocks). */
	excerpts: number;
}

export const ORGANIZE_DISTANCE = 120;
const GAP = 24;
const SECTION_GAP = 72;

export function organizeKind(type: BlockType): OrganizeKind {
	switch (type) {
		case "note":
		case "image":
		case "file":
		case "link":
			return type;
		case "repo":
		case "code":
			return "repo";
		case "context":
			return "group";
		default:
			return "other";
	}
}

interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

const right = (b: Box) => b.x + b.w;
const bottom = (b: Box) => b.y + b.h;

/** The empty space between two boxes along the axis where they are furthest apart; 0 when they touch or overlap. */
export function boxGap(a: Box, b: Box): number {
	const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(right(a), right(b)));
	const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(bottom(a), bottom(b)));
	return Math.hypot(dx, dy);
}

function bounds(boxes: Box[]): Box {
	const x = Math.min(...boxes.map((b) => b.x));
	const y = Math.min(...boxes.map((b) => b.y));
	return { x, y, w: Math.max(...boxes.map(right)) - x, h: Math.max(...boxes.map(bottom)) - y };
}

/** Reading order: top to bottom, then left to right, with blocks on about the same line counted as one row. */
const reading = (a: Box, b: Box) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x || a.y - b.y);

/**
 * The islands: groups of blocks connected by being at most `distance` apart, each in reading order. A code block
 * always belongs with its repo block when that is on the canvas. Islands of one block are left out (they are loose).
 */
export function islandsOf(items: OrganizeItem[], distance = ORGANIZE_DISTANCE): { islands: OrganizeItem[][]; loose: OrganizeItem[] } {
	const parent = items.map((_, i) => i);
	const find = (i: number): number => {
		while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
		return i;
	};
	const join = (a: number, b: number) => {
		const ra = find(a);
		const rb = find(b);
		if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
	};
	const index = new Map(items.map((item, i) => [item.id, i]));
	for (let i = 0; i < items.length; i++) {
		for (let j = i + 1; j < items.length; j++) if (boxGap(items[i]!, items[j]!) <= distance) join(i, j);
		const repo = items[i]!.repoBlockId ? index.get(items[i]!.repoBlockId!) : undefined;
		if (repo !== undefined) join(i, repo);
	}
	const sets = new Map<number, OrganizeItem[]>();
	items.forEach((item, i) => {
		const root = find(i);
		const list = sets.get(root);
		if (list) list.push(item);
		else sets.set(root, [item]);
	});
	const islands: OrganizeItem[][] = [];
	const loose: OrganizeItem[] = [];
	for (const set of sets.values()) {
		if (set.length > 1) islands.push(set.sort(reading));
		else loose.push(set[0]!);
	}
	islands.sort((a, b) => reading(bounds(a), bounds(b)));
	return { islands, loose: loose.sort(reading) };
}

/** Something a section places as one cell: a block, or a repo with its code excerpts in a column beside it. */
interface Unit {
	w: number;
	h: number;
	/** Where its blocks go when the unit's top-left corner is at `x`,`y`. */
	place(x: number, y: number): { id: string; x: number; y: number }[];
}

function single(item: OrganizeItem): Unit {
	return { w: item.w, h: item.h, place: (x, y) => [{ id: item.id, x, y }] };
}

function repoUnit(repo: OrganizeItem, code: OrganizeItem[], gap: number): Unit {
	if (code.length === 0) return single(repo);
	const column = Math.max(...code.map((c) => c.w));
	const stack = code.reduce((sum, c) => sum + c.h, 0) + gap * (code.length - 1);
	return {
		w: repo.w + gap + column,
		h: Math.max(repo.h, stack),
		place: (x, y) => {
			const out = [{ id: repo.id, x, y }];
			let top = y;
			for (const c of code) {
				out.push({ id: c.id, x: x + repo.w + gap, y: top });
				top += c.h + gap;
			}
			return out;
		},
	};
}

/** The units of one kind, in reading order. */
function unitsOf(kind: OrganizeKind, items: OrganizeItem[], gap: number): Unit[] {
	if (kind !== "repo") return items.map(single);
	const repos = items.filter((item) => item.type === "repo");
	const used = new Set<string>();
	const units: Unit[] = [];
	for (const repo of repos) {
		const code = items.filter((item) => item.type === "code" && item.repoBlockId === repo.id);
		for (const c of code) used.add(c.id);
		units.push(repoUnit(repo, code, gap));
	}
	// Excerpts whose repo is not among these blocks stand on their own.
	for (const item of items) if (item.type !== "repo" && !used.has(item.id)) units.push(single(item));
	return units;
}

/**
 * A grid: about as many columns as rows (wider units, fewer columns), each column as wide as its widest cell and
 * each row as tall as its tallest, cells at the top-left of their place.
 */
function grid(units: Unit[], gap: number): { w: number; h: number; place(x: number, y: number): { id: string; x: number; y: number }[] } {
	const widest = Math.max(...units.map((u) => u.w));
	const columns = Math.max(1, Math.min(units.length, Math.round(Math.sqrt(units.length * (widest > 400 ? 0.6 : 1.4)))));
	const widths: number[] = Array(columns).fill(0);
	const heights: number[] = [];
	units.forEach((unit, i) => {
		const col = i % columns;
		const row = Math.floor(i / columns);
		widths[col] = Math.max(widths[col]!, unit.w);
		heights[row] = Math.max(heights[row] ?? 0, unit.h);
	});
	const w = widths.reduce((a, b) => a + b, 0) + gap * (columns - 1);
	const h = heights.reduce((a, b) => a + b, 0) + gap * (heights.length - 1);
	return {
		w,
		h,
		place(x, y) {
			const out: { id: string; x: number; y: number }[] = [];
			units.forEach((unit, i) => {
				const col = i % columns;
				const row = Math.floor(i / columns);
				const cx = x + widths.slice(0, col).reduce((a, b) => a + b + gap, 0);
				const cy = y + heights.slice(0, row).reduce((a, b) => a + b + gap, 0);
				out.push(...unit.place(cx, cy));
			});
			return out;
		},
	};
}

/**
 * Blocks tidied by type: one grid per kind, the grids shelved left to right and onto a new shelf once a shelf is
 * about as wide as the whole is tall. Returns its size and where each block goes for a given top-left corner.
 */
function byType(items: OrganizeItem[], gap: number, sectionGap: number): { w: number; h: number; place(x: number, y: number): { id: string; x: number; y: number }[] } {
	const sections = ORGANIZE_KINDS.flatMap((kind) => {
		const of = items.filter((item) => organizeKind(item.type) === kind);
		return of.length ? [grid(unitsOf(kind, of, gap), gap)] : [];
	});
	if (sections.length === 0) return { w: 0, h: 0, place: () => [] };
	const area = sections.reduce((sum, s) => sum + (s.w + sectionGap) * (s.h + sectionGap), 0);
	const limit = Math.max(Math.max(...sections.map((s) => s.w)), Math.sqrt(area) * 1.6);
	const shelves: { sections: typeof sections; w: number; h: number }[] = [];
	for (const section of sections) {
		const shelf = shelves.at(-1);
		if (shelf && shelf.w + sectionGap + section.w <= limit) {
			shelf.sections.push(section);
			shelf.w += sectionGap + section.w;
			shelf.h = Math.max(shelf.h, section.h);
		} else shelves.push({ sections: [section], w: section.w, h: section.h });
	}
	return {
		w: Math.max(...shelves.map((s) => s.w)),
		h: shelves.reduce((sum, s) => sum + s.h, 0) + sectionGap * (shelves.length - 1),
		place(x, y) {
			const out: { id: string; x: number; y: number }[] = [];
			let top = y;
			for (const shelf of shelves) {
				let left = x;
				for (const section of shelf.sections) {
					out.push(...section.place(left, top));
					left += section.w + sectionGap;
				}
				top += shelf.h + sectionGap;
			}
			return out;
		},
	};
}

const overlaps = (a: Box, b: Box, margin: number) => a.x < right(b) + margin && right(a) + margin > b.x && a.y < bottom(b) + margin && bottom(a) + margin > b.y;

/** Moves `box` the shortest way out of every box in `placed` (keeping `margin`), a few rounds at most. */
function separate(box: Box, placed: Box[], margin: number): Box {
	let next = { ...box };
	for (let round = 0; round < 200; round++) {
		const hit = placed.find((other) => overlaps(next, other, margin));
		if (!hit) return next;
		const pushRight = right(hit) + margin - next.x;
		const pushLeft = right(next) + margin - hit.x;
		const pushDown = bottom(hit) + margin - next.y;
		const pushUp = bottom(next) + margin - hit.y;
		// Away from the box it hit, along whichever axis is the shorter way out.
		const cx = next.x + next.w / 2 - (hit.x + hit.w / 2);
		const cy = next.y + next.h / 2 - (hit.y + hit.h / 2);
		const dx = cx >= 0 ? pushRight : -pushLeft;
		const dy = cy >= 0 ? pushDown : -pushUp;
		if (Math.abs(dx) <= Math.abs(dy)) next = { ...next, x: next.x + dx };
		else next = { ...next, y: next.y + dy };
	}
	return next;
}

export function organize(items: OrganizeItem[], options: OrganizeOptions): OrganizePlan {
	const gap = options.gap ?? GAP;
	const sectionGap = options.sectionGap ?? SECTION_GAP;
	const counts: Partial<Record<OrganizeKind, number>> = {};
	for (const item of items) counts[organizeKind(item.type)] = (counts[organizeKind(item.type)] ?? 0) + 1;
	const excerpts = items.filter((item) => item.type === "code").length;
	const before = items.map((item) => ({ id: item.id, kind: organizeKind(item.type), x: item.x, y: item.y, w: item.w, h: item.h }));
	const empty: OrganizePlan = { moves: [], after: before, before, total: items.length, islands: 0, inIslands: 0, loose: 0, counts, excerpts };
	if (items.length === 0) return empty;
	const ordered = [...items].sort(reading);
	const origin = bounds(items);
	const places: { id: string; x: number; y: number }[] = [];
	let islands = 0;
	let inIslands = 0;
	let loose = 0;

	if (options.mode === "type") {
		places.push(...byType(ordered, gap, sectionGap).place(origin.x, origin.y));
	} else {
		const found = islandsOf(ordered, options.distance ?? ORGANIZE_DISTANCE);
		islands = found.islands.length;
		inIslands = found.islands.reduce((sum, island) => sum + island.length, 0);
		loose = found.loose.length;
		const placed: Box[] = [];
		for (const island of found.islands) {
			const now = bounds(island);
			const tidy = byType(island, gap, sectionGap);
			// Around the island's own centre, then out of the way of the islands already placed.
			const wanted = { x: now.x + (now.w - tidy.w) / 2, y: now.y + (now.h - tidy.h) / 2, w: tidy.w, h: tidy.h };
			const box = separate(wanted, placed, sectionGap);
			placed.push(box);
			places.push(...tidy.place(Math.round(box.x), Math.round(box.y)));
		}
		if (found.loose.length) {
			const tidy = byType(found.loose, gap, sectionGap);
			// Beside the islands, top-aligned with what is there; where everything was loose, where it all began.
			const at = placed.length ? { x: Math.max(...placed.map(right)) + sectionGap, y: Math.min(origin.y, ...placed.map((b) => b.y)) } : { x: origin.x, y: origin.y };
			places.push(...tidy.place(Math.round(at.x), Math.round(at.y)));
		}
	}

	const where = new Map(places.map((p) => [p.id, { x: Math.round(p.x), y: Math.round(p.y) }]));
	const after = before.map((rect) => ({ ...rect, ...(where.get(rect.id) ?? {}) }));
	const moves = items.flatMap((item) => {
		const to = where.get(item.id);
		return to && (to.x !== Math.round(item.x) || to.y !== Math.round(item.y)) ? [{ id: item.id, ...to }] : [];
	});
	return { moves, after, before, total: items.length, islands, inIslands, loose, counts, excerpts };
}

/** "12 blocks in 3 islands, 4 loose" or "12 blocks: 5 notes, 4 images, 3 repos". */
export function organizeSummary(plan: OrganizePlan, mode: OrganizeMode): string {
	const blocks = (n: number) => `${n} ${n === 1 ? "block" : "blocks"}`;
	if (plan.total === 0) return "Nothing on the canvas to organize.";
	if (mode === "proximity") {
		if (plan.islands === 0) return `${blocks(plan.total)}, none near another: all collected into one area.`;
		return `${blocks(plan.inIslands)} in ${plan.islands} ${plan.islands === 1 ? "island" : "islands"}${plan.loose ? `, ${plan.loose} loose` : ""}`;
	}
	const count = (n: number, label: string) => `${n} ${n === 1 ? label.replace(/s$/, "") : label}`;
	const parts = ORGANIZE_KINDS.flatMap((kind) => {
		const n = (plan.counts[kind] ?? 0) - (kind === "repo" ? plan.excerpts : 0);
		const out = n > 0 ? [count(n, ORGANIZE_LABELS[kind])] : [];
		if (kind === "repo" && plan.excerpts > 0) out.push(count(plan.excerpts, "code excerpts"));
		return out;
	});
	return `${blocks(plan.total)}: ${parts.join(", ")}`;
}

/** A block for `treeLayout`: its size, and the blocks its arrows lead to. */
export interface TreeNode {
	id: string;
	w: number;
	h: number;
	children: readonly string[];
}

/** Space between the columns of a tree (depths) and between the blocks of one column. */
export const TREE_GAP = { x: 80, y: 28 };

/**
 * Lays out the blocks reachable from `root` through their arrows as a tree growing to the right: one column per
 * depth, each as wide as its widest block, and each block centred beside its children. A block reached twice (or by a
 * cycle) is placed once, under the first parent that reaches it, breadth first. Subtrees take disjoint bands of
 * height and columns do not share x, so no two blocks of the tree overlap. Returns the place of every block in the
 * tree, root first, with the root's top-left at `origin`.
 */
export function treeLayout(root: string, nodes: ReadonlyMap<string, TreeNode>, origin: { x: number; y: number }, gap = TREE_GAP): { id: string; x: number; y: number }[] {
	const top = nodes.get(root);
	if (!top) return [];
	// Breadth first, so a block reached by two paths sits at its shallowest depth.
	const depth = new Map<string, number>([[root, 0]]);
	const kids = new Map<string, string[]>();
	const queue = [root];
	while (queue.length) {
		const id = queue.shift()!;
		const own: string[] = [];
		for (const child of nodes.get(id)?.children ?? []) {
			if (depth.has(child) || !nodes.has(child)) continue;
			depth.set(child, depth.get(id)! + 1);
			own.push(child);
			queue.push(child);
		}
		kids.set(id, own);
	}
	// Columns: x of each depth, after the widest block of the depth before.
	const widths: number[] = [];
	for (const [id, d] of depth) widths[d] = Math.max(widths[d] ?? 0, nodes.get(id)!.w);
	const columnX: number[] = [origin.x];
	for (let d = 1; d < widths.length; d++) columnX[d] = columnX[d - 1]! + widths[d - 1]! + gap.x;
	// How tall each subtree's band is: its own block, or its children stacked, whichever is taller.
	const band = new Map<string, number>();
	const bandOf = (id: string): number => {
		const known = band.get(id);
		if (known !== undefined) return known;
		const children = kids.get(id) ?? [];
		const stacked = children.reduce((sum, c) => sum + bandOf(c), 0) + gap.y * Math.max(0, children.length - 1);
		const h = Math.max(nodes.get(id)!.h, stacked);
		band.set(id, h);
		return h;
	};
	const out: { id: string; x: number; y: number }[] = [];
	const place = (id: string, bandTop: number) => {
		const height = bandOf(id);
		const node = nodes.get(id)!;
		out.push({ id, x: Math.round(columnX[depth.get(id)!]!), y: Math.round(bandTop + (height - node.h) / 2) });
		const children = kids.get(id) ?? [];
		const stacked = children.reduce((sum, c) => sum + bandOf(c), 0) + gap.y * Math.max(0, children.length - 1);
		let y = bandTop + (height - stacked) / 2;
		for (const child of children) {
			place(child, y);
			y += bandOf(child) + gap.y;
		}
	};
	// The root keeps its own top-left: its band starts where that puts it.
	place(root, origin.y - (bandOf(root) - top.h) / 2);
	return out;
}
