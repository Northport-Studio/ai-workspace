/**
 * The Code app's own calls (plan A18, A19): an item's worktrees in every repository at once, one combined commit over
 * them, and inline suggestions an agent (or a person) leaves on a worktree's file for someone to accept or reject.
 */
import { z } from "zod";

/** One repository's worktree of a project (container), with what is uncommitted and where it stands against its base. */
export const CodeWorktreeDto = z
	.object({
		repo: z.string(),
		branch: z.string().nullable(),
		/** Files with uncommitted changes. */
		changed: z.number().int(),
		/** Commits ahead of / behind the base it started from; null when there is no base to count against. */
		aheadBase: z.number().int().nullable(),
		behindBase: z.number().int().nullable(),
	})
	.meta({ id: "CodeWorktreeDto" });
export type CodeWorktreeDto = z.infer<typeof CodeWorktreeDto>;

export const CodeWorktrees = z.object({ container: z.string(), worktrees: z.array(CodeWorktreeDto) }).meta({ id: "CodeWorktrees" });
export type CodeWorktrees = z.infer<typeof CodeWorktrees>;

const RepoSlug = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/);

/** Commits every worktree of `container` with changes (or only `repos`), all of them or none. */
export const CodeCommitBody = z
	.object({
		container: z.string().min(1).max(100),
		message: z.string().trim().min(1).max(5000),
		repos: z.array(RepoSlug).max(50).optional(),
	})
	.meta({ id: "CodeCommitBody" });
export type CodeCommitBody = z.infer<typeof CodeCommitBody>;

export const CodeCommitResult = z
	.object({
		commits: z.array(z.object({ repo: z.string(), sha: z.string() })),
		/** Repositories that had nothing to commit. */
		skipped: z.array(z.string()),
	})
	.meta({ id: "CodeCommitResult" });
export type CodeCommitResult = z.infer<typeof CodeCommitResult>;

export const CODE_SUGGESTION_STATUSES = ["open", "accepted", "rejected", "stale"] as const;
export const CodeSuggestionStatus = z.enum(CODE_SUGGESTION_STATUSES);
export type CodeSuggestionStatus = z.infer<typeof CodeSuggestionStatus>;

export const CodeSuggestionAuthor = z.object({ kind: z.enum(["agent", "person"]), name: z.string().max(200) }).meta({ id: "CodeSuggestionAuthor" });
export type CodeSuggestionAuthor = z.infer<typeof CodeSuggestionAuthor>;

/**
 * Replace lines `startLine`..`endLine` (1-based, inclusive) of `path`, which read `before`, with `after`.
 * `endLine = startLine - 1` inserts `after` before `startLine` (then `before` is empty).
 */
export const CodeSuggestion = z
	.object({
		id: z.string(),
		path: z.string(),
		startLine: z.number().int(),
		endLine: z.number().int(),
		before: z.string(),
		after: z.string(),
		note: z.string(),
		author: CodeSuggestionAuthor,
		runId: z.string().nullable(),
		status: CodeSuggestionStatus,
		createdAt: z.string(),
	})
	.meta({ id: "CodeSuggestion" });
export type CodeSuggestion = z.infer<typeof CodeSuggestion>;

export const CodeSuggestions = z.object({ suggestions: z.array(CodeSuggestion) }).meta({ id: "CodeSuggestions" });
export type CodeSuggestions = z.infer<typeof CodeSuggestions>;

export const CodeSuggestionBody = z
	.object({
		path: z.string().min(1).max(1000),
		startLine: z.number().int().min(1).max(10_000_000),
		endLine: z.number().int().min(0).max(10_000_000),
		before: z.string().max(200_000),
		after: z.string().max(200_000),
		note: z.string().max(2000).optional(),
		runId: z.string().max(100).optional(),
	})
	.refine((b) => b.endLine >= b.startLine - 1, { message: "endLine is before startLine", path: ["endLine"] })
	.meta({ id: "CodeSuggestionBody" });
export type CodeSuggestionBody = z.infer<typeof CodeSuggestionBody>;
