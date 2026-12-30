/**
 * A project's worktree from Code and Files: Rename branch (before it is pushed) and Remove worktree (its checkout
 * goes, its branch stays; working on the project checks it out again). One dialog at a time; the page renders
 * `WorktreeDialog` while `open` is set and hands the container the API answers to `done`.
 */
import { isGitBranchName } from "@yard/shared";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import type { WorktreeRef } from "./code-app.svelte.ts";
import type { ContainerDto } from "./sources.svelte.ts";

export interface WorktreeIO {
	rename(containerId: string, repo: string, branch: string): Promise<ContainerDto>;
	remove(containerId: string, repo: string, force: boolean): Promise<ContainerDto>;
}

export const httpWorktreeIO: WorktreeIO = {
	rename: (id, repo, branch) => unwrap(api.POST("/v1/containers/{id}/repos/{repo}/rename-branch", { params: { path: { id, repo } }, body: { branch } })),
	remove: (id, repo, force) => unwrap(api.POST("/v1/containers/{id}/repos/{repo}/remove-worktree", { params: { path: { id, repo } }, body: { force } })),
};

export type WorktreeAction = "rename" | "remove";

/** Why a branch name cannot be sent, or null when it can. */
export function branchProblem(name: string, current: string): string | null {
	const value = name.trim();
	if (!value) return "Name the branch.";
	if (value === current) return "That is its name already.";
	if (!isGitBranchName(value)) return "git does not accept that name: no spaces, `..`, `~`, `^`, `:` or a trailing `/`.";
	return null;
}

export class WorktreeActions {
	open = $state.raw<{ action: WorktreeAction; worktree: WorktreeRef } | null>(null);
	/** The new branch name being typed (Rename). */
	branch = $state("");
	busy = $state(false);
	error = $state<string | null>(null);

	constructor(
		private readonly deps: { notify?: (text: string, tone?: "default" | "error") => void; done?: (container: ContainerDto) => void } = {},
		private readonly io: WorktreeIO = httpWorktreeIO,
	) {}

	get problem(): string | null {
		return this.open?.action === "rename" ? branchProblem(this.branch, this.open.worktree.branch) : null;
	}

	start(action: WorktreeAction, worktree: WorktreeRef): void {
		this.open = { action, worktree };
		this.branch = action === "rename" ? worktree.branch : "";
		this.error = null;
	}

	close(): void {
		if (this.busy) return;
		this.open = null;
		this.error = null;
	}

	setBranch(value: string): void {
		this.branch = value;
		this.error = null;
	}

	async submit(): Promise<boolean> {
		const open = this.open;
		if (!open || this.busy || this.problem) return false;
		const { action, worktree } = open;
		this.busy = true;
		try {
			const container = action === "rename" ? await this.io.rename(worktree.containerId, worktree.repo, this.branch.trim()) : await this.io.remove(worktree.containerId, worktree.repo, worktree.dirty > 0);
			this.deps.notify?.(action === "rename" ? `Renamed the branch to ${this.branch.trim()}` : `Removed the worktree of ${worktree.repo}`);
			this.open = null;
			this.deps.done?.(container);
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}
}
