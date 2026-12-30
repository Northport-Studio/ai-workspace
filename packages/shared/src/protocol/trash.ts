/**
 * A project's trash on the runner link (plan A12, `trash@1`): files and folders the Files page puts away go to
 * `.yard/trash/<name>-<ms>` (bundles trashed by `objects.trash` land there too), with who put them there and where they
 * came from kept in `.yard/trash/.index.json`. Listing, restoring and deleting for good go through the runner's jail.
 * When an entry is gone for good is the API's call (`keptUntil`): the runner never sweeps a project's trash itself.
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";

/** What a runner with these methods says in `capabilities.features`. */
export const TRASH_FEATURE = "trash@1";
/** `git.log` takes a `path`: a file's versions in the Files inspector and a doc's version history (plan A9, A34). */
export const FILE_VERSIONS_FEATURE = "files-versions@1";
/** The most paths one call moves. */
export const TRASH_BATCH_MAX = 500;

const WorkspaceId = z.string().min(1).max(64);

/** A path in the project home, relative, no `..`. */
export const HomePath = z
	.string()
	.min(1)
	.max(1000)
	.refine((p) => !p.includes("\0") && !p.includes("\\") && !p.startsWith("/") && p.split("/").every((part) => part !== "" && part !== "." && part !== ".."), "a path in the project");

/** An entry's name in `.yard/trash/`: `<name>-<13-digit ms>`. */
export const TrashId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}-\d{13}$/, "a trash entry");

export const TrashedEntry = z.object({
	id: TrashId,
	/** The name it had. */
	name: z.string(),
	/** Where it goes back to. */
	from: z.string(),
	dir: z.boolean(),
	/** Bytes, for a file; null for a folder (not walked). */
	size: z.number().int().nullable(),
	trashedAt: z.number(),
	/** Who put it there; null when the index does not say (a bundle trashed from its page before A12). */
	by: z.string().nullable(),
	/** A Yard object's bundle (restored where its kind lives). */
	bundle: z.boolean(),
});
export type TrashedEntry = z.infer<typeof TrashedEntry>;

const Failure = z.object({ id: z.string(), code: z.string(), message: z.string() });

export const trashMethods = {
	/** What is in the project's trash, newest first. */
	"trash.list": defineMethod(z.object({ workspaceId: WorkspaceId }), z.object({ entries: z.array(TrashedEntry), truncated: z.boolean() })),
	/** Moves files and folders of the project to its trash. Paths inside `.yard/` are refused (objects go by `objects.trash`). */
	"trash.put": defineMethod(
		z.object({ workspaceId: WorkspaceId, paths: z.array(HomePath).min(1).max(TRASH_BATCH_MAX), by: z.string().max(200) }),
		z.object({ trashed: z.array(TrashedEntry), failed: z.array(Failure) }),
	),
	/** Puts entries back where they came from; one whose place is taken again fails with `exists`. */
	"trash.restore": defineMethod(
		z.object({ workspaceId: WorkspaceId, ids: z.array(TrashId).min(1).max(TRASH_BATCH_MAX) }),
		z.object({ restored: z.array(z.object({ id: z.string(), path: z.string() })), failed: z.array(Failure) }),
	),
	/** Deletes entries for good. */
	"trash.purge": defineMethod(z.object({ workspaceId: WorkspaceId, ids: z.array(TrashId).min(1).max(TRASH_BATCH_MAX) }), z.object({ removed: z.array(z.string()) })),
} as const;

/** Read-only `trash.*` methods: allowed while a workspace is frozen for a move. */
export const TRASH_READ_METHODS = ["trash.list"] as const;
