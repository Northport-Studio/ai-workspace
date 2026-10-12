/** What a request from the board sends of its repositories. Plain logic, so it can be tested on its own. */

/** A new project's repositories: each worktree carries its branch choice (`{}`, `{ base }` or `{ branch }`); read-only ones none. */
export function projectRepos<R extends { repoId: string; mode: "worktree" | "readonly" }>(repos: R[], choice: (repoId: string) => { base?: string; branch?: string }): (R & { base?: string; branch?: string })[] {
	return repos.map((repo) => (repo.mode === "worktree" ? { ...repo, ...choice(repo.repoId) } : repo));
}
