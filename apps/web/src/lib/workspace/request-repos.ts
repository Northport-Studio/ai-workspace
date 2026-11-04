/** What a request from the board sends of its repositories. Plain logic, so it can be tested on its own. */
import type { WorkRef } from "@yard/shared/ui";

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

/** A chip that stands for a whole repository: the repository itself, or its block on a canvas. */
export const isRepoChip = (ref: WorkRef): boolean => ref.kind === "repo" || (ref.kind === "block" && ref.blockType === "repo" && !!ref.repoId);

/**
 * The context as Ask and Investigate send it: a repository read at a branch picked on its chip (`picked`, empty for
 * none) is that repository at that branch (`repo.ref`); one picked back to the workspace's branch (`main`) is the
 * repository as it is. A repository block on a canvas stays itself, the repository at the branch picked coming with it.
 */
export function readRefs(context: WorkRef[], picked: (repoId: string) => string, main: (repoId: string) => string | undefined): WorkRef[] {
	return context.flatMap((ref): WorkRef[] => {
		if (!isRepoChip(ref)) return [ref];
		const repoId = ref.repoId ?? ref.id;
		const branch = picked(repoId);
		if (!branch) return [ref];
		const plain = branch === main(repoId);
		// Named as a doc names a repository at a ref: `atlas@fix/login`.
		const name = ref.kind === "repo" && ref.ref ? ref.label.replace(/[@#][^@#]*$/, "") : ref.label;
		if (ref.kind === "block") return plain ? [ref] : [ref, { kind: "repo", id: repoId, repoId, label: `${name}@${branch}`, ref: { type: "branch", name: branch } }];
		if (plain) {
			const { ref: _at, ...rest } = ref;
			return [{ ...rest, label: name }];
		}
		return [{ ...ref, label: `${name}@${branch}`, ref: { type: "branch", name: branch } }];
	});
}
