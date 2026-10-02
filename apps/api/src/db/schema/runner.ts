import { index, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import type { RunnerCapabilities } from "@horus/shared/protocol";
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
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("runner_org_idx").on(t.orgId)],
);
