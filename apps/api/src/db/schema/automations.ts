import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, unique } from "drizzle-orm/pg-core";
import type { FlowBundle, FlowTrigger } from "@yard/shared/contract";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { type AlertState, EMPTY_ALERT_STATE } from "./monitors.ts";
import { user } from "./auth.ts";
import { object } from "./object.ts";
import { org } from "./org.ts";
import { project } from "./project.ts";

/**
 * The automation index (plan A, A54; DM20): one row per `.yard/automations/<slug>.flow` bundle. The bundle (on the
 * runner) is the truth; this row is what the API needs without the runner: what triggers it and when it next runs, its
 * tokens, its button, and the ids of what it was before (an action, a health-check flow, a cron monitor) so old links,
 * webhooks and pings keep working until cut-over.
 */
export const automation = pgTable(
	"automation",
	{
		objectId: text("object_id")
			.primaryKey()
			.references(() => object.id, { onDelete: "cascade" }),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		projectId: text("project_id").references(() => project.id, { onDelete: "cascade" }),
		slug: text("slug").notNull(),
		kind: text("kind", { enum: ["workflow", "healthcheck", "heartbeat"] }).notNull().default("workflow"),
		enabled: boolean("enabled").notNull().default(true),
		/** Not live yet: someone is still editing it. */
		draft: boolean("draft").notNull().default(false),
		trigger: jsonb("trigger").$type<FlowTrigger[]>().notNull().default([]),
		/** The flow as last indexed (`flow.yaml`, parsed); what a bundle is written from until the runner holds it. */
		spec: jsonb("spec").$type<FlowBundle>().notNull(),
		nextRunAt: ts("next_run_at"),
		/** The machine it runs on, when pinned. */
		runsOn: text("runs_on"),
		ownerId: text("owner_id").references(() => user.id, { onDelete: "set null" }),
		webhookToken: text("webhook_token").unique(),
		pingToken: text("ping_token").unique(),
		button: jsonb("button").$type<FlowBundle["button"] | null>(),
		/** `act_…`, `flw_…`, `cmon_…` it was migrated from. */
		legacyIds: text("legacy_ids").array().notNull().default(sql`'{}'::text[]`),
		/** `.yard/automations/<slug>.flow`. */
		path: text("path").notNull(),
		/** `pending` until the runner wrote the bundle, then `written`; `failed` keeps its reason, `written` what is wrong with the `flow.yaml` there (a line each). */
		bundleState: text("bundle_state", { enum: ["pending", "written", "failed"] }).notNull().default("pending"),
		bundleError: text("bundle_error"),
		bundleWrittenAt: ts("bundle_written_at"),
		/** What its last run's `health` block said (A62); null before a run on the merged engine. */
		lastHealth: text("last_health", { enum: ["up", "degraded", "down", "unknown"] }),
		lastRunAt: ts("last_run_at"),
		/** Fail streak and whether an alert is out, as a health-check flow's (`flow.alert_state`). */
		alertState: jsonb("alert_state").$type<AlertState>().notNull().default(EMPTY_ALERT_STATE),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [
		unique("automation_project_slug").on(t.projectId, t.slug),
		index("automation_org_idx").on(t.orgId),
		index("automation_next_run_idx").on(t.nextRunAt),
		index("automation_legacy_idx").using("gin", t.legacyIds),
	],
);

/**
 * One run of an automation on the merged engine (A55, runner `automations.run`). The outcomes are what the runner
 * returned, secrets already masked; a `waiting` run keeps them so it resumes after the approval, wait or agent turn.
 */
export const automationRun = pgTable(
	"automation_run",
	{
		id: id("atr"),
		objectId: text("object_id")
			.notNull()
			.references(() => automation.objectId, { onDelete: "cascade" }),
		projectId: text("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		status: text("status", { enum: ["running", "passed", "failed", "waiting", "stopped", "error"] }).notNull().default("running"),
		health: text("health", { enum: ["up", "degraded", "down", "unknown"] }),
		test: boolean("test").notNull().default(false),
		trigger: jsonb("trigger").$type<Record<string, unknown>>().notNull().default({}),
		inputs: jsonb("inputs").$type<Record<string, unknown>>().notNull().default({}),
		outcomes: jsonb("outcomes").$type<unknown[]>().notNull().default([]),
		/** What it waits for (`an approval`), while `waiting`. */
		waitingFor: text("waiting_for"),
		error: text("error"),
		startedBy: text("started_by").references(() => user.id, { onDelete: "set null" }),
		startedAt: ts("started_at").notNull().defaultNow(),
		finishedAt: ts("finished_at"),
	},
	(t) => [index("automation_run_object_idx").on(t.objectId, t.startedAt), index("automation_run_project_idx").on(t.projectId, t.startedAt)],
);

/** Each saved `flow.yaml` of an automation (its history, as an action's versions were). */
export const automationVersion = pgTable(
	"automation_version",
	{
		id: id("atv"),
		objectId: text("object_id")
			.notNull()
			.references(() => automation.objectId, { onDelete: "cascade" }),
		number: integer("number").notNull(),
		spec: jsonb("spec").$type<FlowBundle>().notNull(),
		/** The commit of the home repo it was saved in, when known. */
		commitSha: text("commit_sha"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [unique("automation_version_number").on(t.objectId, t.number)],
);

/**
 * The login vault (DM39): a site session (cookies, storage state) a flow's browser steps may use. The session itself is
 * a sealed secret named `login:<lgn_id>` the API cannot open; this row is what can be shown: the site, when it expires,
 * and whether it needs a person to sign in again. A `.flow` names it only by `lgn_…`.
 */
export const loginVaultEntry = pgTable(
	"login_vault_entry",
	{
		id: id("lgn"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		/** Null for one any of the org's projects may use. */
		projectId: text("project_id").references(() => project.id, { onDelete: "cascade" }),
		domain: text("domain").notNull(),
		label: text("label").notNull(),
		/** The sealed secret's name (`login:<id>`); its value never passes through here. */
		sealedName: text("sealed_name").notNull(),
		expiresAt: ts("expires_at"),
		/** Days a session is kept after its last use before it is dropped. */
		retainDays: integer("retain_days").notNull().default(90),
		lastLoginAt: ts("last_login_at"),
		state: text("state", { enum: ["ok", "expired", "needs_login"] }).notNull().default("needs_login"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [unique("login_vault_entry_org_label").on(t.orgId, t.projectId, t.label).nullsNotDistinct(), index("login_vault_entry_domain_idx").on(t.orgId, t.domain)],
);

/** Which automations use which login (from their steps' `logins`). */
export const loginVaultUse = pgTable(
	"login_vault_use",
	{
		entryId: text("entry_id")
			.notNull()
			.references(() => loginVaultEntry.id, { onDelete: "cascade" }),
		objectId: text("object_id")
			.notNull()
			.references(() => object.id, { onDelete: "cascade" }),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.entryId, t.objectId] }), index("login_vault_use_object_idx").on(t.objectId)],
);
