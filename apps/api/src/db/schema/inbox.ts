import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { conversation } from "./conversation.ts";
import { item } from "./item.ts";
import { org } from "./org.ts";
import { project } from "./project.ts";

export const INBOX_SOURCES = ["agent", "mention", "comment", "review", "ci", "automation", "mail", "proposal", "conflict", "follow", "system"] as const;
export const INBOX_STATUSES = ["new", "waiting_us", "waiting_client", "done"] as const;
export const INBOX_AUDIENCES = ["person", "project", "org"] as const;
export const INBOX_REASONS = ["owner", "mentioned", "assigned", "subscribed", "rule", "recipient"] as const;
export const INBOX_MESSAGE_KINDS = ["mail_in", "mail_out", "event"] as const;
export const INBOX_SOURCE_KINDS = ["mail", "github_reviews", "ci", "automation"] as const;

/** An inline action a thread's source offers (approve a diff, answer, confirm a proposal, retry). */
export type InboxOfferRow = { id: string; kind: "approve_diff" | "answer" | "confirm_proposal" | "retry" | "open"; label: string; options?: string[]; ref?: string; doneAt?: string | null; doneBy?: string | null; result?: string | null };
/** Until when, or until what, a thread stays snoozed. */
export type SnoozeConditionRow = { kind: "item_done"; itemId: string } | { kind: "run_passed"; runId?: string; itemId?: string } | { kind: "reply_from"; userId?: string; address?: string };
export type MailAttachmentRow = { name: string; size: number; type: string; path: string | null; stored: boolean; linkedItemId?: string | null };
export type InboxRuleMatch = { senderDomain?: string; sender?: string; to?: string; source?: string; projectId?: string; subjectContains?: string; hasAttachment?: boolean };
export type InboxRuleActions = { fileIntoProject?: string; owner?: string; folder?: string; label?: string; replyDueHours?: number; markRead?: boolean; skipInbox?: boolean; email?: string };

/**
 * One inbox object (plan W, W27): a conversation with a source (an agent asking, a mention, a review, a client's mail),
 * shared by its audience; each person's copy is an `inbox_entry`. `source_ref` is the entity key it is about
 * (`run:…`, `item:…`, `mail:<message-id>`); `subject_key` dedupes and settles (today's `notification.subject`).
 */
export const inboxThread = pgTable(
	"inbox_thread",
	{
		id: id("inb"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		/** Filed into; null = the org. */
		projectId: text("project_id").references(() => project.id, { onDelete: "set null" }),
		source: text("source", { enum: INBOX_SOURCES }).notNull(),
		sourceRef: text("source_ref"),
		/** The inbox source (mail address) it came through, for replies. */
		sourceId: text("source_id").references((): AnyPgColumn => inboxSource.id, { onDelete: "set null" }),
		subject: text("subject").notNull(),
		/** First lines, for the list. */
		preview: text("preview").notNull().default(""),
		status: text("status", { enum: INBOX_STATUSES }).notNull().default("new"),
		ownerId: text("owner_id").references(() => user.id, { onDelete: "set null" }),
		aboutItemId: text("about_item_id").references(() => item.id, { onDelete: "set null" }),
		replyDueAt: ts("reply_due_at"),
		audience: text("audience", { enum: INBOX_AUDIENCES }).notNull().default("person"),
		offers: jsonb("offers").$type<InboxOfferRow[]>().notNull().default([]),
		/** Entity keys linked to the thread (items, docs, runs). */
		links: jsonb("links").$type<string[]>().notNull().default([]),
		labels: jsonb("labels").$type<string[]>().notNull().default([]),
		/** The internal chat (kind inbox), made on its first message. */
		conversationId: text("conversation_id").references((): AnyPgColumn => conversation.id, { onDelete: "set null" }),
		lastActivityAt: ts("last_activity_at").notNull().defaultNow(),
		settledAt: ts("settled_at"),
		subjectKey: text("subject_key"),
		/** Set on threads the `w-inbox` job made: the old row (`notification:<id>`, `thread:<id>`). */
		migratedFrom: text("migrated_from").unique("inbox_thread_migrated_from_unique"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [index("inbox_thread_org_idx").on(t.orgId, t.lastActivityAt), index("inbox_thread_project_idx").on(t.projectId), index("inbox_thread_source_ref_idx").on(t.orgId, t.sourceRef), index("inbox_thread_subject_key_idx").on(t.orgId, t.subjectKey)],
);

/** A person's or shared folder (`user_id` null = shared with the org). */
export const inboxFolder = pgTable(
	"inbox_folder",
	{
		id: id("ibf"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		position: integer("position").notNull().default(0),
		createdAt: createdAt(),
	},
	(t) => [index("inbox_folder_org_idx").on(t.orgId, t.userId)],
);

/** One person's copy of a thread: read, archived, snoozed, filed. */
export const inboxEntry = pgTable(
	"inbox_entry",
	{
		threadId: text("thread_id")
			.notNull()
			.references(() => inboxThread.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		readAt: ts("read_at"),
		archivedAt: ts("archived_at"),
		deletedAt: ts("deleted_at"),
		folderId: text("folder_id").references(() => inboxFolder.id, { onDelete: "set null" }),
		snoozedUntil: ts("snoozed_until"),
		snoozeCondition: jsonb("snooze_condition").$type<SnoozeConditionRow>(),
		reason: text("reason", { enum: INBOX_REASONS }).notNull().default("recipient"),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.threadId, t.userId] }), index("inbox_entry_user_idx").on(t.userId, t.archivedAt)],
);

/** An external message inside a thread (mail in or out), or one event line from its source. */
export const inboxMessage = pgTable(
	"inbox_message",
	{
		id: id("ibm"),
		threadId: text("thread_id")
			.notNull()
			.references(() => inboxThread.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: INBOX_MESSAGE_KINDS }).notNull(),
		fromAddr: text("from_addr"),
		fromName: text("from_name"),
		toAddrs: jsonb("to_addrs").$type<string[]>().notNull().default([]),
		ccAddrs: jsonb("cc_addrs").$type<string[]>().notNull().default([]),
		subject: text("subject"),
		/** RFC 5322 threading. */
		messageId: text("message_id"),
		inReplyTo: text("in_reply_to"),
		references: jsonb("references").$type<string[]>().notNull().default([]),
		bodyText: text("body_text").notNull().default(""),
		/** Sanitised when it arrived (no scripts, no remote images), at most 1 MB. */
		bodyHtmlSanitized: text("body_html_sanitized"),
		attachments: jsonb("attachments").$type<MailAttachmentRow[]>().notNull().default([]),
		event: jsonb("event").$type<Record<string, unknown>>(),
		scheduledSendAt: ts("scheduled_send_at"),
		sendCondition: jsonb("send_condition").$type<{ kind: "run_passed"; runId?: string; itemId?: string }>(),
		sentAt: ts("sent_at"),
		authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("inbox_message_thread_idx").on(t.threadId, t.createdAt), uniqueIndex("inbox_message_mid_unique").on(t.threadId, t.messageId).where(sql`${t.messageId} is not null`), index("inbox_message_mid_idx").on(t.messageId)],
);

/**
 * A configured source: a mail address (`<label>@<INBOUND_MAIL_DOMAIN>` or a forwarding target) whose provider posts
 * raw mail to `POST /v1/hooks/mail/<token>`; only the token's SHA-256 is kept.
 */
export const inboxSource = pgTable(
	"inbox_source",
	{
		id: id("ibs"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: INBOX_SOURCE_KINDS }).notNull(),
		name: text("name").notNull(),
		address: text("address").unique(),
		tokenHash: text("token_hash").unique(),
		/** Project new threads are filed into when no rule says otherwise. */
		projectId: text("project_id").references(() => project.id, { onDelete: "set null" }),
		config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
		enabled: boolean("enabled").notNull().default(true),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("inbox_source_org_idx").on(t.orgId)],
);

/** A when/then rule, in order. */
export const inboxRule = pgTable(
	"inbox_rule",
	{
		id: id("ibr"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		name: text("name").notNull().default(""),
		position: integer("position").notNull().default(0),
		match: jsonb("match").$type<InboxRuleMatch>().notNull().default({}),
		actions: jsonb("actions").$type<InboxRuleActions>().notNull().default({}),
		enabled: boolean("enabled").notNull().default(true),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("inbox_rule_org_idx").on(t.orgId, t.position)],
);
