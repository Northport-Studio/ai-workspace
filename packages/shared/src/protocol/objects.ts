/**
 * Object bundles on the runner link (plan A3, `objects@1`): list a project's bundles, look at one's files, read and
 * save a file (a Raw edit, checked against the file's schema first), make, rename, trash and restore a bundle. The
 * runner owns the files: every path goes through its jail. The API keeps the object registry in step.
 *
 * Which kinds may be made, renamed and trashed here: prototypes, apps and albums; automations are only trashed and
 * restored (their own routes make them, A54), and so are docs, which the doc store makes and names. Canvases and items are kept by their own stores (the doc store, the
 * canvas store, the item bundle step): for those the runner answers `managed_elsewhere`, and a Raw save of one of their
 * files is still allowed.
 */
import { z } from "zod";
import { BundleFilePath, BundleKindSchema, ObjectOrigin } from "../objects/bundle.ts";
import { ValidationIssue } from "../objects/schemas.ts";
import { defineMethod } from "./link.ts";

/** What a runner with these methods says in `capabilities.features`. */
export const OBJECTS_FEATURE = "objects@1";
/** `objects.import` (wave 17): a folder of a home on this runner copied into a bundle (a research example's files). */
export const OBJECTS_IMPORT_FEATURE = "objects-import@1";
/** The largest file a Raw save takes. */
export const OBJECT_FILE_MAX_BYTES = 4 * 1024 * 1024;
/** The most files `objects.tree` lists. */
export const OBJECT_TREE_MAX_FILES = 5000;

const WorkspaceId = z.string().min(1).max(64);

/** A bundle's path in the project home: `.yard/<kind dir>/<stem><suffix>` (or an item's `canvas.ycanvas`). */
export const BundlePath = z
	.string()
	.min(1)
	.max(300)
	.refine((p) => !p.includes("\0") && !p.includes("\\") && !p.startsWith("/") && p.split("/").every((part) => part !== "" && part !== "." && part !== ".."), "a bundle path")
	.meta({ id: "BundlePath" });

export const BundleStem = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/, "letters, digits, ., _ and -, starting with a letter or digit");

export const BundleInfo = z
	.object({
		kind: BundleKindSchema,
		path: BundlePath,
		name: z.string(),
		stem: z.string(),
		/** From the identity file; the stem when it has none. */
		title: z.string(),
		madeBy: ObjectOrigin.nullable(),
		/** The identity file's id when it has one (a doc's `doc_…`). */
		id: z.string().nullable(),
		mtimeMs: z.number(),
		/** The identity file is missing or does not match its schema. */
		broken: z.boolean(),
		/** The item's folder (its container slug) an agent wrote it in, when it was brought home from there. */
		from: z.string().nullable().optional(),
		/** Archived (a doc's `archived`): kept, left out of lists. Unset from a runner too old to say. */
		archived: z.boolean().optional(),
		/** Where an archived bundle went: made again as `id` in project `projectId`. */
		movedTo: z.object({ id: z.string(), projectId: z.string() }).nullable().optional(),
	})
	.meta({ id: "BundleInfo" });
export type BundleInfo = z.infer<typeof BundleInfo>;

export const BundleFileEntry = z
	.object({
		path: z.string(),
		dir: z.boolean(),
		size: z.number().int(),
		mtimeMs: z.number(),
		/** The schema the file is checked against on save. */
		schema: z.string().nullable(),
		/** A `.meta/` mirror of the database (or the item's identity): shown, never saved from Raw. */
		readOnly: z.boolean(),
	})
	.meta({ id: "BundleFileEntry" });
export type BundleFileEntry = z.infer<typeof BundleFileEntry>;

const Bundle = z.object({ workspaceId: WorkspaceId, bundle: BundlePath });

export const objectMethods = {
	/** The bundles of a project home, of one kind or all; prototypes an agent wrote in its item's folder are copied home first. */
	"objects.list": defineMethod(z.object({ workspaceId: WorkspaceId, kind: BundleKindSchema.optional() }), z.object({ bundles: z.array(BundleInfo), truncated: z.boolean() })),
	/** One bundle: what it is and its files (links listed, never followed). */
	"objects.tree": defineMethod(Bundle, z.object({ bundle: BundleInfo, files: z.array(BundleFileEntry), truncated: z.boolean() })),
	/** A file of a bundle: text as UTF-8, anything else as base64. */
	"objects.read": defineMethod(
		Bundle.extend({ path: BundleFilePath, maxBytes: z.number().int().min(1).max(OBJECT_FILE_MAX_BYTES).optional() }),
		z.object({ content: z.string(), encoding: z.enum(["utf8", "base64"]), size: z.number().int(), truncated: z.boolean(), mtimeMs: z.number(), schema: z.string().nullable() }),
	),
	/**
	 * A Raw save: the file's schema (when it has one) checks the text first, and a file that fails is not written. With
	 * `baseMtimeMs`, a file changed since then is not written either (`conflict`).
	 */
	"objects.write": defineMethod(
		Bundle.extend({ path: BundleFilePath, content: z.string().max(OBJECT_FILE_MAX_BYTES * 2), encoding: z.enum(["utf8", "base64"]).default("utf8"), baseMtimeMs: z.number().optional() }),
		z.discriminatedUnion("ok", [
			z.object({ ok: z.literal(true), size: z.number().int(), mtimeMs: z.number() }),
			z.object({ ok: z.literal(false), reason: z.enum(["invalid", "conflict"]), errors: z.array(ValidationIssue), mtimeMs: z.number().nullable() }),
		]),
	),
	/** A new bundle of a kind made here, its identity file written from `title` (and `madeBy`). The stem is made free with `-2`, `-3`. */
	"objects.create": defineMethod(
		z.object({ workspaceId: WorkspaceId, kind: BundleKindSchema, title: z.string().trim().min(1).max(200), stem: BundleStem.optional(), madeBy: ObjectOrigin.optional(), identity: z.record(z.string(), z.unknown()).optional() }),
		BundleInfo,
	),
	"objects.rename": defineMethod(Bundle.extend({ stem: BundleStem }), BundleInfo),
	/**
	 * Copies the files of a folder of `fromWorkspaceId`'s home (both on this runner) into the bundle: links are not
	 * followed, `.git`/`node_modules`/`.meta` and the bundle's identity file are left out, and the copy is capped.
	 */
	"objects.import": defineMethod(
		Bundle.extend({ fromWorkspaceId: WorkspaceId, from: BundlePath }),
		z.object({ files: z.number().int(), bytes: z.number().int(), skipped: z.array(z.string()) }),
	),
	/** Moves a bundle to `.yard/trash/` (still in history), named `<name>-<ms>`. */
	"objects.trash": defineMethod(Bundle, z.object({ trashed: z.string() })),
	/** Puts a trashed bundle back where its kind lives; refused when that name is taken again. */
	"objects.restore": defineMethod(z.object({ workspaceId: WorkspaceId, trashed: z.string().regex(/^\.yard\/trash\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}-\d{13}$/) }), BundleInfo),
} as const;

/** Read-only `objects.*` methods: allowed while a workspace is frozen for a move. */
export const OBJECT_READ_METHODS = ["objects.list", "objects.tree", "objects.read"] as const;
