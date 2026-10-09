/**
 * Groups drawn as frames on the canvas itself, like Figma's frames: a thin border around blocks that keep their own
 * size and place. A group stays a `context` block and its members keep `parent`, with their `x`,`y` relative to the
 * frame's top-left corner, so a member is drawn at the frame's place plus its own, and moving the frame moves it.
 *
 * Older documents kept members in a space of the group's own whose origin meant nothing (a member could keep the canvas
 * position it had before it was grouped, or sit at 0,0). Such a frame is recognised by members that do not sit inside
 * its box (or sit on top of each other): they are laid out as before (`groupLayout`) and drawn `FRAME_PAD` in from the
 * frame's corner, with the frame sized around them. The first change to a frame writes that down (`frameFixes`), so
 * nothing jumps; until then nothing is written, and no document is migrated.
 */
import { groupLayout, type Block } from "@yard/shared/canvas";

/** Room between a frame's border and the blocks inside it, when it is fitted to them or grows to hold one. */
export const FRAME_PAD = 16;

export interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface FrameLayout {
	/** Every block's place on the canvas, members included; frames with the size they are drawn at. */
	abs: Map<string, Box>;
	/** Each member's place relative to its frame's top-left corner, as it is drawn. */
	rel: Map<string, { x: number; y: number }>;
	/** Frames of an older document whose members are drawn somewhere else than their stored place says. */
	legacy: Set<string>;
}

/** Two boxes overlap by more than this share of the smaller one: they are stacked. */
const STACKED = 0.5;

function stacked(a: Box, b: Box): boolean {
	const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
	const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
	return w > 0 && h > 0 && w * h > STACKED * Math.min(a.w * a.h, b.w * b.h);
}

/** The box around some boxes, or null for none. */
export function boundsOf(boxes: Iterable<Box>): Box | null {
	let out: { x0: number; y0: number; x1: number; y1: number } | null = null;
	for (const b of boxes) {
		if (!out) out = { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h };
		else out = { x0: Math.min(out.x0, b.x), y0: Math.min(out.y0, b.y), x1: Math.max(out.x1, b.x + b.w), y1: Math.max(out.y1, b.y + b.h) };
	}
	return out ? { x: out.x0, y: out.y0, w: out.x1 - out.x0, h: out.y1 - out.y0 } : null;
}

/** The frames a block sits in, nearest first. Stops at a loop, should a broken document hold one. */
export function framesAround(byId: ReadonlyMap<string, Block>, id: string): string[] {
	const out: string[] = [];
	for (let parent = byId.get(id)?.parent; parent && !out.includes(parent) && parent !== id && byId.has(parent); parent = byId.get(parent)?.parent) out.push(parent);
	return out;
}

/**
 * Where everything is drawn. `heightOf` gives the height of a block that sizes itself to its content. Members of a
 * member that is missing (deleted, archived) are left out of the frame sizes but still placed.
 */
export function layoutFrames(blocks: readonly Block[], heightOf: (block: Block) => number): FrameLayout {
	const byId = new Map(blocks.map((block) => [block.id, block]));
	const children = new Map<string, Block[]>();
	for (const block of blocks) {
		if (!block.parent || !byId.has(block.parent)) continue;
		const list = children.get(block.parent);
		if (list) list.push(block);
		else children.set(block.parent, [block]);
	}
	const rel = new Map<string, { x: number; y: number }>();
	const size = new Map<string, { w: number; h: number }>();
	const legacy = new Set<string>();
	const sizeOf = (block: Block) => size.get(block.id) ?? { w: block.w, h: block.type === "context" ? (block.h ?? 0) : heightOf(block) };

	// Inner frames first: a frame's size depends on the frames inside it.
	const done = new Set<string>();
	const visit = (frame: Block, path: Set<string>) => {
		if (done.has(frame.id) || path.has(frame.id)) return;
		path.add(frame.id);
		const members = children.get(frame.id) ?? [];
		for (const member of members) if (member.type === "context") visit(member, path);
		done.add(frame.id);
		if (members.length === 0) return;
		const boxes = members.map((member) => ({ id: member.id, x: member.x, y: member.y, ...sizeOf(member) }));
		const inside = boxes.every((b) => b.x >= 0 && b.y >= 0 && b.x < frame.w && b.y < (frame.h ?? 0)) && !boxes.some((a, i) => boxes.some((b, j) => j > i && stacked(a, b)));
		if (inside) {
			for (const b of boxes) rel.set(b.id, { x: b.x, y: b.y });
			// Never smaller than what it holds: a note that grew past the bottom is still inside.
			const box = boundsOf(boxes)!;
			size.set(frame.id, { w: Math.max(frame.w, box.x + box.w + FRAME_PAD), h: Math.max(frame.h ?? 0, box.y + box.h + FRAME_PAD) });
			return;
		}
		legacy.add(frame.id);
		const laid = groupLayout(members, (member) => sizeOf(member).h);
		const placed = members.map((member) => {
			const at = laid.get(member.id) ?? { x: member.x, y: member.y };
			return { id: member.id, x: at.x, y: at.y, ...sizeOf(member) };
		});
		const box = boundsOf(placed)!;
		for (const b of placed) rel.set(b.id, { x: Math.round(b.x - box.x + FRAME_PAD), y: Math.round(b.y - box.y + FRAME_PAD) });
		size.set(frame.id, { w: Math.round(box.w + 2 * FRAME_PAD), h: Math.round(box.h + 2 * FRAME_PAD) });
	};
	for (const block of blocks) if (block.type === "context") visit(block, new Set());

	// Then down from the canvas: a member is drawn at its frame's place plus its own.
	const abs = new Map<string, Box>();
	const place = (block: Block, path: Set<string>): Box => {
		const known = abs.get(block.id);
		if (known) return known;
		const own = sizeOf(block);
		const parent = block.parent ? byId.get(block.parent) : undefined;
		let at = { x: block.x, y: block.y };
		if (parent && !path.has(parent.id)) {
			path.add(block.id);
			const frame = place(parent, path);
			const r = rel.get(block.id) ?? { x: block.x, y: block.y };
			at = { x: frame.x + r.x, y: frame.y + r.y };
		}
		const box = { x: at.x, y: at.y, w: own.w, h: own.h };
		abs.set(block.id, box);
		return box;
	};
	for (const block of blocks) place(block, new Set());
	return { abs, rel, legacy };
}

/**
 * What to write so that every older frame's members are stored where they are drawn, relative to the frame, and the
 * frame has the size it is drawn at. Written in the same change as the first edit of a frame.
 */
export function frameFixes(blocks: readonly Block[], layout: FrameLayout): { id: string; patch: Partial<Box> }[] {
	if (layout.legacy.size === 0) return [];
	const out: { id: string; patch: Partial<Box> }[] = [];
	for (const block of blocks) {
		if (block.parent && layout.legacy.has(block.parent)) {
			const r = layout.rel.get(block.id);
			if (r && (r.x !== block.x || r.y !== block.y)) out.push({ id: block.id, patch: { x: r.x, y: r.y } });
		}
		if (layout.legacy.has(block.id)) {
			const box = layout.abs.get(block.id);
			if (box) out.push({ id: block.id, patch: { w: box.w, h: box.h } });
		}
	}
	return out;
}

/**
 * How a frame grows to hold its members with `FRAME_PAD` around them: how far its top-left corner moves (members are
 * moved back by as much, so they stay where they are on the canvas) and its new size. Null when it already holds them.
 * `members` are relative to the frame.
 */
export function growToHold(frame: { w: number; h: number }, members: readonly Box[]): { dx: number; dy: number; w: number; h: number } | null {
	const box = boundsOf(members);
	if (!box) return null;
	const dx = Math.min(0, box.x - FRAME_PAD);
	const dy = Math.min(0, box.y - FRAME_PAD);
	const w = Math.max(frame.w - dx, box.x + box.w + FRAME_PAD - dx);
	const h = Math.max(frame.h - dy, box.y + box.h + FRAME_PAD - dy);
	if (dx === 0 && dy === 0 && w === frame.w && h === frame.h) return null;
	return { dx, dy, w: Math.round(w), h: Math.round(h) };
}

/** The frame a box's centre lies in, the innermost (the deepest, then the one drawn last) when frames overlap. */
export function frameAt(center: { x: number; y: number }, frames: readonly { id: string; box: Box; depth: number }[]): string | null {
	let found: { id: string; depth: number } | null = null;
	for (const frame of frames) {
		const b = frame.box;
		if (center.x < b.x || center.x > b.x + b.w || center.y < b.y || center.y > b.y + b.h) continue;
		if (!found || frame.depth >= found.depth) found = { id: frame.id, depth: frame.depth };
	}
	return found?.id ?? null;
}
