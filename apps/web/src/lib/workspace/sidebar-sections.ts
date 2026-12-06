/**
 * The sidebar's sections as one list (plan 6): Recents, Projects, Messages, Unread and the sections mods add
 * (`sidebar.section`), in the order the person gave them, without the ones they hid. The order and what is hidden are
 * kept in the account's preferences (`sidebar`), so they follow the person to every browser and workspace.
 */
import type { RecentItem } from "@yard/shared/contract";
import type { NavDoc } from "@yard/shared/ui";
import { listFor } from "./recent.ts";

/** Projects the sidebar lists before "Show all". */
export const PROJECT_ROWS = 6;
/** Things Recents lists. */
export const RECENT_ROWS = 5;

/** The sections a person can move and hide, ids first to last. Mod sections are `view:<mod>/<view>`. */
export const CORE_SECTIONS = ["recent", "active", "messages", "unread"] as const;

/** A mod's section id. */
export const viewSectionId = (key: string): `view:${string}` => `view:${key}`;

/** The sections in the person's order: those they placed first, in that order, then the rest as given. */
export function arrangeSections<T extends { id: string }>(sections: readonly T[], order: readonly string[]): T[] {
	const at = new Map(order.map((id, index) => [id, index]));
	return sections
		.map((section, index) => ({ section, index }))
		.sort((a, b) => (at.get(a.section.id) ?? order.length + a.index) - (at.get(b.section.id) ?? order.length + b.index))
		.map(({ section }) => section);
}

/** The order after moving `id` one place up or down among `ids` (the list as shown). */
export function moveSection(ids: readonly string[], id: string, by: -1 | 1): string[] {
	const next = [...ids];
	const from = next.indexOf(id);
	const to = from + by;
	if (from < 0 || to < 0 || to >= next.length) return next;
	[next[from], next[to]] = [next[to]!, next[from]!];
	return next;
}

/** Projects, newest activity first; those the person dragged into an order keep it, ahead of the rest. */
export function byRecentActivity<T extends { id: string; updatedAt: string }>(projects: readonly T[], order: readonly string[]): T[] {
	const placed = order.map((id) => projects.find((project) => project.id === id)).filter((project): project is T => !!project);
	const rest = projects.filter((project) => !order.includes(project.id)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	return [...placed, ...rest];
}

/** Recents: the last things opened in this workspace, any kind, each as the row the sidebar already has for it. */
export function recentRows(list: readonly RecentItem[], workspace: string, rowOf: (item: RecentItem) => NavDoc | null, rows = RECENT_ROWS): NavDoc[] {
	const out: NavDoc[] = [];
	// Most recent first: how often something was opened does not move it here.
	const latest = listFor(list, workspace).sort((a, b) => b.at.localeCompare(a.at));
	for (const item of latest) {
		const row = rowOf(item);
		if (!row || out.some((one) => one.id === row.id)) continue;
		out.push(row);
		if (out.length === rows) break;
	}
	return out;
}
