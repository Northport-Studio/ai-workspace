import { jsonb, pgTable, text } from "drizzle-orm/pg-core";
import type { Preferences } from "@yard/shared/contract";
import { updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";

/** Appearance settings per account (`Preferences`): layout, files view and canvas. One row per person, made on the first change. */
export const userPreference = pgTable("user_preference", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	prefs: jsonb("prefs").$type<Preferences>().notNull().default({}),
	updatedAt: updatedAt(),
});
