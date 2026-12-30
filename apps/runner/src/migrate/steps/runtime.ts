/**
 * Layout v2, step 1: a project home's runtime state moves under `.yard/runtime/` (the canvas state, the snapshot, the
 * conflicts, the actions' runs and state, the toolbox, the box user's `$HOME`), and `.git/info/exclude` gets the v2
 * rules. This runs before the docs step: it frees `.yard/docs` for the doc bundles.
 *
 * `.yard/run` stays where it is: tools inside the box write there.
 */
import { RUNTIME_DIR, RUNTIME_ENTRIES, workspaceExclude } from "../../fs/layout.ts";
import { entryKind } from "../backup.ts";
import type { MigrationOp } from "../index.ts";

export const GIT_EXCLUDE = ".git/info/exclude";

export interface StepPlan {
	ops: MigrationOp[];
	backup: string[];
}

export function planRuntime(home: string): StepPlan {
	const ops: MigrationOp[] = [];
	for (const entry of RUNTIME_ENTRIES) {
		const from = `.yard/${entry}`;
		if (entryKind(home, from) !== null) ops.push({ op: "move", from, to: `${RUNTIME_DIR}/${entry}` });
	}
	// The exclude file is replaced, so the framework backs it up; a home without git gets none.
	if (entryKind(home, ".git/info") === "dir") ops.push({ op: "write", path: GIT_EXCLUDE, data: `${workspaceExclude(2)}\n`, mode: 0o644 });
	// Moves are renames: what moved is restored by renaming it back, so nothing needs a copy.
	return { ops, backup: [] };
}
