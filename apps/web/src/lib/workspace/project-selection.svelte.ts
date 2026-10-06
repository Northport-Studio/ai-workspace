/**
 * The projects selected in the sidebar, to act on several at once (Queue for merge). ⌘/Ctrl-click toggles a row,
 * Shift-click selects the rows between the last one toggled (or the open project) and this one; a plain click still
 * opens a project and clears the selection.
 */
export class ProjectSelection {
	/** In the order they were selected; `ordered` gives them in the sidebar's order. */
	ids = $state.raw<string[]>([]);
	#anchor: string | null = null;

	get count(): number {
		return this.ids.length;
	}

	has(id: string): boolean {
		return this.ids.includes(id);
	}

	toggle(id: string): void {
		this.#anchor = id;
		this.ids = this.has(id) ? this.ids.filter((other) => other !== id) : [...this.ids, id];
	}

	/** Selects every row from the anchor (the last toggled, else `from`) to `id`, in `order`. Without an anchor, just `id`. */
	range(order: string[], id: string, from: string | null = null): void {
		const anchor = this.#anchor ?? from;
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
