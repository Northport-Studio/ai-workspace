/**
 * Importing items from a pasted sheet (plan O59: what plan's sprint-sheet import becomes once plan folds into Items).
 * `POST /projects/{project}/items/import`: a header row, then one item per row. Columns are matched by name:
 * `title` (or `name`, `summary`), `kind`, `priority`, `due` (`YYYY-MM-DD`), `assignee` (an email of someone in the org).
 */
import { z } from "zod";
import { ItemSummary } from "./items.ts";

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const ItemsImportCycle = z
	.object({ name: z.string().trim().min(1).max(120), startsOn: DateOnly, endsOn: DateOnly })
	.refine((c) => c.endsOn >= c.startsOn, { message: "The cycle ends before it starts", path: ["endsOn"] })
	.meta({ id: "ItemsImportCycle" });
export type ItemsImportCycle = z.infer<typeof ItemsImportCycle>;

export const ItemsImport = z
	.object({
		/** CSV or TSV, header row first; at most 500 rows. */
		text: z.string().min(1).max(200_000),
		/** A cycle to make for the imported items: each becomes one of its items (its milestone). */
		cycle: ItemsImportCycle.optional(),
	})
	.meta({ id: "ItemsImport" });
export type ItemsImport = z.infer<typeof ItemsImport>;

export const ItemsImportSkip = z.object({ line: z.number().int(), reason: z.string() }).meta({ id: "ItemsImportSkip" });
export type ItemsImportSkip = z.infer<typeof ItemsImportSkip>;

export const ItemsImportResult = z
	.object({
		created: z.array(ItemSummary),
		/** Rows not imported, by their line in the text (1 is the header). */
		skipped: z.array(ItemsImportSkip),
		/** The cycle made for them, when one was asked for. */
		cycleId: z.string().nullable(),
	})
	.meta({ id: "ItemsImportResult" });
export type ItemsImportResult = z.infer<typeof ItemsImportResult>;
