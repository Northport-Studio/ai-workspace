import type { ActionDiagnosis, ActionFileChange, ActionManifest, ActionOutputFile, ActionStepEvent, ActionTrigger } from "@yard/shared/contract";
import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { container } from "./agent.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";
import { runner } from "./runner.ts";
import { workspace } from "./workspace.ts";

/**
 * Actions (docs/public/features/actions.md): a workspace's repeatable scripts and workflows. The files live on the
 * runner in the workspace home (`actions/<slug>/`, a git repository); these rows keep what the API needs to list,
 * trigger, run and authorise them. Every table belongs to a workspace and every index starts with it.
 */

export const action = pgTable(
	"action",
	{
		id: id("act"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** Folder name under `actions/`. */
		slug: text("slug").notNull(),
		kind: text("kind", { enum: ["action", "workflow"] }).notNull(),
		title: text("title").notNull(),
		/** The applied version runs use; null while the action is only a draft. */
		currentVersionId: text("current_version_id"),
		toolName: text("tool_name").notNull(),
		toolEnabled: boolean("tool_enabled").notNull().default(false),
		toolDescription: text("tool_description").notNull().default(""),
		toolAccess: text("tool_access", { enum: ["all", "projects", "people"] }).notNull().default("all"),
		toolProjects: jsonb("tool_projects").$type<string[]>().notNull().default([]),
		/** Chats that were given this action by a drop: their agent may call it whatever `toolAccess` says. */
		toolChats: jsonb("tool_chats").$type<string[]>().notNull().default([]),
		/** The runner its runs start on while that one is online (chosen when it was described). */
		runnerId: text("runner_id").references(() => runner.id, { onDelete: "set null" }),
		pausedAt: ts("paused_at"),
		archivedAt: ts("archived_at"),
		/** Null: a draft nobody applied yet. */
		liveAt: ts("live_at"),
		/** The project whose agent drafted it. */
		containerId: text("container_id").references(() => container.id, { onDelete: "set null" }),
		/** The agent writing the draft ("Claude Code"). */
		draftBy: text("draft_by"),
		draftBranch: text("draft_branch"),
		chatId: text("chat_id"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("action_slug_uniq").on(t.workspaceId, t.slug), uniqueIndex("action_tool_name_uniq").on(t.workspaceId, t.toolName), index("action_workspace_idx").on(t.workspaceId)],
);

export const actionVersion = pgTable(
	"action_version",
	{
		id: id("acv"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		actionId: text("action_id")
			.notNull()
			.references(() => action.id, { onDelete: "cascade" }),
		/** v1, v2… once applied; null for a proposal. */
		number: integer("number"),
		status: text("status", { enum: ["proposed", "applied", "discarded"] }).notNull(),
		branch: text("branch").notNull(),
		commitSha: text("commit_sha").notNull(),
		/** The parsed `action.yaml` at that commit; null when it does not parse (`problems` says why). */
		manifest: jsonb("manifest").$type<ActionManifest | null>(),
		problems: jsonb("problems").$type<string[]>().notNull().default([]),
		summary: text("summary"),
		filesChanged: jsonb("files_changed").$type<ActionFileChange[]>().notNull().default([]),
		byUserId: text("by_user_id").references(() => user.id, { onDelete: "set null" }),
		byAgent: text("by_agent"),
		chatId: text("chat_id"),
		fromRunId: text("from_run_id"),
		testRunId: text("test_run_id"),
		appliedBy: text("applied_by").references(() => user.id, { onDelete: "set null" }),
		appliedAt: ts("applied_at"),
		createdAt: createdAt(),
	},
	(t) => [index("action_version_action_idx").on(t.workspaceId, t.actionId, t.createdAt), uniqueIndex("action_version_number_uniq").on(t.actionId, t.number)],
);

/** Derived from the current version's manifest whenever one is applied. */
export const actionTrigger = pgTable(
	"action_trigger",
	{
		id: id("acg"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		actionId: text("action_id")
			.notNull()
			.references(() => action.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: ["manual", "schedule", "tag", "files"] }).notNull(),
		config: jsonb("config").$type<ActionTrigger>().notNull(),
		nextRunAt: ts("next_run_at"),
		/** `tag`: the last tag handled. `files`: the newest file time handled (ISO). */
		lastSeen: text("last_seen"),
	},
	(t) => [index("action_trigger_workspace_idx").on(t.workspaceId, t.actionId), index("action_trigger_due_idx").on(t.kind, t.nextRunAt)],
);

export const actionRun = pgTable(
	"action_run",
	{
		id: id("acr"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		actionId: text("action_id")
			.notNull()
			.references(() => action.id, { onDelete: "cascade" }),
		versionId: text("version_id")
			.notNull()
			.references(() => actionVersion.id, { onDelete: "cascade" }),
		number: integer("number").notNull(),
		status: text("status", { enum: ["queued", "running", "waiting", "succeeded", "failed", "cancelled"] }).notNull(),
		waitingFor: text("waiting_for", { enum: ["approval", "person"] }),
		waitingLabel: text("waiting_label"),
		/** Index of the step it is at. */
		stepIndex: integer("step_index"),
		preview: boolean("preview").notNull().default(false),
		triggeredBy: text("triggered_by", { enum: ["manual", "form", "schedule", "tag", "files", "workflow", "agent", "cli"] }).notNull(),
		startedBy: text("started_by").references(() => user.id, { onDelete: "set null" }),
		callerContainerId: text("caller_container_id").references(() => container.id, { onDelete: "set null" }),
		callerChatId: text("caller_chat_id"),
		parentRunId: text("parent_run_id"),
		/** Copy files of this run before `fromStep` (Run again from here). */
		fromRunId: text("from_run_id"),
		fromStep: text("from_step"),
		skip: jsonb("skip").$type<string[]>().notNull().default([]),
		label: text("label"),
		inputs: jsonb("inputs").$type<Record<string, unknown>>().notNull(),
		outputs: jsonb("outputs").$type<ActionOutputFile[]>().notNull().default([]),
		/** The repositories the run read: as the manifest names it, its clone, the ref and the commit it used. */
		repos: jsonb("repos").$type<{ name: string; slug: string; ref: string; sha: string; error: string | null }[]>().notNull().default([]),
		error: text("error"),
		diagnosis: jsonb("diagnosis").$type<ActionDiagnosis | null>(),
		runnerId: text("runner_id").references(() => runner.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		startedAt: ts("started_at"),
		finishedAt: ts("finished_at"),
	},
	(t) => [
		uniqueIndex("action_run_number_uniq").on(t.actionId, t.number),
		index("action_run_workspace_idx").on(t.workspaceId, t.createdAt),
		index("action_run_status_idx").on(t.workspaceId, t.status),
	],
);

export const actionStepResult = pgTable(
	"action_step_result",
	{
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		runId: text("run_id")
			.notNull()
			.references(() => actionRun.id, { onDelete: "cascade" }),
		stepId: text("step_id").notNull(),
		index: integer("index").notNull(),
		status: text("status", { enum: ["pending", "running", "waiting", "passed", "failed", "skipped", "not_run"] }).notNull(),
		startedAt: ts("started_at"),
		durationMs: integer("duration_ms"),
		exitCode: integer("exit_code"),
		summary: text("summary"),
		events: jsonb("events").$type<ActionStepEvent[]>().notNull().default([]),
		/** The step's output, secrets masked by the runner; the last 256 KB. */
		log: text("log"),
		waitingLabel: text("waiting_label"),
		approvedBy: text("approved_by").references(() => user.id, { onDelete: "set null" }),
		childRunId: text("child_run_id"),
		outputs: jsonb("outputs").$type<ActionOutputFile[]>().notNull().default([]),
	},
	(t) => [uniqueIndex("action_step_result_uniq").on(t.runId, t.stepId), index("action_step_result_workspace_idx").on(t.workspaceId, t.runId)],
);

/** A secret's name and scope. Its value is sealed in `secret` (`action-secret:<id>`, org scope), never here. */
export const actionSecret = pgTable(
	"action_secret",
	{
		id: id("acs"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		scope: text("scope", { enum: ["workspace", "actions", "step"] }).notNull(),
		actionIds: jsonb("action_ids").$type<string[]>().notNull().default([]),
		/** `<action slug>/<step id>` for scope `step`. */
		stepRef: text("step_ref"),
		empty: boolean("empty").notNull().default(true),
		askedByChatId: text("asked_by_chat_id"),
		setBy: text("set_by").references(() => user.id, { onDelete: "set null" }),
		lastUsedAt: ts("last_used_at"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("action_secret_name_uniq").on(t.workspaceId, t.name, t.scope, t.stepRef), index("action_secret_workspace_idx").on(t.workspaceId)],
);

export const actionTool = pgTable(
	"action_tool",
	{
		id: id("acx"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		version: text("version"),
		/** `actions/.toolbox/<name>.sh` */
		installScript: text("install_script").notNull(),
		source: text("source"),
		cachedOn: jsonb("cached_on").$type<Record<string, { version: string | null; installedAt: string }>>().notNull().default({}),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex("action_toolbox_name_uniq").on(t.workspaceId, t.name)],
);

export const actionFolder = pgTable(
	"action_folder",
	{
		id: id("acf"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		path: text("path").notNull(),
		holds: text("holds"),
		keep: jsonb("keep").$type<{ lastN?: number; days?: number } | null>(),
		bytes: integer("bytes"),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex("action_folder_path_uniq").on(t.workspaceId, t.path)],
);

export const actionSettings = pgTable("action_settings", {
	workspaceId: text("workspace_id")
		.primaryKey()
		.references(() => workspace.id, { onDelete: "cascade" }),
	gitEnabled: boolean("git_enabled").notNull().default(false),
	remoteRepo: text("remote_repo"),
	branch: text("branch").notNull().default("main"),
	inbound: text("inbound", { enum: ["apply", "apply_after_review", "ignore"] }).notNull().default("apply_after_review"),
	runnerId: text("runner_id").references(() => runner.id, { onDelete: "set null" }),
	maxParallel: integer("max_parallel").notNull().default(3),
	keepRunsDays: integer("keep_runs_days").notNull().default(30),
	agentsMayEdit: boolean("agents_may_edit").notNull().default(true),
	notifyUserIds: jsonb("notify_user_ids").$type<string[]>().notNull().default([]),
	pushedAt: ts("pushed_at"),
	pushError: text("push_error"),
	updatedAt: updatedAt(),
});
