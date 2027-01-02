/**
 * Objects API (plan A4): a project's bundles as objects, one object's files (the Raw view) and the moves made on a
 * bundle as a whole. The runner owns the files (`protocol/objects.ts`); the API keeps the `object` row in step and
 * the "Made by KEY-n" link both ways (`made_by` in `object_link`, from the object to the item).
 */
import { z } from "zod";
import { BundleFilePath, BundleKindSchema } from "../objects/bundle.ts";
import { ValidationIssue } from "../objects/schemas.ts";

export const ObjectBundleKind = BundleKindSchema.meta({ id: "ObjectBundleKind" });

/** Another object, as a link shows it. */
export const ObjectRefDto = z
	.object({
		id: z.string(),
		kind: z.string(),
		refId: z.string(),
		title: z.string().nullable(),
		path: z.string().nullable(),
		/** `SHED-41`, for an item. */
		key: z.string().nullable(),
		deleted: z.boolean(),
	})
	.meta({ id: "ObjectRef" });
export type ObjectRefDto = z.infer<typeof ObjectRefDto>;

/** Who made a doc: a person (their id when they are in Yard), or an agent by name. */
export const ObjectAuthor = z.object({ kind: z.enum(["person", "agent"]), id: z.string().nullable(), name: z.string() }).meta({ id: "ObjectAuthor" });
export type ObjectAuthor = z.infer<typeof ObjectAuthor>;

export const ObjectSummary = z
	.object({
		id: z.string(),
		projectId: z.string(),
		kind: z.string(),
		/** The bundle's own id (a doc's `doc_…`, what its live document is named by), or its path when it has none. */
		refId: z.string(),
		bundleKind: ObjectBundleKind,
		/** The bundle in the project home: `.yard/prototypes/onboarding.yproto`. */
		path: z.string(),
		name: z.string(),
		title: z.string(),
		/** The item it was made in (`SHED-41`), when it was made in one. */
		madeBy: z.string().nullable(),
		updatedAt: z.string(),
		/** Its identity file is missing or invalid: open it in Raw to fix it. */
		broken: z.boolean(),
		deleted: z.boolean(),
		/** Archived (an archived doc, research moved to the org): left out of lists and counts, still opens by its link. */
		archived: z.boolean(),
		/** Where an archived object went: made again as `id` (a doc's `doc_…`) in project `projectId`. */
		movedTo: z.object({ id: z.string(), projectId: z.string() }).nullable(),
		/** Docs, in a list: the start of its text as Markdown (at most 600 characters, "" for an empty one); null when not known. */
		excerpt: z.string().nullable(),
		/** Docs, in a list: who made it; null when not known. */
		author: ObjectAuthor.nullable(),
		/** Docs, in a list: it is filed in the research library. */
		research: z.boolean(),
	})
	.meta({ id: "ObjectSummary" });
export type ObjectSummary = z.infer<typeof ObjectSummary>;

export const ObjectList = z.object({ objects: z.array(ObjectSummary), truncated: z.boolean() }).meta({ id: "ObjectList" });

export const ObjectDetail = ObjectSummary.extend({
	/** The objects it was made by (an item, a run, an automation). */
	madeByObjects: z.array(ObjectRefDto),
	/** What was made by it (for an item: the docs, prototypes, apps made in it). */
	made: z.array(ObjectRefDto),
}).meta({ id: "ObjectDetail" });
export type ObjectDetail = z.infer<typeof ObjectDetail>;

export const BundleFile = z
	.object({
		path: z.string(),
		dir: z.boolean(),
		size: z.number().int(),
		mtimeMs: z.number(),
		schema: z.string().nullable(),
		readOnly: z.boolean(),
	})
	.meta({ id: "BundleFile" });

export const BundleTree = z.object({ object: ObjectSummary, files: z.array(BundleFile), truncated: z.boolean() }).meta({ id: "BundleTree" });

export const ObjectFileQuery = z.object({ path: BundleFilePath });

export const ObjectFileContent = z
	.object({ path: z.string(), content: z.string(), encoding: z.enum(["utf8", "base64"]), size: z.number().int(), truncated: z.boolean(), mtimeMs: z.number(), schema: z.string().nullable() })
	.meta({ id: "ObjectFileContent" });

/** A Raw save. `baseMtimeMs`: the file as it was opened, so a save over a newer one is refused. */
export const RawSaveRequest = z
	.object({ content: z.string().max(8 * 1024 * 1024), encoding: z.enum(["utf8", "base64"]).default("utf8"), baseMtimeMs: z.number().optional() })
	.meta({ id: "RawSaveRequest" });

export const RawSaveResult = z
	.discriminatedUnion("ok", [
		z.object({ ok: z.literal(true), size: z.number().int(), mtimeMs: z.number() }),
		/** Not written: the schema refused it (`errors` say where), or the file changed since it was opened. */
		z.object({ ok: z.literal(false), reason: z.enum(["invalid", "conflict"]), errors: z.array(ValidationIssue), mtimeMs: z.number().nullable() }),
	])
	.meta({ id: "RawSaveResult" });
export type RawSaveResult = z.infer<typeof RawSaveResult>;

export const ObjectCreate = z
	.object({
		kind: z.enum(["proto", "app", "album"]),
		title: z.string().trim().min(1).max(200),
		/** The folder name without its suffix; from the title when left out. */
		name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/).optional(),
		/** The item it is made in (`SHED-41`): "Made by SHED-41" on the object, listed under the item. */
		madeBy: z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,9}-[1-9][0-9]{0,8}$/).optional(),
	})
	.meta({ id: "ObjectCreate" });

export const ObjectRename = z.object({ name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/) }).meta({ id: "ObjectRename" });

export const ObjectListQuery = z.object({ kind: ObjectBundleKind.optional() });
