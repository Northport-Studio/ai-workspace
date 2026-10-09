import { OVERLAY_BELOW, PHONE_BELOW } from "@yard/shared/ui/breakpoints.ts";

export { OVERLAY_BELOW, PHONE_BELOW };

/**
 * The window's size and input, kept current: everything that lays itself out by width reads it here,
 * so rotating a phone or resizing a window re-applies the layout without a reload.
 */
class Viewport {
	width = $state(1440);
	height = $state(900);
	/** Narrower than `OVERLAY_BELOW`: sidebars and the chat lie over the page. */
	narrow = $derived(this.width < OVERLAY_BELOW);
	/** Narrower than `PHONE_BELOW`: a phone's frame. */
	phone = $derived(this.width < PHONE_BELOW);
	/** The main pointer is a finger (`pointer: coarse`). */
	coarse = $state(false);
	/** Nothing hovers (`hover: none`): controls shown on hover must show by themselves. */
	touch = $state(false);

	#narrowListeners = new Set<(narrow: boolean) => void>();

	/** Calls `fn` each time the window crosses `OVERLAY_BELOW`, with the new `narrow`; returns the way to stop. */
	onNarrowChange(fn: (narrow: boolean) => void): () => void {
		this.#narrowListeners.add(fn);
		return () => this.#narrowListeners.delete(fn);
	}

	constructor() {
		if (typeof window === "undefined") return;
		const measure = () => {
			const was = this.width < OVERLAY_BELOW;
			this.width = window.innerWidth;
			this.height = window.innerHeight;
			const now = this.width < OVERLAY_BELOW;
			if (was !== now) for (const fn of [...this.#narrowListeners]) fn(now);
		};
		measure();
		window.addEventListener("resize", measure);
		window.addEventListener("orientationchange", measure);
		const follow = (query: string, set: (on: boolean) => void) => {
			const list = window.matchMedia?.(query);
			if (!list) return;
			set(list.matches);
			list.addEventListener?.("change", (event) => set(event.matches));
		};
		follow("(pointer: coarse)", (on) => (this.coarse = on));
		follow("(hover: none)", (on) => (this.touch = on));
		// A width change can arrive as a media change before the resize event (devtools, some rotations).
		follow(`(max-width: ${OVERLAY_BELOW - 0.02}px)`, measure);
		follow(`(max-width: ${PHONE_BELOW - 0.02}px)`, measure);
	}
}

export const viewport = new Viewport();
