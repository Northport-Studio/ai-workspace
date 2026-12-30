/**
 * `.ycanvas` bundles (default D4): the home's canvas is `.yard/canvas/main.ycanvas/` (each block's `<id>.json`,
 * `edges.json`, `settings.json`, moved there by layout v2); an item's is `canvas.ycanvas/` in its bundle. Its
 * `.meta/meta.json` (`yard/canvas@1`) names it. Blocks keep the canvas model (`../canvas/model.ts`).
 */
import { z } from "zod";
import { ObjectOrigin } from "./bundle.ts";

export const CANVAS_SCHEMA = "yard/canvas@1";

export const CanvasBundleMeta = z
	.object({
		schema: z.literal(CANVAS_SCHEMA),
		name: z.string().min(1).max(100),
		title: z.string().max(200).optional(),
		madeBy: ObjectOrigin.optional(),
	})
	.meta({ id: "yard/canvas@1" });
export type CanvasBundleMeta = z.infer<typeof CanvasBundleMeta>;
