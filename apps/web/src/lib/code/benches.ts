/**
 * The Code app's workbenches, one per root, kept while the tab is open: leaving a worktree (or the app) and coming back
 * finds its tabs, open folders and unsaved text as they were. The least recently used go first, never one with unsaved
 * text. Kept per person, so signing in as somebody else starts afresh.
 */
import { rootKey, type CodeRoot } from "./roots.ts";
import { WorkbenchState } from "./workbench.svelte.ts";

const KEEP = 8;
const benches = new Map<string, WorkbenchState>();

/** The workbench of `root`, made on first use. */
export function benchOf(userId: string, projectId: string, root: CodeRoot): WorkbenchState {
	const key = `${userId}|${projectId}|${rootKey(root)}`;
	const bench = benches.get(key) ?? new WorkbenchState({ workspaceId: projectId, root });
	benches.delete(key);
	benches.set(key, bench);
	for (const [old, kept] of benches) {
		if (benches.size <= KEEP) break;
		if (kept !== bench && !kept.dirty) benches.delete(old);
	}
	return bench;
}
