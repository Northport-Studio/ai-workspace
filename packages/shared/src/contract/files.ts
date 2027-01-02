/**
 * The Files page (plan A6, A12): one folder of a project's home as a list, the project's history (its commits, one
 * commit's diff, putting a version back) and its trash. The runner owns the files; these are what the API answers.
 */
import { z } from "zod";

/** A folder of the project home: `""` is its top. */
export const FolderPath = z
	.string()
	.max(1000)
	.refine((p) => !p.includes("\0") && !p.includes("\\") && !p.startsWith("/") && (p === "" || p.split("/").every((part) => part !== "" && part !== "." && part !== "..")), "a folder in the project")
	.meta({ id: "FolderPath" });

export const FolderQuery = z
	.object({
		path: FolderPath.default(""),
		/** Dotfiles, `.meta` mirrors and `.yard` too. */
		hidden: z.enum(["0", "1"]).default("0"),
		/** `1`: each folder says what is in it (`inside`), so a page needs no request per folder. */
		inside: z.enum(["0", "1"]).default("0"),
	})
	.meta({ id: "FolderQuery" });

/** What is in a folder, without opening it: its first names (a folder's ends in `/`, dotfiles included) and how many entries in all. */
export const FolderInside = z.object({ names: z.array(z.string()), total: z.number().int() }).meta({ id: "FolderInside" });
export type FolderInside = z.infer<typeof FolderInside>;

export const FolderEntry = z
	.object({
		path: z.string(),
		name: z.string(),
		dir: z.boolean(),
		size: z.number(),
		mtimeMs: z.number(),
		/** With `inside=1`, for a plain folder that could be read. */
		inside: FolderInside.optional(),
	})
	.meta({ id: "FolderEntry" });
export type FolderEntry = z.infer<typeof FolderEntry>;

export const FolderListing = z
	.object({
		path: z.string(),
		entries: z.array(FolderEntry),
		truncated: z.boolean(),
		/** Whether hidden entries are in `entries`. */
		hidden: z.boolean(),
		/** How many entries the hidden toggle keeps out of this folder (0 when it is on). */
		hiddenCount: z.number().int(),
	})
	.meta({ id: "FolderListing" });
export type FolderListing = z.infer<typeof FolderListing>;

/**
 * The folder an item keeps its files in, with the item's key and title: `<slug>/` or `.archived/<slug>/`, on layout v2
 * `.yard/items/KEY-n.item/` or `.yard/archive/items/KEY-n.item/` with its checkouts under `.yard/worktrees/`.
 */
export const ItemFolder = z
	.object({
		path: z.string(),
		/** Work is still open on it: not closed, done or in the trash. */
		open: z.boolean(),
		/** The item it belongs to; null when only its old folder is left. */
		item: z.object({ id: z.string(), key: z.string(), title: z.string() }).nullable(),
		/** The item's title, else what its folder was made for. */
		title: z.string(),
		mtimeMs: z.number(),
		/** Its checkouts kept outside the folder (layout v2). */
		checkouts: z.array(z.object({ repo: z.string(), path: z.string() })),
	})
	.meta({ id: "ItemFolder" });
export type ItemFolder = z.infer<typeof ItemFolder>;
export const ItemFolders = z.object({ folders: z.array(ItemFolder) }).meta({ id: "ItemFolders" });
export type ItemFolders = z.infer<typeof ItemFolders>;

export const TrashEntry = z
	.object({
		id: z.string(),
		name: z.string(),
		from: z.string(),
		dir: z.boolean(),
		size: z.number().nullable(),
		trashedAt: z.string(),
		by: z.string().nullable(),
		/** When it is deleted for good. */
		keptUntil: z.string(),
		bundle: z.boolean(),
	})
	.meta({ id: "TrashEntry" });
export type TrashEntry = z.infer<typeof TrashEntry>;

export const TrashList = z.object({ entries: z.array(TrashEntry), truncated: z.boolean(), keptDays: z.number().int() }).meta({ id: "TrashList" });
export type TrashList = z.infer<typeof TrashList>;

export const TrashPutRequest = z.object({ paths: z.array(FolderPath.refine((p) => p !== "", "a path")).min(1).max(500) }).meta({ id: "TrashPutRequest" });
export const TrashIdsRequest = z.object({ ids: z.array(z.string().min(1).max(120)).min(1).max(500) }).meta({ id: "TrashIdsRequest" });

export const TrashFailure = z.object({ id: z.string(), code: z.string(), message: z.string() }).meta({ id: "TrashFailure" });
export const TrashPutResult = z.object({ trashed: z.array(TrashEntry), failed: z.array(TrashFailure) }).meta({ id: "TrashPutResult" });
export const TrashRestoreResult = z.object({ restored: z.array(z.object({ id: z.string(), path: z.string() })), failed: z.array(TrashFailure) }).meta({ id: "TrashRestoreResult" });
export type TrashRestoreResult = z.infer<typeof TrashRestoreResult>;
export const TrashPurgeResult = z.object({ removed: z.array(z.string()) }).meta({ id: "TrashPurgeResult" });

export const ProjectCommit = z
	.object({
		sha: z.string(),
		short: z.string(),
		message: z.string(),
		author: z.string(),
		date: z.string(),
		/** The run that made it, when its message names one (`run_…`). */
		run: z.string().nullable(),
	})
	.meta({ id: "ProjectCommit" });
export type ProjectCommit = z.infer<typeof ProjectCommit>;

export const ProjectHistory = z.object({ commits: z.array(ProjectCommit) }).meta({ id: "ProjectHistory" });
export type ProjectHistory = z.infer<typeof ProjectHistory>;

export const HistoryQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(60) }).meta({ id: "HistoryQuery" });

export const HistoryFileChange = z
	.object({
		path: z.string(),
		status: z.enum(["A", "M", "D", "R", "U"]),
		additions: z.number().int(),
		deletions: z.number().int(),
		binary: z.boolean(),
	})
	.meta({ id: "HistoryFileChange" });

export const HistoryDiffQuery = z.object({ path: z.string().max(1000).optional() }).meta({ id: "HistoryDiffQuery" });

export const HistoryDiff = z
	.object({
		sha: z.string(),
		files: z.array(HistoryFileChange),
		/** The diff of `path` (or of the first file) as unified text. */
		path: z.string().nullable(),
		diff: z.string(),
		truncated: z.boolean(),
	})
	.meta({ id: "HistoryDiff" });
export type HistoryDiff = z.infer<typeof HistoryDiff>;

/**
 * `revert`: undo this commit's change, with a new commit. `restore`: put the project back as it was at this commit,
 * with a new commit. `file`: undo what this commit changed in one file (`path`), with a new commit. `hunk`: undo one
 * hunk of this commit's diff of `path` (`hunk`, as the diff shows it), with a new commit.
 */
export const HistoryRevertRequest = z
	.object({ mode: z.enum(["revert", "restore", "file", "hunk"]).default("revert"), path: z.string().min(1).max(1000).optional(), hunk: z.string().max(4_000_000).optional() })
	.meta({ id: "HistoryRevertRequest" });

/** `skipped`: for `file`, hunks the file no longer has as the commit left them (later commits changed them), left as they are. */
export const HistoryRevertResult = z.object({ ok: z.literal(true), sha: z.string().nullable(), skipped: z.number().int().optional() }).meta({ id: "HistoryRevertResult" });

/**
 * A new name in the project home (A8): no `/`, not `.` or `..`, and not starting with `~` (`~history`, `~trash` and
 * the other side views of Files live there). Null when the name can be used, else why not.
 */
export function newNameRefusal(name: string): string | null {
	if (!name.trim()) return "A name is needed.";
	if (name !== name.trim()) return "A name does not start or end with a space.";
	if (name === "." || name === "..") return "That name is taken by the folder itself.";
	if (name.includes("/") || name.includes("\\") || name.includes("\0")) return "A name has no slashes.";
	if (name.startsWith("~")) return "A name does not start with ~.";
	if (name.length > 255) return "That name is too long.";
	return null;
}

/** A file or folder to make or move to: a path in the project whose last part is a usable new name. */
export const NewPath = FolderPath.refine((p) => p !== "" && newNameRefusal(p.split("/").pop() ?? "") === null, "a new name in the project").meta({ id: "NewPath" });

export const FolderCreate = z.object({ path: NewPath }).meta({ id: "FolderCreate" });
export const FolderCreated = z.object({ path: z.string() }).meta({ id: "FolderCreated" });

/** Renames and moves, each from one path to another; a move never replaces what is already there. */
export const FileMoveRequest = z
	.object({ moves: z.array(z.object({ from: FolderPath.refine((p) => p !== "", "a path"), to: NewPath })).min(1).max(500) })
	.meta({ id: "FileMoveRequest" });
export type FileMoveRequest = z.infer<typeof FileMoveRequest>;

/** `exists`: something already has that name there. `missing`: the source is gone. `into_itself`: a folder into its own inside. */
export const FileMoveFailure = z.object({ from: z.string(), to: z.string(), code: z.string(), message: z.string() }).meta({ id: "FileMoveFailure" });
export const FileMoveResult = z.object({ moved: z.array(z.object({ from: z.string(), to: z.string() })), failed: z.array(FileMoveFailure) }).meta({ id: "FileMoveResult" });
export type FileMoveResult = z.infer<typeof FileMoveResult>;

export const FilePathQuery = z.object({ path: FolderPath.refine((p) => p !== "", "a path") }).meta({ id: "FilePathQuery" });

/** The object a file or folder of the project is (F50): what its comments and links hang on. */
export const FileObjectRequest = z.object({ path: FolderPath.refine((p) => p !== "", "a path") }).meta({ id: "FileObjectRequest" });
export const FileObject = z.object({ id: z.string(), path: z.string(), kind: z.string() }).meta({ id: "FileObject" });
export type FileObject = z.infer<typeof FileObject>;

/** Attach files of the project to one of its items (A11's attach verb): `object_link` rows the Undo takes away. */
export const FileAttachRequest = z
	.object({
		item: z.string().regex(/^itm_[0-9a-zA-Z]+$/, "an item id"),
		paths: z.array(FolderPath.refine((p) => p !== "", "a path")).min(1).max(200),
	})
	.meta({ id: "FileAttachRequest" });
export const FileAttachResult = z
	.object({
		/** The links made now (the files already attached are not in it, so Undo leaves them). */
		links: z.array(z.object({ id: z.string(), path: z.string() })),
	})
	.meta({ id: "FileAttachResult" });
export type FileAttachResult = z.infer<typeof FileAttachResult>;
export const FileDetachRequest = z.object({ links: z.array(z.string().min(1).max(64)).min(1).max(200) }).meta({ id: "FileDetachRequest" });

/**
 * One machine's copy of a file (A9, DM·sync): the project's home and its Primary machines keep full copies; an
 * on-demand machine has it only when it was opened there, or kept (pinned) on it.
 */
export const FileCopy = z
	.object({
		machineId: z.string(),
		name: z.string(),
		role: z.enum(["primary", "on_demand", "runner_only"]),
		/** The project's home machine. */
		home: z.boolean(),
		online: z.boolean(),
		/** `full`: a full copy, up to date. `catching_up`: full, a round behind. `offline`: full, catches up when back. `on_demand`: fetched when opened. `pinned`: kept on that machine. */
		state: z.enum(["full", "catching_up", "offline", "on_demand", "pinned"]),
		/** "Full copy", "Offline · catches up", "On demand", "Kept on this machine". */
		label: z.string(),
	})
	.meta({ id: "FileCopy" });
export type FileCopy = z.infer<typeof FileCopy>;
/** A path kept downloaded on one machine ("Keep on this Mac"): a file, or a folder and everything in it. */
export const FilePin = z.object({ machineId: z.string(), path: z.string() }).meta({ id: "FilePin" });
export type FilePin = z.infer<typeof FilePin>;
export const FileCopies = z
	.object({
		path: z.string(),
		copies: z.array(FileCopy),
		/** Every pin of the project, on every machine (since 0.74.0): Files marks a row kept on this machine. */
		pins: z.array(FilePin).default([]),
	})
	.meta({ id: "FileCopies" });
export type FileCopies = z.infer<typeof FileCopies>;

/** Keep a path on a machine (`keep: true`), or let it go back to the machine's mode. The caller manages the machine. */
export const FileKeepRequest = z
	.object({ machineId: z.string().min(1).max(64), path: FolderPath.refine((p) => p !== "", "a path"), keep: z.boolean() })
	.meta({ id: "FileKeepRequest" });
export type FileKeepRequest = z.infer<typeof FileKeepRequest>;

/** Show a file in the file manager of a machine running the desktop app (its owner only). */
export const FileRevealRequest = z
	.object({ machineId: z.string().min(1).max(64), path: FolderPath.refine((p) => p !== "", "a path") })
	.meta({ id: "FileRevealRequest" });
export type FileRevealRequest = z.infer<typeof FileRevealRequest>;
export const FileRevealResult = z.object({ shown: z.literal(true) }).meta({ id: "FileRevealResult" });
export type FileRevealResult = z.infer<typeof FileRevealResult>;

export const FileVersionsQuery = z
	.object({ path: FolderPath.refine((p) => p !== "", "a path"), limit: z.coerce.number().int().min(1).max(200).default(20) })
	.meta({ id: "FileVersionsQuery" });

/**
 * One version of a file (A9, A34): a commit of the project's history that changed it (`git`), or a snapshot a doc
 * keeps in its bundle's `.meta/history/` (`snapshot`). `id` names it to read or restore: the commit's sha, or the
 * snapshot's path in the project.
 */
export const FileVersion = z
	.object({
		id: z.string(),
		source: z.enum(["git", "snapshot"]),
		/** The file whose text this version is (a doc's `index.md`, or the snapshot file). */
		path: z.string(),
		message: z.string(),
		author: z.string(),
		date: z.string(),
		short: z.string().nullable(),
		run: z.string().nullable(),
	})
	.meta({ id: "FileVersion" });
export type FileVersion = z.infer<typeof FileVersion>;

export const FileVersions = z
	.object({
		path: z.string(),
		/** The file the versions are of: the path itself, or a bundle's main file (`plan.ydoc/index.md`). */
		file: z.string(),
		versions: z.array(FileVersion),
		truncated: z.boolean(),
	})
	.meta({ id: "FileVersions" });
export type FileVersions = z.infer<typeof FileVersions>;

export const FileVersionQuery = z.object({ path: FolderPath.refine((p) => p !== "", "a path"), version: z.string().min(1).max(1000) }).meta({ id: "FileVersionQuery" });

/** A version's text; null when it is binary or not there. */
export const FileVersionContent = z
	.object({ id: z.string(), file: z.string(), exists: z.boolean(), text: z.string().nullable(), size: z.number().int(), truncated: z.boolean() })
	.meta({ id: "FileVersionContent" });
export type FileVersionContent = z.infer<typeof FileVersionContent>;

export const FileVersionRestore = z.object({ path: FolderPath.refine((p) => p !== "", "a path"), version: z.string().min(1).max(1000) }).meta({ id: "FileVersionRestore" });
export const FileVersionRestored = z.object({ ok: z.literal(true), file: z.string() }).meta({ id: "FileVersionRestored" });

export const FileThumbQuery = z.object({ path: FolderPath.refine((p) => p !== "", "a path"), size: z.enum(["256", "1024"]).default("256") }).meta({ id: "FileThumbQuery" });
export const FileThumb = z.object({ content: z.string(), mime: z.literal("image/jpeg") }).meta({ id: "FileThumb" });
