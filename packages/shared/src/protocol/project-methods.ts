/**
 * Runner link methods for a project's directory (`container.*` on the wire): create, plan, close and reopen, its
 * worktrees and checkouts, source archives, attachments, block copies and branch state. Spread into `runnerMethods`.
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";
import { OkResult, SheetRef } from "./method-helpers.ts";
import { ConflictActor, GitAuth, GitOperation, ProjectPlan, RootRef } from "./runner-refs.ts";
import { Reconciled } from "./file-methods.ts";
import { ProjectProgress } from "../contract/agent.ts";

export const projectMethods = {
	/** Creates a container: its directory, history repo, worktrees and box. */
	"container.create": defineMethod(
		z.object({
			workspaceId: z.string(),
			slug: z.string(),
			gpu: z.boolean().optional(),
			kvm: z.boolean().optional(),
			/**
			 * Repositories to check out: a writable worktree on `branch`, or a read-only checkout of the default branch.
			 * `auth` (0.55.0+): the repository's credentials, for its Git LFS files, which are downloaded after the checkout.
			 */
			repos: z.array(z.object({ slug: z.string(), mode: z.enum(["worktree", "readonly", "direct"]), branch: z.string(), base: z.string(), auth: GitAuth.optional() })),
			/** Ids of workspace blocks to copy into the container's canvas. */
			blockIds: z.array(z.string()),
			/** Paths (relative to the workspace home) of attachment files to copy into the container. */
			attachments: z.array(z.string()).default([]),
			/** The sheet `blockIds` are on; null or absent: the workspace canvas (its first sheet). */
			sheet: SheetRef.nullable().optional(),
			/** Documents the creator may open: mirrors among the blocks are seeded from their source only when it is one of these. */
			sources: z.array(z.string().max(120)).max(200).optional(),
			/** What `spec.md` starts with (a project made from a spec block). Pictures it names (`uploads/…`) are copied in from the workspace. */
			spec: z.string().max(400_000).optional(),
			/** Since 0.39.0: the context plan, applied in place of `blockIds`, `sheet` and `sources` (which older runners read). */
			plan: ProjectPlan.optional(),
		}),
		/** `warnings` (0.55.0+): repositories set up without all of their Git LFS files, and why. */
		z.object({ path: z.string(), warnings: z.array(z.object({ repo: z.string(), text: z.string().max(600) })).optional() }),
	),
	/** Since 0.39.0: brings what a context plan holds into a project (linking later is the same as at creation), and adds it to `.yard/context.json`. */
	"container.applyPlan": defineMethod(z.object({ workspaceId: z.string(), slug: z.string(), plan: ProjectPlan }), z.object({ copied: z.number().int(), files: z.number().int() })),
	/** Stops the box, removes worktrees and moves the container directory to trash. */
	"container.remove": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), branch: z.string(), deleteBranch: z.boolean() })) }),
		OkResult,
	),
	/**
	 * Removes a finished container's worktree checkouts and keeps the container
	 * itself (spec, canvas, chat). `restoreWorktrees` checks them out again when
	 * the container is worked on once more.
	 */
	/**
	 * Closing puts a container away: worktrees and box go, its directory moves to
	 * `~/.archived/<slug>` with everything else in it. Reopening brings it back.
	 */
	"container.close": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), branch: z.string(), deleteBranch: z.boolean() })) }),
		OkResult,
	),
	"container.reopen": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), mode: z.enum(["worktree", "readonly", "direct"]), branch: z.string(), base: z.string() })) }),
		OkResult,
	),
	/** Copies (or moves) a file or directory between two roots of one workspace. `toPath` is where it lands; an existing name gets a suffix. */
	"fs.transfer": defineMethod(
		z.object({ from: RootRef, fromPath: z.string(), to: RootRef, toDir: z.string(), move: z.boolean(), actor: ConflictActor.optional() }),
		z.object({ path: z.string(), files: z.number().int(), ...Reconciled }),
	),
	"container.dropWorktrees": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), branch: z.string(), deleteBranch: z.boolean() })) }),
		OkResult,
	),
	"container.restoreWorktrees": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), mode: z.enum(["worktree", "readonly", "direct"]), branch: z.string(), base: z.string() })) }),
		OkResult,
	),
	/** Checks repositories out in a container that exists: new worktrees or read-only checkouts, or a read-only one put on its branch. */
	"container.attachRepos": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), mode: z.enum(["worktree", "readonly", "direct"]), branch: z.string(), base: z.string() })) }),
		z.object({ repos: z.array(z.object({ slug: z.string(), branch: z.string().nullable() })) }),
	),
	/**
	 * The checkouts git knows of inside a container's directory, made by Yard or not (an agent's own
	 * `git worktree add`). One of a repository Yard keeps elsewhere is moved to `<slug>/<repo>` when that is free.
	 * `dir` is the checkout's path inside the container's directory: deeper ones (`atlas/wt-fix`) are answered too,
	 * for the API to list as unmanaged.
	 */
	"container.worktrees": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string() }),
		z.object({ worktrees: z.array(z.object({ repo: z.string(), dir: z.string(), branch: z.string().nullable() })) }),
	),
	/**
	 * Removes a checkout made in a container without Yard (`git worktree add`), `path` being its path inside the
	 * container's directory as `container.worktrees` answers it; never the container's own `<slug>/<repo>`. Its branch
	 * is kept. With `dryRun` nothing changes: `ahead` counts the commits on its branch that `base` (the project's
	 * branch) has not, null when either is unknown, and `dirty` says it has uncommitted files, which removing it loses.
	 * `worktree_not_found` when git lists no such checkout.
	 */
	"container.removeWorktree": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repo: z.string(), path: z.string().max(500), base: z.string().nullable(), dryRun: z.boolean() }),
		z.object({ removed: z.boolean(), branch: z.string().nullable(), ahead: z.number().int().nullable(), dirty: z.boolean() }),
	),
	/**
	 * Renames a container worktree's branch (`git branch -m`), for the name an AI suggested. Refused once the branch has
	 * an upstream (it was pushed) or when `to` exists: answers `renamed: false` then, and nothing changes.
	 */
	"container.renameBranch": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repo: z.string(), from: z.string(), to: z.string() }),
		z.object({ renamed: z.boolean(), reason: z.string().optional() }),
	),
	/**
	 * A tarball of a worktree's current state, uncommitted and untracked (not ignored) files included (docs/hosting.md,
	 * Source and builds): uploaded with a signed PUT for another runner, or (`url` null, protocol 3) written straight
	 * into this runner's own hosting directory when the app runs here, with no bucket. `sha` is the git tree of that
	 * state: the same files give the same sha, so a rebuild can be skipped. Since runner 0.10.0. `slug` null (since
	 * 0.24.0): the workspace's own copy of the repository, on its base branch, for an app of the workspace itself.
	 * `branch` (with `slug` null, since 0.50.0): the tree of `origin/<branch>` in that copy as it was last fetched, for an
	 * environment (docs/hosting.md, Environments); its working copy is never touched. `branch_not_found` when there is none.
	 */
	"container.sourceArchive": defineMethod(
		z.object({
			workspaceId: z.string(),
			slug: z.string().nullable(),
			repo: z.string(),
			url: z.string().nullable(),
			maxBytes: z.number().int().positive().default(512 * 1024 * 1024),
			branch: z.string().max(250).optional(),
			/** List the files packed (a remote run's permission prompt, since 0.76.0): `files` holds the first `list`. */
			list: z.number().int().min(1).max(1000).optional(),
		}),
		z.object({
			sha: z.string(),
			size: z.number(),
			/** With `list`: how many files were packed, their size unpacked, and the first ones. Left out by older runners. */
			fileCount: z.number().int().optional(),
			fileBytes: z.number().int().optional(),
			files: z.array(z.object({ path: z.string(), size: z.number().int() })).optional(),
		}),
	),
	/** Which of these paths exist in a worktree (`slug` null, since 0.24.0: in the workspace's own copy): an app whose `workdir` or `Dockerfile` is missing is not on this branch. */
	/**
	 * Attachments with an origin, measured and copied. `apply`: `none` only measures; `clean` copies when the origin
	 * changed and the copy has no edits (Live, at turn start); `force` copies whatever the copy holds (Update, discard).
	 */
	"container.syncAttachments": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), items: z.array(z.object({ id: z.string(), path: z.string().max(1000), origin: z.string().max(1000), version: z.string().nullable(), apply: z.enum(["none", "clean", "force"]) })).max(50) }),
		z.object({ items: z.array(z.object({ id: z.string(), originVersion: z.string().nullable(), changed: z.boolean(), localEdits: z.boolean(), originMissing: z.boolean(), copied: z.boolean() })) }),
	),
	/** `branch` (with `slug` null, since 0.50.0): the paths are looked up in `origin/<branch>` of the workspace's copy; every one is missing when the branch is. */
	"container.pathsExist": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string().nullable(), repo: z.string(), paths: z.array(z.string().max(300)).max(200), branch: z.string().max(250).optional() }),
		z.object({ missing: z.array(z.string()) }),
	),
	/** Copies workspace blocks into a container's canvas (linking) or container blocks back to the workspace (sync back). */
	"container.copyBlocks": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), direction: z.enum(["link", "syncBack"]), blockIds: z.array(z.string()), actor: ConflictActor.optional(), /** Linking from a sheet other than the first. */ sheet: SheetRef.nullable().optional() }),
		z.object({ copied: z.number().int(), ...Reconciled }),
	),
	/** Per-worktree branch state for a container. */
	"container.status": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), repos: z.array(z.object({ slug: z.string(), base: z.string() })) }),
		z.object({
			repos: z.array(
				z.object({
					slug: z.string(),
					branch: z.string().nullable(),
					additions: z.number().int(),
					deletions: z.number().int(),
					/** Files the diff against the base touches (`N files changed`). Since 0.74.1; a runner from before sends none. */
					files: z.number().int().default(0),
					dirty: z.number().int(),
					commits: z.number().int(),
					pushed: z.boolean(),
					unpushed: z.number().int(),
					// Since the git actions per worktree; a runner from before sends none of these.
					aheadBase: z.number().int().default(0),
					behindBase: z.number().int().default(0),
					upstreamBehind: z.number().int().default(0),
					operation: GitOperation.nullable().default(null),
					head: z.string().nullable().default(null),
					conflicted: z.array(z.string()).default([]),
				}),
			),
			/** The agent's `.yard/progress.md`, parsed; null without one. A runner from before sends nothing: keep what is stored. */
			progress: ProjectProgress.nullable().optional(),
			/** The agent's `.yard/report.md` (`readReport`); null without one. A runner from before sends nothing: keep what is stored. */
			report: z.string().nullable().optional(),
		}),
	),
} as const;
