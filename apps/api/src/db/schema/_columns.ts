import { type IdPrefix, newId } from "@horus/shared";
import { text, timestamp } from "drizzle-orm/pg-core";

/** Text primary key with a prefixed random default. */
export const id = (prefix: IdPrefix) =>
	text("id")
		.primaryKey()
		.$defaultFn(() => newId(prefix));

export const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const updatedAt = () =>
	timestamp("updated_at", { withTimezone: true })
		.notNull()
		.defaultNow()
		.$onUpdateFn(() => new Date());

export const ts = (name: string) => timestamp(name, { withTimezone: true });
