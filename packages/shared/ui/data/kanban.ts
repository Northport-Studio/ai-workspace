/**
 * The kanban board's reorder and keyboard (F24), as pure functions: which cards each column holds, where a card
 * lands, and what a key does while focus or a lifted card is on the board. `Kanban.svelte` calls these; the tests
 * call them directly. Saving a move is the host's (`onMove`).
 */
import type { IconName } from "../icons.ts";

export interface KanbanColumn {
	id: string;
	title: string;
	/** Shown instead of the number of cards (a total the board does not hold). */
	count?: number;
	/** Work-in-progress limit: over it the column is marked full. */
	wip?: number;
	collapsed?: boolean;
	/** A Lucide id drawn before the title. */
	icon?: IconName;
	/** Words after the count ("2 queued"). */
	note?: string;
	/** One plain line under the title: what belongs in the column. */
	about?: string;
	/** The pill a pointer drag shows over the column ("Moved by hand · no agent starts"). */
	hint?: string;
}

export interface KanbanCard {
	id: string;
	column: string;
	[key: string]: unknown;
}

/** A place on the board: a column and an index in it. */
export interface KanbanSpot {
	column: number;
	index: number;
}

/** The card ids of each column, in the cards' order. */
export function columnCards<C extends KanbanCard>(columns: readonly KanbanColumn[], cards: readonly C[]): C[][] {
	return columns.map((col) => cards.filter((c) => c.column === col.id));
}

/**
 * The cards after `cardId` moves to `column` at `index` (an index among that column's other cards). The order of
 * cards in other columns is kept; an unknown card leaves the list as it is.
 */
export function moveCard<C extends KanbanCard>(cards: readonly C[], cardId: string, column: string, index: number): C[] {
	const card = cards.find((c) => c.id === cardId);
	if (!card) return [...cards];
	const rest = cards.filter((c) => c.id !== cardId);
	const moved = { ...card, column } as C;
	const inCol = rest.filter((c) => c.column === column);
	const at = Math.max(0, Math.min(index, inCol.length));
	if (inCol.length === 0) return [...rest, moved];
	const before = at < inCol.length ? rest.indexOf(inCol[at]!) : rest.indexOf(inCol[inCol.length - 1]!) + 1;
	return [...rest.slice(0, before), moved, ...rest.slice(before)];
}

/** Whether the column holds more than its WIP limit. */
export function overWip(column: KanbanColumn, cards: number): boolean {
	return column.wip !== undefined && (column.count ?? cards) > column.wip;
}

/** Columns that can take focus or a card: not collapsed. */
function open(columns: readonly KanbanColumn[]): number[] {
	return columns.map((c, i) => (c.collapsed ? -1 : i)).filter((i) => i >= 0);
}

/**
 * Focus moves: Up/Down within a column, Left/Right to the nearest card of the next open column (same row or its
 * last), Home/End the column's first and last card. Null when the key does not move.
 */
export function focusMove(key: string, at: KanbanSpot, columns: readonly KanbanColumn[], sizes: readonly number[]): KanbanSpot | null {
	const size = sizes[at.column] ?? 0;
	switch (key) {
		case "ArrowDown":
			return at.index + 1 < size ? { column: at.column, index: at.index + 1 } : null;
		case "ArrowUp":
			return at.index > 0 ? { column: at.column, index: at.index - 1 } : null;
		case "Home":
			return size ? { column: at.column, index: 0 } : null;
		case "End":
			return size ? { column: at.column, index: size - 1 } : null;
		case "ArrowLeft":
		case "ArrowRight": {
			const cols = open(columns).filter((i) => (sizes[i] ?? 0) > 0);
			const step = key === "ArrowRight" ? 1 : -1;
			const next = step > 0 ? cols.find((i) => i > at.column) : [...cols].reverse().find((i) => i < at.column);
			if (next === undefined) return null;
			return { column: next, index: Math.min(at.index, (sizes[next] ?? 1) - 1) };
		}
		default:
			return null;
	}
}

/**
 * Where a lifted card goes on an arrow: Up/Down one place in its column, Left/Right to the same index in the next
 * open column (the end when it is shorter). `sizes` counts the cards of each column without the lifted card.
 * Null when it cannot move that way.
 */
export function liftMove(key: string, at: KanbanSpot, columns: readonly KanbanColumn[], sizes: readonly number[]): KanbanSpot | null {
	const size = sizes[at.column] ?? 0;
	switch (key) {
		case "ArrowDown":
			return at.index < size ? { column: at.column, index: at.index + 1 } : null;
		case "ArrowUp":
			return at.index > 0 ? { column: at.column, index: at.index - 1 } : null;
		case "ArrowLeft":
		case "ArrowRight": {
			const cols = open(columns);
			const step = key === "ArrowRight" ? 1 : -1;
			const next = step > 0 ? cols.find((i) => i > at.column) : [...cols].reverse().find((i) => i < at.column);
			if (next === undefined) return null;
			return { column: next, index: Math.min(at.index, sizes[next] ?? 0) };
		}
		default:
			return null;
	}
}
