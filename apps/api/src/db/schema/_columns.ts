import { type IdPrefix, newId } from "@yard/shared";
import type { AgentProvider, BuiltinProvider } from "@yard/shared/contract";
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

/** Who runs a turn (or holds an account): one of Yard's own agents, or a mod's agent (`mod:<mod>.<name>`). Text, so a mod's needs no migration. */
export const agentProvider = () => text("provider").$type<AgentProvider>();
/** Accounts, and the limits they report, are of Yard's own agents only: a mod's agent has no account. */
export const accountProvider = () => text("provider").$type<BuiltinProvider>();
