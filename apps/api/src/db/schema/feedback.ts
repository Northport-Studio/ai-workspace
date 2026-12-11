import type { FeedbackContext } from "@yard/shared/contract";
import { sql } from "drizzle-orm";
import { boolean, index, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { container, feedback } from "./agent.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";
import { workspace } from "./workspace.ts";

/** A project, a prototype block or a ticket (a task of the workspace) made from an entry, as stored on it. */
export interface FeedbackMade {
	kind: "project" | "prototype" | "task";
	id: string;
	title: string;
	sheetId?: string | null;
	byId: string;
	byName: string;
	at: string;
}

/**
 * A workspace's feedback (docs/public/features/feedback-inbox.md): its hosted form, and the entries that arrive
 * through the form, the API and, when an instance admin connects it, Yard's own in-app feedback (`feedback`).
 */

export const feedbackForm = pgTable("feedback_form", {
	id: id("fbf"),
	orgId: text("org_id")
		.notNull()
		.references(() => org.id, { onDelete: "cascade" }),
	/** One form per workspace. */
	workspaceId: text("workspace_id")
		.notNull()
		.unique()
		.references(() => workspace.id, { onDelete: "cascade" }),
	/** Unique across the instance: the form lives at `/feedback/<slug>`. */
	slug: text("slug").notNull().unique(),
	title: text("title").notNull(),
	description: text("description"),
	published: boolean("published").notNull().default(false),
	emailField: text("email_field", { enum: ["off", "optional", "required"] }).notNull().default("optional"),
	createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
	createdAt: createdAt(),
	updatedAt: updatedAt(),
});

export const feedbackEntry = pgTable(
	"feedback_entry",
	{
		id: id("fbe"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		source: text("source", { enum: ["form", "api", "yard", "project"] }).notNull(),
		kind: text("kind", { enum: ["feature", "bug", "other"] }).notNull(),
		title: text("title").notNull(),
		body: text("body").notNull(),
		/** As the sender gave them; for in-app feedback, the account's. */
		authorName: text("author_name"),
		authorEmail: text("author_email"),
		page: text("page"),
		status: text("status", { enum: ["new", "seen", "in_progress", "done"] }).notNull().default("new"),
		/** Who set the status and when; null for an entry nobody marked yet. The name is kept as it was then. */
		statusById: text("status_by_id").references(() => user.id, { onDelete: "set null" }),
		statusByName: text("status_by_name"),
		statusAt: ts("status_at"),
		/** Set when the status came from a project made from the entry (started: in progress; merged: done), not from a person's click. */
		statusProjectId: text("status_project_id"),
		archivedAt: ts("archived_at"),
		/** The in-app feedback this entry mirrors (`source: yard`); status and archiving are kept the same on both. */
		feedbackId: text("feedback_id").references(() => feedback.id, { onDelete: "set null" }),
		context: jsonb("context").$type<FeedbackContext>(),
		/** What was made from it, oldest first. Titles are as they were then; a project's is read fresh when it still exists. */
		made: jsonb("made").$type<FeedbackMade[]>().notNull().default([]),
		/** A follow-up (`source: project`): the project whose report named it, and its title when it closed (kept once it is deleted). */
		fromProjectId: text("from_project_id").references(() => container.id, { onDelete: "set null" }),
		fromProjectTitle: text("from_project_title"),
		createdAt: createdAt(),
	},
	(t) => [
		index("feedback_entry_workspace_idx").on(t.workspaceId, t.createdAt),
		uniqueIndex("feedback_entry_mirror_idx").on(t.workspaceId, t.feedbackId),
		// One entry per follow-up of a project, however often it is closed.
		uniqueIndex("feedback_entry_follow_up_idx").on(t.workspaceId, t.fromProjectId, t.title).where(sql`${t.source} = 'project'`),
	],
);
