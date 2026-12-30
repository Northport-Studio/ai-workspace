/**
 * The board (sub-plan W 2.2, step W8): the list's rows as columns by status. A drop (pointer, or Space, arrows,
 * Space; ⇧←/⇧→ on a card) writes the column's stored status only (`COLUMN_MOVES`): no agent starts or stops, the
 * toast says so and offers Undo. A column folds, takes a limit (marked full over it; both kept in local storage) and
 * the Planned column adds an item. On a phone one column shows at a time (`phoneColumn`).
 */
import type { ItemStatus, ItemSummary } from "@yard/shared/contract";
import type { KanbanCard, KanbanColumn } from "@yard/shared/ui";
import { COLUMN_MOVES, movedLabel, STATUS_MARKS, STATUS_ORDER } from "./format.ts";
import type { ItemsListState } from "./items.svelte.ts";

export interface BoardCard extends KanbanCard {
	column: ItemStatus;
	key: string;
	title: string;
	item: ItemSummary;
}

interface BoardPrefs {
	collapsed: ItemStatus[];
	limits: Partial<Record<ItemStatus, number>>;
}

const PREFS_KEY = "yard.items.board:";

export class BoardState {
	prefs = $state.raw<BoardPrefs>({ collapsed: [], limits: {} });
	/** The column a phone shows. */
	phoneColumn = $state<ItemStatus>("needs_you");
	/** The card the keyboard is on (⇧←/⇧→ move it). */
	focused = $state<string | null>(null);
	#scope = "";
	readonly list: ItemsListState;
	readonly storage: Pick<Storage, "getItem" | "setItem"> | null;

	constructor(list: ItemsListState, storage: Pick<Storage, "getItem" | "setItem"> | null = null) {
		this.list = list;
		this.storage = storage;
	}

	readonly columns = $derived(
		STATUS_ORDER.map(
			(id): KanbanColumn => ({
				id,
				title: STATUS_MARKS[id].label,
				count: this.list.counts[id],
				wip: this.prefs.limits[id],
				collapsed: this.prefs.collapsed.includes(id),
			}),
		),
	);

	readonly cards = $derived.by(() => this.list.items.map((item): BoardCard => ({ id: item.id, column: item.status, key: item.key, title: item.title, item })));

	/** Columns over their limit. */
	readonly full = $derived(new Set(this.columns.filter((col) => col.wip != null && this.cards.filter((c) => c.column === col.id).length > col.wip).map((col) => col.id)));

	/** Reads the board's folds and limits for a scope. */
	restore(scope: string): void {
		if (scope === this.#scope) return;
		this.#scope = scope;
		try {
			const raw = this.storage?.getItem(PREFS_KEY + scope);
			const parsed = raw ? (JSON.parse(raw) as Partial<BoardPrefs>) : {};
			this.prefs = { collapsed: (parsed.collapsed ?? []).filter((id) => STATUS_ORDER.includes(id)), limits: parsed.limits ?? {} };
		} catch {
			this.prefs = { collapsed: [], limits: {} };
		}
	}

	#save(prefs: BoardPrefs): void {
		this.prefs = prefs;
		try {
			this.storage?.setItem(PREFS_KEY + (this.#scope || "all"), JSON.stringify(prefs));
		} catch {
			// Storage off: the prefs hold for this page.
		}
	}

	collapse(column: string, collapsed: boolean): void {
		const id = column as ItemStatus;
		const rest = this.prefs.collapsed.filter((c) => c !== id);
		this.#save({ ...this.prefs, collapsed: collapsed ? [...rest, id] : rest });
	}

	/** A column's work-in-progress limit; null takes it away. */
	setLimit(column: ItemStatus, limit: number | null): void {
		const limits = { ...this.prefs.limits };
		if (limit == null || !Number.isFinite(limit) || limit < 1) delete limits[column];
		else limits[column] = Math.round(limit);
		this.#save({ ...this.prefs, limits });
	}

	/** A drop: the card's item moves by hand to the column's stored status. */
	async drop(cardId: string, column: string): Promise<boolean> {
		const card = this.cards.find((c) => c.id === cardId);
		const to = column as ItemStatus;
		if (!card || card.column === to || !STATUS_ORDER.includes(to)) return false;
		const moved = await this.list.move([card.key], COLUMN_MOVES[to], `${movedLabel(card.key, to)} · Moved by hand · no agent starts`);
		return moved > 0;
	}

	/** ⇧←/⇧→: the focused card to the column before or after its own. */
	async shift(cardId: string, by: -1 | 1): Promise<boolean> {
		const card = this.cards.find((c) => c.id === cardId);
		if (!card) return false;
		const at = STATUS_ORDER.indexOf(card.column);
		const to = STATUS_ORDER[at + by];
		return to ? this.drop(cardId, to) : false;
	}

	/** The board's own keys (⇧←/⇧→ on the focused card); the Kanban keeps Space and arrows. */
	keydown(event: Pick<KeyboardEvent, "key" | "shiftKey">): boolean {
		if (!event.shiftKey || !this.focused) return false;
		if (event.key === "ArrowLeft") return void this.shift(this.focused, -1), true;
		if (event.key === "ArrowRight") return void this.shift(this.focused, 1), true;
		return false;
	}

	pickPhoneColumn(id: ItemStatus): void {
		this.phoneColumn = id;
	}
}
