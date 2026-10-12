/** How a repository's branch list is ordered and tagged, for the repo block's "Branch it reads" and the composer's start branch. Plain logic, so it can be tested on its own. */

/** The default branch on top, then the rest in the order given (newest first, as the runner lists them). */
export function orderBranches(names: readonly string[], defaultBranch: string | null | undefined): string[] {
	if (!defaultBranch || !names.includes(defaultBranch)) return [...names];
	return [defaultBranch, ...names.filter((name) => name !== defaultBranch)];
}

/** The names that match every word of `query`, in their order. */
export function matchBranches(names: readonly string[], query: string): string[] {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	return names.filter((name) => words.every((word) => name.toLowerCase().includes(word)));
}

/**
 * The small tags after a branch's name: `default` on the repository's default branch, `PR #n` on a branch with an
 * open pull request, `in a project` on a branch a project's worktree is on. Only branches with a tag are listed.
 */
export function branchTags(input: { names: readonly string[]; defaultBranch?: string | null; pulls?: readonly { number: number; branch: string; fork?: boolean }[]; projects?: Iterable<string> }): Record<string, string[]> {
	const pulls = new Map<string, number>();
	// A fork's pull request has a branch of the same name elsewhere: it says nothing about this one.
	for (const pull of input.pulls ?? []) if (!pull.fork && !pulls.has(pull.branch)) pulls.set(pull.branch, pull.number);
	const projects = new Set(input.projects ?? []);
	const out: Record<string, string[]> = {};
	for (const name of input.names) {
		const tags = [...(name === input.defaultBranch ? ["default"] : []), ...(pulls.has(name) ? [`PR #${pulls.get(name)}`] : []), ...(projects.has(name) ? ["in a project"] : [])];
		if (tags.length) out[name] = tags;
	}
	return out;
}
