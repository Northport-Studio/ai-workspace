/** Where a code excerpt (a `code` block) is read from, and how that is said beside it. */
import type { BlockOf } from "@yard/shared/canvas";
import type { CodeRoot } from "./roots.ts";

export interface ExcerptSource {
	root: CodeRoot;
	/** Said beside the excerpt when it is not read from the checkout as it is: `at release/2.0`, `in Fix the login`. */
	where?: string;
	/** Why it cannot be read any more: the project's worktree was removed when the project closed. */
	gone?: string;
}

/** A project's worktree, as the host knows it: null for none (any more); a function that is left out knows nothing. */
export type WorktreeLookup = (container: string, repo: string) => { title: string; removed: boolean } | null;

/**
 * The excerpt's own source when it names one: a project's worktree (`container`) or a branch, tag or commit of the
 * reference clone (`ref`). Otherwise `fallback`, the checkout the surface reads its repository from.
 */
export function excerptSource(block: BlockOf<"code">, slug: string, fallback: CodeRoot, worktree?: WorktreeLookup): ExcerptSource {
	if (block.container) {
		const found = worktree ? worktree(block.container, slug) : undefined;
		const name = found?.title ?? block.container;
		const gone = found === null || found?.removed ? `The worktree in ${name} was removed when the project closed: this excerpt cannot be read any more.` : undefined;
		return { root: { scope: "worktree", container: block.container, repo: slug }, where: `in ${name}`, ...(gone ? { gone } : {}) };
	}
	if (block.ref) return { root: { scope: "repo", repo: slug, ref: block.ref }, where: `at ${block.ref}` };
	return { root: fallback };
}
