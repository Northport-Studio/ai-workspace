import type { Point } from "./geometry.ts";
import type { CanvasPerson } from "./host.ts";

/**
 * Where the blocks other people are dragging should be (canvas px): where each block was when their drag was
 * first seen, plus the drag's offset. `stored` gives a block's place in the document (null for a block that is
 * not on the canvas top level, which is not moved this way).
 *
 * `origins` keeps those starting places between calls, keyed by socket and block, and is pruned to the drags
 * still going. Taking the offset from where the block started, not from where the document has it now, makes the
 * drop order-proof: when the dropped position arrives before the drag is cleared, the block is not moved twice.
 */
export function remoteDragTargets(people: readonly CanvasPerson[], stored: (id: string) => Point | null, origins: Map<string, Point>): Map<string, Point> {
	const targets = new Map<string, Point>();
	const live = new Set<string>();
	for (const person of people) {
		const drag = person.drag;
		if (!drag || (drag.dx === 0 && drag.dy === 0)) continue;
		for (const id of drag.ids) {
			const key = `${person.socketId}\u0000${id}`;
			let origin = origins.get(key);
			if (!origin) {
				const at = stored(id);
				if (!at) continue;
				origin = { x: at.x, y: at.y };
				origins.set(key, origin);
			}
			live.add(key);
			targets.set(id, { x: origin.x + drag.dx, y: origin.y + drag.dy });
		}
	}
	for (const key of origins.keys()) if (!live.has(key)) origins.delete(key);
	return targets;
}
