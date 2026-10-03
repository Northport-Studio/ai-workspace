import { jsonb, pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, ts } from "./_columns.ts";

/** A running API process (CLUSTER on): how to reach it, and when it last said it was alive. */
export const apiInstance = pgTable("api_instance", {
	id: text("id").primaryKey(),
	internalUrl: text("internal_url").notNull(),
	startedAt: createdAt(),
	heartbeatAt: ts("heartbeat_at").notNull(),
});

/** Which API process holds a runner's link: calls for that runner from other processes go there. */
export const runnerConnection = pgTable("runner_connection", {
	runnerId: text("runner_id").primaryKey(),
	instanceId: text("instance_id").notNull(),
	connectedAt: createdAt(),
});

/** A bus message too large for a NOTIFY payload, read by reference and deleted after a while. */
export const busPayload = pgTable("bus_payload", {
	id: text("id").primaryKey(),
	body: jsonb("body").notNull(),
	createdAt: createdAt(),
});
