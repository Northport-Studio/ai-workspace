import { api, unwrap } from "#lib/api.ts";

export interface ChangedFile {
	/** The worktree it is in. */
	repo: string;
	path: string;
	additions: number;
	deletions: number;
}

/**
 * The files a project's worktrees changed against their base, for the Changes card of its page. It asks what the Git
 * view asks (`git/diff-files` against the base, per worktree), so both show the same list.
 */
export class ProjectChanges {
	/** Null until the first answer. Most changed first. */
	files = $state.raw<ChangedFile[] | null>(null);
	/** The last read failed (the runner is away): the card says so instead of "No changes". */
	failed = $state(false);
	#seq = 0;

	async load(workspaceId: string, container: string, repos: { slug: string; base: string }[]): Promise<void> {
		const seq = ++this.#seq;
		if (repos.length === 0) {
			this.files = [];
			this.failed = false;
			return;
		}
		const lists = await Promise.allSettled(
			repos.map((repo) =>
				unwrap(api.GET("/v1/workspaces/{ws}/git/diff-files", { params: { path: { ws: workspaceId }, query: { scope: "worktree", container, repo: repo.slug, target: `base:${repo.base}` } } })).then((result) =>
					result.files.map((file) => ({ repo: repo.slug, path: file.path, additions: file.additions, deletions: file.deletions })),
				),
			),
		);
		if (seq !== this.#seq) return;
		const read = lists.flatMap((list) => (list.status === "fulfilled" ? list.value : []));
		this.failed = lists.every((list) => list.status === "rejected");
		// What was shown stays while a read fails: the numbers of a minute ago beat an empty card.
		if (!this.failed || this.files === null) this.files = read.sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions));
	}
}
