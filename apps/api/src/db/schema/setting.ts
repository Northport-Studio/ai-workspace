import { jsonb, pgTable, text } from "drizzle-orm/pg-core";
import { updatedAt } from "./_columns.ts";

/** Instance-wide key/value settings. */
export const setting = pgTable("setting", {
	key: text("key").primaryKey(),
	value: jsonb("value").notNull(),
	updatedAt: updatedAt(),
});
