/**
 * The bulk bar's wiring (F52): a selection of rows by key (click, ⌘/Ctrl-click to add or take out one, Shift-click for
 * a range from the last one clicked, ⌘A for all, Esc to clear), kept to the rows that are still there, and the
 * actions the bar shows: those that apply to at least one selected row, each with how many it acts on when that is
 * not all of them. Give `bar(...)` to `SelectionBar` (or `BulkBar`) and `menu(...)` to `BulkMenu`.
 */
import type { SelectionAction } from "@yard/shared/ui/controls/SelectionBar.svelte";

/** How a row was clicked. */
export interface PickKeys {
	shiftKey?: boolean;
	metaKey?: boolean;
	ctrlKey?: boolean;
}

/** An action of the bar, and which rows it applies to. */
export interface BulkSpec<T> extends Omit<SelectionAction, "count"> {
	/** Whether it applies to this row; absent: every row. */
	applies?: (row: T) => boolean;
}

/** The bar's actions for `rows` selected: those that apply to one at least, with their count when not all. */
export function bulkActions<T>(specs: readonly BulkSpec<T>[], rows: readonly T[]): SelectionAction[] {
	if (!rows.length) return [];
	const out: SelectionAction[] = [];
	for (const { applies, ...action } of specs) {
		const n = applies ? rows.filter(applies).length : rows.length;
		if (!n) continue;
		out.push(n === rows.length ? action : { ...action, count: n, label: `${action.label} (${n})` });
	}
	return out;
}

export class Selection<K extends string = string> {
	keys = $state.raw<ReadonlySet<K>>(new Set());
	/** Where a Shift-click range starts: the last row clicked. */
	anchor = $state.raw<K | null>(null);

	get count(): number {
		return this.keys.size;
	}

	get any(): boolean {
		return this.keys.size > 0;
	}

	has(key: K): boolean {
		return this.keys.has(key);
	}

	/** The selected keys in the list's order. */
	inOrder(order: readonly K[]): K[] {
		return order.filter((key) => this.keys.has(key));
	}

	set(keys: Iterable<K>): void {
		this.keys = new Set(keys);
	}

	/** Adds or takes out one row. */
	toggle(key: K): void {
		const next = new Set(this.keys);
		if (next.has(key)) next.delete(key);
		else next.add(key);
		this.keys = next;
		this.anchor = key;
	}

	/** The rows from the anchor to `key`, added to the selection. */
	range(key: K, order: readonly K[]): void {
		const from = this.anchor ? order.indexOf(this.anchor) : -1;
		const to = order.indexOf(key);
		if (to < 0) return;
		if (from < 0) return this.toggle(key);
		const [a, b] = from < to ? [from, to] : [to, from];
		this.keys = new Set([...this.keys, ...order.slice(a, b + 1)]);
	}

	/** A click on a row's checkbox or with a modifier: Shift a range, ⌘/Ctrl or the checkbox one row. */
	pick(key: K, order: readonly K[], how: PickKeys = {}): void {
		if (how.shiftKey) this.range(key, order);
		else this.toggle(key);
	}

	all(order: readonly K[]): void {
		this.keys = new Set(order);
	}

	clear(): void {
		this.keys = new Set();
		this.anchor = null;
	}

	/** Keeps only the rows still listed (after a delete, a filter, a reload). */
	prune(order: readonly K[]): void {
		const there = new Set(order);
		if ([...this.keys].every((key) => there.has(key))) return;
		this.keys = new Set([...this.keys].filter((key) => there.has(key)));
		if (this.anchor && !there.has(this.anchor)) this.anchor = null;
	}

	/** The list's keys: ⌘A selects all, Esc clears. Returns true when it took the key. */
	keydown(event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey">, order: readonly K[]): boolean {
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
			this.all(order);
			return true;
		}
		if (event.key === "Escape" && this.any) {
			this.clear();
			return true;
		}
		return false;
	}

	/** What `SelectionBar` takes: the count, the actions for the selected rows, and Clear. */
	bar<T>(specs: readonly BulkSpec<T>[], rowOf: (key: K) => T | undefined): { count: number; actions: SelectionAction[]; onclear: () => void } {
		const rows = [...this.keys].map(rowOf).filter((row): row is T => row !== undefined);
		return { count: rows.length, actions: bulkActions(specs, rows), onclear: () => this.clear() };
	}

	/** What `BulkMenu` takes for the row `key` it opened on: the bar's, and Deselect for that row. */
	menu<T>(key: K, specs: readonly BulkSpec<T>[], rowOf: (key: K) => T | undefined): { count: number; actions: SelectionAction[]; onclear: () => void; ondeselect: () => void } {
		return { ...this.bar(specs, rowOf), ondeselect: () => this.has(key) && this.toggle(key) };
	}
}
