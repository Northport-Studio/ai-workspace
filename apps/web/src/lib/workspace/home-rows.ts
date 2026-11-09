/**
 * Home's Recent files, led by the open tabs that were left unfinished: a tab with text written and not sent, or with
 * something selected, says so under its name; then what was opened lately. Each thing once. Pure, and tested on its own.
 */
import type { EntityRef } from "@yard/shared/entity";
import type { HomeListRow } from "@yard/shared/ui";

/** An open tab as Home reads it (`OpenTab`, its address already under the workspace). */
export interface PickUpTab {
	key: string;
	ref?: EntityRef;
	label: string;
	href: string;
	selected?: string;
	draft?: string;
}

const clip = (text: string, length = 40) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);

/** How a tab was left, in words. */
export function leftAs(tab: { selected?: string; draft?: string }): string {
	if (tab.draft?.trim()) return "You wrote something and did not send it";
	if (tab.selected?.trim()) return `You selected “${clip(tab.selected.trim().split("\n")[0]!)}”`;
	return "Open in a tab";
}

/** Whether a tab holds unfinished work: unsent text or a selection. */
export const unfinished = (tab: { selected?: string; draft?: string }): boolean => !!tab.draft?.trim() || !!tab.selected?.trim();

/** A Recent files row's kind, with "often opened" when it was opened often lately. */
export const kindNote = (kind: string, often: boolean): string => (often ? `${kind} · opened often` : kind);

/**
 * Recent files: the open tabs left unfinished first (at most `tabs` of them), each saying how it was left, then the
 * recent rows (`recent` of them), each thing once (a tab and a recent row of one ref are one row, the tab's).
 */
export function pickUpRows(openTabs: readonly PickUpTab[], recent: readonly HomeListRow[], row: (tab: PickUpTab & { ref: EntityRef }) => Omit<HomeListRow, "note">, limits = { tabs: 3, recent: 5 }): HomeListRow[] {
	const seen = new Set<string>();
	const fresh = (key: string, ref?: EntityRef) => {
		const id = ref ? `${ref.kind}:${ref.id}` : key;
		if (seen.has(id) || seen.has(key)) return false;
		seen.add(id);
		seen.add(key);
		return true;
	};
	const rows: HomeListRow[] = [];
	for (const tab of openTabs) {
		if (rows.length >= limits.tabs) break;
		if (!tab.ref || !unfinished(tab) || !fresh(tab.key, tab.ref)) continue;
		rows.push({ ...row(tab as PickUpTab & { ref: EntityRef }), note: leftAs(tab) });
	}
	let added = 0;
	for (const entry of recent) {
		if (added >= limits.recent) break;
		if (!fresh(entry.key, entry.ref)) continue;
		rows.push(entry);
		added++;
	}
	return rows;
}
