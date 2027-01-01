import { index, pgTable, primaryKey, smallint, text } from "drizzle-orm/pg-core";
import { createdAt, id } from "./_columns.ts";
import { user } from "./auth.ts";
import { item } from "./item.ts";
import { org } from "./org.ts";
import { project } from "./project.ts";

/**
 * A label people put on items ("Bug", "Remote runs", wave 18): the org's own (`project_id` null, offered in every
 * project) or one project's. `color` is Pane's label colour 1–10 (`--label-n`). Names are unique per scope, case
 * ignored (checked when written).
 */
export const label = pgTable(
	"label",
	{
		id: id("lbl"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		projectId: text("project_id").references(() => project.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		color: smallint("color").notNull().default(1),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("label_org_idx").on(t.orgId, t.projectId)],
);

/** A label on an item. */
export const itemLabel = pgTable(
	"item_label",
	{
		itemId: text("item_id")
			.notNull()
			.references(() => item.id, { onDelete: "cascade" }),
		labelId: text("label_id")
			.notNull()
			.references(() => label.id, { onDelete: "cascade" }),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.itemId, t.labelId] }), index("item_label_label_idx").on(t.labelId)],
);
