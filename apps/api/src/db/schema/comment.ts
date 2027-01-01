import { index, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import type { CommentAnchor, CommentAttachmentDto } from "@yard/shared/contract";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";
import { workspaceAgent } from "./agent.ts";
import { object } from "./object.ts";
import { workspace } from "./project.ts";

/**
 * A comment thread on a canvas block or a passage of a spec or note. Kept in
 * Postgres, not in the canvas document: comments carry who may write them and
 * who is told, and are not part of the canvas's history.
 */
export const commentThread = pgTable(
	"comment_thread",
	{
		id: id("cth"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		containerId: text("container_id"),
		/** The object the thread is on (DM16): an item, a doc, a prototype, a file, a run, a message. */
		objectId: text("object_id").references(() => object.id, { onDelete: "set null" }),
		anchor: jsonb("anchor").$type<CommentAnchor>().notNull(),
		resolvedAt: ts("resolved_at"),
		resolvedBy: text("resolved_by").references(() => user.id, { onDelete: "set null" }),
		/** Resolved by a project's agent (`yard comments resolve`) rather than a person: the agent, and its name as it was then. */
		resolvedByAgentId: text("resolved_by_agent_id").references(() => workspaceAgent.id, { onDelete: "set null" }),
		resolvedByAgentName: text("resolved_by_agent_name"),
		/**
		 * Last sent to the project's agent ("Send to <agent>"): when, by whom, the agent's name as the chat named it, and
		 * the chat and queued message it went into (the message keeps that id once its turn starts).
		 */
		sentAt: ts("sent_at"),
		sentBy: text("sent_by").references(() => user.id, { onDelete: "set null" }),
		sentAgent: text("sent_agent"),
		sentChatId: text("sent_chat_id"),
		sentMessageId: text("sent_message_id"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("comment_thread_workspace_idx").on(t.workspaceId), index("comment_thread_object_idx").on(t.objectId)],
);

export const comment = pgTable(
	"comment",
	{
		id: id("cmt"),
		threadId: text("thread_id")
			.notNull()
			.references(() => commentThread.id, { onDelete: "cascade" }),
		userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
		/** Written by the workspace's reviewer ("Who reviews"), not a person: the agent, and its name as it was then. */
		agentId: text("agent_id").references(() => workspaceAgent.id, { onDelete: "set null" }),
		agentName: text("agent_name"),
		body: text("body").notNull(),
		/** Files, docs and blocks the comment attaches. */
		attachments: jsonb("attachments").$type<CommentAttachmentDto[]>().notNull().default([]),
		editedAt: ts("edited_at"),
		deletedAt: ts("deleted_at"),
		createdAt: createdAt(),
	},
	(t) => [index("comment_thread_idx").on(t.threadId)],
);

/** One person's reaction to a comment (`thumbs-up`, `eye`, …). */
export const commentReaction = pgTable(
	"comment_reaction",
	{
		commentId: text("comment_id")
			.notNull()
			.references(() => comment.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		reaction: text("reaction").notNull(),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.commentId, t.userId, t.reaction] })],
);

/** A person muted a comment thread: replies in it no longer reach their inbox. */
export const commentThreadMute = pgTable(
	"comment_thread_mute",
	{
		threadId: text("thread_id")
			.notNull()
			.references(() => commentThread.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.threadId, t.userId] })],
);
