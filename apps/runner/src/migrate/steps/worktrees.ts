/**
 * Layout v2, step 5 (DM22): each item's worktrees leave the container's old directory. A checkout `<slug>/<repo>`
 * (a worktree, read-only or not, of `repos/<repo>`; a follow-up's `<repo>--f<part>` too) moves to
 * `.yard/worktrees/<KEY-n>--<repo>`, outside the bundle so bundles stay small (A8), and the bundle gets a `worktree`
 * pointer file (plain text, never a link) naming each checkout:
 *
 *   repo=app
 *   path=.yard/worktrees/SHED-41--app
 *   mode=worktree
 *
 * After the moves git's own records are stale (the primary's `.git/worktrees/<name>/gitdir` names the old place): the
 * caller runs `git worktree repair` in the box as the project's user (`repairWorktrees`). Branch names are kept.
 *
 * Direct-mode checkouts (`<slug>/<repo>` is a link to `repos/<repo>`, the clone itself) are named in the pointer file
 * and left where they are: their link is relative to `repos/`, which has not moved, and a migration only renames.
 * New direct checkouts on a v2 home are made at the new place (`worktreeDir`).
 *
 * Runs for every item the index names, the ones migrated before this step existed included, so a home moved to v2
 * earlier gets its worktrees moved by the next (incremental) run. Moves are renames: a rollback renames them back.
 */
import { isValidContainerSlug } from "@yard/shared";
import { isValidRepoSlug, WORKTREES_DIR, worktreePointerText } from "../../fs/layout.ts";
import { safeList } from "../../fs/safe.ts";
import { entryKind } from "../backup.ts";
import type { MigrationOp } from "../index.ts";
import type { StepPlan } from "./runtime.ts";

/** The pointer file in an item bundle. */
export const WORKTREE_POINTER = "worktree";

export interface PlannedCheckout {
	slug: string;
	repo: string;
	/** Relative to the home, after the move. */
	path: string;
	mode: "worktree" | "direct";
}

/** `created`: live bundles the items step of the same plan makes (not on disk yet). */
export function planWorktrees(home: string, index: Record<string, string>, created: ReadonlySet<string> = new Set()): StepPlan & { checkouts: PlannedCheckout[] } {
	const ops: MigrationOp[] = [];
	const checkouts: PlannedCheckout[] = [];
	for (const [slug, bundle] of Object.entries(index).sort(([a], [b]) => a.localeCompare(b))) {
		if (!isValidContainerSlug(slug) || !bundle.endsWith(".item")) continue;
		const bundleDir = `.yard/items/${bundle}`;
		// A closed item has no worktrees (they went when it closed), and its bundle is in the archive.
		if ((!created.has(bundle) && entryKind(home, bundleDir) !== "dir") || entryKind(home, slug) !== "dir") continue;
		const mine: PlannedCheckout[] = [];
		for (const repo of safeList(home, slug).sort()) {
			if (!isValidRepoSlug(repo)) continue;
			const rel = `${slug}/${repo}`;
			const kind = entryKind(home, rel);
			if (kind === "link") {
				mine.push({ slug, repo, path: rel, mode: "direct" });
				continue;
			}
			if (kind !== "dir" || entryKind(home, `${rel}/.git`) === null) continue;
			const to = `${WORKTREES_DIR}/${bundle.slice(0, -".item".length)}--${repo}`;
			if (entryKind(home, to) !== null) continue;
			ops.push({ op: "move", from: rel, to });
			mine.push({ slug, repo, path: to, mode: "worktree" });
		}
		// Nothing moved and the pointer is there already: a later run has nothing to do here.
		if (!mine.length) continue;
		if (!mine.some((c) => c.mode === "worktree") && entryKind(home, `${bundleDir}/${WORKTREE_POINTER}`) !== null) continue;
		// Checkouts an earlier run (or a checkout made since) put at the new place are named too.
		const prefix = `${bundle.slice(0, -".item".length)}--`;
		const there = entryKind(home, WORKTREES_DIR) === "dir" ? safeList(home, WORKTREES_DIR) : [];
		for (const name of there.sort()) {
			const repo = name.slice(prefix.length);
			if (!name.startsWith(prefix) || !isValidRepoSlug(repo) || mine.some((c) => c.repo === repo)) continue;
			mine.push({ slug, repo, path: `${WORKTREES_DIR}/${name}`, mode: entryKind(home, `${WORKTREES_DIR}/${name}`) === "link" ? "direct" : "worktree" });
		}
		ops.push({ op: "write", path: `${bundleDir}/${WORKTREE_POINTER}`, data: worktreePointerText(mine) });
		checkouts.push(...mine);
	}
	return { ops, backup: [], checkouts };
}
