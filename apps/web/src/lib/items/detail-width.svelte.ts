/**
 * How wide the open item is beside the list, in px, kept in this browser. Null until the divider is moved (and again
 * after a double click): the default width then.
 */
export const DETAIL = { width: 460, min: 340, list: 360 } as const;
const KEY = "yard:items-detail";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export class DetailWidth {
	chosen = $state<number | null>(null);
	readonly #store: Store | null;

	constructor(store: Store | null = typeof localStorage === "undefined" ? null : localStorage) {
		this.#store = store;
		try {
			const saved = Number(store?.getItem(KEY));
			if (Number.isFinite(saved) && saved >= DETAIL.min) this.chosen = saved;
		} catch {
			// Storage blocked: the default.
		}
	}

	/** The most it gets in a page this wide: the list keeps its least width, and a narrow page is halved. */
	max(page: number): number {
		return Math.max(Math.min(DETAIL.min, Math.round(page / 2)), page - DETAIL.list);
	}

	min(page: number): number {
		return Math.min(DETAIL.min, this.max(page));
	}

	/** What it is drawn at. The choice itself is kept, so a wider window gives it back. */
	at(page: number): number {
		const wanted = this.chosen ?? Math.min(DETAIL.width, Math.round(page / 2));
		return Math.max(this.min(page), Math.min(this.max(page), wanted));
	}

	set(px: number): void {
		this.chosen = Math.round(px);
		try {
			this.#store?.setItem(KEY, String(this.chosen));
		} catch {
			// Not kept: it lasts for the page.
		}
	}

	reset(): void {
		this.chosen = null;
		try {
			this.#store?.removeItem(KEY);
		} catch {
			// As in `set`.
		}
	}
}
