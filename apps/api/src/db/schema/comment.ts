import { index, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import type { CommentAnchor, CommentAttachmentDto } from "@yard/shared/contract";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";
import { workspaceAgent } from "./agent.ts";
import { workspace } from "./workspace.ts";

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
		anchor: jsonb("anchor").$type<CommentAnchor>().notNull(),
		resolvedAt: ts("resolved_at"),
		resolvedBy: text("resolved_by").references(() => user.id, { onDelete: "set null" }),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("comment_thread_workspace_idx").on(t.workspaceId)],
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
