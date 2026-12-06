import { boolean, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";

/**
 * Mods, step 1 (plan 03). By Yard mods ship in `mods/` and are read from disk; a local mod (made with AI, by hand or
 * copied from a By Yard one) keeps its folder here, versioned: `mod_source` is the current files, `mod_revision`
 * every approved change, `mod_draft` changes waiting for a person. `mod_install` says where a mod is on or off, and
 * `mod_kv` is each mod's key–value cache.
 */
export const modSource = pgTable(
	"mod_source",
	{
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		modId: text("mod_id").notNull(),
		/** Where the folder lives: the org's mods, a workspace's `.yard/mods/` or a person's own. */
		home: text("home", { enum: ["org", "workspace", "user"] }).notNull(),
		/** The workspace or user id for those homes; the org id for org mods. */
		homeId: text("home_id").notNull(),
		files: jsonb("files").$type<Record<string, string>>().notNull(),
		rev: integer("rev").notNull().default(1),
		/** A copy of a By Yard mod: which one and the files of the version it is based on, for merging updates. */
		copiedFrom: text("copied_from"),
		baseVersion: text("base_version"),
		baseFiles: jsonb("base_files").$type<Record<string, string>>(),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [primaryKey({ columns: [t.orgId, t.modId] })],
);

export const modRevision = pgTable(
	"mod_revision",
	{
		id: id("mdr"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		modId: text("mod_id").notNull(),
		rev: integer("rev").notNull(),
		files: jsonb("files").$type<Record<string, string>>().notNull(),
		message: text("message").notNull(),
		/** A user id or `agent:<name>`. */
		by: text("by"),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex("mod_revision_rev_idx").on(t.orgId, t.modId, t.rev)],
);

export const modDraft = pgTable(
	"mod_draft",
	{
		id: id("mdd"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		modId: text("mod_id").notNull(),
		/** The workspace the draft was made in, for its page and realtime. */
		workspaceId: text("workspace_id"),
		status: text("status", { enum: ["open", "refining", "approved", "rejected"] }).notNull().default("open"),
		summary: text("summary").notNull(),
		by: text("by"),
		/** The rev it was made on; 0 for a new mod. */
		baseRev: integer("base_rev").notNull(),
		/** Path → new text, or null to delete. */
		changes: jsonb("changes").$type<Record<string, string | null>>().notNull(),
		/** A new mod: where its folder goes. */
		home: text("home", { enum: ["org", "workspace", "user"] }),
		homeId: text("home_id"),
		feedback: text("feedback"),
		decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		decidedAt: ts("decided_at"),
	},
	(t) => [index("mod_draft_mod_idx").on(t.orgId, t.modId, t.status)],
);

export const modInstall = pgTable(
	"mod_install",
	{
		id: id("mdi"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		modId: text("mod_id").notNull(),
		scope: text("scope", { enum: ["org", "workspace", "project", "user"] }).notNull(),
		scopeId: text("scope_id").notNull(),
		source: text("source", { enum: ["byyard", "local", "github"] }).notNull(),
		version: text("version").notNull(),
		enabled: boolean("enabled").notNull().default(true),
		settings: jsonb("settings").$type<Record<string, unknown>>(),
		installedBy: text("installed_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("mod_install_scope_idx").on(t.orgId, t.modId, t.scope, t.scopeId)],
);

export const modKv = pgTable(
	"mod_kv",
	{
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		modId: text("mod_id").notNull(),
		scope: text("scope", { enum: ["member", "project", "org"] }).notNull(),
		scopeId: text("scope_id").notNull(),
		key: text("key").notNull(),
		value: jsonb("value").notNull(),
		expiresAt: ts("expires_at"),
		updatedAt: updatedAt(),
	},
	(t) => [primaryKey({ columns: [t.orgId, t.modId, t.scope, t.scopeId, t.key] })],
);
