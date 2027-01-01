/**
 * Runner link methods for files and history: the path-jailed file system, git on a checkout, canvas documents and
 * their history, primary clones of repositories, link previews and the runner's conflict records. Spread into
 * `runnerMethods`.
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";
import { OkResult, SheetRef } from "./method-helpers.ts";
import { ConflictActor, ConflictRecord, ConflictResolution, DocRef, FsEntry, GitAuth, GitAuthor, GitCommit, GitFileChange, GitOperation, GitStatus, RootRef } from "./runner-refs.ts";

/** What a write that could have collided did: merged with the other writer's changes, or left a conflict. */
export const Reconciled = { merged: z.number().int().optional(), conflicts: z.array(ConflictRecord).optional() };

export const fileMethods = {
	"fs.list": defineMethod(
		z.object({ root: RootRef, path: z.string().default(""), recursive: z.boolean().default(false), includeHidden: z.boolean().default(false) }),
		z.object({ entries: z.array(FsEntry), truncated: z.boolean() }),
	),
	"fs.stat": defineMethod(z.object({ root: RootRef, path: z.string() }), z.object({ exists: z.boolean(), entry: FsEntry.nullable() })),
	"fs.read": defineMethod(
		z.object({ root: RootRef, path: z.string(), maxBytes: z.number().int().optional(), encoding: z.enum(["auto", "base64"]).default("auto") }),
		z.object({ content: z.string(), encoding: z.enum(["utf8", "base64"]), size: z.number(), truncated: z.boolean() }),
	),
	/**
	 * `base` is the text the writer started from. When the file changed since, the two edits are merged; when they
	 * cannot be, the file is left as it is and the content is kept in a conflict (`conflicts`), so nothing is lost.
	 */
	"fs.write": defineMethod(
		z.object({ root: RootRef, path: z.string(), content: z.string(), encoding: z.enum(["utf8", "base64"]).default("utf8"), base: z.string().optional(), actor: ConflictActor.optional() }),
		z.object({ size: z.number(), ...Reconciled }),
	),
	"fs.mkdir": defineMethod(z.object({ root: RootRef, path: z.string() }), OkResult),
	"fs.move": defineMethod(z.object({ root: RootRef, from: z.string(), to: z.string() }), OkResult),
	"fs.remove": defineMethod(z.object({ root: RootRef, path: z.string() }), OkResult),
	"fs.grep": defineMethod(
		z.object({ root: RootRef, query: z.string().min(1).max(200), maxResults: z.number().int().default(200) }),
		z.object({ matches: z.array(z.object({ path: z.string(), line: z.number().int(), text: z.string() })), truncated: z.boolean() }),
	),

	"git.status": defineMethod(z.object({ root: RootRef, base: z.string().optional() }), GitStatus),
	/** `path`: only the commits that changed it (a file's or a folder's versions, `files-versions@1`). */
	"git.log": defineMethod(z.object({ root: RootRef, limit: z.number().int().default(50), range: z.string().optional(), path: z.string().min(1).max(1000).optional() }), z.object({ commits: z.array(GitCommit) })),
	"git.files": defineMethod(z.object({ root: RootRef }), z.object({ files: z.array(z.string()), truncated: z.boolean() })),
	/** A file as it is at a ref (`git show <ref>:<path>`), read through the box. Binary or too large comes back without text. */
	"git.show": defineMethod(z.object({ root: RootRef, ref: z.string().max(300), path: z.string().max(1000) }), z.object({ exists: z.boolean(), text: z.string().nullable(), size: z.number().int(), truncated: z.boolean(), sha: z.string().nullable() })),
	/**
	 * Moves a follow-up branch (`git rebase --onto <onto> <upstream>`). Clean: it is pushed with `--force-with-lease` to
	 * that branch alone, when it was on the remote. On a conflict the rebase is aborted and the files are answered.
	 */
	"git.rebaseFollowUp": defineMethod(
		z.object({ root: RootRef, onto: z.string().max(300), upstream: z.string().max(100), branch: z.string().max(300), author: GitAuthor, auth: GitAuth, url: z.string().max(500) }),
		z.object({ result: z.enum(["rebased", "up_to_date", "conflict", "busy"]), head: z.string().nullable(), files: z.array(z.string()), pushed: z.boolean() }),
	),
	"git.diffFiles": defineMethod(z.object({ root: RootRef, target: z.string() }), z.object({ files: z.array(GitFileChange) })),
	"git.diff": defineMethod(
		z.object({ root: RootRef, target: z.string(), path: z.string().optional(), maxLines: z.number().int().default(3000) }),
		z.object({ diff: z.string(), truncated: z.boolean() }),
	),
	"git.commit": defineMethod(z.object({ root: RootRef, message: z.string(), author: GitAuthor }), z.object({ sha: z.string().nullable() })),
	"git.revert": defineMethod(z.object({ root: RootRef, sha: z.string(), author: GitAuthor }), z.object({ sha: z.string() })),
	"git.discard": defineMethod(z.object({ root: RootRef, paths: z.array(z.string()) }), OkResult),
	/**
	 * Takes one hunk of a diff back out of the working tree (`git apply -R`), nothing committed. `hunk` is the hunk as
	 * `git diff` printed it, from its `@@` line on; the runner writes the file header itself, so it touches `path` only.
	 * Refused with `hunk_stale` when the file no longer has that change.
	 */
	"git.revertHunk": defineMethod(z.object({ root: RootRef, path: z.string().max(1000), hunk: z.string().max(4_000_000) }), OkResult),
	/** `url` is the repository's URL as the API stores it: the push goes there, never to whatever `origin` says now. */
	"git.push": defineMethod(z.object({ root: RootRef, auth: GitAuth, url: z.string().max(500), branch: z.string().optional() }), z.object({ branch: z.string() })),
	/** Refreshes `origin/*` of a checkout; nothing in the tree moves. */
	"git.fetch": defineMethod(z.object({ root: RootRef, auth: GitAuth.optional() }), OkResult),
	/** Fetches, then fast-forwards the branch to its upstream. A diverged branch is left alone (`upstream_diverged`). */
	"git.pull": defineMethod(z.object({ root: RootRef, auth: GitAuth.optional() }), z.object({ updated: z.boolean(), head: z.string().nullable() })),
	/**
	 * Fetches, then merges the base into the branch, renumbering clashing drizzle migrations. On a conflict the merge is
	 * aborted and the conflicted files are answered; with `keep` it is left half done, for resolving by hand.
	 */
	"git.updateFromBase": defineMethod(
		z.object({ root: RootRef, base: z.string(), author: GitAuthor, auth: GitAuth.optional(), keep: z.boolean().optional() }),
		z.object({
			result: z.enum(["merged", "up_to_date", "conflict"]),
			head: z.string().nullable(),
			files: z.array(z.string()),
			/** Drizzle migrations of the branch that clashed with the base's numbers and were moved up after them. */
			renumbered: z.array(z.object({ from: z.string(), to: z.string() })).optional(),
		}),
	),
	/** What merging the base would conflict on, without touching the tree. */
	"git.conflictPreview": defineMethod(z.object({ root: RootRef, base: z.string() }), z.object({ conflicts: z.boolean(), files: z.array(z.string()) })),
	/** Commits the merge that is half done, its conflicts resolved by hand. Refused with `unresolved_conflicts` while a conflict marker is left. */
	"git.finishMerge": defineMethod(z.object({ root: RootRef, author: GitAuthor }), z.object({ sha: z.string() })),
	/** Aborts the merge, rebase, cherry-pick or revert that is half done. */
	"git.abort": defineMethod(z.object({ root: RootRef }), z.object({ aborted: GitOperation })),

	/** Full state of a canvas document, creating it from the files on disk when it has never been opened. */
	"doc.load": defineMethod(DocRef, z.object({ state: z.string(), /** Built from files just now: the runner had no saved document state. */ fresh: z.boolean() })),
	/** Applies a Yjs update (base64) from the API's replica. `author` is who made the edit, for autosave commits. */
	"doc.apply": defineMethod(DocRef.extend({ update: z.string(), author: GitAuthor.optional() }), OkResult),
	/** Replaces the runner's document with the API's live replica (used when the runner lost its saved state while people were editing). */
	"doc.adopt": defineMethod(DocRef.extend({ state: z.string() }), OkResult),
	/** Writes pending document changes to files and commits them. */
	"history.save": defineMethod(DocRef.extend({ message: z.string().optional(), author: GitAuthor }), z.object({ sha: z.string().nullable() })),
	/** Restores the canvas to a past commit as one new commit and reloads the document from the files. */
	"history.restore": defineMethod(DocRef.extend({ sha: z.string(), author: GitAuthor }), z.object({ sha: z.string() })),
	/** Pushes a canvas history to a branch of another git remote (the organization's "workspace history remote"). */
	"history.push": defineMethod(DocRef.extend({ url: z.string().max(500), branch: z.string().max(200), auth: GitAuth.optional() }), OkResult),
	"history.status": defineMethod(DocRef, z.object({ head: z.string().nullable(), dirty: z.array(z.string()) })),
	/**
	 * Moves a board from tabs to docs, once (`settings.docsVersion`): each tab (`tabs`, in order, the first being the
	 * board's own document named by the ref) becomes a doc of the board. Answers how many docs were made (0: done before).
	 */
	"doc.migrateDocs": defineMethod(DocRef.extend({ tabs: z.array(z.object({ sheet: SheetRef.nullable(), title: z.string().max(200) })).max(200) }), z.object({ made: z.number().int() })),
	/** A sheet was deleted: its document is closed and its directory moved under `.yard/archive/sheets/`, then committed (it stays in git history). */
	"doc.archive": defineMethod(z.object({ workspaceId: z.string(), sheet: SheetRef, author: GitAuthor }), OkResult),

	/** Clones a repository under `~/repos/<slug>`, or fetches it when it is already there. */
	"repo.ensure": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), url: z.string(), auth: GitAuth.optional(), /** Stay on this branch instead of the remote's default. */ branch: z.string().optional() }),
		/** `warning`: the clone is usable but incomplete, e.g. its Git LFS files were not downloaded. Since 0.51.0. */
		z.object({ defaultBranch: z.string(), head: z.string().nullable(), warning: z.string().max(400).nullable().optional() }),
	),
	/** Remote branches of a primary clone, and the one it is checked out at. */
	"repo.branches": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), /** To ask the remote what it has now; without it the answer is from the last fetch. */ auth: GitAuth.optional() }),
		/** `details`: each branch's last commit, newest first (older runners leave it out). */
		z.object({ branches: z.array(z.string()), current: z.string(), details: z.array(z.object({ name: z.string(), commit: z.string(), date: z.string(), subject: z.string() })).optional() }),
	),
	/** Fetches and puts a primary clone on another branch of its remote. */
	"repo.checkout": defineMethod(z.object({ workspaceId: z.string(), slug: z.string(), branch: z.string(), auth: GitAuth.optional() }), z.object({ head: z.string().nullable() })),
	/**
	 * The blob ids of files at the head of a primary clone (the workspace's copy, on its branch), for monitors' linked
	 * files: `blob` is null for a path that is not a file there (deleted or moved). `commit` is the last commit that
	 * touched the path, looked up only when `known` was sent and differs from `blob`. Runners from 0.23.0.
	 */
	"repo.blobs": defineMethod(
		z.object({ workspaceId: z.string(), slug: z.string(), paths: z.array(z.object({ path: z.string().min(1).max(500), known: z.string().max(64).nullable().optional() })).max(500) }),
		z.object({
			head: z.string().nullable(),
			files: z.array(z.object({ path: z.string(), blob: z.string().nullable(), commit: z.object({ sha: z.string(), author: z.string(), at: z.string() }).nullable() })),
		}),
	),
	"repo.remove": defineMethod(z.object({ workspaceId: z.string(), slug: z.string() }), OkResult),
	/** What a web page says about itself (title, description, image), fetched inside the workspace's box. */
	"link.preview": defineMethod(
		z.object({ workspaceId: z.string(), url: z.string().max(2000) }),
		z.object({
			url: z.string(),
			title: z.string().nullable(),
			description: z.string().nullable(),
			image: z.string().nullable(),
			site: z.string().nullable(),
			/** The page's headers let other sites show it in a frame. Missing from older runners. */
			frameable: z.boolean().optional(),
		}),
	),

	/** Conflicts of a workspace that are still open, from the runner's own records. */
	"conflict.list": defineMethod(z.object({ workspaceId: z.string() }), z.object({ conflicts: z.array(ConflictRecord) })),
	/** A text conflict's three versions (`base` is null when it is not known), and the merge an agent proposed, if one did. */
	"conflict.read": defineMethod(
		z.object({ workspaceId: z.string(), id: z.string() }),
		z.object({ conflict: ConflictRecord, base: z.string().nullable(), ours: z.string().nullable(), theirs: z.string().nullable(), proposal: z.string().nullable().optional() }),
	),
	/** One version of a conflict as bytes (base64), for pictures and other files. */
	"conflict.blob": defineMethod(z.object({ workspaceId: z.string(), id: z.string(), side: z.enum(["base", "ours", "theirs"]) }), z.object({ content: z.string(), size: z.number() })),
	/** Settles a conflict: writes the result, commits it to the history and forgets the kept versions. */
	"conflict.resolve": defineMethod(
		z.object({ workspaceId: z.string(), id: z.string(), resolution: ConflictResolution, author: GitAuthor }),
		z.object({ path: z.string(), keptAs: z.string().nullable(), sha: z.string().nullable() }),
	),
} as const;
