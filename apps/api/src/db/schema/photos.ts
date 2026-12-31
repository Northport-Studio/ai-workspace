import type { SmartQuery } from "@yard/shared/objects";
import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { machine } from "./machine.ts";
import { object } from "./object.ts";
import { org } from "./org.ts";
import { project } from "./project.ts";

export const PHOTO_KINDS = ["photo", "video", "mockup"] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];

/** The EXIF fields kept from a file (plan A37): what the indexer read, never the whole dump. */
export interface PhotoExif {
	make?: string;
	model?: string;
	lens?: string;
	iso?: number;
	exposure?: string;
	aperture?: number;
	focalLength?: number;
	orientation?: number;
	gps?: { lat: number; lon: number };
}

/**
 * The photo index (plan A37): one row per photo or video in the project's `photos/` (or a mockup), written by the
 * runner's indexer (`photos.scan`). The file is the truth; a row whose file went away is soft-deleted, never dropped.
 */
export const photo = pgTable(
	"photo",
	{
		id: id("pho"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		projectId: text("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		/** In the project home: `photos/2026/beach.jpg`. */
		path: text("path").notNull(),
		sha256: text("sha256").notNull(),
		kind: text("kind", { enum: PHOTO_KINDS }).notNull().default("photo"),
		takenAt: ts("taken_at"),
		exif: jsonb("exif").$type<PhotoExif>(),
		width: integer("width"),
		height: integer("height"),
		durationMs: integer("duration_ms"),
		/** Who shot it, when the file says (EXIF Artist) or a person set it. */
		shotBy: text("shot_by"),
		/**
		 * The machine the file came from: the first to write it, as the scanning runner's sync history says (else the
		 * runner that scanned it). Null for rows from before, until a scan sees the file again, and when not known.
		 */
		sourceMachineId: text("source_machine_id").references(() => machine.id, { onDelete: "set null" }),
		caption: text("caption"),
		/** People who starred it. */
		favouriteBy: text("favourite_by")
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		deletedAt: ts("deleted_at"),
		/** Trashed because a scan found the file gone (not by a person): the purge only drops the row (A42). */
		gone: boolean("gone").notNull().default(false),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("photo_project_path").on(t.projectId, t.path), index("photo_project_taken_idx").on(t.projectId, t.takenAt.desc())],
);

/** An album (plan A37): the `.yalbum` bundle's object, with its cover and, for a smart one, its query. */
export const photoAlbum = pgTable("photo_album", {
	objectId: text("object_id")
		.primaryKey()
		.references(() => object.id, { onDelete: "cascade" }),
	coverPhotoId: text("cover_photo_id").references(() => photo.id, { onDelete: "set null" }),
	/** A smart album's query (`yard/album@1` `smart`): photos matching it, newest first. */
	smartQuery: jsonb("smart_query").$type<SmartQuery>(),
	/** Shared with a group of people (A37 share); no group table yet, so the id is kept as given. */
	sharedGroupId: text("shared_group_id"),
	sharedBy: text("shared_by").references(() => user.id, { onDelete: "set null" }),
	/**
	 * The album's photos by path, in order: a mirror of `album.json` `photos` kept by the API when it changes them
	 * (A42), so a guest's reads of a shared album need no runner. Rebuildable from the bundle.
	 */
	photoPaths: text("photo_paths")
		.array()
		.notNull()
		.default(sql`'{}'::text[]`),
	updatedAt: updatedAt(),
});
