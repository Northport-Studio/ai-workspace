/**
 * The phone shell's logic (F46): when its bars step aside, where Back goes, and what the More sheet lists.
 *
 * - The top bar and the tab bar slide away while the body is scrolled down, and come back on scrolling up or at the
 *   top. While the on-screen keyboard is up (the visual viewport is much shorter than the window) the tab bar and the
 *   floating button stay hidden so the field being typed in keeps the room.
 * - Back is shown below an app's own page (an item, a doc): it goes up to the app.
 * - More lists the places marked `phone: "more"`, then the mods' rows marked `phone: true`.
 */
import type { Place } from "../places.ts";
import type { ModPhoneRow } from "../mod-slots.svelte.ts";
import { InstallOffer } from "./install.svelte.ts";

/** How far the body must move before the bars react (px), so a jitter does not flicker them. */
const SCROLL_SLACK = 6;
/** Near the top the bars are always shown. */
const TOP_ZONE = 24;
/** A visual viewport this much shorter than the window means the keyboard is up. */
const KEYBOARD_PX = 140;

export class PhoneChrome {
	/** The bars are scrolled away. */
	scrolledAway = $state(false);
	/** The on-screen keyboard is up. */
	keyboard = $state(false);
	/** Add to home screen (`install.svelte.ts`). */
	readonly install = new InstallOffer();
	#lastY = 0;

	/** The body scrolled to `y`. */
	scrolled(y: number): void {
		const dy = y - this.#lastY;
		if (y <= TOP_ZONE) this.scrolledAway = false;
		else if (dy > SCROLL_SLACK) this.scrolledAway = true;
		else if (dy < -SCROLL_SLACK) this.scrolledAway = false;
		else return;
		this.#lastY = y;
	}

	/** The visual viewport is `height` tall in a window `windowHeight` tall. */
	measured(height: number, windowHeight: number): void {
		this.keyboard = windowHeight - height > KEYBOARD_PX;
	}

	/** Another page: the bars come back. */
	reset(): void {
		this.scrolledAway = false;
		this.#lastY = 0;
	}

	get hideTop(): boolean {
		return this.scrolledAway && !this.keyboard;
	}

	get hideTabs(): boolean {
		return this.scrolledAway || this.keyboard;
	}

	/** Follows the window's visual viewport (the keyboard); the returned function stops. */
	watchKeyboard(win: Pick<Window, "visualViewport" | "innerHeight"> = window): () => void {
		const vv = win.visualViewport;
		if (!vv) return () => {};
		const fit = () => this.measured(vv.height, win.innerHeight);
		vv.addEventListener("resize", fit);
		fit();
		return () => vv.removeEventListener("resize", fit);
	}
}

/** Where Back goes from `pathname` inside the app at `appHref`: the app itself, or null on the app's own page. */
export function backOf(pathname: string, appHref: string): string | null {
	const path = pathname.replace(/\/+$/, "");
	const app = appHref.split("?")[0]!.replace(/\/+$/, "");
	if (!app || path === app || !path.startsWith(`${app}/`)) return null;
	return appHref;
}

/** A tab of the tab bar. */
export interface PhoneTabLink {
	id: string;
	label: string;
	icon: Place["icon"];
	href: string;
	count?: number;
}

/** A row of the More sheet. */
export interface MoreRow {
	key: string;
	label: string;
	icon: Place["icon"];
	href: string;
	count?: number;
	current?: boolean;
	/** A mod's row: the mod, for `data-slot="phone.more"`. */
	mod?: string;
}

/** The More sheet: Yard's places for it, then the mods' phone rows. */
export function moreRows(places: readonly Place[], hrefOf: (id: string) => string, mods: readonly ModPhoneRow[], current: string | null): MoreRow[] {
	return [
		...places.map((p) => ({ key: p.id, label: p.label, icon: p.icon, href: hrefOf(p.id), current: p.id === current })),
		...mods.map((m) => ({ key: `mod:${m.key}`, label: m.label, icon: m.icon, href: m.href, count: m.count, current: m.current, mod: m.mod })),
	];
}
