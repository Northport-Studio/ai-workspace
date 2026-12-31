/**
 * The photo indexer on the runner (plan A38): `photos.scan` walks the project folder for images and videos and reads
 * each one's EXIF (`exiftool` in the box), `photos.thumb` makes a thumbnail (`vipsthumbnail` in the box) cached under
 * the runtime folder. The API keeps the `photo` rows (A37); the files are never moved or changed.
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";

const WorkspaceId = z.string().min(1).max(64);

/** In `RunnerCapabilities.features` when a runner has these methods. */
export const PHOTOS_FEATURE = "photos@1";
/** In `RunnerCapabilities.features` when a runner has `photos.edit` (A41). */
export const PHOTO_EDIT_FEATURE = "photo-edit@1";

export const PHOTO_SCAN_MAX = 20_000;
export const THUMB_SIZES = [256, 1024] as const;

export const PhotoEntry = z
	.object({
		path: z.string(),
		kind: z.enum(["photo", "video"]),
		sha256: z.string().regex(/^[0-9a-f]{64}$/),
		size: z.number().int(),
		mtimeMs: z.number(),
		takenAt: z.string().nullable(),
		width: z.number().int().nullable(),
		height: z.number().int().nullable(),
		durationMs: z.number().int().nullable(),
		shotBy: z.string().nullable(),
		/** The machine that first wrote the file (its sync history), else the runner that scanned it. Since 0.74.0. */
		source: z.string().max(64).nullable().optional(),
		exif: z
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
			.nullable(),
	})
	.meta({ id: "PhotoEntry" });
export type PhotoEntry = z.infer<typeof PhotoEntry>;

export const photoMethods = {
	/** Every image and video of the project folder (not `.yard/`, repos or worktrees), unchanged files from the cache. */
	"photos.scan": defineMethod(
		z.object({ workspaceId: WorkspaceId }),
		z.object({
			photos: z.array(PhotoEntry),
			truncated: z.boolean(),
			/** Which tools the box had: without exiftool there is no EXIF (dates fall back to the file's time). */
			tools: z.object({ exiftool: z.boolean() }),
		}),
	),
	/** A JPEG thumbnail of one photo, `size` pixels on its long side; made once and cached by content. */
	"photos.thumb": defineMethod(
		z.object({ workspaceId: WorkspaceId, path: z.string().min(1).max(1000), size: z.union([z.literal(256), z.literal(1024)]) }),
		z.object({ content: z.string(), mime: z.literal("image/jpeg"), cached: z.boolean() }),
	),
	/**
	 * Crop, turn and straighten one image (plan A41, `vips` in the box). `rotate` (quarter turns) comes first, then
	 * `straighten` (degrees, the canvas cut back to the largest upright rectangle of the same shape), then `crop`
	 * (fractions of what is left). A copy is written beside it as `<name>-edited.<ext>`; a replace keeps the original
	 * under `.yard/photos/originals/` first.
	 */
	"photos.edit": defineMethod(
		z.object({
			workspaceId: WorkspaceId,
			path: z.string().min(1).max(1000),
			rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
			straighten: z.number().min(-45).max(45),
			crop: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().gt(0).max(1), h: z.number().gt(0).max(1) }).nullable(),
			saveAs: z.enum(["copy", "replace"]),
		}),
		z.object({
			/** The file written: the copy, or the original's path. */
			path: z.string(),
			sha256: z.string().regex(/^[0-9a-f]{64}$/),
			size: z.number().int(),
			width: z.number().int().nullable(),
			height: z.number().int().nullable(),
			/** Where the original was kept (a replace), else null. */
			original: z.string().nullable(),
		}),
	),
} as const;
