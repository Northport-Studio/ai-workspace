import { integer, pgTable, text, unique } from "drizzle-orm/pg-core";
import { id, updatedAt } from "./_columns.ts";

/** Sealed values (AES-256-GCM). Ciphertext and nonce are base64. */
export const secret = pgTable(
	"secret",
	{
		id: id("sec"),
		scope: text("scope", { enum: ["user", "org", "instance"] }).notNull(),
		ownerId: text("owner_id").notNull(),
		name: text("name").notNull(),
		ciphertext: text("ciphertext").notNull(),
		nonce: text("nonce").notNull(),
		keyVersion: integer("key_version").notNull().default(1),
		updatedAt: updatedAt(),
	},
	(t) => [unique("secret_owner_name").on(t.scope, t.ownerId, t.name)],
);
