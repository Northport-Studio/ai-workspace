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
	})
	.meta({ id: "FolderQuery" });

export const FolderEntry = z
	.object({
		path: z.string(),
		name: z.string(),
		dir: z.boolean(),
		size: z.number(),
		mtimeMs: z.number(),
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

/** `revert`: undo this commit's change, with a new commit. `restore`: put the project back as it was at this commit, with a new commit. */
export const HistoryRevertRequest = z.object({ mode: z.enum(["revert", "restore"]).default("revert") }).meta({ id: "HistoryRevertRequest" });

export const HistoryRevertResult = z.object({ ok: z.literal(true), sha: z.string().nullable() }).meta({ id: "HistoryRevertResult" });
