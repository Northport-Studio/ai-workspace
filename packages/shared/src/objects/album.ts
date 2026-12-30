/**
 * `.yalbum` bundles (plan A §3.1): `.yard/photos/albums/<slug>.yalbum/album.json` (`yard/album@1`). Photos are never
 * moved into an album: any image or video in the project folder is a photo, and an album lists their paths, in order,
 * with a cover. A smart collection has a query instead of a list.
 */
import { z } from "zod";
import { ObjectOrigin } from "./bundle.ts";

export const ALBUM_SCHEMA = "yard/album@1";

/** A photo's path in the project folder: relative, never into `.yard/` (bundles and runtime state are not photos). */
export const PhotoPath = z
	.string()
	.min(1)
	.max(1000)
	.refine((p) => !p.startsWith("/") && !p.includes("\0") && !p.includes("\\") && p.split("/").every((part) => part !== "" && part !== "." && part !== ".."), "a relative path in the project")
	.refine((p) => !p.startsWith(".yard/"), "a photo is a file of the project, not of .yard/");

export const PhotoKind = z.enum(["photo", "video", "mockup"]);
export type PhotoKind = z.infer<typeof PhotoKind>;

/** What a smart collection shows: every field narrows it. */
export const SmartQuery = z
	.object({
		kind: PhotoKind.optional(),
		camera: z.string().max(120).optional(),
		hasComments: z.boolean().optional(),
		favourite: z.boolean().optional(),
		from: z.iso.datetime({ offset: true }).optional(),
		to: z.iso.datetime({ offset: true }).optional(),
		/** Only photos under this folder. */
		under: z.string().max(1000).optional(),
		q: z.string().max(200).optional(),
	})
	.meta({ id: "PhotoSmartQuery" });
export type SmartQuery = z.infer<typeof SmartQuery>;

export const AlbumBundle = z
	.object({
		schema: z.literal(ALBUM_SCHEMA),
		title: z.string().trim().min(1).max(200),
		description: z.string().max(2000).optional(),
		photos: z.array(z.object({ path: PhotoPath, caption: z.string().max(500).optional() })).max(10_000).default([]),
		cover: PhotoPath.nullable().optional(),
		/** `manual` keeps `photos` as listed. */
		order: z.enum(["manual", "taken", "added"]).default("manual"),
		smart: SmartQuery.nullable().optional(),
		madeBy: ObjectOrigin.optional(),
	})
	.superRefine((album, ctx) => {
		const seen = new Set<string>();
		album.photos.forEach((p, i) => {
			if (seen.has(p.path)) ctx.addIssue({ code: "custom", path: ["photos", i, "path"], message: `${p.path} is listed twice` });
			seen.add(p.path);
		});
	})
	.meta({ id: "yard/album@1" });
export type AlbumBundle = z.infer<typeof AlbumBundle>;
