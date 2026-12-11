/*
 * An effect that follows a monitors store the way the sidebar's Monitors row does (`$effect(() => store.use(…))`),
 * for the store's tests.
 */
import type { MonitorKind, WorkspaceMonitors } from "./store.svelte.ts";

/** Starts the effect; the returned function stops it. */
export function follow(store: WorkspaceMonitors, kinds: readonly MonitorKind[]): () => void {
	return $effect.root(() => {
		$effect(() => store.use(kinds));
	});
}
