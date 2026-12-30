import { z } from "zod";
import { FileConflict } from "./conflict.ts";

export const GithubInstallation = z
	.object({ id: z.string(), installationId: z.number().int(), accountLogin: z.string(), accountType: z.string(), suspended: z.boolean() })
	.meta({ id: "GithubInstallation" });

export const GithubIdentity = z
	.object({
		connected: z.boolean(),
		login: z.string().nullable(),
		name: z.string().nullable(),
		/** Email used as the git author for this person's commits. */
		email: z.string().nullable(),
		/** `app`: connected through the GitHub App. `pat`: a personal access token. */
		kind: z.enum(["app", "pat"]).nullable(),
		/** Connected, but the stored token cannot be used (expired, or sealed with another server key): connect again. */
		usable: z.boolean(),
	})
	.meta({ id: "GithubIdentity" });
export type GithubIdentity = z.infer<typeof GithubIdentity>;

/** One of a person's GitHub accounts (DM36): several per person, one the default. */
export const GithubConnection = z
	.object({
		id: z.string(),
		login: z.string(),
		name: z.string().nullable(),
		/** Git author email for commits made through it. */
		email: z.string(),
		kind: z.enum(["app", "pat"]),
		/** A name the person gave it ("Work"); null: shown by its login. */
		label: z.string().nullable(),
		/** Used for new repositories and for pushes no repository names a connection for. */
		isDefault: z.boolean(),
		/** False: its token expired or cannot be opened: Reconnect. */
		usable: z.boolean(),
		/** When its refresh token runs out (ISO time); null: it does not. */
		expiresAt: z.string().nullable(),
		createdAt: z.string(),
		/** Repositories added with it, or pushed as it in a project. */
		repoCount: z.number().int().optional(),
	})
	.meta({ id: "GithubConnection" });
export type GithubConnection = z.infer<typeof GithubConnection>;

export const UpdateGithubConnectionBody = z.object({ label: z.string().trim().max(60).nullable() }).meta({ id: "UpdateGithubConnectionBody" });

export const GithubConnections = z
	.object({
		connections: z.array(GithubConnection),
		/** "Change Yard app access on GitHub": where to send the browser; null without a GitHub App. */
		manageUrl: z.string().nullable(),
	})
	.meta({ id: "GithubConnections" });

/** A repository a connection added or pushes as, in the organizations the caller belongs to. */
export const GithubConnectionRepo = z
	.object({ id: z.string(), fullName: z.string(), orgSlug: z.string(), projects: z.array(z.object({ slug: z.string(), name: z.string() })) })
	.meta({ id: "GithubConnectionRepo" });
/** Unlinking: these repositories stop being pushed to as this connection. */
export const GithubConnectionRepos = z.object({ repos: z.array(GithubConnectionRepo) }).meta({ id: "GithubConnectionRepos" });

export const OrgGithub = z
	.object({
		/** Whether this Yard instance has a GitHub App set up at all. */
		configured: z.boolean(),
		appSlug: z.string().nullable(),
		installations: z.array(GithubInstallation),
		me: GithubIdentity,
	})
	.meta({ id: "OrgGithub" });

export const GithubDisconnectRepo = z
	.object({
		id: z.string(),
		fullName: z.string(),
		orgSlug: z.string(),
		orgName: z.string(),
		/** Workspaces it is mounted in; it is removed from each. */
		workspaces: z.array(z.object({ slug: z.string(), name: z.string() })),
		/** A live project still uses it: it stays connected until that project is closed. */
		blockedBy: z.string().nullable(),
	})
	.meta({ id: "GithubDisconnectRepo" });
/** Repositories only the caller's GitHub token can read: disconnecting removes them. */
export const GithubDisconnectPreview = z.object({ repos: z.array(GithubDisconnectRepo) }).meta({ id: "GithubDisconnectPreview" });
export const GithubDisconnectResult = z
	.object({
		ok: z.literal(true),
		/** Repositories removed from the caller's organizations and their workspaces. */
		removed: z.number().int(),
		/** Full names of the ones kept because a project still uses them. */
		kept: z.array(z.string()),
	})
	.meta({ id: "GithubDisconnectResult" });

export const InstallUrl = z.object({ url: z.string() }).meta({ id: "InstallUrl" });
export const SetPatBody = z.object({ token: z.string().trim().min(20).max(300), /** Make this connection the default (a second account). */ makeDefault: z.boolean().optional() }).meta({ id: "SetPatBody" });

export const GithubRepo = z
	.object({
		fullName: z.string(),
		description: z.string().nullable(),
		private: z.boolean(),
		defaultBranch: z.string(),
		/** Already connected to this organization. */
		connected: z.boolean(),
		/** Its https git address, as a workspace's `historyRemote` takes it. */
		url: z.string(),
		/** A GitHub App installation of this organization covers it, so Yard can push a workspace's history there with the installation's token. */
		installation: z.boolean(),
	})
	.meta({ id: "GithubRepo" });

export const Repo = z
	.object({
		id: z.string(),
		/** Directory name under `~/repos` and in worktree paths. */
		slug: z.string(),
		fullName: z.string(),
		description: z.string().nullable(),
		private: z.boolean(),
		defaultBranch: z.string(),
		/** The repository this one is a fork of, as `owner/name`. Null: not a fork. */
		parent: z.string().nullable(),
		/** Where its pull requests are opened: `parent` for a fork that contributes to it, else `fullName`. */
		pullsTo: z.string(),
		createdAt: z.string(),
	})
	.meta({ id: "Repo" });
export type Repo = z.infer<typeof Repo>;

export const ConnectRepoBody = z.object({ fullName: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "Use owner/name") }).meta({ id: "ConnectRepoBody" });
export const CreateRepoBody = z
	.object({
		name: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/, "Use letters, numbers, dashes, dots and underscores"),
		private: z.boolean().default(true),
		/** GitHub account to create it under; defaults to the org's first installation. */
		owner: z.string().optional(),
	})
	.meta({ id: "CreateRepoBody" });

export const RepoMode = z.enum(["edit", "read_only", "contribute"]).meta({ id: "RepoMode" });
export const WorkspaceRepo = z
	.object({
		repo: Repo,
		/** The outcome of the last clone or fetch (`cloning` until the first one ends). */
		status: z.enum(["cloning", "ready", "error"]),
		/**
		 * What it is doing now, which is what to show: a clone or fetch running, the runner offline, else `status`. A
		 * past error is not the state once a later attempt runs or succeeds. `yard repo list` says the same.
		 */
		state: z.enum(["cloning", "fetching", "ready", "error", "offline"]),
		/** Why the last clone or fetch failed, while `status` is `error`; with `ready`, a warning (its Git LFS files were not downloaded). */
		error: z.string().nullable(),
		/** How far a running clone is: git's phase and percent, as the runner last said (absent when nothing runs or it has not said). */
		progress: z.object({ phase: z.enum(["receiving", "resolving", "checkout", "lfs"]), percent: z.number().int().min(0).max(100) }).nullable().optional(),
		/** Since when the clone or fetch that is running now runs (ISO time); null when none runs. */
		syncingAt: z.string().nullable().optional(),
		/** When the running clone last reported progress (ISO time): long ago, and it may be stuck. Null before it has. */
		progressAt: z.string().nullable().optional(),
		/** Since when `error` has been the outcome (ISO time). */
		errorAt: z.string().nullable(),
		/** When the last clone or fetch ended (ISO time). */
		checkedAt: z.string().nullable(),
		head: z.string().nullable(),
		/** The branch this workspace reads it at and starts projects from. */
		branch: z.string(),
		/** A reference repository: no worktree of it, no writes, no pushes in this workspace. */
		readOnly: z.boolean(),
		/** How the project works on it (DM37): `edit`, `read_only` (same as `readOnly`), or `contribute` (a fork of the caller's; pull requests open upstream). */
		mode: RepoMode.optional(),
		/** The GitHub connection agents push as; null pushes as the person who asked, else the org's Yard App. */
		connectionId: z.string().nullable().optional(),
		/** Only people whose own GitHub account can write may have agents push; null follows the project's setting. */
		editRequiresOwnAccess: z.boolean().nullable().optional(),
		/** The project's main repository (shown first, the default for new work). */
		isMain: z.boolean().optional(),
		/** The fork pushed to in `contribute` mode. */
		forkFullName: z.string().nullable().optional(),
	})
	.meta({ id: "WorkspaceRepo" });
export const SetRepoReadOnlyBody = z.object({ readOnly: z.boolean() }).meta({ id: "SetRepoReadOnlyBody" });
/** Changes how a project works on one of its repositories (DM37); fields left out stay. */
export const SetProjectRepoBody = z
	.object({
		mode: z.enum(["edit", "read_only"]).optional(),
		/** One of the caller's own connections, or null for none. */
		connectionId: z.string().nullable().optional(),
		editRequiresOwnAccess: z.boolean().nullable().optional(),
		isMain: z.boolean().optional(),
	})
	.meta({ id: "SetProjectRepoBody" });
/** Fork a repository to the caller's GitHub account and add the fork to the project, its pull requests opening upstream. */
export const ContributeRepoBody = z.object({ fullName: z.string().regex(/^[\w.-]+\/[\w.-]+$/), connectionId: z.string().optional() }).meta({ id: "ContributeRepoBody" });
/** Add a public GitHub repository without any GitHub connection: read-only, pulled daily. */
export const PublicRepoBody = z.object({ fullName: z.string().regex(/^[\w.-]+\/[\w.-]+$/) }).meta({ id: "PublicRepoBody" });
/** A member asking for write access to a project's repository on GitHub, so their agents can push to it. */
export const RepoAccessRequest = z
	.object({
		id: z.string(),
		repoId: z.string(),
		fullName: z.string(),
		user: z.object({ id: z.string(), name: z.string() }),
		state: z.enum(["open", "granted", "dismissed"]),
		createdAt: z.string(),
		remindedAt: z.string().nullable(),
		resolvedAt: z.string().nullable(),
	})
	.meta({ id: "RepoAccessRequest" });
export type RepoAccessRequest = z.infer<typeof RepoAccessRequest>;
export const RepoAccessRequests = z.object({ requests: z.array(RepoAccessRequest) }).meta({ id: "RepoAccessRequests" });
export const ResolveRepoAccessBody = z.object({ state: z.enum(["granted", "dismissed"]) }).meta({ id: "ResolveRepoAccessBody" });
/** A fork's pull requests open on its parent (`true`: contributions) or on the fork itself (`false`). */
export const SetRepoPullsToBody = z.object({ parent: z.boolean() }).meta({ id: "SetRepoPullsToBody" });
/** A branch of a repository's remote with its last commit, for picking one to start a project from or work on. */
export const RepoBranch = z.object({ name: z.string(), commit: z.string(), date: z.string(), subject: z.string() }).meta({ id: "RepoBranch" });
export type RepoBranch = z.infer<typeof RepoBranch>;
/** `details`: each branch with its last commit, newest first; empty from a runner too old to say. */
export const RepoBranches = z.object({ branches: z.array(z.string()), current: z.string(), details: z.array(RepoBranch).default([]) }).meta({ id: "RepoBranches" });
/** An open pull request of a mounted repository, as the repo block's list shows it. */
export const RepoPull = z
	.object({
		number: z.number().int(),
		title: z.string(),
		url: z.string(),
		/** The head branch. */
		branch: z.string(),
		/** The branch it merges into. */
		base: z.string(),
		author: z.string().nullable(),
		draft: z.boolean(),
		/** From a fork: its head branch is not in `origin`, so no project can start from it. */
		fork: z.boolean(),
		mergeable: z.enum(["mergeable", "conflicting", "unknown"]),
		/** The combined state of its checks and statuses; null when it has none. */
		checks: z.enum(["success", "failure", "pending"]).nullable(),
		updatedAt: z.string(),
	})
	.meta({ id: "RepoPull" });
export type RepoPull = z.infer<typeof RepoPull>;
export const RepoPulls = z.object({ pulls: z.array(RepoPull) }).meta({ id: "RepoPulls" });
/** An open issue of a mounted repository (pull requests left out), as the repository page lists it. */
export const RepoIssue = z
	.object({
		number: z.number().int(),
		title: z.string(),
		url: z.string(),
		author: z.string().nullable(),
		/** Its labels; the first is drawn as its badge. `color` is GitHub's hex, without `#`. */
		labels: z.array(z.object({ name: z.string(), color: z.string() })),
		updatedAt: z.string(),
	})
	.meta({ id: "RepoIssue" });
export type RepoIssue = z.infer<typeof RepoIssue>;
/** `unavailable`: Yard cannot read the repository on GitHub (no connection), so there is nothing to list. */
export const RepoIssues = z.object({ issues: z.array(RepoIssue), unavailable: z.boolean().optional() }).meta({ id: "RepoIssues" });
export const SetRepoBranchBody = z.object({ branch: z.string().min(1).max(200) }).meta({ id: "SetRepoBranchBody" });
export type WorkspaceRepo = z.infer<typeof WorkspaceRepo>;

export const MountRepoBody = z.object({ repoId: z.string(), /** Added read-only (a reference) instead of editable. */ mode: z.enum(["edit", "read_only"]).optional() }).meta({ id: "MountRepoBody" });
/**
 * What became of the workspace's copy of a repository once its last block left the workspace's documents. `kept` says
 * why it is still there: a project works in it, or a canvas or the docs' library (one the caller cannot open, perhaps)
 * still shows it.
 */
export const ReleaseRepoResult = z.object({ released: z.boolean(), kept: z.enum(["in_use", "on_canvas"]).nullable(), message: z.string().nullable() }).meta({ id: "ReleaseRepoResult" });

/** Which files a request is about: a container's own files, one of its worktrees, a repo's reference clone, or the workspace. */
/** A file as it is at a ref: no text when it is binary or too large (`truncated`). */
export const GitFileAtRef = z.object({ exists: z.boolean(), text: z.string().nullable(), size: z.number().int(), truncated: z.boolean(), sha: z.string().nullable() }).meta({ id: "GitFileAtRef" });
export const FsQuery = z.object({
	scope: z.enum(["workspace", "container", "worktree", "repo"]),
	container: z.string().optional(),
	repo: z.string().optional(),
});
export type FsQuery = z.infer<typeof FsQuery>;

/** Copies or moves a file or a directory from one root to another: out of a task into the workspace, or back. */
export const TransferBody = z
	.object({
		from: FsQuery.extend({ path: z.string().min(1).max(1000) }),
		to: FsQuery,
		/** Directory under the destination root to put it in. Default: `uploads`. */
		dir: z.string().max(400).optional(),
		move: z.boolean().default(false),
	})
	.meta({ id: "TransferBody" });
export const TransferResult = z
	.object({
		path: z.string(),
		files: z.number().int(),
		/** A file that came from the workspace went back to its own name: merged with the workspace's changes (1), or a conflict. */
		merged: z.number().int().optional(),
		conflicts: z.array(FileConflict).optional(),
	})
	.meta({ id: "TransferResult" });

export const FileList = z.object({ files: z.array(z.string()), truncated: z.boolean() }).meta({ id: "FileList" });
export const FileContent = z
	.object({ path: z.string(), content: z.string(), binary: z.boolean(), size: z.number(), truncated: z.boolean() })
	.meta({ id: "FileContent" });
export const WriteFileBody = z
	.object({
		content: z.string().max(2 * 1024 * 1024),
		/** The text the editor loaded. When the file changed since, the two are merged instead of the file being overwritten. */
		base: z.string().max(2 * 1024 * 1024).optional(),
	})
	.meta({ id: "WriteFileBody" });
export const GrepResult = z
	.object({ matches: z.array(z.object({ path: z.string(), line: z.number().int(), text: z.string() })), truncated: z.boolean() })
	.meta({ id: "GrepResult" });

export const GitStatusDto = z
	.object({
		branch: z.string().nullable(),
		head: z.string().nullable(),
		dirty: z.number().int(),
		ahead: z.number().int(),
		behind: z.number().int(),
		upstream: z.string().nullable(),
		additions: z.number().int(),
		deletions: z.number().int(),
		/** A worktree only: against its base (`origin/<base>`, as last fetched). */
		aheadBase: z.number().int(),
		behindBase: z.number().int(),
		/** A merge, rebase, cherry-pick or revert left half done, and the files that still conflict. */
		operation: z.enum(["merge", "rebase", "cherry_pick", "revert"]).nullable(),
		conflicted: z.array(z.string()),
		/** A worktree only: what it is counted against, e.g. `origin/main`. */
		base: z.string().nullable(),
	})
	.meta({ id: "GitStatus" });

export const GitCommitDto = z.object({ sha: z.string(), short: z.string(), message: z.string(), author: z.string(), email: z.string(), date: z.string() }).meta({ id: "GitCommit" });
export const GitFileChangeDto = z
	.object({ path: z.string(), status: z.enum(["A", "M", "D", "R", "U"]), additions: z.number().int(), deletions: z.number().int(), binary: z.boolean() })
	.meta({ id: "GitFileChange" });
export const GitDiff = z.object({ diff: z.string(), truncated: z.boolean() }).meta({ id: "GitDiff" });
export const CommitBody = z.object({ message: z.string().trim().min(1).max(500) }).meta({ id: "CommitBody" });
export const DiscardBody = z.object({ paths: z.array(z.string()).max(500) }).meta({ id: "DiscardBody" });
/** One hunk of a file's diff to take back out of the working tree: from its `@@` line on, as `git diff` printed it. */
export const RevertHunkBody = z.object({ path: z.string().min(1).max(1000), hunk: z.string().min(1).max(4_000_000) }).meta({ id: "RevertHunkBody" });
/** Files and folders to delete under one root; a folder goes with everything in it. */
export const RemovePathsBody = z.object({ paths: z.array(z.string().min(1).max(1000)).min(1).max(500) }).meta({ id: "RemovePathsBody" });

export const PullRequest = z
	.object({ number: z.number().int(), url: z.string(), title: z.string(), state: z.enum(["open", "closed", "merged"]), draft: z.boolean() })
	.meta({ id: "PullRequest" });
export type PullRequest = z.infer<typeof PullRequest>;
export const PullRequestState = z
	.object({ pr: PullRequest.nullable(), pushed: z.boolean(), /** Whether GitHub can merge it; null without an open pull request. */ mergeable: z.enum(["mergeable", "conflicting", "unknown"]).nullable() })
	.meta({ id: "PullRequestState" });
/** What Pull did. */
export const GitPullResult = z.object({ updated: z.boolean(), head: z.string().nullable() }).meta({ id: "GitPullResult" });
/** What "Update from <base>" did: `conflict` means nothing changed, and `files` are the ones that conflict. */
export const GitUpdateResult = z
	.object({
		result: z.enum(["merged", "up_to_date", "conflict"]),
		head: z.string().nullable(),
		files: z.array(z.string()),
		base: z.string(),
		/** Drizzle migrations of the branch whose numbers the base had already used, moved up after the base's. */
		renumbered: z.array(z.object({ from: z.string(), to: z.string() })).optional(),
	})
	.meta({ id: "GitUpdateResult" });
/** What merging the base into the branch would conflict on. */
export const GitConflicts = z.object({ conflicts: z.boolean(), files: z.array(z.string()), base: z.string() }).meta({ id: "GitConflicts" });
export const GitAbortResult = z.object({ aborted: z.enum(["merge", "rebase", "cherry_pick", "revert"]) }).meta({ id: "GitAbortResult" });
export const OpenPrBody = z.object({ title: z.string().trim().min(1).max(200), body: z.string().max(20000).default("") }).meta({ id: "OpenPrBody" });
export const MergePrBody = z.object({ method: z.enum(["merge", "squash", "rebase"]).default("squash") }).meta({ id: "MergePrBody" });

/**
 * What a GitHub address of a repository mounted in the workspace is about, for the card shown when hovering a link to
 * it. A file is answered without asking GitHub: its lines are read from the workspace's clone (`scope: "repo"`).
 */
export const GithubPeek = z
	.discriminatedUnion("kind", [
		z.object({ kind: z.literal("repo"), url: z.string(), fullName: z.string(), repoSlug: z.string(), description: z.string().nullable(), defaultBranch: z.string(), private: z.boolean() }),
		z.object({ kind: z.enum(["file", "tree"]), url: z.string(), fullName: z.string(), repoSlug: z.string(), ref: z.string(), path: z.string(), from: z.number().int().optional(), to: z.number().int().optional() }),
		z.object({
			kind: z.literal("pull"),
			url: z.string(),
			fullName: z.string(),
			number: z.number().int(),
			title: z.string(),
			state: z.enum(["open", "closed", "merged"]),
			draft: z.boolean(),
			author: z.string().nullable(),
			headRef: z.string(),
			baseRef: z.string(),
			additions: z.number().int().nullable(),
			deletions: z.number().int().nullable(),
			comments: z.number().int().nullable(),
			updatedAt: z.string(),
		}),
		z.object({ kind: z.literal("issue"), url: z.string(), fullName: z.string(), number: z.number().int(), title: z.string(), state: z.enum(["open", "closed"]), author: z.string().nullable(), labels: z.array(z.string()), comments: z.number().int(), updatedAt: z.string() }),
		z.object({ kind: z.literal("commit"), url: z.string(), fullName: z.string(), sha: z.string(), message: z.string(), author: z.string().nullable(), date: z.string().nullable() }),
	])
	.meta({ id: "GithubPeek" });
export type GithubPeek = z.infer<typeof GithubPeek>;
