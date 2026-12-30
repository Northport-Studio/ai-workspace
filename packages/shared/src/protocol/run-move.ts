/**
 * Moving a live run between machines on the runner link (DM34, W46). The API stops the chat's turn, then:
 *
 * 1. `run.checkpoint` on the machine it ran on: each of the project's checkouts commits its uncommitted work (with
 *    untracked files, never ignored ones) to `ref` without touching the working tree or the index, and the commits go
 *    into a git bundle; the CLI's session folder (`~/.yard/agent-sessions/<chatId>/` in the box home) goes beside
 *    them, packed into one archive under the home's `.yard/run/moves/`. (`.meta` mirrors are rewritten from the database.)
 * 2. `run.pack` there and `run.unpack` on the target: the archive, relayed by the API in chunks (as `workspace.export`
 *    / `workspace.import` do).
 * 3. `run.restore` on the target: each checkout is put on the branch and commit it had, with the work in progress in
 *    its working tree (uncommitted again), and the session folder is unpacked, so the next turn resumes the CLI session.
 *
 * Runners that can do this report `capabilities.runMove`; on others Move is disabled ("Update <machine> to move runs").
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";

const WorkspaceId = z.string().regex(/^ws_[a-z0-9]{1,40}$/);
export const RunMoveId = z.string().regex(/^rmv_[a-z0-9]{1,40}$/);
const ChatId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
const RepoSlug = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/).refine((s) => !s.includes(".."), "a repository slug");
/** `refs/yard/wip/<item>/<run>`: plain segments, no `..`, nothing git would refuse. */
export const WipRef = z
	.string()
	.max(200)
	.regex(/^refs\/yard\/wip\/[A-Za-z0-9][A-Za-z0-9_-]{0,63}\/[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
const Sha = z.string().regex(/^[0-9a-f]{40}([0-9a-f]{24})?$/);
const Branch = z.string().max(250).regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/).refine((b) => !b.includes("..") && !b.endsWith(".lock") && !b.includes("//"), "a branch name");

/** One checkout as the checkpoint left it: what `run.restore` puts back. */
export const RunMoveCheckout = z.object({
	repo: RepoSlug,
	branch: Branch.nullable(),
	/** The commit the checkout was on. */
	head: Sha,
	/** The work-in-progress commit on `head` (its tree is the working tree as it was). */
	wip: Sha,
	/** Whether there was anything uncommitted (`wip`'s tree differs from `head`'s). */
	dirty: z.boolean(),
});
export type RunMoveCheckout = z.infer<typeof RunMoveCheckout>;

const RunMoveTarget = z.object({
	workspaceId: WorkspaceId,
	moveId: RunMoveId,
	/** The project (container) whose checkouts move; none: the chat had no checkouts (a workspace chat). */
	container: Slug.optional(),
	chatId: ChatId,
});

export const runMoveMethods = {
	/** Commits each checkout's work in progress to `ref`, and packs it with the chat's CLI session. The agent must be stopped first. */
	"run.checkpoint": defineMethod(
		RunMoveTarget.extend({
			ref: WipRef,
			repos: z.array(RepoSlug).max(50).default([]),
		}),
		z.object({ checkouts: z.array(RunMoveCheckout), session: z.boolean(), bytes: z.number().int() }),
	),
	/** Puts back what `run.unpack` received: the checkouts on their branch and commit with the work in progress, and the session. */
	"run.restore": defineMethod(
		RunMoveTarget.extend({ ref: WipRef, checkouts: z.array(RunMoveCheckout).max(50) }),
		z.object({ restored: z.array(z.object({ repo: RepoSlug, made: z.boolean() })), session: z.boolean() }),
	),
	/** Drops a move's archive and staging (a cancelled or finished move), on either machine. */
	"run.discard": defineMethod(z.object({ workspaceId: WorkspaceId, moveId: RunMoveId }), z.object({ ok: z.literal(true) })),
} as const;

export const runMoveStreams = {
	/** The checkpoint's archive, out in chunks (`data` … `end`, acked like `workspace.export`). */
	"run.pack": z.object({ workspaceId: WorkspaceId, moveId: RunMoveId }),
	/** The archive in, as `workspace.import` takes one; kept for `run.restore`. */
	"run.unpack": z.object({ workspaceId: WorkspaceId, moveId: RunMoveId }),
} as const;
