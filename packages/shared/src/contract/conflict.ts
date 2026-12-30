import { z } from "zod";

/** Who made one version of a conflicting file: a person, an agent, a project, or a change on disk nobody can be named for. */
export const ConflictSide = z
	.object({
		kind: z.enum(["person", "agent", "project", "disk"]),
		name: z.string(),
		userId: z.string().optional(),
		/** Project slug, when a project (or its agent) made it. */
		container: z.string().optional(),
		containerId: z.string().optional(),
	})
	.meta({ id: "ConflictSide" });
export type ConflictSide = z.infer<typeof ConflictSide>;

/**
 * Two changes to one file that could not be merged. `ours` is what is in the
 * file now, `theirs` the version that arrived; both are kept until someone
 * settles it, so nothing is lost.
 */
export const FileConflict = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		/** A project's slug when the file is in one; null for the workspace's own files. */
		container: z.string().nullable(),
		path: z.string(),
		/** What people call it: a note's title. Null for files, which go by their name. */
		title: z.string().nullable(),
		kind: z.enum(["text", "image", "binary"]),
		/** What brought the other version: saving a file, "Take into workspace", copying files back, the canvas and a file changed on disk, or another machine's copy (sync). */
		source: z.enum(["save", "sync-back", "transfer", "canvas", "sync"]),
		/** The canvas block showing the file, when there is one. */
		blockId: z.string().nullable(),
		ours: ConflictSide,
		theirs: ConflictSide,
		/** The version both started from is known (a text conflict can be shown hunk by hunk against it; a picture has a "Before"). */
		hasBase: z.boolean(),
		status: z.enum(["open", "resolved"]),
		resolution: z.enum(["ours", "theirs", "both", "merged", "superseded"]).nullable(),
		resolvedBy: z.string().nullable(),
		resolvedAt: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "FileConflict" });
export type FileConflict = z.infer<typeof FileConflict>;

/** A conflict with its versions as text (text conflicts only; pictures and other files are read one version at a time). */
export const FileConflictDetail = FileConflict.extend({
	text: z.object({ base: z.string().nullable(), ours: z.string(), theirs: z.string() }).nullable(),
	/** A merged version the person's agent wrote when asked ("Ask the agent"), for review. */
	proposal: z.string().nullable(),
}).meta({ id: "FileConflictDetail" });
export type FileConflictDetail = z.infer<typeof FileConflictDetail>;

export const ConflictList = z.object({ conflicts: z.array(FileConflict) }).meta({ id: "ConflictList" });

/** Keep one version (`ours`: what is there now), keep both (the other one gets a second name), or write the merged text. */
export const ResolveConflictBody = z.union([z.object({ pick: z.enum(["ours", "theirs", "both"]) }), z.object({ content: z.string().max(4 * 1024 * 1024) })]).meta({ id: "ResolveConflictBody" });
export type ResolveConflictBody = z.infer<typeof ResolveConflictBody>;

export const ResolveConflictResult = z
	.object({
		conflict: FileConflict,
		/** Where the second version went when both were kept. */
		keptAs: z.string().nullable(),
		/** The history commit that records it, when anything changed. */
		sha: z.string().nullable(),
	})
	.meta({ id: "ResolveConflictResult" });

/** The person's agent is asked to propose a merged version in their chat. */
export const AskAgentResult = z.object({ chatId: z.string() }).meta({ id: "AskConflictAgentResult" });

/** What a write did when the file had changed since it was read: merged the changes, or left a conflict. */
export const WriteFileResult = z.object({ ok: z.literal(true), merged: z.boolean(), conflict: FileConflict.nullable() }).meta({ id: "WriteFileResult" });
