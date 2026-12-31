/**
 * Photos (plan A37): the index of a project's images and videos, and its albums. The files stay where they are in the
 * project folder; the runner's indexer (`photos.scan`) reads them and the API keeps one `photo` row per file. A trashed
 * photo is hidden from the index, never deleted from the folder.
 */
import { z } from "zod";
import { PhotoKind, SmartQuery } from "../objects/album.ts";

export const PhotoExif = z
	.object({
		make: z.string().optional(),
		model: z.string().optional(),
		lens: z.string().optional(),
		iso: z.number().optional(),
		exposure: z.string().optional(),
		aperture: z.number().optional(),
		focalLength: z.number().optional(),
		orientation: z.number().optional(),
		gps: z.object({ lat: z.number(), lon: z.number() }).optional(),
	})
	.meta({ id: "PhotoExif" });
export type PhotoExif = z.infer<typeof PhotoExif>;

export const Photo = z
	.object({
		id: z.string(),
		projectId: z.string(),
		path: z.string(),
		kind: PhotoKind,
		takenAt: z.string().nullable(),
		width: z.number().int().nullable(),
		height: z.number().int().nullable(),
		durationMs: z.number().int().nullable(),
		shotBy: z.string().nullable(),
		caption: z.string().nullable(),
		exif: PhotoExif.nullable(),
		/** The machine the file came from (since 0.74.0): the first to have it. Null when not known, and for guests. */
		source: z.object({ id: z.string(), name: z.string(), kind: z.enum(["computer", "box", "phone"]) }).nullable().default(null),
		/** Where it was taken, from its GPS: the nearest town ("Bergen, Norway"), worked out offline. Null for guests. */
		place: z.string().nullable().default(null),
		/** The caller starred it. */
		favourite: z.boolean(),
		favourites: z.number().int(),
		deleted: z.boolean(),
		addedAt: z.string(),
	})
	.meta({ id: "Photo" });
export type Photo = z.infer<typeof Photo>;

const flag = z.enum(["true", "false"]).transform((v) => v === "true");

export const PhotoQuery = z.object({
	kind: PhotoKind.optional(),
	favourite: flag.optional(),
	from: z.iso.datetime({ offset: true }).optional(),
	to: z.iso.datetime({ offset: true }).optional(),
	/** Only under this folder of the project. */
	under: z.string().max(1000).optional(),
	/** In the path, caption or who shot it. */
	q: z.string().max(200).optional(),
	/** The trash instead of the index. */
	trashed: flag.optional(),
	/** Newest first, from `before` (the last page's `nextCursor`). */
	before: z.string().max(200).optional(),
	limit: z.coerce.number().int().min(1).max(500).default(200),
});

export const PhotoList = z.object({ photos: z.array(Photo), nextCursor: z.string().nullable() }).meta({ id: "PhotoList" });
export type PhotoList = z.infer<typeof PhotoList>;

export const PhotoEdit = z
	.object({
		caption: z.string().trim().max(500).nullable().optional(),
		shotBy: z.string().trim().max(120).nullable().optional(),
		/** When the file says nothing, or says it wrong. */
		takenAt: z.iso.datetime({ offset: true }).nullable().optional(),
		/**
		 * The crop tool (A41): quarter turns, then straighten (degrees), then the crop (fractions of what is left).
		 * `copy` (the default) writes `<name>-edited.<ext>` beside it and answers with the copy; `replace` rewrites the
		 * file and keeps the original under `.yard/photos/originals/`.
		 */
		crop: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().gt(0).max(1), h: z.number().gt(0).max(1) }).nullable().optional(),
		rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
		straighten: z.number().min(-45).max(45).optional(),
		save_as: z.enum(["copy", "replace"]).optional(),
	})
	.meta({ id: "PhotoEdit" });
export type PhotoEdit = z.infer<typeof PhotoEdit>;

export const PhotoFavourite = z.object({ favourite: z.boolean() }).meta({ id: "PhotoFavourite" });

export const PhotoScanResult = z.object({ indexed: z.number().int(), unchanged: z.number().int(), gone: z.number().int(), truncated: z.boolean() }).meta({ id: "PhotoScanResult" });
export type PhotoScanResult = z.infer<typeof PhotoScanResult>;

export const Album = z
	.object({
		/** The album's object. */
		id: z.string(),
		projectId: z.string(),
		title: z.string(),
		path: z.string().nullable(),
		coverPhotoId: z.string().nullable(),
		smartQuery: SmartQuery.nullable(),
		sharedGroupId: z.string().nullable(),
		/** How many photos it lists (a smart collection: 0, it has a query instead). */
		count: z.number().int(),
		deleted: z.boolean(),
		updatedAt: z.string(),
	})
	.meta({ id: "Album" });
export type Album = z.infer<typeof Album>;

export const AlbumList = z.object({ albums: z.array(Album) }).meta({ id: "AlbumList" });
export type AlbumList = z.infer<typeof AlbumList>;

export const AlbumCreate = z
	.object({
		title: z.string().trim().min(1).max(200),
		/** A smart collection: what it shows, instead of a list. */
		smartQuery: SmartQuery.optional(),
		madeBy: z
			.string()
			.regex(/^[A-Za-z][A-Za-z0-9]{0,9}-[1-9][0-9]{0,8}$/)
			.optional(),
	})
	.meta({ id: "AlbumCreate" });

export const AlbumPatch = z.object({ coverPhotoId: z.string().nullable().optional(), smartQuery: SmartQuery.nullable().optional() }).meta({ id: "AlbumPatch" });

/** Shared with a group of people, or no longer (`null`). */
export const AlbumShare = z.object({ groupId: z.string().min(1).max(64).nullable() }).meta({ id: "AlbumShare" });

/** Photos added to an album (at its end, in this order) or taken out of it, by id; the files never move (A42). */
export const AlbumPhotosEdit = z
	.object({
		add: z.array(z.string()).max(500).default([]),
		remove: z.array(z.string()).max(500).default([]),
	})
	.meta({ id: "AlbumPhotosEdit" });
export type AlbumPhotosEdit = z.infer<typeof AlbumPhotosEdit>;

/** How long a photo stays in Recently deleted before its file goes to the project's trash and its row away (A42). */
export const PHOTO_TRASH_DAYS = 30;
