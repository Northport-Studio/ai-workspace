/**
 * The last answer of each list and page the app has read, by key, for as long as the tab is open. A system that is made
 * again (its page was left and opened again) starts from what it showed last time and reads again behind it, instead of
 * starting from a spinner. Only what the API answered this person is kept, in memory, and signing out forgets it.
 *
 *   rows = $state.raw(recall<Row[]>(key) ?? []);
 *   …
 *   this.rows = remember(key, await read());
 */
const MAX = 300;
const answers = new Map<string, unknown>();

/** What `key` answered last, if anything. */
export function recall<T>(key: string): T | undefined {
	return answers.get(key) as T | undefined;
}

/** Keeps `value` as the last answer of `key` and hands it back. The oldest answers go first. */
export function remember<T>(key: string, value: T): T {
	answers.delete(key);
	answers.set(key, value);
	if (answers.size > MAX) answers.delete(answers.keys().next().value!);
	return value;
}

/** Forgets one answer, or every answer whose key starts with `prefix`, or (nothing given) all of them. */
export function forget(prefix = ""): void {
	for (const key of [...answers.keys()]) if (key.startsWith(prefix)) answers.delete(key);
}
