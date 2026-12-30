import { type AnyPgColumn, date, index, integer, jsonb, pgTable, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_columns.ts";
import { agent, agentAccount, container } from "./agent.ts";
import { user } from "./auth.ts";
import { machine } from "./machine.ts";
import { cycle, task } from "./plan.ts";
import { project } from "./project.ts";

/** A versioned JSON part of an item (`{v:1, …}`): readers check `v` before they read the rest (plan D, DM3). */
export type ItemPart = { v: number } & Record<string, unknown>;

export const ITEM_KINDS = ["task", "goal", "investigation"] as const;
export const ITEM_AGENT_STATES = ["idle", "running", "awaiting_input", "error", "background"] as const;

/**
 * A piece of work in a project, numbered `KEY-n`: what was a container (a project page with worktrees and a chat) and
 * what was a task (a plan card), as one row (plan D, DM10/DM11). While the old tables are dual-written, `container_id`
 * and `task_id` link back to them; both go in DM44. `number` is the old task number when there was one, else the next
 * from `project.item_seq`.
 */
export const item = pgTable(
	"item",
	{
		id: id("itm"),
		projectId: text("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		number: integer("number").notNull(),
		kind: text("kind", { enum: ITEM_KINDS }).notNull().default("task"),
		title: text("title").notNull(),
		parentId: text("parent_id").references((): AnyPgColumn => item.id, { onDelete: "set null" }),
		/** Null: the status is derived from the item's state; else what a person set. */
		statusOverride: text("status_override", { enum: ["done", "dropped", "planned"] }),
		assigneeUserId: text("assignee_user_id").references(() => user.id, { onDelete: "set null" }),
		/** A named agent. */
		assigneeAgentId: text("assignee_agent_id").references(() => agent.id, { onDelete: "set null" }),
		accountId: text("account_id").references(() => agentAccount.id, { onDelete: "set null" }),
		priority: integer("priority"),
		milestoneId: text("milestone_id").references(() => cycle.id, { onDelete: "set null" }),
		dueOn: date("due_on"),
		/** The folder and branch stem, from the old `container.slug`. */
		slug: text("slug"),
		/** The bundle under the project home, e.g. `.yard/items/SHED-41.item`. */
		bundlePath: text("bundle_path"),
		containerId: text("container_id")
			.unique("item_container_id_unique")
			.references(() => container.id, { onDelete: "set null" }),
		taskId: text("task_id")
			.unique("item_task_id_unique")
			.references(() => task.id, { onDelete: "set null" }),
		agentState: text("agent_state", { enum: ITEM_AGENT_STATES }),
		lifecycle: jsonb("lifecycle").$type<ItemPart>(),
		plan: jsonb("plan").$type<ItemPart>(),
		progress: jsonb("progress").$type<ItemPart>(),
		report: jsonb("report").$type<ItemPart>(),
		links: jsonb("links").$type<ItemPart>(),
		needs: jsonb("needs").$type<ItemPart>(),
		review: jsonb("review").$type<ItemPart>(),
		/** The remote box the item runs on. */
		remoteMachineId: text("remote_machine_id").references(() => machine.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [unique("item_project_number").on(t.projectId, t.number), index("item_parent_idx").on(t.parentId)],
);
