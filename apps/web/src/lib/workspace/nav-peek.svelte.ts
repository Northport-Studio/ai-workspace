/*
 * A mod's peek (`hover` on its sidebar row in `mod.json`): its `nav.hover` view, shown after a moment on the row. It
 * stays while the pointer is on the row or on the peek, so its rows can be clicked and dragged onto a ticket, and goes
 * a moment after the pointer leaves both, or on Esc. It shows as a bar the height of the page beside the sidebar, or as
 * a card by the row; the person's pick is kept per view, on this device.
 */

export type PeekMode = "bar" | "card";

export interface PeekShown {
	/** The view's key (`tickets/hover`). */
	view: string;
	/** The row's name and page, for the peek's head. */
	label: string;
	href?: string;
	anchor: HTMLElement;
}

const OPEN_MS = 350;
const CLOSE_MS = 250;
const modeKey = (view: string) => `yard.peek.${view}`;

function readMode(view: string): PeekMode {
	try {
		return globalThis.localStorage?.getItem(modeKey(view)) === "card" ? "card" : "bar";
	} catch {
		return "bar";
	}
}

export class NavPeek {
	shown = $state<PeekShown | null>(null);
	/** Each view's mode, read once and kept as the person switches it. */
	#modes = $state<Record<string, PeekMode>>({});
	#openTimer: ReturnType<typeof setTimeout> | undefined;
	#closeTimer: ReturnType<typeof setTimeout> | undefined;
	/** The pointer is on the peek: leaving the row does not close it. */
	#held = false;
	/** A row of it is being dragged: nothing closes it but Esc until the drag ends. */
	#dragging = false;
	#off: () => boolean;

	/** `off`: no peeks now (a phone). */
	constructor(off: () => boolean = () => false) {
		this.#off = off;
	}

	mode(view: string): PeekMode {
		return this.#modes[view] ?? readMode(view);
	}

	setMode(view: string, mode: PeekMode): void {
		this.#modes = { ...this.#modes, [view]: mode };
		try {
			globalThis.localStorage?.setItem(modeKey(view), mode);
		} catch {
			// Private mode: kept until the page reloads.
		}
	}

	/** The pointer reached a row (`next`) or left it (null). A peek already open moves to the next row at once. */
	hover(next: Omit<PeekShown, "anchor"> | null, anchor: HTMLElement | null): void {
		clearTimeout(this.#openTimer);
		if (!next || !anchor) return this.#closeSoon();
		clearTimeout(this.#closeTimer);
		if (this.#off()) return;
		if (this.shown) this.shown = { ...next, anchor };
		else this.#openTimer = setTimeout(() => (this.shown = { ...next, anchor }), OPEN_MS);
	}

	/** The pointer is on the peek (`true`) or left it. */
	hold(held: boolean): void {
		this.#held = held;
		if (held) clearTimeout(this.#closeTimer);
		else this.#closeSoon();
	}

	/** A row of the peek started (`true`) or stopped being dragged; once dropped, the peek goes unless the pointer is back on it. */
	drag(on: boolean): void {
		this.#dragging = on;
		if (on) clearTimeout(this.#closeTimer);
		else this.#closeSoon();
	}

	close(): void {
		clearTimeout(this.#openTimer);
		clearTimeout(this.#closeTimer);
		this.#held = false;
		this.#dragging = false;
		this.shown = null;
	}

	#closeSoon(): void {
		clearTimeout(this.#closeTimer);
		if (!this.shown) return;
		this.#closeTimer = setTimeout(() => {
			if (!this.#held && !this.#dragging) this.shown = null;
		}, CLOSE_MS);
	}
}
