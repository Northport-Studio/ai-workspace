import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";
import { workspace } from "./project.ts";

/**
 * Status pages, incidents and postmortems (docs/public/features/status-pages.md),
 * ported from Internalize's status-pages, incidents and incident-ai modules.
 * A page belongs to a workspace, like the monitors it shows.
 */

export const statusPage = pgTable(
	"status_page",
	{
		id: id("stp"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** Unique across the instance: the page lives at `/status/<slug>`. */
		slug: text("slug").notNull().unique(),
		title: text("title").notNull(),
		description: text("description"),
		published: boolean("published").notNull().default(false),
		subscriptionsEnabled: boolean("subscriptions_enabled").notNull().default(false),
		/** A failing monitor of a component opens a draft incident (`draft`), a published one (`publish`), or nothing (`off`). */
		autoIncidentMode: text("auto_incident_mode", { enum: ["off", "draft", "publish"] }).notNull().default("draft"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [index("status_page_workspace_idx").on(t.workspaceId)],
);

/** A row on the page, grouping flows and cron monitors of the page's workspace. */
export const statusComponent = pgTable(
	"status_component",
	{
		id: id("stc"),
		pageId: text("page_id")
			.notNull()
			.references(() => statusPage.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		description: text("description"),
		position: integer("position").notNull().default(0),
		flowIds: jsonb("flow_ids").$type<string[]>().notNull().default([]),
		cronIds: jsonb("cron_ids").$type<string[]>().notNull().default([]),
		/** Automations (object ids) whose `health` block this component shows (A63). */
		automationIds: jsonb("automation_ids").$type<string[]>().notNull().default([]),
		createdAt: createdAt(),
	},
	(t) => [index("status_component_page_idx").on(t.pageId)],
);

export type IncidentStatus = "investigating" | "identified" | "monitoring" | "resolved";
export type IncidentImpact = "none" | "minor" | "major" | "critical";

export const incident = pgTable(
	"incident",
	{
		id: id("inc"),
		pageId: text("page_id")
			.notNull()
			.references(() => statusPage.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		title: text("title").notNull(),
		status: text("status", { enum: ["investigating", "identified", "monitoring", "resolved"] }).notNull().default("investigating"),
		impact: text("impact", { enum: ["none", "minor", "major", "critical"] }).notNull().default("minor"),
		componentIds: jsonb("component_ids").$type<string[]>().notNull().default([]),
		/** A draft is not on the public page until someone publishes it. */
		published: boolean("published").notNull().default(true),
		/** Opened by a failing monitor (auto-incidents) rather than a person. */
		autoCreated: boolean("auto_created").notNull().default(false),
		/** `flow:<id>` / `cron:<id>` of the monitors that opened or joined it. */
		autoMonitorKeys: jsonb("auto_monitor_keys").$type<string[]>().notNull().default([]),
		/** Recovery of every monitor proposes resolving it (a person confirms). */
		resolveProposedAt: ts("resolve_proposed_at"),
		humanEdited: boolean("human_edited").notNull().default(false),
		internalNote: text("internal_note"),
		startedAt: ts("started_at").notNull().defaultNow(),
		resolvedAt: ts("resolved_at"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [index("incident_page_idx").on(t.pageId, t.startedAt), index("incident_workspace_idx").on(t.workspaceId, t.startedAt)],
);

export const incidentUpdate = pgTable(
	"incident_update",
	{
		id: id("incu"),
		incidentId: text("incident_id")
			.notNull()
			.references(() => incident.id, { onDelete: "cascade" }),
		status: text("status", { enum: ["investigating", "identified", "monitoring", "resolved"] }).notNull(),
		body: text("body").notNull(),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("incident_update_incident_idx").on(t.incidentId, t.createdAt)],
);

export type PostmortemActionItem = { title: string; owner: string | null; dueDate: string | null; done: boolean };

export const incidentPostmortem = pgTable("incident_postmortem", {
	id: id("ipm"),
	incidentId: text("incident_id")
		.notNull()
		.unique()
		.references(() => incident.id, { onDelete: "cascade" }),
	summary: text("summary"),
	impact: text("impact"),
	rootCause: text("root_cause"),
	contributingFactors: text("contributing_factors"),
	resolution: text("resolution"),
	lessons: text("lessons"),
	actionItems: jsonb("action_items").$type<PostmortemActionItem[]>().notNull().default([]),
	/** Shown on the public incident page once a person publishes it. */
	published: boolean("published").notNull().default(false),
	updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
	createdAt: createdAt(),
	updatedAt: updatedAt(),
});

export const maintenanceWindow = pgTable(
	"maintenance_window",
	{
		id: id("mnt"),
		pageId: text("page_id")
			.notNull()
			.references(() => statusPage.id, { onDelete: "cascade" }),
		componentIds: jsonb("component_ids").$type<string[]>().notNull().default([]),
		title: text("title").notNull(),
		body: text("body"),
		startsAt: ts("starts_at").notNull(),
		endsAt: ts("ends_at").notNull(),
		/** Set by the status worker once subscribers were told it started / ended. */
		notifiedStartAt: ts("notified_start_at"),
		notifiedEndAt: ts("notified_end_at"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [index("maintenance_window_page_idx").on(t.pageId, t.startsAt)],
);

/** Email subscribers of a page, double opt-in. Tokens are stored as SHA-256 hashes. */
export const statusSubscriber = pgTable(
	"status_subscriber",
	{
		id: id("ssub"),
		pageId: text("page_id")
			.notNull()
			.references(() => statusPage.id, { onDelete: "cascade" }),
		/** Lowercased. */
		email: text("email").notNull(),
		confirmTokenHash: text("confirm_token_hash").unique(),
		unsubscribeTokenHash: text("unsubscribe_token_hash").notNull().unique(),
		confirmedAt: ts("confirmed_at"),
		confirmSentAt: ts("confirm_sent_at"),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex("status_subscriber_page_email_uniq").on(t.pageId, t.email)],
);

/**
 * One thing subscribers are told about (an incident update, a maintenance start or end), queued for the status
 * worker. `sourceKey` makes it happen once (`incident-update:<id>`, `maintenance-start:<id>`).
 */
export const statusNotification = pgTable(
	"status_notification",
	{
		id: id("snev"),
		pageId: text("page_id")
			.notNull()
			.references(() => statusPage.id, { onDelete: "cascade" }),
		sourceKey: text("source_key").notNull(),
		kind: text("kind", { enum: ["incident", "maintenance"] }).notNull(),
		subject: text("subject").notNull(),
		title: text("title").notNull(),
		body: text("body").notNull(),
		/** Public URL the email links to. */
		href: text("href").notNull(),
		state: text("state", { enum: ["queued", "sending", "done"] }).notNull().default("queued"),
		/** The last subscriber (by id) mailed, so a worker that stopped half way goes on from there. */
		cursor: text("cursor"),
		sent: integer("sent").notNull().default(0),
		failed: integer("failed").notNull().default(0),
		createdAt: createdAt(),
		doneAt: ts("done_at"),
	},
	(t) => [uniqueIndex("status_notification_source_uniq").on(t.pageId, t.sourceKey), index("status_notification_state_idx").on(t.state, t.createdAt)],
);

export type EvidenceItem = { id: string; sourceType: string; sourceId: string; occurredAt: string; title: string; detail: unknown };

/** What an AI draft was written from: runs, step results, pings, alerts and updates in the incident's time range, secrets masked. */
export const incidentEvidence = pgTable(
	"incident_evidence",
	{
		id: id("iev"),
		incidentId: text("incident_id")
			.notNull()
			.references(() => incident.id, { onDelete: "cascade" }),
		contentHash: text("content_hash").notNull(),
		items: jsonb("items").$type<EvidenceItem[]>().notNull(),
		createdAt: createdAt(),
	},
	(t) => [index("incident_evidence_incident_idx").on(t.incidentId, t.createdAt)],
);

/**
 * A brief or postmortem a model drafted from evidence, through a one-shot turn on the requester's own agent
 * account. pending → ready / error → reviewed → applied: nothing reaches the postmortem until a person applies it.
 */
export const incidentDraft = pgTable(
	"incident_draft",
	{
		id: id("idrf"),
		incidentId: text("incident_id")
			.notNull()
			.references(() => incident.id, { onDelete: "cascade" }),
		evidenceId: text("evidence_id")
			.notNull()
			.references(() => incidentEvidence.id, { onDelete: "cascade" }),
		/** `update`: a public update message (and next status) from the health blocks' states; Accept posts it. */
		kind: text("kind", { enum: ["brief", "postmortem", "update"] }).notNull(),
		/** `discarded`: a person threw the draft away. */
		status: text("status", { enum: ["pending", "ready", "error", "reviewed", "applied", "discarded"] }).notNull().default("pending"),
		/** The validated draft (claims with citations; observations apart from hypotheses). */
		draft: jsonb("draft"),
		/** Claims dropped because they cited no valid evidence. */
		dropped: integer("dropped").notNull().default(0),
		error: text("error"),
		agent: text("agent"),
		model: text("model"),
		requestedBy: text("requested_by").references(() => user.id, { onDelete: "set null" }),
		reviewedBy: text("reviewed_by").references(() => user.id, { onDelete: "set null" }),
		reviewedAt: ts("reviewed_at"),
		createdAt: createdAt(),
	},
	(t) => [index("incident_draft_incident_idx").on(t.incidentId, t.createdAt)],
);
