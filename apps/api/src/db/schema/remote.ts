import type { RemoteRunApproval } from "@yard/shared";
import { boolean, index, integer, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { chat, container } from "./agent.ts";
import { runner } from "./machine.ts";
import { workspace } from "./project.ts";

/** A file a remote run returned, as unpacked under the project's `.yard/remote/<run id>/`. */
export type RemoteRunArtifact = { path: string; size: number };

/** A command a project ran on another runner of its org (docs/runner.md → Remote runs). */
export const remoteRun = pgTable(
	"remote_run",
	{
		id: id("rrn"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		/** Where it ran; null once that runner is deleted. */
		runnerId: text("runner_id").references(() => runner.id, { onDelete: "set null" }),
		/** The runner's name when it ran, for the list after a rename or delete. */
		runnerName: text("runner_name").notNull(),
		/** `needKey` of the project's need when it started. */
		needKey: text("need_key").notNull(),
		command: text("command").notNull(),
		/** The trees of the worktrees it ran on (`repo:sha`, comma separated); empty for a probe. */
		sourceSha: text("source_sha").notNull().default(""),
		state: text("state", { enum: ["queued", "running", "passed", "failed", "cancelled", "error"] }).notNull().default("queued"),
		exitCode: integer("exit_code"),
		error: text("error"),
		/** The last lines of its output (at most `REMOTE_LOG_MAX_CHARS`), kept with the run. */
		log: text("log").notNull().default(""),
		/** How many log lines it produced in all (the box follows it by this count). */
		logLines: integer("log_lines").notNull().default(0),
		artifacts: jsonb("artifacts").$type<RemoteRunArtifact[]>(),
		/** PNGs copied to `.yard/screenshots/` (paths relative to the project directory). */
		screenshots: jsonb("screenshots").$type<string[]>(),
		probe: boolean("probe").notNull().default(false),
		startedBy: text("started_by").references(() => user.id, { onDelete: "set null" }),
		/** The permission prompt: what it showed and where the run stands with it. Null on runs from before it. */
		approval: jsonb("approval").$type<RemoteRunApproval>(),
		createdAt: createdAt(),
		finishedAt: ts("finished_at"),
	},
	(t) => [index("remote_run_container_idx").on(t.containerId, t.createdAt)],
);

/**
 * Every answer to a remote run's permission prompt (docs/runner.md → Remote runs, "Asking first"), kept as the
 * record of who let what run where. `project` and `computer` answers also stand for later runs (this project, or
 * every project of the workspace, on that runner) until `revokedAt`.
 */
export const remoteRunDecision = pgTable(
	"remote_run_decision",
	{
		id: id("rrd"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		runnerId: text("runner_id").references(() => runner.id, { onDelete: "set null" }),
		/** The runner's name then, for the record after a rename or delete. */
		runnerName: text("runner_name").notNull(),
		remoteRunId: text("remote_run_id").references(() => remoteRun.id, { onDelete: "set null" }),
		choice: text("choice", { enum: ["once", "project", "computer", "deny"] }).notNull(),
		via: text("via", { enum: ["web", "inbox", "desktop"] }).notNull(),
		decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
		/** The command(s) and file count as the prompt showed them, for the record. */
		summary: text("summary").notNull().default(""),
		revokedAt: ts("revoked_at"),
		revokedBy: text("revoked_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("remote_run_decision_runner_idx").on(t.runnerId, t.workspaceId), index("remote_run_decision_run_idx").on(t.remoteRunId)],
);

/** A runner proved it meets a need: a probe or run with that need passed there. */
export const runnerNeedCheck = pgTable(
	"runner_need_check",
	{
		runnerId: text("runner_id")
			.notNull()
			.references(() => runner.id, { onDelete: "cascade" }),
		needKey: text("need_key").notNull(),
		confirmedAt: ts("confirmed_at").notNull(),
		remoteRunId: text("remote_run_id").references(() => remoteRun.id, { onDelete: "set null" }),
	},
	(t) => [primaryKey({ columns: [t.runnerId, t.needKey] })],
);

/**
 * A runner a workspace may use besides its home runner (docs/runner.md → Remote runs): another OS, a real screen, a
 * GPU. Allowed in workspace settings, from a project's Needs card in the chat, or when a machine is connected. With
 * `containerId` set it is allowed for that project only. A runner takes remote runs from exactly the workspaces that
 * allow it.
 */
export const workspaceRunner = pgTable(
	"workspace_runner",
	{
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		runnerId: text("runner_id")
			.notNull()
			.references(() => runner.id, { onDelete: "cascade" }),
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }),
		source: text("source", { enum: ["settings", "chat", "connect"] }).notNull(),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.workspaceId, t.runnerId] }), index("workspace_runner_runner_idx").on(t.runnerId)],
);

export const RUN_MOVE_STATES = ["requested", "checkpointing", "transferring", "resuming", "done", "cancelled", "failed"] as const;
export type RunMoveState = (typeof RUN_MOVE_STATES)[number];
/** What a move restored, per checkout (`run.restore`'s answer). */
export type RunMoveRepo = { repo: string; branch: string | null; head: string; wip: string; dirty: boolean };

/**
 * A live run (a chat's agent work) moved from one machine to another (DM34, W46): the agent is stopped at a safe
 * point on `from`, its worktrees' uncommitted work is committed to `wipRef` and sent with the CLI's session, and the
 * chat carries on on `to`. The newest `done` move of a chat says where its turns run (`lib/runs/move.ts`). Cancelled
 * before `resuming`: the run stays on `from`.
 */
export const runMove = pgTable(
	"run_move",
	{
		id: id("rmv"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		chatId: text("chat_id")
			.notNull()
			.references(() => chat.id, { onDelete: "cascade" }),
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		/** The run index row (`run`, W40) it moves, when there is one. No foreign key: the index is rebuilt from sources. */
		runId: text("run_id"),
		/** The turn that was stopped for the move; null when the chat was idle. */
		turnId: text("turn_id"),
		fromRunnerId: text("from_runner_id").references(() => runner.id, { onDelete: "set null" }),
		toRunnerId: text("to_runner_id").references(() => runner.id, { onDelete: "set null" }),
		/** Names when it moved, for the list after a rename or delete. */
		fromName: text("from_name").notNull(),
		toName: text("to_name").notNull(),
		state: text("state", { enum: RUN_MOVE_STATES }).notNull().default("requested"),
		reason: text("reason", { enum: ["manual", "failover"] }).notNull().default("manual"),
		/** `refs/yard/wip/<item>/<run>`: the ref the uncommitted work went to in each worktree. */
		wipRef: text("wip_ref"),
		repos: jsonb("repos").$type<RunMoveRepo[]>(),
		/** Set by Cancel: the pipeline stops at its next step (only before `resuming`). */
		cancelRequested: boolean("cancel_requested").notNull().default(false),
		error: text("error"),
		requestedBy: text("requested_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
		finishedAt: ts("finished_at"),
	},
	(t) => [index("run_move_chat_idx").on(t.chatId, t.createdAt), index("run_move_workspace_idx").on(t.workspaceId, t.createdAt)],
);
