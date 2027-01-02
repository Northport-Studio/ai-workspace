import { sql } from "drizzle-orm";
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
		/** The project a workspace-home mod is kept for (plan D, DM42): derived from `home`/`home_id`, so it never drifts. */
		projectId: text("project_id").generatedAlwaysAs(sql`case when "home" = 'workspace' then "home_id" end`),
		files: jsonb("files").$type<Record<string, string>>().notNull(),
		rev: integer("rev").notNull().default(1),
		/** A copy of a By Yard mod: which one and the files of the version it is based on, for merging updates. */
		copiedFrom: text("copied_from"),
		baseVersion: text("base_version"),
		baseFiles: jsonb("base_files").$type<Record<string, string>>(),
		/** Installed from GitHub (step 2): the repo, the folder in it, the ref asked for and the commit read. */
		origin: jsonb("origin").$type<{ repo: string; path: string; ref: string; sha: string }>(),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [primaryKey({ columns: [t.orgId, t.modId] }), index("mod_source_project_idx").on(t.projectId)],
);

/**
 * A mod system's inbound webhook (step 2): the address `/hooks/<id>` a service posts to, how its signature is
 * checked, and how it has gone lately. The signing secret is in the secret store under `mod-hook:<id>`, never here.
 */
export const modWebhook = pgTable(
	"mod_webhook",
	{
		/** Random and unguessable: it is the address. */
		id: text("id").primaryKey(),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		modId: text("mod_id").notNull(),
		system: text("system").notNull(),
		/** Whose it is: the org, one workspace or one person. Runs act for whoever made it. */
		scope: text("scope", { enum: ["org", "workspace", "user"] }).notNull(),
		workspaceId: text("workspace_id"),
		/** The project it belongs to (DM42): `workspace_id` under its new name. */
		projectId: text("project_id").generatedAlwaysAs(sql`"workspace_id"`),
		verify: text("verify", { enum: ["hmac-sha256", "jira-jwt", "stripe-signature", "none"] }).notNull(),
		header: text("header"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		lastAt: ts("last_at"),
		failCount: integer("fail_count").notNull().default(0),
		lastError: text("last_error"),
		createdAt: createdAt(),
	},
	(t) => [index("mod_webhook_mod_idx").on(t.orgId, t.modId)],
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
		/** The project it was made in (DM42): `workspace_id` under its new name. */
		projectId: text("project_id").generatedAlwaysAs(sql`"workspace_id"`),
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
		/** An update from GitHub: the commit it brings, and the files there (the next update's merge base). */
		origin: jsonb("origin").$type<{ repo: string; path: string; ref: string; sha: string; files: Record<string, string> }>(),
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
		/**
		 * Keyed by the new model (DM42). `project_id`: a `workspace`-scope install's project (derived). `item_id`: a
		 * `project`-scope install (scope `project` is the old project, a container) by the item it became; the
		 * `mods-rekey` job fills older rows, new ones are written with it.
		 */
		projectId: text("project_id").generatedAlwaysAs(sql`case when "scope" = 'workspace' then "scope_id" end`),
		itemId: text("item_id"),
		source: text("source", { enum: ["byyard", "local", "github"] }).notNull(),
		version: text("version").notNull(),
		enabled: boolean("enabled").notNull().default(true),
		settings: jsonb("settings").$type<Record<string, unknown>>(),
		/**
		 * The core app a folded mod's install was handed to (plan O59; `@yard/shared/mod` FOLDED_MODS): items, automations,
		 * docs, prototypes, apps, runs or files. Set by `POST /orgs/{org}/mods/fold` (`lib/mods/fold.ts`), cleared by its
		 * undo; the row is kept so the core app's importer still reads the mod's `mod_kv`.
		 */
		foldedInto: text("folded_into"),
		installedBy: text("installed_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("mod_install_scope_idx").on(t.orgId, t.modId, t.scope, t.scopeId), index("mod_install_project_idx").on(t.projectId), index("mod_install_item_idx").on(t.itemId)],
);

/**
 * Where a switchable core feature (`@yard/shared/mod` FEATURES: insights, feedback, preview, research, photos) is on or off
 * (spec D5, Settings › Features). `org`: the whole org (`scope_id` is the org's id); `project`: one project
 * (`scope_id` is its id), which wins over the org's; `user`: one person's own switch (`scope_id` is the user's id),
 * which can only hide the feature for them. No row means on. Off hides the feature and keeps its data.
 * `migrated_from`: the `mod_install` row of the feature's old mod this was copied from (that row is kept).
 */
export const featureSwitch = pgTable(
	"feature_switch",
	{
		id: id("fts"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		feature: text("feature").notNull(),
		scope: text("scope", { enum: ["org", "project", "user"] }).notNull(),
		scopeId: text("scope_id").notNull(),
		enabled: boolean("enabled").notNull().default(true),
		settings: jsonb("settings").$type<Record<string, unknown>>(),
		migratedFrom: text("migrated_from"),
		updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("feature_switch_scope_idx").on(t.orgId, t.feature, t.scope, t.scopeId)],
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
		/** A `project`-scope value (the old project, a container) by the item it became (DM42); filled like `mod_install.item_id`. */
		itemId: text("item_id"),
		value: jsonb("value").notNull(),
		expiresAt: ts("expires_at"),
		updatedAt: updatedAt(),
	},
	(t) => [primaryKey({ columns: [t.orgId, t.modId, t.scope, t.scopeId, t.key] })],
);

/**
 * A person's yes to one run of a mod's action (an action that writes, or one with `ask` steps): issued by the API to
 * that person for that action, place and exact inputs (`argsHash`), good for a few minutes and used once. A run is
 * approved only by a row here, never by a flag in the request.
 */
export const modApproval = pgTable(
	"mod_approval",
	{
		id: id("mda"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id").notNull(),
		/** The project the run is for; "" when none. */
		projectId: text("project_id").notNull().default(""),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		action: text("action").notNull(),
		/** sha256 of the canonical JSON of the run's inputs (`with`). */
		argsHash: text("args_hash").notNull(),
		expiresAt: ts("expires_at").notNull(),
		usedAt: ts("used_at"),
		createdAt: createdAt(),
	},
	(t) => [index("mod_approval_user_idx").on(t.userId, t.expiresAt)],
);
