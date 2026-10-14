/**
 * What this person opened lately, for Home's "Recently opened": kept in their account's preferences (so it follows
 * them across browsers and holds only their own opens). A visit is recorded where an item becomes the one on screen;
 * opening the same item again within a minute is one visit.
 */
import type { RecentItem } from "@yard/shared/contract";

const KEPT = 60;
const PER_WORKSPACE = 20;
const WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const SAME_VISIT_MS = 60 * 1000;
/** Opened this often in the last 30 days: listed first, most often first. */
export const FREQUENT_AT = 3;

type Visit = Pick<RecentItem, "kind" | "id" | "workspace" | "board" | "title">;

/** The list after a visit at `now`: the item first, counted again, the list capped. */
export function withVisit(list: readonly RecentItem[], visit: Visit, now = Date.now()): RecentItem[] {
	const at = new Date(now).toISOString();
	const before = list.find((item) => item.kind === visit.kind && item.id === visit.id && item.workspace === visit.workspace);
	if (before && now - Date.parse(before.at) < SAME_VISIT_MS && before.title === visit.title) return [...list];
	const fresh = !before || now - Date.parse(before.since) > WINDOW_MS;
	const item: RecentItem = { ...visit, at, count: fresh ? 1 : before.count + 1, since: fresh ? at : before.since };
	if (!visit.board) delete item.board;
	const rest = list.filter((entry) => entry !== before);
	const mine = rest.filter((entry) => entry.workspace === visit.workspace).slice(0, PER_WORKSPACE - 1);
	const others = rest.filter((entry) => entry.workspace !== visit.workspace);
	return [item, ...mine, ...others].slice(0, KEPT);
}

/** The visits to show in a workspace: those opened often in the last 30 days first, then by recency. */
export function listFor(list: readonly RecentItem[], workspace: string, now = Date.now()): RecentItem[] {
	const mine = list.filter((item) => item.workspace === workspace);
	const frequent = (item: RecentItem) => item.count >= FREQUENT_AT && now - Date.parse(item.since) <= WINDOW_MS;
	const often = mine.filter(frequent).sort((a, b) => b.count - a.count || b.at.localeCompare(a.at));
	return [...often, ...mine.filter((item) => !frequent(item)).sort((a, b) => b.at.localeCompare(a.at))];
}
