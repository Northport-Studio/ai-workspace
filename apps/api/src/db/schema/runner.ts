import { index, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { createdAt, id, ts } from "./_columns.ts";
import { org } from "./org.ts";
import { user } from "./auth.ts";

export const runner = pgTable(
	"runner",
	{
		id: id("rnr"),
		/** `official` runners are shared by every org; `org` runners belong to one. */
		scope: text("scope", { enum: ["official", "org"] }).notNull(),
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
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("runner_org_idx").on(t.orgId)],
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
