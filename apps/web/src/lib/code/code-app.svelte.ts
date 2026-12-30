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
	/** A project's worktree: what its menu renames or removes. */
	worktree?: WorktreeRef;
}

/** One project's worktree of a repository, as its Rename branch and Remove worktree act on it. */
export interface WorktreeRef {
	containerId: string;
	title: string;
	repo: string;
	branch: string;
	/** It has a pull request: the branch is pushed and keeps its name. */
	pushed: boolean;
	dirty: number;
}

/**
 * A project's checkout `<slug>/<checkout>` as its worktree menu acts on it; null for a read-only or direct checkout,
 * a removed worktree, a follow-up's (only the project's own worktree of a repository is renamed or removed), or a
 * closed project.
 */
export function worktreeRef(container: ContainerDto, checkout: string): WorktreeRef | null {
	if (container.closedAt) return null;
	const repo = container.repos.find((r) => r.slug === checkout);
	if (!repo || repo.mode !== "worktree" || repo.worktreeRemoved || repo.slug !== repo.repoSlug) return null;
	return { containerId: container.id, title: container.title, repo: repo.repoSlug, branch: repo.branch, pushed: repo.pushed || repo.pr != null, dirty: repo.dirty };
}

/** The project's home first, then each open project's worktrees, then the reference clones. */
export function codeRoots(repos: readonly MountedRepo[], containers: readonly ContainerDto[]): CodeRootOption[] {
	const option = (root: CodeRoot, label: string, icon: IconName, group: CodeRootOption["group"], readOnly = false): CodeRootOption => ({ key: rootKey(root), label, sub: rootLabel(root), icon, root, readOnly, group });
	const out: CodeRootOption[] = [option({ scope: "workspace" }, "Project home", "house", "home")];
	for (const container of containers) {
		if (container.closedAt) continue;
		for (const repo of container.repos) {
			// A removed worktree has no files until the project is worked on again.
			if (repo.mode !== "worktree" || repo.worktreeRemoved) continue;
			const entry = option({ scope: "worktree", container: container.slug, repo: repo.slug }, `${container.title} · ${repo.slug}`, "git-branch", "worktrees");
			const worktree = worktreeRef(container, repo.slug);
			out.push(worktree ? { ...entry, worktree } : entry);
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

export interface CombinedCommit {
	commits: { repo: string; sha: string }[];
	skipped: string[];
}

/** One repository's worktree of a project, as `GET /code/worktrees` lists it. */
export interface CodeWorktree {
	repo: string;
	branch: string | null;
	changed: number;
	aheadBase: number | null;
	behindBase: number | null;
}

export interface CommitIO {
	commit(workspaceId: string, root: CodeRoot, message: string): Promise<string | null>;
	/** Plan A18: every worktree of `container` with changes, all of them or none. */
	commitAll(workspaceId: string, container: string, message: string): Promise<CombinedCommit>;
	worktrees(workspaceId: string, container: string): Promise<CodeWorktree[]>;
}

export const httpCommitIO: CommitIO = {
	commit: async (ws, root, message) => (await unwrap(api.POST("/v1/workspaces/{ws}/git/commit", { params: { path: { ws }, query: rootQuery(root) }, body: { message } }))).sha,
	commitAll: async (ws, container, message) => await unwrap(api.POST("/v1/workspaces/{ws}/code/commit", { params: { path: { ws } }, body: { container, message } })),
	worktrees: async (ws, container) => (await unwrap(api.GET("/v1/workspaces/{ws}/code/worktrees", { params: { path: { ws }, query: { container } } }))).worktrees,
};

/** "5 files in 2 repos" for a worktree root (all its project's repos commit together), "3 files" otherwise. */
export function changesLabel(files: number, worktrees: readonly CodeWorktree[] | null): string {
	const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
	if (!worktrees) return count(files, "file");
	const dirty = worktrees.filter((w) => w.changed > 0);
	const total = dirty.reduce((sum, w) => sum + w.changed, 0);
	return dirty.length > 1 ? `${count(total, "file")} in ${count(dirty.length, "repo")}` : count(Math.max(total, files), "file");
}

/** The Changes box at the foot of the column: a message and Commit. */
export class CodeCommit {
	message = $state("");
	busy = $state(false);
	/** A worktree root's project's worktrees in every repository (plan A18); null for other roots. */
	worktrees = $state.raw<CodeWorktree[] | null>(null);

	constructor(
		private readonly target: () => { workspaceId: string; root: CodeRoot } | null,
		private readonly deps: { notify: (text: string, tone?: "default" | "error") => void; committed: () => void },
		private readonly io: CommitIO = httpCommitIO,
	) {}

	get canCommit(): boolean {
		return !!this.target() && !!this.message.trim() && !this.busy;
	}

	/** Reads the worktrees of a worktree root's project; other roots have none. */
	async loadWorktrees(): Promise<void> {
		const target = this.target();
		const container = target?.root.scope === "worktree" ? target.root.container : undefined;
		if (!target || !container) {
			this.worktrees = null;
			return;
		}
		try {
			this.worktrees = await this.io.worktrees(target.workspaceId, container);
		} catch {
			this.worktrees = null;
		}
	}

	async commit(): Promise<boolean> {
		const target = this.target();
		const message = this.message.trim();
		if (!target || !message || this.busy) return false;
		this.busy = true;
		try {
			const container = target.root.scope === "worktree" ? target.root.container : undefined;
			if (container) {
				const done = await this.io.commitAll(target.workspaceId, container, message);
				this.message = "";
				const n = done.commits.length;
				this.deps.notify(n === 0 ? "Nothing to commit" : n === 1 ? `Committed ${done.commits[0]!.repo}` : `Committed ${n} repos together`);
			} else {
				const sha = await this.io.commit(target.workspaceId, target.root, message);
				this.message = "";
				this.deps.notify(sha ? "Committed" : "Nothing to commit");
			}
			this.deps.committed();
			void this.loadWorktrees();
			return true;
		} catch (err) {
			this.deps.notify(`Could not commit: ${errorText(err)}`, "error");
			return false;
		} finally {
			this.busy = false;
		}
	}
}
