/**
 * What Home lists under Pick up where you left off: what waits for this person first, then their open tabs with where
 * they were in them, then what they opened lately. Each thing once. Pure, and tested on its own.
 */
import type { EntityRef } from "@yard/shared/entity";
import type { IconName } from "@yard/shared/ui";

export interface PickUpRow {
	key: string;
	ref: EntityRef;
	icon?: IconName;
	label: string;
	note: string;
	href: string;
}

export interface PickUpInput {
	/** Projects that wait for the person. */
	waiting: { key: string; ref: EntityRef; label: string; note: string; href: string }[];
	tabs: { key: string; ref?: EntityRef; label: string; href: string; selected?: string; draft?: string }[];
	recent: { key: string; ref: EntityRef; label: string; note: string; href: string }[];
}

const clip = (text: string, length = 40) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);

/** How a tab was left, in words. */
export function leftAs(tab: { selected?: string; draft?: string }): string {
	if (tab.draft?.trim()) return "You wrote something and did not send it";
	if (tab.selected?.trim()) return `You selected “${clip(tab.selected.trim().split("\n")[0]!)}”`;
	return "Open in a tab";
}

export function pickUpRows(input: PickUpInput, limit = 8): PickUpRow[] {
	const seen = new Set<string>();
	const rows: PickUpRow[] = [];
	const add = (row: PickUpRow) => {
		// A project is known by its slug on one list and its id on another, so both must be new: the page keys rows by `key`.
		const id = `${row.ref.kind}:${row.ref.id}`;
		if (seen.has(id) || seen.has(row.key) || rows.length >= limit) return;
		seen.add(id);
		seen.add(row.key);
		rows.push(row);
	};
	for (const row of input.waiting) add(row);
	for (const tab of input.tabs) if (tab.ref) add({ key: tab.key, ref: tab.ref, label: tab.label, note: leftAs(tab), href: tab.href });
	for (const row of input.recent) add(row);
	return rows;
}
