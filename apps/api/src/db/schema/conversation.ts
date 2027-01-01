import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { agent, agentAccount, chat, container } from "./agent.ts";
import { user } from "./auth.ts";
import { inboxThread } from "./inbox.ts";
import { item } from "./item.ts";
import { org } from "./org.ts";
import { workspace } from "./project.ts";

/**
 * Messages between people, kept apart from agent chats (`chat` / `chat_message`, one person and an agent). A
 * conversation is a direct message, a channel, or a project's shared chat (one per project). Only its members read
 * it: the API, search (`visible_to`) and links (`registerLinkGuard`) all ask `conversation_member`.
 */
export const conversation = pgTable(
	"conversation",
	{
		id: id("cnv"),
		/** The org it belongs to (plan D, DM9): conversations are org-level. */
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		/**
		 * The project it was started in (kept as `workspace_id`, Q3). Still required: a DM merged across projects keeps
		 * its oldest one's. It becomes nullable for org-level conversations once the contract and the web take that.
		 */
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** `item` (an item's people conversation) and `inbox` (a thread's internal chat) are new in plan W (W34). */
		kind: text("kind", { enum: ["dm", "channel", "project", "item", "inbox"] }).notNull(),
		/**
		 * Who may read it beyond its members (W34): `members` only them; `project` anyone who can see the project;
		 * `org` every org member; `client_shared` also client guests of the project.
		 */
		visibility: text("visibility", { enum: ["members", "project", "org", "client_shared"] })
			.notNull()
			.default("members"),
		description: text("description"),
		/** Entity keys the channel is linked to. */
		linkedRefs: jsonb("linked_refs").$type<string[]>().notNull().default([]),
		/** Kind `item`. */
		itemId: text("item_id").references((): AnyPgColumn => item.id, { onDelete: "set null" }),
		/** Kind `inbox`. */
		inboxThreadId: text("inbox_thread_id").references((): AnyPgColumn => inboxThread.id, { onDelete: "cascade" }),
		/** Channels only. */
		name: text("name"),
		/** A project's shared chat: one per project. */
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		createdBy: text("created_by")
			.notNull()
			.references(() => user.id),
		createdAt: createdAt(),
		archivedAt: ts("archived_at"),
	},
	(t) => [index("conversation_ws_idx").on(t.workspaceId), index("conversation_org_idx").on(t.orgId, t.kind), uniqueIndex("conversation_container_unique").on(t.containerId).where(sql`${t.containerId} is not null`)],
);

/** Who is in a conversation, and how far they have read. */
export const conversationMember = pgTable(
	"conversation_member",
	{
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversation.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		lastReadSeq: integer("last_read_seq").notNull().default(0),
		muted: boolean("muted").notNull().default(false),
	},
	(t) => [primaryKey({ columns: [t.conversationId, t.userId] }), index("conversation_member_user_idx").on(t.userId)],
);

/**
 * An agent in a conversation (W34): a named agent on an account, added to a channel or the DM of a person with that
 * agent. Kept apart from `conversation_member` (whose key is a person) so read positions stay per person.
 */
export const conversationAgentMember = pgTable(
	"conversation_agent_member",
	{
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversation.id, { onDelete: "cascade" }),
		agentAccountId: text("agent_account_id")
			.notNull()
			.references(() => agentAccount.id, { onDelete: "cascade" }),
		agentId: text("agent_id").references(() => agent.id, { onDelete: "set null" }),
		addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.conversationId, t.agentAccountId] })],
);

/** One message: Markdown with the same `[[kind:target]](label)` references and `@` mentions as docs. */
export const conversationMessage = pgTable(
	"conversation_message",
	{
		id: id("cvm"),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversation.id, { onDelete: "cascade" }),
		/** Order within the conversation. */
		seq: integer("seq").notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id),
		body: text("body").notNull(),
		/** Workspace paths under `uploads/messages/<conversation id>/`. */
		attachments: jsonb("attachments").$type<string[]>().notNull().default([]),
		threadRootId: text("thread_root_id").references((): AnyPgColumn => conversationMessage.id, { onDelete: "cascade" }),
		alsoInChannel: boolean("also_in_channel").notNull().default(false),
		/** Set when an agent posted it; who asked is `user_id`. */
		agentTurnId: text("agent_turn_id"),
		/** An agent's message: which agent ("Claude"), and what it read for this answer. */
		agentMeta: jsonb("agent_meta").$type<{ label: string; provider: string; read: string[] }>(),
		/** The item an `@agent` message became (W34). */
		taskItemId: text("task_item_id").references((): AnyPgColumn => item.id, { onDelete: "set null" }),
		/** A run card shown under the message (the run index lands with the Runs app). */
		runId: text("run_id"),
		/** "Shared from Inbox": the entity key it was shared from. */
		sharedRef: text("shared_ref"),
		pinnedAt: ts("pinned_at"),
		editedAt: ts("edited_at"),
		deletedAt: ts("deleted_at"),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex("conversation_message_seq_unique").on(t.conversationId, t.seq), index("conversation_message_thread_idx").on(t.threadRootId)],
);

/** One person's reaction to a message. */
export const conversationReaction = pgTable(
	"conversation_reaction",
	{
		messageId: text("message_id")
			.notNull()
			.references(() => conversationMessage.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		emoji: text("emoji").notNull(),
	},
	(t) => [primaryKey({ columns: [t.messageId, t.userId, t.emoji] })],
);

/** Something an agent wants to do, waiting for a person: a card in the conversation. */
export const agentProposal = pgTable(
	"agent_proposal",
	{
		id: id("prp"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		messageId: text("message_id")
			.notNull()
			.references(() => conversationMessage.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: ["project", "task", "change", "calendar", "message"] }).notNull(),
		payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
		/** Earlier payloads, for the diff after each change. */
		history: jsonb("history").$type<Record<string, unknown>[]>().notNull().default([]),
		askedBy: text("asked_by")
			.notNull()
			.references(() => user.id),
		/** `change` only: the project's owner, who alone approves it. */
		decidedByRequired: text("decided_by_required").references(() => user.id),
		targetKey: text("target_key"),
		state: text("state", { enum: ["proposed", "confirmed", "applied", "declined", "cancelled", "expired"] })
			.notNull()
			.default("proposed"),
		chatId: text("chat_id").references(() => chat.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		decidedAt: ts("decided_at"),
	},
	(t) => [index("agent_proposal_message_idx").on(t.messageId)],
);

/** An owner's standing approval of someone's suggested changes to their project. */
export const approvalRule = pgTable(
	"approval_rule",
	{
		id: id("apr"),
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		ownerId: text("owner_id")
			.notNull()
			.references(() => user.id),
		forUserId: text("for_user_id")
			.notNull()
			.references(() => user.id),
		scope: text("scope", { enum: ["thread", "project", "once_per_thread"] }).notNull(),
		threadRootId: text("thread_root_id").references(() => conversationMessage.id, { onDelete: "cascade" }),
		createdAt: createdAt(),
		revokedAt: ts("revoked_at"),
	},
	(t) => [index("approval_rule_container_idx").on(t.containerId)],
);

/** What a person follows, and what they last saw of it. */
export const subscription = pgTable(
	"subscription",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		entityKey: text("entity_key").notNull(),
		/** The org it is in (plan D, DM9): the inbox is org-level. */
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		reason: text("reason", { enum: ["owner", "contributor", "mentioned", "subscribed"] }).notNull(),
		lastSeenAt: ts("last_seen_at"),
		muted: boolean("muted").notNull().default(false),
	},
	(t) => [primaryKey({ columns: [t.userId, t.entityKey] }), index("subscription_ws_idx").on(t.workspaceId, t.userId)],
);

/**
 * When a followed thing (a doc, task, cycle or project) last changed, and who changed it: it is unread for a
 * subscriber whose `subscription.last_seen_at` is older, unless they made the change themselves. `signature` says
 * what it was (a doc's text hash, a project's state): writing the same one again changes nothing.
 */
export const entityActivity = pgTable(
	"entity_activity",
	{
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		entityKey: text("entity_key").notNull(),
		changedAt: ts("changed_at").notNull(),
		changedBy: text("changed_by").references(() => user.id, { onDelete: "set null" }),
		signature: text("signature"),
	},
	(t) => [primaryKey({ columns: [t.workspaceId, t.entityKey] })],
);

/** A person's shared summary of their agent session on a project. */
export const chatSummary = pgTable("chat_summary", {
	chatId: text("chat_id")
		.primaryKey()
		.references(() => chat.id, { onDelete: "cascade" }),
	containerId: text("container_id")
		.notNull()
		.references(() => container.id, { onDelete: "cascade" }),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	summary: text("summary").notNull(),
	sharedAt: ts("shared_at").notNull(),
});
