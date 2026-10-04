/*
 * The one ladder that decides what comes next for a worktree, from its git state alone. The Git tab's action bar
 * uses it per worktree; the bar under a finished project's spec uses it over all of them (the lowest step wins).
 * Modelled on Eye of Horus's `gitPrimary`, with uncommitted work ahead of everything that publishes.
 */
import type { components } from "@yard/shared/client";

type ContainerRepoDto = components["schemas"]["ContainerRepo"];

/**
 * In order, the first that applies:
 * `operation` a merge or rebase is half done · `commit` files are uncommitted · `push` commits are not on GitHub ·
 * `conflict` the pull request conflicts with its base · `checking` GitHub has not decided yet ·
 * `open-pr` pushed, no pull request · `merge` the pull request can be merged · `merged` · `none` nothing to do.
 */
export const GIT_STEPS = ["operation", "commit", "push", "conflict", "checking", "open-pr", "merge", "merged", "none"] as const;
export type GitStep = (typeof GIT_STEPS)[number];

/** What `gitStep` reads: a project's worktree as the API describes it. */
export type GitStepInput = Pick<ContainerRepoDto, "commits" | "dirty" | "pushed" | "unpushed" | "operation" | "worktreeRemoved" | "pr">;

export const hasUnpushed = (repo: GitStepInput): boolean => repo.commits > 0 && (!repo.pushed || repo.unpushed > 0) && repo.pr?.state !== "merged";

/** The step a worktree is at. */
export function gitStep(repo: GitStepInput): GitStep {
	if (repo.operation && !repo.worktreeRemoved) return "operation";
	if (repo.dirty > 0 && !repo.worktreeRemoved) return "commit";
	if (hasUnpushed(repo)) return "push";
	if (repo.pr?.state === "open") return repo.pr.mergeable === "conflicting" ? "conflict" : repo.pr.mergeable === "unknown" ? "checking" : "merge";
	if (repo.pr?.state === "merged") return "merged";
	if (repo.pushed && repo.commits > 0) return "open-pr";
	return "none";
}

/** The earliest step among several worktrees, and the worktrees that are at it. */
export function firstStep<T extends GitStepInput>(repos: T[]): { step: GitStep; at: T[] } {
	let step: GitStep = "none";
	for (const repo of repos) {
		const own = gitStep(repo);
		if (GIT_STEPS.indexOf(own) < GIT_STEPS.indexOf(step)) step = own;
	}
	return { step, at: repos.filter((repo) => gitStep(repo) === step) };
}

const OPERATION: Record<NonNullable<ContainerRepoDto["operation"]>, string> = { merge: "merge", rebase: "rebase", cherry_pick: "cherry-pick", revert: "revert" };
/** "merge", "cherry-pick"…: the operation in words. */
export const operationName = (operation: ContainerRepoDto["operation"]): string => (operation ? OPERATION[operation] : "operation");

/** `origin/main` → `main`: the base as people say it. */
export const baseName = (base: string): string => base.replace(/^origin\//, "");

export const fileCount = (n: number): string => `${n} ${n === 1 ? "file" : "files"}`;
