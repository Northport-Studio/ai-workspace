import type { AppSpec } from "@yard/shared/protocol";
import { sql } from "drizzle-orm";
import { type AnyPgColumn, boolean, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { container } from "./agent.ts";
import { user } from "./auth.ts";
import { repo } from "./github.ts";
import { org } from "./org.ts";
import { runner } from "./machine.ts";
import { object } from "./object.ts";
import { workspace } from "./project.ts";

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
		scope: text("scope", { enum: ["workspace", "container", "environment"] }).notNull(),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		/** Set on a row of an environment's own layer (`scope` "environment"). */
		environmentId: text("environment_id").references((): AnyPgColumn => appEnvironment.id, { onDelete: "cascade" }),
		repoId: text("repo_id").references(() => repo.id, { onDelete: "cascade" }),
		appName: text("app_name"),
		name: text("name").notNull(),
		value: text("value"),
		secret: boolean("secret").notNull().default(false),
		updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
		updatedAt: updatedAt(),
	},
	(t) => [index("app_env_workspace_idx").on(t.workspaceId), index("app_env_container_idx").on(t.containerId), index("app_env_environment_idx").on(t.environmentId)],
);

/** `kind`: under the runner's own domain, or a free name on the public edge (rows from before have none: `domain`). */
export type HostedUrl = { port: string; host: string; url: string; visibility: "team" | "public" | "link"; kind?: "domain" | "edge" };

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
		/** Set on an instance of one of the workspace's environments (with `workspaceId`, no project). */
		environmentId: text("environment_id").references((): AnyPgColumn => appEnvironment.id, { onDelete: "cascade" }),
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
		uniqueIndex("hosted_instance_workspace_app_uniq").on(t.workspaceId, t.repoId, t.appName).where(sql`${t.containerId} is null and ${t.environmentId} is null`),
		uniqueIndex("hosted_instance_environment_app_uniq").on(t.environmentId, t.repoId, t.appName).where(sql`${t.environmentId} is not null`),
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
		/** Set for an environment's instance (with `workspaceId`). */
		environmentId: text("environment_id").references((): AnyPgColumn => appEnvironment.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		appName: text("app_name").notNull(),
		createdAt: createdAt(),
	},
	(t) => [
		uniqueIndex("hosted_db_credential_uniq").on(t.containerId, t.repoId, t.appName),
		uniqueIndex("hosted_db_credential_workspace_uniq").on(t.workspaceId, t.repoId, t.appName).where(sql`${t.containerId} is null and ${t.environmentId} is null`),
		uniqueIndex("hosted_db_credential_environment_uniq").on(t.environmentId, t.repoId, t.appName).where(sql`${t.environmentId} is not null`),
	],
);

/**
 * A named set of instances of a workspace's apps with no project behind it (docs/hosting.md, Environments): the same
 * apps as the workspace's own, from a branch chosen per repository, with addresses, network, data and env of its own.
 */
export const appEnvironment = pgTable(
	"app_environment",
	{
		id: id("apenv"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		/** `[a-z0-9-]{1,20}`, unique in the workspace: it goes in the addresses, `<app>-<slug>-<workspace>`. */
		slug: text("slug").notNull(),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("app_environment_slug_uniq").on(t.workspaceId, t.slug)],
);

/** Which branch an environment runs of one repository; no row (or a null branch) is the repository's base branch. */
export const appEnvironmentSource = pgTable(
	"app_environment_source",
	{
		environmentId: text("environment_id")
			.notNull()
			.references(() => appEnvironment.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		branch: text("branch"),
		/** The commit its apps were last packed from, to see the branch move; null before the first start. */
		headSha: text("head_sha"),
		/** When the branch was last found missing on the remote; null while it is there. */
		goneAt: ts("gone_at"),
	},
	(t) => [primaryKey({ columns: [t.environmentId, t.repoId] })],
);

export const APP_ACCESS = ["link", "org", "password"] as const;
export const APP_PERSISTENCE = ["keep", "reset_daily", "none"] as const;
export const APP_STATUSES = ["live", "deploying", "crashing", "waiting", "stopped"] as const;

/**
 * An app as an object (plan A67): the `.app` bundle's `app.yaml` mirrored for routing and the list, one row per
 * bundle. `legacy_app_config_id` ties it to the `app_config` it was made from while both are read.
 */
export const app = pgTable(
	"app",
	{
		objectId: text("object_id")
			.primaryKey()
			.references(() => object.id, { onDelete: "cascade" }),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		projectId: text("project_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		subdomain: text("subdomain").notNull(),
		access: text("access", { enum: APP_ACCESS }).notNull().default("link"),
		/** For `password` access; a hash, never the password. */
		passwordHash: text("password_hash"),
		persistence: text("persistence", { enum: APP_PERSISTENCE }).notNull().default("keep"),
		seedPath: text("seed_path"),
		stopAfterDays: integer("stop_after_days"),
		runsOn: text("runs_on").references(() => runner.id, { onDelete: "set null" }),
		buildRunId: text("build_run_id"),
		status: text("status", { enum: APP_STATUSES }).notNull().default("stopped"),
		/** Why it is crashing (the runner's last error), shown on the card; null when it is not. */
		error: text("error"),
		/** The commit it runs now, from the runner. */
		sourceSha: text("source_sha"),
		/** The last daily reset of a `reset_daily` app. */
		lastResetAt: ts("last_reset_at"),
		legacyAppConfigId: text("legacy_app_config_id").references((): AnyPgColumn => appConfig.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("app_subdomain_uniq").on(t.subdomain), uniqueIndex("app_legacy_config_uniq").on(t.legacyAppConfigId), index("app_project_idx").on(t.projectId)],
);

export const APP_DEPLOY_KINDS = ["deploy", "restart", "wake", "move", "reset"] as const;
export const APP_DEPLOY_STATUSES = ["running", "live", "failed"] as const;

/** One start of an app on a runner (plan A72, the Deploys log): who, where, from which commit, and how it ended. */
export const appDeploy = pgTable(
	"app_deploy",
	{
		id: id("adp"),
		appId: text("app_id")
			.notNull()
			.references(() => app.objectId, { onDelete: "cascade" }),
		kind: text("kind", { enum: APP_DEPLOY_KINDS }).notNull().default("deploy"),
		runnerId: text("runner_id").references(() => runner.id, { onDelete: "set null" }),
		status: text("status", { enum: APP_DEPLOY_STATUSES }).notNull().default("running"),
		sourceSha: text("source_sha"),
		error: text("error"),
		startedBy: text("started_by").references(() => user.id, { onDelete: "set null" }),
		startedAt: ts("started_at").notNull().defaultNow(),
		finishedAt: ts("finished_at"),
	},
	(t) => [index("app_deploy_app_idx").on(t.appId, t.startedAt)],
);

/** An app's uptime by the hour (plan A67): seconds it answered and how many checks there were. */
export const appUptimeBucket = pgTable(
	"app_uptime_bucket",
	{
		appId: text("app_id")
			.notNull()
			.references(() => app.objectId, { onDelete: "cascade" }),
		hour: ts("hour").notNull(),
		upSeconds: integer("up_seconds").notNull().default(0),
		checks: integer("checks").notNull().default(0),
	},
	(t) => [primaryKey({ columns: [t.appId, t.hour] })],
);
