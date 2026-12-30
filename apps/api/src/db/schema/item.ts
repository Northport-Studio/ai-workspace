import { type AnyPgColumn, boolean, date, index, integer, jsonb, pgTable, smallint, text, unique } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { agent, agentAccount, container } from "./agent.ts";
import { user } from "./auth.ts";
import { machine } from "./machine.ts";
import { org } from "./org.ts";
import { cycle, cycleGoal, task } from "./plan.ts";
import { project } from "./project.ts";

/** A versioned JSON part of an item (`{v:1, …}`): readers check `v` before they read the rest (plan D, DM3). */
export type ItemPart = { v: number } & Record<string, unknown>;

export const ITEM_KINDS = ["task", "goal", "investigation"] as const;
export const ITEM_AGENT_STATES = ["idle", "running", "awaiting_input", "error", "background", "queued"] as const;
/** What the item's own status was set to (sub-plan W 3.1): by agent events, or by a person moving it by hand. */
export const ITEM_STORED_STATUSES = ["planned", "queued", "working", "review", "done", "dropped"] as const;
/** The derived list group (`deriveItemStatus`, DM13), kept on the row so lists can filter and group in SQL. */
export const ITEM_DERIVED_STATUSES = ["needs_you", "agents_working", "queued", "planned", "done"] as const;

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
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		projectId: text("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		number: integer("number").notNull(),
		kind: text("kind", { enum: ITEM_KINDS }).notNull().default("task"),
		title: text("title").notNull(),
		parentId: text("parent_id").references((): AnyPgColumn => item.id, { onDelete: "set null" }),
		/** Null: the status is derived from the item's state; else what a person set. */
		statusOverride: text("status_override", { enum: ["done", "dropped", "planned"] }),
		/** The stored status (W 3.1): null until an agent event or a person sets it. */
		status: text("status", { enum: ITEM_STORED_STATUSES }),
		/** Who last moved the status by hand; null when the last move was an agent's. */
		statusSetBy: text("status_set_by").references(() => user.id, { onDelete: "set null" }),
		statusSetAt: ts("status_set_at"),
		/** When an agent event last moved (or tried to move) the status. */
		agentEventAt: ts("agent_event_at"),
		/** `deriveItemStatus` of the row, kept current by `refreshItemStatus` (DM13). */
		derivedStatus: text("derived_status", { enum: ITEM_DERIVED_STATUSES }).notNull().default("planned"),
		derivedReason: text("derived_reason"),
		/** The task's body (markdown). */
		body: text("body"),
		/** The container's instructions (its spec prompt). */
		instructions: text("instructions"),
		flow: text("flow", { enum: ["spec", "direct"] }),
		checkoutMode: text("checkout_mode", { enum: ["worktree", "direct"] }),
		/** No agent turn has run yet. */
		unstarted: boolean("unstarted").notNull().default(false),
		cycleGoalId: text("cycle_goal_id").references(() => cycleGoal.id, { onDelete: "set null" }),
		area: text("area"),
		plannedOn: date("planned_on"),
		effort: smallint("effort"),
		impact: smallint("impact"),
		/** Order within a plan column. */
		position: integer("position"),
		docId: text("doc_id"),
		repoIds: text("repo_ids").array(),
		/** The task's agent preference (`TaskAgent`, versioned). */
		agentPref: jsonb("agent_pref").$type<ItemPart>(),
		context: jsonb("context").$type<unknown[]>(),
		criteriaDone: integer("criteria_done").notNull().default(0),
		criteriaTotal: integer("criteria_total").notNull().default(0),
		additions: integer("additions").notNull().default(0),
		deletions: integer("deletions").notNull().default(0),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		startedBy: text("started_by").references(() => user.id, { onDelete: "set null" }),
		/** Set while the item is in the trash (its container being deleted, or merged into another item). */
		deletedAt: ts("deleted_at"),
		/** The old row an item was made from that has no column of its own: a goal (`gol_…`) or an investigation tab. */
		legacyId: text("legacy_id").unique("item_legacy_id_unique"),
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
	(t) => [unique("item_project_number").on(t.projectId, t.number), index("item_parent_idx").on(t.parentId), index("item_project_status_idx").on(t.projectId, t.derivedStatus), index("item_org_idx").on(t.orgId)],
);
