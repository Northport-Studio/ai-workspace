/**
 * Code loaded on demand after a redeploy. A tab opened before a deploy still knows the old build's chunk names
 * (`/_app/immutable/chunks/<hash>.js`); the new build has replaced them, so the first page it imports later fails with
 * "error loading dynamically imported module". SvelteKit reloads by itself when that happens on a navigation; a load of
 * our own (a mod's page, its nav hook) is not one, so it would show the error instead.
 *
 * `reloadWhenStale` wraps such a load: when it fails and the app's `version.json` says a newer build is live, the page
 * reloads into it, and the load stays pending meanwhile ("Loading…", not the error). Any other failure (the network,
 * a bug in the module) is passed on as it was. One reload per short window, so a build whose files are not all out yet
 * cannot loop.
 */

export interface StaleDeps {
	/** True when a newer build than the one running is live: SvelteKit's `updated.check()`. */
	check: () => Promise<boolean>;
	reload: () => void;
	/** Where the last reload's time is kept across it; null when the browser gives no storage. */
	storage: Pick<Storage, "getItem" | "setItem"> | null;
	now: () => number;
}

const KEY = "yard:stale-reload";
/** A second reload within this window is not done: the failure is shown instead. */
export const RELOAD_WINDOW_MS = 30_000;

/** Reloads into the new build once, unless one was done within the window. True when the page is reloading. */
export function reloadOnce(deps: StaleDeps): boolean {
	const now = deps.now();
	try {
		const last = Number(deps.storage?.getItem(KEY));
		if (Number.isFinite(last) && last > 0 && now - last < RELOAD_WINDOW_MS) return false;
		deps.storage?.setItem(KEY, String(now));
	} catch {
		// No storage (a private window, blocked site data): reload all the same, at worst once per failed load.
	}
	deps.reload();
	return true;
}

export function reloadWhenStale<T>(load: () => Promise<T>, deps: () => StaleDeps): () => Promise<T> {
	return () =>
		load().catch(async (err: unknown) => {
			const d = deps();
			const stale = await d.check().catch(() => false);
			if (stale && reloadOnce(d)) return new Promise<T>(() => {});
			throw err;
		});
}
