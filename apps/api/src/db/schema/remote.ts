import { boolean, index, integer, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";
import { container } from "./agent.ts";
import { runner } from "./runner.ts";
import { workspace } from "./workspace.ts";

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
		createdAt: createdAt(),
		finishedAt: ts("finished_at"),
	},
	(t) => [index("remote_run_container_idx").on(t.containerId, t.createdAt)],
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
