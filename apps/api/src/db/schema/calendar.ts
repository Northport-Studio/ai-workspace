import { boolean, index, pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";
import { workspace } from "./project.ts";

/**
 * NOT IN USE: the calendar was removed (2027-01). The table and its rows are kept until a person approves a cleanup.
 *
 * A person's calendar entry. Private to its owner unless shared with the workspace (`visibility = workspace`).
 * Cycle key dates and task due dates are not entries: the calendar computes them. `source` and `external_id`
 * keep room for a Google Calendar sync, which is not built.
 */
export const calendarEntry = pgTable(
	"calendar_entry",
	{
		id: id("cal"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		ownerId: text("owner_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		title: text("title").notNull(),
		notes: text("notes"),
		startsAt: ts("starts_at").notNull(),
		endsAt: ts("ends_at").notNull(),
		allDay: boolean("all_day").notNull().default(false),
		visibility: text("visibility", { enum: ["private", "workspace"] })
			.notNull()
			.default("private"),
		source: text("source", { enum: ["yard", "google"] })
			.notNull()
			.default("yard"),
		externalId: text("external_id"),
		createdAt: createdAt(),
	},
	(t) => [index("calendar_entry_ws_starts_idx").on(t.workspaceId, t.startsAt), index("calendar_entry_owner_idx").on(t.ownerId)],
);
