/**
 * Dragging blocks between editors. Every editor that takes part registers a
 * zone; while a block is dragged (by its handle, or as a canvas block) the
 * zone under the pointer shows a line at the gap the block would go into.
 *
 * One `BlockDnd` is shared by the editors a block can travel between: all
 * the notes of one canvas. What a drop across editors, or outside all of
 * them, does to the document is up to whoever created it (`hooks`).
 */
import type { Node as PmNode } from "@tiptap/pm/model";
import type * as Y from "yjs";

export interface ScreenPoint {
	x: number;
	y: number;
}

/** One editor blocks can be dropped into. */
export interface BlockZone {
	/** The element that covers the editor on screen. */
	readonly element: HTMLElement;
	/** The text the editor edits. */
	readonly fragment: Y.XmlFragment;
	/** Whether a block can be dropped here right now (the editor is not view-only). */
	accepts(): boolean;
	/** Shows the drop line at the gap nearest `point` and returns that gap's position in the document. */
	aim(point: ScreenPoint): number | null;
	/** Takes the drop line away. */
	clear(): void;
	/**
	 * This editor points at things instead of holding them (a spec beside its
	 * canvas): a canvas block let go here is referenced and stays where it is.
	 */
	readonly references?: boolean;
	/** Puts blocks in at a gap, as this editor's own change (it selects them and can undo it). False when it could not. */
	put?(gap: number, nodes: PmNode[]): boolean;
}

export interface BlockSource {
	/** The editor the block is dragged out of, on screen. */
	element: HTMLElement;
	fragment: Y.XmlFragment;
	/** Position of the block in the fragment's document. */
	pos: number;
}

export interface BlockDndHooks {
	/** A block was let go over another editor. Returns whether it was moved. */
	transfer?(from: BlockSource, to: { fragment: Y.XmlFragment; gap: number }): boolean;
	/** A block was let go outside every editor. Returns whether something was done with it. */
	outside?(from: BlockSource, point: ScreenPoint): boolean;
}

/**
 * How close (screen px) the pointer must come to a note's text before a block dragged over its card aims
 * into it. Small, so a block can be moved past a note, or set down beside one, without merging.
 */
export const MERGE_REACH_PX = 4;
/** How long (ms) the pointer must stay over one note before its merge line shows, when the drag asks for a delay. */
export const MERGE_DELAY_MS = 150;

export interface BlockDndOptions {
	/** How close (screen px) the pointer must come to an editor before it counts as over it; `MERGE_REACH_PX` when left out. */
	reach?: () => number;
}

/** A drag that should hold still over a zone for a moment before it aims there (a canvas block over a note). */
export interface AimDelay {
	ms: number;
	/** Called once the delay has passed with the pointer still over the zone: aim again (the pointer may not move). */
	retry: () => void;
}

export interface BlockTarget {
	zone: BlockZone;
	gap: number;
}

export class BlockDnd {
	readonly hooks: BlockDndHooks;
	readonly #zones = new Map<Element, BlockZone>();
	readonly #reach: () => number;
	#aimed: BlockZone | null = null;
	/** The zone a delayed aim is waiting on, since when, and the timer that aims again. */
	#hover: { zone: BlockZone; since: number; timer: ReturnType<typeof setTimeout> } | null = null;
	/** A block is being dragged: zones may show where it would go. */
	active = $state(false);
	/**
	 * Something from outside the editors (a canvas block) is held over a zone:
	 * a label by the pointer says what letting go would do there (reference it
	 * in a spec, put it into a note, or how to). The editor of `zone` shows it.
	 */
	carried = $state.raw<(ScreenPoint & { zone: BlockZone; text: string; icon: "link" | "sticky-note" }) | null>(null);

	constructor(hooks: BlockDndHooks = {}, options: BlockDndOptions = {}) {
		this.hooks = hooks;
		this.#reach = options.reach ?? (() => MERGE_REACH_PX);
	}

	/** Adds a zone; the returned function takes it away again. */
	register(zone: BlockZone): () => void {
		this.#zones.set(zone.element, zone);
		return () => {
			if (this.#aimed === zone) this.#aimed = null;
			this.#zones.delete(zone.element);
		};
	}

	/**
	 * The zone under a point on screen and the gap a drop there would go into,
	 * showing the drop line in it. Only what is on top counts: a note under a
	 * toolbar or a dialog is not a target. `skip` is something the pointer
	 * carries (the dragged canvas block), looked through. With `delay`, a zone
	 * is only aimed at once the pointer has stayed over it that long.
	 */
	aim(point: ScreenPoint, skip?: Element | null, delay?: AimDelay): BlockTarget | null {
		const top = document.elementsFromPoint(point.x, point.y).find((element) => !skip?.contains(element)) ?? null;
		const root = top?.closest("[data-block-zone]");
		let zone = (root && this.#zones.get(root)) || (top ? this.#near(top, point) : null);
		if (zone && !zone.accepts()) zone = null;
		if (zone && delay && delay.ms > 0 && !this.#settled(zone, delay)) zone = null;
		else if (!zone || !delay) this.#stopHover();
		if (this.#aimed && this.#aimed !== zone) this.#aimed.clear();
		this.#aimed = zone;
		const gap = zone?.aim(point) ?? null;
		return zone && gap !== null ? { zone, gap } : null;
	}

	/**
	 * Just outside an editor still counts as on it: the first and the last gap
	 * are at its very edge, and the card around it has padding there. `top` is
	 * what the pointer is over; it must be that card (something the editor is inside).
	 */
	#near(top: Element, point: ScreenPoint): BlockZone | null {
		const reach = this.#reach();
		for (const zone of this.#zones.values()) {
			const el = zone.element;
			if (!top.contains(el)) continue;
			const rect = el.getBoundingClientRect();
			if (point.x >= rect.left - reach && point.x <= rect.right + reach && point.y >= rect.top - reach && point.y <= rect.bottom + reach) return zone;
		}
		return null;
	}

	/** Whether the pointer has been over `zone` for `delay.ms`; the first time it is not, a timer aims again once it has. */
	#settled(zone: BlockZone, delay: AimDelay): boolean {
		const now = performance.now();
		if (this.#hover?.zone !== zone) {
			this.#stopHover();
			// A few ms early: a timer may fire just before the time it was set for.
			this.#hover = { zone, since: now, timer: setTimeout(() => delay.retry(), delay.ms + 5) };
			return false;
		}
		return now - this.#hover.since >= delay.ms;
	}

	#stopHover(): void {
		if (this.#hover) clearTimeout(this.#hover.timer);
		this.#hover = null;
	}

	/** Takes the drop line away, wherever it is. `keepWaiting`: a delayed aim still waiting on a zone keeps waiting. */
	clear(keepWaiting = false): void {
		if (!keepWaiting) this.#stopHover();
		this.#aimed?.clear();
		this.#aimed = null;
	}
}
