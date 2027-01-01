/**
 * The Code app on the runner link (plan A18, A19, `code@1`, runner 0.72.0+): a project's worktrees in every repository
 * with what is uncommitted in each, one combined commit over them (all or none: one that fails takes the others back,
 * their changes left in the working tree), and inline suggestions on a worktree's files.
 */
import { z } from "zod";
import { CodeCommitResult, CodeSuggestion, CodeSuggestionAuthor, CodeSuggestionBody, CodeWorktreeDto } from "../contract/code.ts";
import { defineMethod } from "./link.ts";

/** What a runner with these methods says in `capabilities.features`. */
export const CODE_FEATURE = "code@1";

const WorkspaceId = z.string().min(1).max(64);
const Slug = z.string().min(1).max(100);
/** A checkout's directory under the project: the repository's slug, or a follow-up's `<repo>--f<n>`. */
const CheckoutSlug = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/);
const Author = z.object({ name: z.string(), email: z.string() });
/** A worktree's file: the container and checkout it is in. */
const WorktreeFile = z.object({ workspaceId: WorkspaceId, container: Slug, repo: CheckoutSlug });

export const codeMethods = {
	/** Each checkout named, with its branch, uncommitted files and (with a base) how far it is from it. Missing ones are left out. */
	"code.worktrees": defineMethod(
		z.object({ workspaceId: WorkspaceId, container: Slug, repos: z.array(z.object({ repo: CheckoutSlug, base: z.string().max(300).nullable() })).max(50) }),
		z.object({ worktrees: z.array(CodeWorktreeDto) }),
	),
	/**
	 * Commits every named checkout that has changes, as `author`. When one fails, those already made are reset back
	 * (`--soft`: their changes stay, uncommitted) and the call fails with `commit_failed` naming the repository.
	 */
	"code.commit": defineMethod(z.object({ workspaceId: WorkspaceId, container: Slug, repos: z.array(CheckoutSlug).min(1).max(50), message: z.string().min(1).max(5000), author: Author }), CodeCommitResult),
	/** A worktree's suggestions, open ones first, then those decided in the last day; `path`: one file's. */
	"code.suggestions.list": defineMethod(WorktreeFile.extend({ path: z.string().max(1000).optional() }), z.object({ suggestions: z.array(CodeSuggestion) })),
	"code.suggestions.add": defineMethod(WorktreeFile.extend({ suggestion: CodeSuggestionBody, author: CodeSuggestionAuthor }), CodeSuggestion),
	/** Accept writes `after` over the lines, refused with `suggestion_stale` (and marked so) when they no longer read `before`. */
	"code.suggestions.decide": defineMethod(WorktreeFile.extend({ id: z.string().regex(/^sug_[0-9a-z]{8,40}$/), decision: z.enum(["accept", "reject"]) }), CodeSuggestion),
};
