/**
 * Groups drawn as frames on the canvas itself, like Figma's frames: a thin border around blocks that keep their own
 * size and place. A group stays a `context` block and its members keep `parent`, with their `x`,`y` relative to the
 * frame's top-left corner, so a member is drawn at the frame's place plus its own, and moving the frame moves it.
 */
import type { Block } from "@yard/shared/canvas";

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
		for (const b of boxes) rel.set(b.id, { x: b.x, y: b.y });
		// Never smaller than what it holds: a note that grew past the bottom is still inside.
		const box = boundsOf(boxes)!;
		size.set(frame.id, { w: Math.max(frame.w, box.x + box.w + FRAME_PAD), h: Math.max(frame.h ?? 0, box.y + box.h + FRAME_PAD) });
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
	return { abs, rel };
}
