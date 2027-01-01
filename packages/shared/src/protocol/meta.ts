/**
 * `.meta` mirrors on the runner link (DM23): the API serialises what the database holds about an item (its row, its
 * chat, its comments, its runs) and the runner writes it into the item bundle's `.meta/`, so a project folder copied
 * anywhere still carries its history. The database stays authoritative (A6, default D3): the runner never reads a
 * mirror back, and an edit made to one is overwritten (logged once).
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";

/** The most files one `meta.write` carries. */
export const META_WRITE_MAX_FILES = 2000;
/** The most bytes of one mirrored file. */
export const META_FILE_MAX_BYTES = 4 * 1024 * 1024;

/** A bundle directory relative to the home: `.yard/<kind dir>/<name>.<kind>` (`.yard/items/KEY-n.item`, …). */
export const MetaBundle = z
	.string()
	.max(200)
	.regex(/^\.yard\/(items|archive\/items|docs|prototypes|canvas|automations)\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(item|ydoc|yproto|ycanvas|flow)$/, "a bundle path")
	.refine((p) => !p.includes(".."), "a bundle path");

/** A file in a bundle's `.meta/`: one of the mirrors, or a run's own file. */
export const MetaFile = z.string().regex(/^(item\.json|chat\.jsonl|comments\.jsonl|state\.json|runs\/[A-Za-z0-9_-]{1,64}\.json)$/, "a .meta file name");

export const MetaWriteFile = z.object({ bundle: MetaBundle, file: MetaFile, data: z.string().max(META_FILE_MAX_BYTES) });
export type MetaWriteFile = z.infer<typeof MetaWriteFile>;

export const metaMethods = {
	/**
	 * Writes mirror files into bundles' `.meta/` on a layout v2 home (a v1 home: everything is skipped). Batched on
	 * the runner (written within 5 s); with `now` (or `replace`) the call returns once every file is on disk.
	 * `replace`: the bundles named get exactly these run files (`runs/*.json` not named are removed).
	 */
	"meta.write": defineMethod(
		z.object({ workspaceId: z.string().min(1).max(64), files: z.array(MetaWriteFile).max(META_WRITE_MAX_FILES), now: z.boolean().optional(), replace: z.boolean().optional(), createItems: z.boolean().optional() }),
		z.object({ written: z.number().int(), skipped: z.number().int() }),
	),
} as const;
