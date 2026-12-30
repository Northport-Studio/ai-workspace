/**
 * The Code app (plan A17): the roots a project has code in (its home, each open project's worktrees, the reference
 * clones of its repositories), the tree of one with git's letters on changed files and a dot on folders that hold
 * some, and committing what changed. The editor and its tabs are the workbench's (`WorkbenchState`).
 */
import type { IconName } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { rootKey, rootLabel, rootQuery, type CodeRoot } from "./roots.ts";
import type { ContainerDto, MountedRepo } from "./sources.svelte.ts";

export interface CodeRootOption {
	key: string;
	label: string;
	/** Where it is in the box (`~/shed-41/recorder`). */
	sub: string;
	icon: IconName;
	root: CodeRoot;
	/** A reference clone: read, never edited or committed. */
	readOnly: boolean;
	/** The group in the column. */
	group: "home" | "worktrees" | "repos";
}

/** The project's home first, then each open project's worktrees, then the reference clones. */
export function codeRoots(repos: readonly MountedRepo[], containers: readonly ContainerDto[]): CodeRootOption[] {
	const option = (root: CodeRoot, label: string, icon: IconName, group: CodeRootOption["group"], readOnly = false): CodeRootOption => ({ key: rootKey(root), label, sub: rootLabel(root), icon, root, readOnly, group });
	const out: CodeRootOption[] = [option({ scope: "workspace" }, "Project home", "house", "home")];
	for (const container of containers) {
		if (container.closedAt) continue;
		for (const repo of container.repos) {
			if (repo.mode !== "worktree") continue;
			out.push(option({ scope: "worktree", container: container.slug, repo: repo.slug }, `${container.title} · ${repo.slug}`, "git-branch", "worktrees"));
		}
	}
	for (const mounted of repos) out.push(option({ scope: "repo", repo: mounted.repo.slug }, mounted.repo.slug, "book-marked", "repos", true));
	return out;
}

/** The folders that hold a changed file, for the tree's dots: every parent of every changed path. */
export function changedFolders(changes: ReadonlyMap<string, string>): Set<string> {
	const out = new Set<string>();
	for (const path of changes.keys()) {
		const parts = path.split("/");
		for (let i = 1; i < parts.length; i++) out.add(parts.slice(0, i).join("/"));
	}
	return out;
}

/** Git's letter for a change, as Pane's `.p-change-st` draws it. */
export function changeClass(badge: "A" | "M" | "D" | "C"): "a" | "m" | "d" | "u" {
	return badge === "A" ? "a" : badge === "D" ? "d" : badge === "C" ? "u" : "m";
}

export interface CommitIO {
	commit(workspaceId: string, root: CodeRoot, message: string): Promise<string | null>;
}

export const httpCommitIO: CommitIO = {
	commit: async (ws, root, message) => (await unwrap(api.POST("/v1/workspaces/{ws}/git/commit", { params: { path: { ws }, query: rootQuery(root) }, body: { message } }))).sha,
};

/** The Changes box at the foot of the column: a message and Commit. */
export class CodeCommit {
	message = $state("");
	busy = $state(false);

	constructor(
		private readonly target: () => { workspaceId: string; root: CodeRoot } | null,
		private readonly deps: { notify: (text: string, tone?: "default" | "error") => void; committed: () => void },
		private readonly io: CommitIO = httpCommitIO,
	) {}

	get canCommit(): boolean {
		return !!this.target() && !!this.message.trim() && !this.busy;
	}

	async commit(): Promise<boolean> {
		const target = this.target();
		const message = this.message.trim();
		if (!target || !message || this.busy) return false;
		this.busy = true;
		try {
			const sha = await this.io.commit(target.workspaceId, target.root, message);
			this.message = "";
			this.deps.notify(sha ? "Committed" : "Nothing to commit");
			this.deps.committed();
			return true;
		} catch (err) {
			this.deps.notify(`Could not commit: ${errorText(err)}`, "error");
			return false;
		} finally {
			this.busy = false;
		}
	}
}
