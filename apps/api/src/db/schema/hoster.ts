import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";

/**
 * A hoster: the daemon that serves builds and preview environments under a
 * wildcard domain (docs/hoster.md). Enrolled like a runner, with its own
 * token and device pin; it never sees workspace files.
 */
export const hoster = pgTable(
	"hoster",
	{
		id: id("hst"),
		/** `official` hosters serve every org; `org` hosters belong to one. */
		scope: text("scope", { enum: ["official", "org"] }).notNull(),
		orgId: text("org_id").references(() => org.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		/** sha256 of the hoster token; the token is shown once at creation. */
		tokenHash: text("token_hash").notNull().unique(),
		/** What the hoster said in its last hello. */
		domain: text("domain"),
		tlsMode: text("tls_mode"),
		version: text("version"),
		capabilities: jsonb("capabilities").$type<{ maxApps: number; buildCpus: number; memoryMb: number; os: string; arch: string; hostname: string }>(),
		lastSeenAt: ts("last_seen_at"),
		devicePublicKey: text("device_public_key"),
		deviceMachineIdHash: text("device_machine_id_hash"),
		deviceHostname: text("device_hostname"),
		devicePinnedAt: ts("device_pinned_at"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("hoster_org_idx").on(t.orgId), uniqueIndex("hoster_domain_uniq").on(sql`lower(${t.domain})`).where(sql`${t.domain} is not null`)],
);
