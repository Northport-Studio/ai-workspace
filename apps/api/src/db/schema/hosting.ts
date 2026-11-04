import { sql } from "drizzle-orm";
import { type AnyPgColumn, bigint, boolean, check, index, integer, pgTable, primaryKey, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { container } from "./agent.ts";
import { appEnvironment } from "./apps.ts";
import { user } from "./auth.ts";
import { repo } from "./github.ts";
import { org } from "./org.ts";
import { runner } from "./runner.ts";
import { workspace } from "./workspace.ts";

/**
 * A domain a runner's hosting serves apps under (docs/hosting.md, Domains). It serves only once verified: Yard saw
 * `_yard-verify.<domain> TXT "yard-verify=<token>"`, an instance admin vouched for it, or it was carried over
 * from before hosting was part of runners (it already served apps). Only one runner holds a verified domain; a pending claim blocks nobody.
 */
export const hostingDomain = pgTable(
	"hosting_domain",
	{
		id: id("hdm"),
		runnerId: text("runner_id")
			.notNull()
			.references(() => runner.id, { onDelete: "cascade" }),
		/** Lower case. */
		domain: text("domain").notNull(),
		/** What the TXT record must say; shown to the runner's admins. */
		token: text("token").notNull(),
		status: text("status", { enum: ["pending", "verified", "failed"] }).notNull().default("pending"),
		method: text("method", { enum: ["txt", "admin", "migrated"] }),
		verifiedAt: ts("verified_at"),
		lastCheckedAt: ts("last_checked_at"),
		lastError: text("last_error"),
		/** Daily checks that failed in a row while verified. */
		failedChecks: integer("failed_checks").notNull().default(0),
		/** A verified domain whose record went away keeps its routes until then. */
		graceUntil: ts("grace_until"),
		createdAt: createdAt(),
	},
	(t) => [
		index("hosting_domain_runner_idx").on(t.runnerId),
		uniqueIndex("hosting_domain_verified_uniq").on(sql`lower(${t.domain})`).where(sql`${t.status} = 'verified'`),
	],
);

/**
 * A free name on the public edge: `<label>.<edge domain>` for one public port of one app of one project (or of the
 * workspace itself). The label is stable for (project or workspace, repository, app, port), so a restart keeps the URL.
 */
export const publicHost = pgTable(
	"public_host",
	{
		id: id("phn"),
		/** One DNS label, at most 63 characters. */
		label: text("label").notNull().unique(),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		/** Set for a workspace's own app only (`containerId` null). */
		workspaceId: text("workspace_id").references(() => workspace.id, { onDelete: "cascade" }),
		/** Set for an app of one of the workspace's environments (with `workspaceId`). */
		environmentId: text("environment_id").references((): AnyPgColumn => appEnvironment.id, { onDelete: "cascade" }),
		/** The app port this label names; null for a published port's label. */
		repoId: text("repo_id").references(() => repo.id, { onDelete: "cascade" }),
		appName: text("app_name"),
		port: text("port"),
		/** Set when the label names a port published from a project's box (docs/previews.md, Publishing a port). */
		publishedPortId: text("published_port_id").references((): AnyPgColumn => publishedPort.id, { onDelete: "cascade" }),
		suspendedAt: ts("suspended_at"),
		suspendedReason: text("suspended_reason"),
		createdAt: createdAt(),
	},
	(t) => [
		index("public_host_org_idx").on(t.orgId),
		uniqueIndex("public_host_app_uniq").on(t.containerId, t.repoId, t.appName, t.port),
		uniqueIndex("public_host_workspace_app_uniq").on(t.workspaceId, t.repoId, t.appName, t.port).where(sql`${t.containerId} is null and ${t.environmentId} is null`),
		uniqueIndex("public_host_environment_app_uniq").on(t.environmentId, t.repoId, t.appName, t.port).where(sql`${t.environmentId} is not null`),
		uniqueIndex("public_host_published_port_uniq").on(t.publishedPortId),
		check("public_host_owner", sql`(${t.publishedPortId} is null) = (${t.repoId} is not null and ${t.appName} is not null and ${t.port} is not null)`),
	],
);

/**
 * A port of a project's box published on a hosting runner (docs/previews.md, Publishing a port): an address of its
 * own, `<label>.<domain>`, for the team or the public, served by the runner that holds the box straight into it.
 * One row per project and port, kept after unpublishing (`publishedAt` null) so the address comes back.
 */
export const publishedPort = pgTable(
	"published_port",
	{
		id: id("ppt"),
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		port: integer("port").notNull(),
		/** The runner that serves it: the one that holds the box. */
		runnerId: text("runner_id")
			.notNull()
			.references(() => runner.id, { onDelete: "cascade" }),
		/** One DNS label. */
		label: text("label").notNull(),
		/** One of the runner's verified domains, or the edge domain (`edge`). */
		domain: text("domain").notNull(),
		/** A name on the public edge: its label is also a `public_host` row. */
		edge: boolean("edge").notNull().default(false),
		/** `<label>.<domain>`, lower case. */
		host: text("host").notNull().unique(),
		visibility: text("visibility", { enum: ["team", "public"] }).notNull().default("team"),
		/** When it is unpublished by itself: the process ends, the box stops, or only by a person. */
		until: text("until", { enum: ["process", "box", "manual"] }).notNull().default("process"),
		/** The listening pid when it was published, for `until = process`. */
		pid: integer("pid"),
		command: text("command"),
		publishedBy: text("published_by").references(() => user.id, { onDelete: "set null" }),
		publishedAt: ts("published_at"),
		unpublishedAt: ts("unpublished_at"),
		unpublishedReason: text("unpublished_reason", { enum: ["by_person", "process_ended", "box_stopped", "project_closed", "hosting_off"] }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("published_port_container_port_uniq").on(t.containerId, t.port), index("published_port_runner_idx").on(t.runnerId)],
);

/** What an org's public names moved through the edge, per calendar month (UTC, `YYYY-MM`), from its `edge.usage` reports. */
export const edgeUsage = pgTable(
	"edge_usage",
	{
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		month: text("month").notNull(),
		bytes: bigint("bytes", { mode: "number" }).notNull().default(0),
		requests: bigint("requests", { mode: "number" }).notNull().default(0),
	},
	(t) => [primaryKey({ columns: [t.orgId, t.month] })],
);
