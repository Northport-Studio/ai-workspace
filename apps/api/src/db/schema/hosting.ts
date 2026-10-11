import { sql } from "drizzle-orm";
import { bigint, index, integer, pgTable, primaryKey, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { container } from "./agent.ts";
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
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		appName: text("app_name").notNull(),
		port: text("port").notNull(),
		suspendedAt: ts("suspended_at"),
		suspendedReason: text("suspended_reason"),
		createdAt: createdAt(),
	},
	(t) => [
		index("public_host_org_idx").on(t.orgId),
		uniqueIndex("public_host_app_uniq").on(t.containerId, t.repoId, t.appName, t.port),
		uniqueIndex("public_host_workspace_app_uniq").on(t.workspaceId, t.repoId, t.appName, t.port).where(sql`${t.containerId} is null`),
	],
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
