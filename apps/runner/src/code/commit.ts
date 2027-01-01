/**
 * One combined commit over a project's worktrees (plan A18): every checkout with changes is committed with the same
 * message and author, or none is. When one fails (a hook refuses, a merge is half done, git breaks), the commits
 * already made are reset back with `--soft`, so their changes stay staged in the working tree, and the call fails
 * naming the repository. Every git command runs in the project's box, under the checkout's lock.
 */
import type { GitAuthor } from "@yard/shared/protocol";
import type { BoxSpec } from "../box/driver.ts";
import { withLock } from "../git/ops-util.ts";
import type { Git } from "../git/run.ts";
import type { GitOps } from "../git/ops.ts";
import { log } from "../log.ts";
import { RpcError } from "../rpc.ts";

export interface CommitTarget {
	repo: string;
	spec: BoxSpec;
	root: string;
}

export interface CombinedCommitDeps {
	git: Pick<Git, "run">;
	gitOps: Pick<GitOps, "commitAll" | "head">;
}

const reason = (err: unknown): string => {
	const text = err instanceof Error ? err.message : String(err);
	return text.split("\n").find((line) => line.trim())?.trim().slice(0, 300) || "git failed";
};

/** Commits each target that has changes, in order; all or none. */
export async function combinedCommit(deps: CombinedCommitDeps, targets: readonly CommitTarget[], message: string, author: GitAuthor): Promise<{ commits: { repo: string; sha: string }[]; skipped: string[] }> {
	const made: { target: CommitTarget; sha: string; before: string | null }[] = [];
	const skipped: string[] = [];
	for (const target of targets) {
		try {
			const before = await deps.gitOps.head(target.spec, target.root);
			const sha = await deps.gitOps.commitAll(target.spec, target.root, message, author, { refuseMidOperation: true });
			if (sha) made.push({ target, sha, before });
			else skipped.push(target.repo);
		} catch (err) {
			const undone = await rollBack(deps, made);
			const kept = undone.length ? ` The commit${undone.length === 1 ? "" : "s"} in ${undone.join(", ")} ${undone.length === 1 ? "was" : "were"} taken back; the changes are still there.` : "";
			throw new RpcError("commit_failed", `Could not commit ${target.repo}: ${reason(err)}.${kept}`);
		}
	}
	return { commits: made.map((m) => ({ repo: m.target.repo, sha: m.sha })), skipped };
}

/** Resets each commit made back to where its branch was, newest first. Answers the repositories it reset. */
async function rollBack(deps: CombinedCommitDeps, made: readonly { target: CommitTarget; sha: string; before: string | null }[]): Promise<string[]> {
	const undone: string[] = [];
	for (const { target, sha, before } of [...made].reverse()) {
		await withLock(target.root, async () => {
			// Someone committed on top since: that is left alone rather than lost.
			if ((await deps.gitOps.head(target.spec, target.root)) !== sha) {
				log.warn("code_commit_rollback_skipped", { repo: target.repo });
				return;
			}
			const res = before
				? await deps.git.run(target.spec, target.root, ["reset", "-q", "--soft", before], { allowFail: true })
				: // The branch's first commit: the branch goes back to having none, the files stay staged.
					await deps.git.run(target.spec, target.root, ["update-ref", "-d", "HEAD"], { allowFail: true });
			if (res.code === 0) undone.push(target.repo);
			else log.warn("code_commit_rollback_failed", { repo: target.repo, stderr: res.stderr.slice(0, 300) });
		});
	}
	return undone;
}
