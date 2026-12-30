/**
 * The rail's hover cards (plan F38, W24 `nav.hover`): resting on an app's rail button for a moment shows that app's
 * card beside the rail (Items: Needs you, In progress, Backlog). Moving from the button onto the card keeps it; leaving
 * both hides it a moment later. Only apps given a card here have one; the rest keep their plain tooltip.
 */

/** How long the pointer rests on a button before its card shows. */
export const RAIL_HOVER_OPEN_MS = 400;
/** How long the card stays after the pointer leaves it (time to cross from the button to the card). */
export const RAIL_HOVER_CLOSE_MS = 200;

export interface RailCard {
	id: string;
	/** The button's top edge, in the viewport: the card lines up with it. */
	top: number;
}

export interface RailHoverDeps {
	/** The apps that have a card. */
	cards: readonly string[];
	/** A card is about to show: read what it shows (each card keeps what it read for a while). */
	onopen?: (id: string) => void;
	setTimer?: (fn: () => void, ms: number) => unknown;
	clearTimer?: (timer: unknown) => void;
}

export class RailHover {
	shown = $state.raw<RailCard | null>(null);
	#timer: unknown = null;
	readonly #deps: RailHoverDeps;
	readonly #set: (fn: () => void, ms: number) => unknown;
	readonly #clear: (timer: unknown) => void;

	constructor(deps: RailHoverDeps) {
		this.#deps = deps;
		this.#set = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
		this.#clear = deps.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
	}

	has(id: string): boolean {
		return this.#deps.cards.includes(id);
	}

	/** The pointer is on `id`'s button (top edge `top`): its card shows after a moment, at once if another is open. */
	enter(id: string, top: number): void {
		this.#cancel();
		if (!this.has(id)) {
			this.leave();
			return;
		}
		if (this.shown?.id === id) return;
		const show = () => {
			this.#timer = null;
			this.#deps.onopen?.(id);
			this.shown = { id, top };
		};
		if (this.shown) show();
		else this.#timer = this.#set(show, RAIL_HOVER_OPEN_MS);
	}

	/** The pointer is on the card: it stays. */
	keep(): void {
		this.#cancel();
	}

	/** The pointer left the button or the card: the card goes a moment later (unless it comes back). */
	leave(): void {
		this.#cancel();
		if (!this.shown) return;
		this.#timer = this.#set(() => {
			this.#timer = null;
			this.shown = null;
		}, RAIL_HOVER_CLOSE_MS);
	}

	/** At once: a click, Escape, a new page. */
	close(): void {
		this.#cancel();
		this.shown = null;
	}

	#cancel(): void {
		if (this.#timer !== null) this.#clear(this.#timer);
		this.#timer = null;
	}
}
