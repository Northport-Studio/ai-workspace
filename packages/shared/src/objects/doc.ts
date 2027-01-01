/**
 * `.ydoc` bundles: `index.md` (the page), `assets/`, and `.meta/meta.json` (`yard/doc@1`), which says which doc the
 * folder is (its id, kept from `.yard/docs.json`), its title, the sidebar folder it is filed in and where it came from.
 */
import { z } from "zod";
import { DocId } from "../canvas/model.ts";
import { ObjectOrigin } from "./bundle.ts";

export const DOC_SCHEMA = "yard/doc@1";

export const DocBundleMeta = z
	.object({
		schema: z.literal(DOC_SCHEMA),
		id: DocId,
		title: z.string().max(200),
		/** The sidebar folder it is filed in (`Design/Research`), when it is in one. */
		folder: z.string().max(300).nullable().optional(),
		/** "Made by KEY-n" (spec decision 2). */
		madeBy: ObjectOrigin.optional(),
		/** Archived: kept, left out of the lists of docs (`DocMeta.archived`). */
		archived: z.boolean().optional(),
		/** Where an archived doc went (`DocMeta.movedTo`). */
		movedTo: z.object({ id: DocId, projectId: z.string().min(1).max(64) }).optional(),
	})
	.meta({ id: "yard/doc@1" });
export type DocBundleMeta = z.infer<typeof DocBundleMeta>;
