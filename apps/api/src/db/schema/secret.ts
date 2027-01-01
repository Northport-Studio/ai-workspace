import { index, integer, pgTable, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { org } from "./org.ts";
import { project } from "./project.ts";
import { user } from "./auth.ts";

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

/**
 * A secret as people name it (`STRIPE_KEY`), pointing at the sealed row that holds its value (plan D, DM38). Only a
 * view: the sealed row (`secret` or `sealed_secret`, found by scope, owner and name) is never rewritten or moved,
 * because its name is bound into its AAD. Filled by the `secret-names` job from `action-secret:`, `app-env:` and
 * `monitor-env:` rows.
 */
export const secretName = pgTable(
	"secret_name",
	{
		id: id("snm"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		projectId: text("project_id").references(() => project.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		sealedScope: text("sealed_scope", { enum: ["user", "org", "instance"] }).notNull(),
		sealedOwner: text("sealed_owner").notNull(),
		sealedName: text("sealed_name").notNull(),
		visibility: text("visibility", { enum: ["owners", "members"] }).notNull().default("owners"),
		requestedByAgentId: text("requested_by_agent_id"),
		requestedAt: ts("requested_at"),
		useCount: integer("use_count").notNull().default(0),
		lastUsedAt: ts("last_used_at"),
		/** Who named it: with org admins, the only one who sees an `owners` name (plan O, O23). Null: made by a job or before this column. */
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [unique("secret_name_org_project_name").on(t.orgId, t.projectId, t.name).nullsNotDistinct(), index("secret_name_sealed_idx").on(t.sealedScope, t.sealedOwner, t.sealedName)],
);
