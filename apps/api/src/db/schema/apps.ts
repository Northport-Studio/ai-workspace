import type { AppSpec } from "@yard/shared/protocol";
import { sql } from "drizzle-orm";
import { boolean, index, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { container } from "./agent.ts";
import { user } from "./auth.ts";
import { repo } from "./github.ts";
import { org } from "./org.ts";
import { runner } from "./runner.ts";
import { workspace } from "./workspace.ts";

/**
 * One app of one repository, in one config layer (docs/hosting.md, Where
 * settings live): an org default, a workspace's (the source of truth), or a
 * project's (trying something on one branch). A lower layer replaces an app
 * of a higher one as a whole; `disabled` hides an inherited one.
 */
export const appConfig = pgTable(
	"app_config",
	{
		id: id("app"),
		scope: text("scope", { enum: ["org", "workspace", "container"] }).notNull(),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id").references(() => workspace.id, { onDelete: "cascade" }),
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		spec: jsonb("spec").$type<AppSpec>().notNull(),
		disabled: boolean("disabled").notNull().default(false),
		updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
		updatedAt: updatedAt(),
	},
	(t) => [
		// One row per layer owner, repository and name: the owner is the org, the workspace or the container.
		uniqueIndex("app_config_owner_uniq").on(t.scope, sql`coalesce(${t.containerId}, ${t.workspaceId}, ${t.orgId})`, t.repoId, t.name),
		index("app_config_workspace_idx").on(t.workspaceId),
		index("app_config_container_idx").on(t.containerId),
	],
);

/**
 * Env values a workspace or a project adds on top of an app's defaults.
 * Empty `repoId` / `appName`: every repository / every app. A secret's value
 * is sealed in `secret` (`app-env:<id>`), and `value` is null.
 */
export const appEnv = pgTable(
	"app_env",
	{
		id: id("aen"),
		scope: text("scope", { enum: ["workspace", "container"] }).notNull(),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		repoId: text("repo_id").references(() => repo.id, { onDelete: "cascade" }),
		appName: text("app_name"),
		name: text("name").notNull(),
		value: text("value"),
		secret: boolean("secret").notNull().default(false),
		updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
		updatedAt: updatedAt(),
	},
	(t) => [index("app_env_workspace_idx").on(t.workspaceId), index("app_env_container_idx").on(t.containerId)],
);

/** `kind`: under the runner's own domain, or a free name on the public edge (rows from before have none: `domain`). */
export type HostedUrl = { port: string; host: string; url: string; visibility: "team" | "public"; kind?: "domain" | "edge" };

/**
 * One app on a runner with hosting on: a project's (its preview, from its worktree), or the workspace's own
 * (`containerId` null and `workspaceId` set: run from the workspace's copy of the repository on its base branch).
 */
export const hostedInstance = pgTable(
	"hosted_instance",
	{
		id: id("hin"),
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		/** Set on a workspace's own instance only; a project's is reached through its container. */
		workspaceId: text("workspace_id").references(() => workspace.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		appName: text("app_name").notNull(),
		runnerId: text("runner_id")
			.notNull()
			.references(() => runner.id, { onDelete: "cascade" }),
		subdomain: text("subdomain").notNull(),
		state: text("state", { enum: ["pending", "fetching", "building", "starting", "running", "sleeping", "stopped", "error"] }).notNull().default("pending"),
		sourceSha: text("source_sha"),
		urls: jsonb("urls").$type<HostedUrl[]>().notNull().default([]),
		error: text("error"),
		startedBy: text("started_by").references(() => user.id, { onDelete: "set null" }),
		lastActivityAt: ts("last_activity_at"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [
		uniqueIndex("hosted_instance_app_uniq").on(t.containerId, t.repoId, t.appName),
		uniqueIndex("hosted_instance_workspace_app_uniq").on(t.workspaceId, t.repoId, t.appName).where(sql`${t.containerId} is null`),
		index("hosted_instance_runner_idx").on(t.runnerId),
	],
);

/** A database app's credentials, generated once per project (or once for the workspace's own instance); the value is sealed in `secret` (`app-db:<id>`). */
export const hostedDbCredential = pgTable(
	"hosted_db_credential",
	{
		id: id("hdc"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		/** Set for a workspace's own instance only. */
		workspaceId: text("workspace_id").references(() => workspace.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		appName: text("app_name").notNull(),
		createdAt: createdAt(),
	},
	(t) => [
		uniqueIndex("hosted_db_credential_uniq").on(t.containerId, t.repoId, t.appName),
		uniqueIndex("hosted_db_credential_workspace_uniq").on(t.workspaceId, t.repoId, t.appName).where(sql`${t.containerId} is null`),
	],
);
