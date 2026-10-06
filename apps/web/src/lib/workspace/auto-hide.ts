import { isTyping } from "#lib/hotkeys.svelte.ts";

/** What keeps a floating sidebar up although the pointer left it: a menu, list or dialog opened from it. */
const HOLDING = "[role='menu'], [role='listbox'], [aria-modal='true']";

/**
 * An unpinned sidebar: it comes up when the pointer rests on its edge of the
 * window and goes away a moment after the pointer leaves it, unless the
 * person is typing in it or a menu from it is open.
 */
export class AutoHide {
	#hideTimer: ReturnType<typeof setTimeout> | null = null;
	#showTimer: ReturnType<typeof setTimeout> | null = null;
	#host: HTMLElement | null = null;

	constructor(
		private readonly show: () => void,
		private readonly hide: () => void,
		private readonly delays = { show: 180, hide: 400 },
	) {}

	/** The pointer is on the strip along the window's edge. */
	edgeEnter(): void {
		this.#clearShow();
		this.#showTimer = setTimeout(() => this.show(), this.delays.show);
	}

	edgeLeave(): void {
		this.#clearShow();
	}

	/** The pointer is over the floating sidebar. */
	enter(event: PointerEvent): void {
		this.#host = event.currentTarget as HTMLElement;
		this.#clearHide();
	}

	leave(event: PointerEvent): void {
		this.#host = event.currentTarget as HTMLElement;
		this.#arm();
	}

	#arm(): void {
		this.#clearHide();
		this.#hideTimer = setTimeout(() => {
			const active = document.activeElement;
			const typing = !!this.#host && !!active && this.#host.contains(active) && isTyping(active);
			if (typing || document.querySelector(HOLDING)) return this.#arm();
			this.hide();
		}, this.delays.hide);
	}

	#clearHide(): void {
		if (this.#hideTimer) clearTimeout(this.#hideTimer);
		this.#hideTimer = null;
	}

	#clearShow(): void {
		if (this.#showTimer) clearTimeout(this.#showTimer);
		this.#showTimer = null;
	}

	dispose(): void {
		this.#clearHide();
		this.#clearShow();
	}
}
