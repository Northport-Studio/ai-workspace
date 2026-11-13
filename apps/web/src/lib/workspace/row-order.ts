/**
 * A personal order of sidebar rows, as pure functions: the rows sorted by the ids a person placed, and the ids after a
 * row is dropped before or after another. Rows nobody placed keep their default order after the placed ones.
 */

/** `rows` in `order`; rows not in it keep their given order after those that are. */
export function sortByOrder<T>(rows: readonly T[], idOf: (row: T) => string, order: readonly string[]): T[] {
	if (!order.length) return [...rows];
	const rank = new Map(order.map((id, at) => [id, at]));
	const of = (row: T) => rank.get(idOf(row)) ?? Number.MAX_SAFE_INTEGER;
	return rows.map((row, index) => ({ row, index })).sort((a, b) => of(a.row) - of(b.row) || a.index - b.index).map((entry) => entry.row);
}

/**
 * The order after `id` is dropped before (or `after`) `target`: `shown` is every row as listed now, and `order` what
 * was stored before, whose ids not shown now (a project of another group, one closed) keep their places after it.
 * Null when nothing moves.
 */
export function placeInOrder(shown: readonly string[], order: readonly string[], id: string, target: string, after: boolean): string[] | null {
	if (id === target || !shown.includes(id) || !shown.includes(target)) return null;
	const rest = shown.filter((other) => other !== id);
	const at = rest.indexOf(target) + (after ? 1 : 0);
	const next = [...rest.slice(0, at), id, ...rest.slice(at)];
	if (next.join("\n") === shown.join("\n")) return null;
	return [...next, ...order.filter((other) => !next.includes(other))];
}
