import { boolean, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import type { Preferences } from "@yard/shared/contract";
import { updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";

/** Settings per account (`Preferences`): layout, files view, canvas and the default context. One row per person, made on the first change. */
export const userPreference = pgTable("user_preference", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	prefs: jsonb("prefs").$type<Preferences>().notNull().default({}),
	updatedAt: updatedAt(),
});

/**
 * Notification choices: one row per person, event and channel (`NotificationEvent` × `NotificationChannel`). A missing
 * row means the event's default; for email the old `user.email_*` switches are read as the fallback.
 */
export const notificationPref = pgTable(
	"notification_pref",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		event: text("event").notNull(),
		channel: text("channel", { enum: ["inbox", "email"] }).notNull(),
		enabled: boolean("enabled").notNull(),
		updatedAt: updatedAt(),
	},
	(t) => [primaryKey({ columns: [t.userId, t.event, t.channel] })],
);
