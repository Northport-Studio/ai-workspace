/**
 * The projects selected in the sidebar, to act on several at once (Queue for merge). ⌘/Ctrl-click toggles a row,
 * Shift-click selects the rows between the last one toggled (or the open project) and this one; a plain click still
 * opens a project and clears the selection. The project open in the tab counts as the first pick: starting a
 * selection on another row selects it too.
 */
export class ProjectSelection {
	/** In the order they were selected; `ordered` gives them in the sidebar's order, `inPickOrder` sorts by it. */
	ids = $state.raw<string[]>([]);
	#anchor: string | null = null;

	get count(): number {
		return this.ids.length;
	}

	has(id: string): boolean {
		return this.ids.includes(id);
	}

	/** Adds `id` or takes it out. Starting a selection on a row other than `from` (the open project) selects `from` first. */
	toggle(id: string, order: string[] = [], from: string | null = null): void {
		if (this.ids.length === 0 && from && from !== id && order.includes(from)) this.ids = [from];
		this.#anchor = id;
		this.ids = this.has(id) ? this.ids.filter((other) => other !== id) : [...this.ids, id];
	}

	/**
	 * Selects every row from the anchor to `id`, in `order` (the order the rows are shown in). The anchor is the last
	 * row toggled, or `from` (the open project) when nothing is selected. Without either, just `id`.
	 */
	range(order: string[], id: string, from: string | null = null): void {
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
	ordered(order: string[]): string[] {
		return order.filter((id) => this.has(id));
	}

	/** These items in the order they were selected (a Shift range in the sidebar's order); unselected ones go last. */
	inPickOrder<T extends { id: string }>(items: T[]): T[] {
		const rank = (item: T) => {
			const index = this.ids.indexOf(item.id);
			return index < 0 ? this.ids.length : index;
		};
		return [...items].sort((a, b) => rank(a) - rank(b));
	}

	/** Drops ids that are no longer listed (closed, deleted). */
	prune(order: string[]): void {
		const kept = this.ids.filter((id) => order.includes(id));
		if (kept.length !== this.ids.length) this.ids = kept;
	}

	clear(): void {
		this.#anchor = null;
		if (this.ids.length) this.ids = [];
	}
}
