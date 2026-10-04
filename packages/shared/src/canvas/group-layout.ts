/**
 * Where a group's members sit inside it. A member's `x`,`y` are in the group's own space: the group is a small canvas
 * of its own, drawn scaled down on its block and full size in its window. The origin of that space means nothing; a
 * view fits what is there.
 *
 * Older documents did not keep a member's position: members a runner copied into a project all sit at 0,0, and a block
 * dropped on a group kept the canvas position it was dropped from, maybe far from the others. `groupLayout` keeps
 * every member that sits well and lays out the rest in rows below them, so such a group still reads.
 */
import type * as Y from "yjs";
import type { Block } from "./model.ts";
import { blocksMap, getBlock, readBlocks } from "./ops.ts";

export interface GroupRect {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** Space between members laid out by `groupLayout` and `placeInGroup`. */
export const GROUP_GAP = 24;
/** A member further than this from the others is laid out again: it kept a position from somewhere else. */
const FAR = 1600;
/** Two members that overlap by more than this share of the smaller one are stacked: the later one is laid out again. */
const STACKED = 0.5;
/** Rows of members laid out again are at least this wide. */
const MIN_ROW = 640;

const byCreation = (a: Block, b: Block) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id);

/** The box around some rects, or null for none. */
export function boundsOf(rects: Iterable<GroupRect>): GroupRect | null {
	let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
	for (const r of rects) {
		if (!box) box = { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h };
		else box = { x0: Math.min(box.x0, r.x), y0: Math.min(box.y0, r.y), x1: Math.max(box.x1, r.x + r.w), y1: Math.max(box.y1, r.y + r.h) };
	}
	return box ? { x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0 } : null;
}

function stacked(a: GroupRect, b: GroupRect): boolean {
	const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
	const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
	if (w <= 0 || h <= 0) return false;
	return w * h > STACKED * Math.min(a.w * a.h, b.w * b.h);
}

function far(r: GroupRect, box: GroupRect): boolean {
	const dx = Math.max(box.x - (r.x + r.w), r.x - (box.x + box.w), 0);
	const dy = Math.max(box.y - (r.y + r.h), r.y - (box.y + box.h), 0);
	return dx > FAR || dy > FAR;
}

/**
 * Where each member of a group is drawn, in the group's space, oldest member first. A member keeps its own position
 * unless it sits on top of an older one or far away from the others; those are laid out in rows below the rest.
 * `heightOf` gives the height of a member that sizes itself to its content.
 */
export function groupLayout(members: readonly Block[], heightOf: (block: Block) => number): Map<string, GroupRect> {
	const sorted = [...members].sort(byCreation);
	const kept: GroupRect[] = [];
	const out = new Map<string, GroupRect>();
	const rest: Block[] = [];
	for (const member of sorted) {
		const rect = { x: Math.round(member.x), y: Math.round(member.y), w: member.w, h: member.h ?? heightOf(member) };
		const box = boundsOf(kept);
		if (kept.some((other) => stacked(rect, other)) || (box && far(rect, box))) rest.push(member);
		else {
			kept.push(rect);
			out.set(member.id, rect);
		}
	}
	if (rest.length === 0) return out;
	const box = boundsOf(kept);
	const left = box?.x ?? 0;
	const rowWidth = Math.max(box?.w ?? 0, MIN_ROW);
	let x = left;
	let y = box ? box.y + box.h + GROUP_GAP : 0;
	let rowHeight = 0;
	for (const member of rest) {
		const h = member.h ?? heightOf(member);
		if (x > left && x + member.w > left + rowWidth) {
			x = left;
			y += rowHeight + GROUP_GAP;
			rowHeight = 0;
		}
		out.set(member.id, { x, y, w: member.w, h });
		x += member.w + GROUP_GAP;
		rowHeight = Math.max(rowHeight, h);
	}
	return out;
}

/**
 * Gives blocks that were just moved into a group a place in it, keeping their arrangement among themselves: their
 * top-left corner goes to `at` (a point in the group's space, such as where they were dropped in its window), or else
 * to the right of what the group already holds. Into an empty group without `at` they keep their positions.
 */
export function placeInGroup(doc: Y.Doc, ids: readonly string[], groupId: string, heightOf: (block: Block) => number, at?: { x: number; y: number }, origin?: unknown): void {
	const moving = new Set(ids);
	const all = readBlocks(doc);
	const placing = all.filter((b) => moving.has(b.id) && b.parent === groupId);
	if (placing.length === 0) return;
	const others = groupLayout(
		all.filter((b) => b.parent === groupId && !moving.has(b.id)),
		heightOf,
	);
	const from = boundsOf(placing.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h ?? heightOf(b) })))!;
	const around = boundsOf(others.values());
	const to = at ?? (around ? { x: around.x + around.w + GROUP_GAP, y: around.y } : null);
	if (!to) return;
	const dx = Math.round(to.x - from.x);
	const dy = Math.round(to.y - from.y);
	if (dx === 0 && dy === 0) return;
	doc.transact(() => {
		for (const block of placing) {
			const current = getBlock(doc, block.id);
			if (current) blocksMap(doc).set(block.id, { ...current, x: current.x + dx, y: current.y + dy });
		}
	}, origin);
}
