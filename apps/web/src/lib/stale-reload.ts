/** `reloadWhenStale` (./stale-build.ts) wired to SvelteKit's version check and the browser. */
import { updated } from "$app/state";
import { reloadWhenStale, type StaleDeps } from "./stale-build.ts";

function storage(): StaleDeps["storage"] {
	try {
		return window.sessionStorage;
	} catch {
		return null;
	}
}

const deps = (): StaleDeps => ({ check: () => updated.check(), reload: () => location.reload(), storage: storage(), now: Date.now });

/** A dynamic import that reloads into the new build when it fails because the app was redeployed. */
export const freshLoad = <T>(load: () => Promise<T>): (() => Promise<T>) => reloadWhenStale(load, deps);
