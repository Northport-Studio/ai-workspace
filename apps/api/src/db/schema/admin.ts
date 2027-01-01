import { doublePrecision, index, integer, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";

/** A pending claim of the first instance admin: a code printed to the API's console, bound to one person. */
export const adminClaim = pgTable("admin_claim", {
	id: id("adc"),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	codeHash: text("code_hash").notNull(),
	tries: integer("tries").notNull().default(0),
	expiresAt: ts("expires_at").notNull(),
	createdAt: createdAt(),
});

/** What an instance admin did. Payloads are redacted before they are stored. */
export const auditEvent = pgTable(
	"audit_event",
	{
		id: id("aud"),
		actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
		action: text("action").notNull(),
		targetKind: text("target_kind"),
		targetId: text("target_id"),
		payload: jsonb("payload").$type<Record<string, unknown>>(),
		ip: text("ip"),
		at: createdAt(),
	},
	(t) => [index("audit_event_at_idx").on(t.at)],
);

/** Every message the mailer handled: who, what kind, and whether it went out. Never the text (it holds codes and links). */
export const emailEvent = pgTable(
	"email_event",
	{
		id: id("eml"),
		to: text("to").notNull(),
		kind: text("kind").notNull(),
		subject: text("subject").notNull(),
		transport: text("transport").notNull(),
		status: text("status", { enum: ["sent", "failed", "logged"] }).notNull(),
		error: text("error"),
		at: createdAt(),
	},
	(t) => [index("email_event_at_idx").on(t.at)],
);

/** One finished agent turn's usage, as the agent CLI reported it. */
export const agentUsage = pgTable(
	"agent_usage",
	{
		id: id("usg"),
		orgId: text("org_id").notNull(),
		workspaceId: text("workspace_id").notNull(),
		userId: text("user_id"),
		chatId: text("chat_id"),
		provider: text("provider").notNull(),
		model: text("model"),
		/** `signin`: an account signed in through the CLI; `key`: an API key the person added. */
		accountKind: text("account_kind", { enum: ["signin", "key"] }).notNull(),
		/** The agent account the turn ran on (plan D, DM28): a month's spend against its cap is summed from this. Null for an agent without one. */
		accountId: text("account_id"),
		/** The named agent (`agent`) it ran as, once known (DM27). */
		agentId: text("agent_id"),
		inputTokens: integer("input_tokens").notNull().default(0),
		outputTokens: integer("output_tokens").notNull().default(0),
		/** Tokens read from and written to the provider's prompt cache (not in `inputTokens`). */
		cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
		cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
		costUsd: doublePrecision("cost_usd"),
		durationMs: integer("duration_ms").notNull(),
		ok: text("ok", { enum: ["ok", "error", "cancelled"] }).notNull(),
		at: createdAt(),
	},
	(t) => [index("agent_usage_at_idx").on(t.at), index("agent_usage_org_idx").on(t.orgId), index("agent_usage_account_idx").on(t.accountId, t.at)],
);
