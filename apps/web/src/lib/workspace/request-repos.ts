/** What a request from the board sends of its repositories. Plain logic, so it can be tested on its own. */

type Choice = { base?: string; branch?: string; mode?: "readonly" };

/**
 * A new project's repositories: each worktree carries its branch choice (`{}`, `{ base }`, `{ branch }`, or
 * `{ mode: "readonly", branch? }`, which makes it a read-only checkout). A read-only one takes only a read-only choice:
 * the branch it reads.
 */
export function projectRepos<R extends { repoId: string; mode: "worktree" | "readonly" }>(repos: R[], choice: (repoId: string) => Choice): (Omit<R, "mode"> & { mode: "worktree" | "readonly"; base?: string; branch?: string })[] {
	return repos.map((repo) => {
		const picked = choice(repo.repoId);
		if (repo.mode === "worktree") return { ...repo, ...picked };
		return picked.mode === "readonly" && picked.branch ? { ...repo, branch: picked.branch } : repo;
	});
}
