/** Records visits in the account's preferences; the list itself is in `recent.ts`. */
import { preferences } from "#lib/state/preferences.svelte.ts";
import { withVisit } from "./recent.ts";

type Visit = Parameters<typeof withVisit>[1];

/** Records that the person opened an item. */
export function recordVisit(visit: Visit): void {
	const before = preferences.value.recent ?? [];
	const next = withVisit(before, visit);
	if (next.length === before.length && next.every((item, i) => item === before[i])) return;
	preferences.update({ recent: next });
}
