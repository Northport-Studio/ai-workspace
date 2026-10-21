/**
 * What the context picker holds while it is open: the blocks chosen so far (from any library or canvas), the library or
 * canvas looked at, and the box a drag draws around several blocks.
 */
import type { Rect } from "#lib/canvas/geometry.ts";
import type { ContextRef } from "./context-ref.ts";

/** A "whole thing" of the workspace: all of one kind of block at once. */
export type WholeThing = "pinned" | "repositories" | "monitors" | "insights";

export const WHOLE_THINGS: { id: WholeThing; label: string; icon: "pin" | "repo" | "activity" | "table"; types: readonly string[] | null; empty: string }[] = [
	{ id: "pinned", label: "Pinned blocks", icon: "pin", types: null, empty: "Nothing is pinned. Select a block on a canvas and choose Pin." },
	{ id: "repositories", label: "Repositories", icon: "repo", types: ["repo"], empty: "No repository is on a canvas yet." },
	{ id: "monitors", label: "Monitors", icon: "activity", types: ["flow", "cron", "environment"], empty: "No monitor is on a canvas yet." },
	{ id: "insights", label: "Insights", icon: "table", types: ["stat", "insight"], empty: "No stat is on a canvas yet." },
];

/** Pointer travel before a press is a box rather than a click. */
const DRAG_THRESHOLD = 4;

export class ContextPicker {
	/** The blocks chosen, in the order they were chosen. */
	chosen = $state.raw<ContextRef[]>([]);
	/** What the right side shows: a library's items as a list, a canvas as itself, or a whole thing. */
	view = $state.raw<{ kind: "library"; sheetId: string | null } | { kind: "canvas"; sheetId: string } | { kind: "whole"; id: WholeThing }>({ kind: "whole", id: "pinned" });
	/** The box being dragged, in the board area's own coordinates. */
	box = $state.raw<Rect | null>(null);
	/** A drag just ended: the click that follows it picks nothing. */
	dragged = false;
	#press: { id: number; x: number; y: number } | null = null;

	constructor(initial: ContextRef[]) {
		this.chosen = initial;
	}

	has(id: string): boolean {
		return this.chosen.some((ref) => ref.id === id);
	}

	toggle(ref: ContextRef): void {
		this.chosen = this.has(ref.id) ? this.chosen.filter((item) => item.id !== ref.id) : [...this.chosen, ref];
	}

	add(refs: ContextRef[]): void {
		const have = new Set(this.chosen.map((ref) => ref.id));
		this.chosen = [...this.chosen, ...refs.filter((ref) => !have.has(ref.id))];
	}

	remove(ids: string[]): void {
		const gone = new Set(ids);
		this.chosen = this.chosen.filter((ref) => !gone.has(ref.id));
	}

	/** How many of the chosen blocks are on the tabs given. */
	countOn(sheetIds: (string | null)[]): number {
		const on = new Set(sheetIds);
		return this.chosen.filter((ref) => on.has(ref.sheetId)).length;
	}

	down(event: PointerEvent): void {
		if (event.button !== 0) return;
		const area = (event.currentTarget as HTMLElement).getBoundingClientRect();
		this.#press = { id: event.pointerId, x: event.clientX - area.left, y: event.clientY - area.top };
		this.dragged = false;
	}

	move(event: PointerEvent): void {
		const press = this.#press;
		if (!press || press.id !== event.pointerId) return;
		const area = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const x = event.clientX - area.left;
		const y = event.clientY - area.top;
		if (!this.box && Math.hypot(x - press.x, y - press.y) < DRAG_THRESHOLD) return;
		this.dragged = true;
		this.box = { x: Math.min(x, press.x), y: Math.min(y, press.y), w: Math.abs(x - press.x), h: Math.abs(y - press.y) };
	}

	/** The drag ended: answers the box it drew (null for a plain click). */
	up(): Rect | null {
		const box = this.box;
		this.#press = null;
		this.box = null;
		return box;
	}
}

export const intersects = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
