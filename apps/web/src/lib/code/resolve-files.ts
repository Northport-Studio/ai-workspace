/**
 * The files "Resolve conflicts" hands the agent. A half-done merge names its own. Otherwise the base is fetched
 * first, and the conflicts are worked out again against it: a list from before the fetch is never sent.
 * Returns null when the fetch failed, and nothing is sent.
 */
export async function filesToResolve(options: { inProgress: boolean; conflicted: string[]; fetch: () => Promise<boolean>; conflicts: () => Promise<string[]> }): Promise<string[] | null> {
	if (options.inProgress) return options.conflicted;
	if (!(await options.fetch())) return null;
	return options.conflicts();
}
