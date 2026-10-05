import { boolean, index, integer, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { createdAt, id, ts } from "./_columns.ts";
import { org } from "./org.ts";
import { user } from "./auth.ts";

export const runner = pgTable(
	"runner",
	{
		id: id("rnr"),
		/** `official` runners are shared by every org; `org` runners belong to one; `personal` runners belong to one person, in every org they are in. */
		scope: text("scope", { enum: ["official", "org", "personal"] }).notNull(),
		orgId: text("org_id").references(() => org.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		/** Official runners marked `pro` are only offered to paid plans. */
		tier: text("tier", { enum: ["standard", "pro"] }).notNull().default("standard"),
		/** sha256 of the runner token; the token is shown once at creation. */
		tokenHash: text("token_hash").notNull().unique(),
		capabilities: jsonb("capabilities").$type<RunnerCapabilities>(),
		version: text("version"),
		lastSeenAt: ts("last_seen_at"),
		/**
		 * Device pinning: the machine this runner is pinned to (its device key and the hash of key and machine id),
		 * set by its first device-proven connection, an admin's approval, or the first connection after a reset.
		 * Null: not pinned yet (a new runner, a reset, or a runner too old to prove a device).
		 */
		devicePublicKey: text("device_public_key"),
		deviceMachineIdHash: text("device_machine_id_hash"),
		deviceHostname: text("device_hostname"),
		deviceOs: text("device_os"),
		devicePinnedAt: ts("device_pinned_at"),
		/** Direct runner domains: the https origin browsers may reach this runner at, and whether it answered as this runner. */
		directUrl: text("direct_url"),
		directStatus: text("direct_status", { enum: ["unverified", "ok", "unreachable"] }),
		directCheckedAt: ts("direct_checked_at"),
		directError: text("direct_error"),
		/** Private content mode, as the runner itself reports it in `hello` (set on the machine, never here). */
		privateContent: boolean("private_content").notNull().default(false),
		/** A personal runner's owner: the only person who may place workspaces or run sign-ins on it. */
		ownerId: text("owner_id").references(() => user.id, { onDelete: "cascade" }),
		/** Personal runners: whether people other than the owner may edit (never own) the workspaces it hosts. */
		othersCanEdit: boolean("others_can_edit").notNull().default(false),
		/** How many agent turns the runner runs at once; null leaves it to the runner's own setting (`RUNNER_AGENT_CONCURRENCY`, 4 by default). */
		agentConcurrency: integer("agent_concurrency"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("runner_org_idx").on(t.orgId), index("runner_owner_idx").on(t.ownerId)],
);

/** A runner that connected from a machine other than the one it is pinned to, and what an admin decided. */
export const runnerDeviceChange = pgTable(
	"runner_device_change",
	{
		id: id("rdc"),
		runnerId: text("runner_id")
			.notNull()
			.references(() => runner.id, { onDelete: "cascade" }),
		publicKey: text("public_key").notNull(),
		machineIdHash: text("machine_id_hash").notNull(),
		hostname: text("hostname").notNull(),
		os: text("os").notNull(),
		arch: text("arch").notNull(),
		ip: text("ip"),
		firstSeenAt: createdAt(),
		lastSeenAt: ts("last_seen_at").notNull(),
		decision: text("decision", { enum: ["approved", "rejected"] }),
		decidedAt: ts("decided_at"),
		decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
	},
	(t) => [index("runner_device_change_runner_idx").on(t.runnerId)],
);

/** A ticket a browser takes to a runner's own domain: one use, one connection, checked with the API when used. */
export const directTicket = pgTable(
	"direct_ticket",
	{
		id: id("dtk"),
		runnerId: text("runner_id")
			.notNull()
			.references(() => runner.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id").notNull(),
		purpose: text("purpose", { enum: ["terminal", "file"] }).notNull(),
		expiresAt: ts("expires_at").notNull(),
		usedAt: ts("used_at"),
		createdAt: createdAt(),
	},
	(t) => [index("direct_ticket_expires_idx").on(t.expiresAt)],
);
