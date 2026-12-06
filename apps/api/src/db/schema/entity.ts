import { sql } from "drizzle-orm";
import { bigserial, index, integer, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { createdAt, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";
import { workspace } from "./workspace.ts";

/**
 * The entity store (docs/decisions/README.md, decision 27). Anything is an entity, and what it can do is its
 * components. Heavy kinds keep their own tables and show here through adapters (`lib/entities/adapters.ts`); new
 * kinds, a mod's above all, live only here.
 */
export const entity = pgTable(
	"entity",
	{
		/** `<kind>:ent_…`, which is also its entity key. */
		id: text("id").primaryKey(),
		kind: text("kind").notNull(),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		/** Null for what belongs to the whole organization (agents, computers, mods). */
		workspaceId: text("workspace_id").references(() => workspace.id, { onDelete: "cascade" }),
		ownerMod: text("owner_mod").notNull().default("core"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		deletedAt: ts("deleted_at"),
	},
	(t) => [index("entity_ws_kind_idx").on(t.workspaceId, t.kind, t.createdAt), index("entity_org_idx").on(t.orgId, t.kind)],
);

/** One component of an entity: its data, checked against the type's schema on every write. */
export const entityComponent = pgTable(
	"component",
	{
		entityId: text("entity_id")
			.notNull()
			.references(() => entity.id, { onDelete: "cascade" }),
		type: text("type").notNull(),
		data: jsonb("data").notNull(),
		/** Bumped on every write: a write that names an older version is refused (409). */
		version: integer("version").notNull().default(1),
		/** Null: whoever may open the entity. Otherwise only these people see it (personal data). */
		visibleTo: text("visible_to").array(),
		/** A user id, `agent:<name>` or `mod:<id>`. */
		updatedBy: text("updated_by"),
		updatedAt: updatedAt(),
	},
	(t) => [primaryKey({ columns: [t.entityId, t.type] }), index("component_type_idx").on(t.type)],
);

/** The component types as code and installed mods registered them, for Inspect and the docs. */
export const componentType = pgTable("component_type", {
	type: text("type").primaryKey(),
	schema: jsonb("schema").notNull(),
	ownerMod: text("owner_mod").notNull(),
	storage: text("storage").notNull().default("store"),
	indexed: text("indexed").array().notNull().default(sql`'{}'::text[]`),
	updatedAt: updatedAt(),
});

/** The event bus: written in the same transaction as the change, delivered in order to every system that reads it. */
export const eventOutbox = pgTable(
	"event_outbox",
	{
		id: bigserial("id", { mode: "number" }).primaryKey(),
		orgId: text("org_id").notNull(),
		workspaceId: text("workspace_id"),
		entityId: text("entity_id").notNull(),
		entityKind: text("entity_kind").notNull(),
		kind: text("kind", { enum: ["entity.created", "entity.deleted", "component.set", "component.removed", "action.run", "webhook.received"] }).notNull(),
		component: text("component"),
		/** The change, never a secret. */
		payload: jsonb("payload"),
		attempts: integer("attempts").notNull().default(0),
		lastError: text("last_error"),
		createdAt: createdAt(),
		deliveredAt: ts("delivered_at"),
		/** Given up on after too many failures: shown under the mod's Report broken. */
		deadAt: ts("dead_at"),
	},
	(t) => [index("event_outbox_pending_idx").on(t.id).where(sql`${t.deliveredAt} is null and ${t.deadAt} is null`)],
);
