/** Records visits in the account's preferences; the list itself is in `recent.ts`. */
import { preferences } from "#lib/state/preferences.svelte.ts";
import { withVisit } from "./recent.ts";

type Visit = Parameters<typeof withVisit>[1];

/**
 * Records that the person opened an item. The list goes to the account whole, so a visit waits for the account's copy:
 * added to this browser's cached list it would put back what was opened lately in another browser.
 */
export function recordVisit(visit: Visit): void {
	if (!preferences.loaded) {
		void preferences.load().then(() => recordVisit(visit));
		return;
	}
	const before = preferences.value.recent ?? [];
	const next = withVisit(before, visit);
	if (next.length === before.length && next.every((item, i) => item === before[i])) return;
	preferences.update({ recent: next });
}
