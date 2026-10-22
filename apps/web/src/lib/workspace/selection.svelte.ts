/**
 * What is selected in a list, to act on several things at once: projects and rows in the sidebar (Queue for merge,
 * Delete), uploads, feedback entries. ⌘/Ctrl-click toggles a row,
 * Shift-click selects the rows between the last one toggled (or the open project) and this one; a plain click still
 * opens a project and clears the selection. The project open in the tab counts as the first pick: starting a
 * selection on another row selects it too.
 */
export class Selection<T extends string = string> {
	/** In the order they were selected; `ordered` gives them in the sidebar's order, `inPickOrder` sorts by it. */
	ids = $state.raw<T[]>([]);
	#anchor: T | null = null;
	/** The same, as a set: for a table that marks its selected rows. */
	readonly set = $derived<ReadonlySet<T>>(new Set(this.ids));

	get count(): number {
		return this.ids.length;
	}

	has(id: T): boolean {
		return this.ids.includes(id);
	}

	/** Adds `id` or takes it out. Starting a selection on a row other than `from` (the open project) selects `from` first. */
	toggle(id: T, order: readonly T[] = [], from: T | null = null): void {
		if (this.ids.length === 0 && from && from !== id && order.includes(from)) this.ids = [from];
		this.#anchor = id;
		this.ids = this.has(id) ? this.ids.filter((other) => other !== id) : [...this.ids, id];
	}

	/**
	 * Selects every row from the anchor to `id`, in `order` (the order the rows are shown in). The anchor is the last
	 * row toggled, or `from` (the open project) when nothing is selected. Without either, just `id`.
	 */
	range(order: readonly T[], id: T, from: T | null = null): void {
		const anchor = (this.ids.length ? this.#anchor : null) ?? from;
		const start = anchor ? order.indexOf(anchor) : -1;
		const end = order.indexOf(id);
		if (start < 0 || end < 0) {
			this.toggle(id);
			return;
		}
		this.#anchor = anchor;
		this.ids = order.slice(Math.min(start, end), Math.max(start, end) + 1);
	}

	/** The selected ids in the sidebar's order, without those that are gone. */
	ordered(order: readonly T[]): T[] {
		return order.filter((id) => this.has(id));
	}

	/** These items in the order they were selected (a Shift range in the sidebar's order); unselected ones go last. */
	inPickOrder<I extends { id: T }>(items: I[]): I[] {
		const rank = (item: I) => {
			const index = this.ids.indexOf(item.id);
			return index < 0 ? this.ids.length : index;
		};
		return [...items].sort((a, b) => rank(a) - rank(b));
	}

	/** Drops ids that are no longer listed (closed, deleted). */
	prune(order: readonly T[]): void {
		const kept = this.ids.filter((id) => order.includes(id));
		if (kept.length !== this.ids.length) this.ids = kept;
	}

	/** Exactly these, in this order (Select all, or none). */
	replace(ids: readonly T[]): void {
		this.#anchor = ids.at(-1) ?? null;
		this.ids = [...ids];
	}

	/** Takes these out (moved, deleted). */
	drop(ids: readonly T[]): void {
		const gone = new Set(ids);
		const kept = this.ids.filter((id) => !gone.has(id));
		if (kept.length !== this.ids.length) this.ids = kept;
	}

	clear(): void {
		this.#anchor = null;
		if (this.ids.length) this.ids = [];
	}
}
