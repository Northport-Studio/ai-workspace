import type { TestCommand, TestCommandResult, TestFailure, TestRun } from "@yard/shared/contract";
import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { container } from "./agent.ts";
import { user } from "./auth.ts";
import { repo } from "./github.ts";
import { workspace } from "./workspace.ts";

/**
 * How to run one repository's tests in one workspace (`lib/test-baselines.ts`). Kept in Yard like app config, not in
 * the repository. A repository without a row has no baseline.
 */
export const testConfig = pgTable(
	"test_config",
	{
		id: id("tcf"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		setup: text("setup"),
		commands: jsonb("commands").$type<TestCommand[]>().notNull(),
		updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("test_config_repo_uniq").on(t.workspaceId, t.repoId)],
);

/**
 * What fails on a repository's branch at one commit. Taken at most once per sha; stale once the branch's
 * `workspace_repo.head` moved past it.
 */
export const testBaseline = pgTable(
	"test_baseline",
	{
		id: id("tbl"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		branch: text("branch").notNull(),
		sha: text("sha").notNull(),
		status: text("status", { enum: ["running", "ready", "failed"] }).notNull(),
		failures: jsonb("failures").$type<TestFailure[]>().notNull().default([]),
		perCommand: jsonb("per_command").$type<TestCommandResult[]>().notNull().default([]),
		error: text("error"),
		startedAt: ts("started_at").notNull().defaultNow(),
		finishedAt: ts("finished_at"),
	},
	(t) => [uniqueIndex("test_baseline_sha_uniq").on(t.workspaceId, t.repoId, t.sha), index("test_baseline_branch_idx").on(t.workspaceId, t.repoId, t.branch)],
);

/** One run of a project's checkout, compared against a baseline. `yard tests compare --cached` reads the latest. */
export const testRun = pgTable(
	"test_run",
	{
		id: id("trn"),
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		head: text("head"),
		dirty: boolean("dirty").notNull().default(false),
		baseSha: text("base_sha").notNull(),
		failures: jsonb("failures").$type<TestFailure[]>().notNull().default([]),
		perCommand: jsonb("per_command").$type<TestCommandResult[]>().notNull().default([]),
		createdAt: createdAt(),
	},
	(t) => [index("test_run_container_idx").on(t.containerId, t.repoId)],
);

/**
 * A criterion of a project's spec that fails only because of failures its base branch has too
 * (`yard tests compare --for`). Re-checked when the base branch moves; removed once it passes or the criterion is
 * ticked or edited away.
 */
export const criterionBlock = pgTable(
	"criterion_block",
	{
		id: id("cbk"),
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		/** The criterion's text, normalised as `countCriteria` does. */
		criterion: text("criterion").notNull(),
		baseSha: text("base_sha").notNull(),
		failures: jsonb("failures").$type<TestFailure[]>().notNull().default([]),
		/** A re-check could not merge the project's branch onto the new base. */
		conflict: boolean("conflict").notNull().default(false),
		/** The last sha a re-check ran for: re-checks are idempotent per row and sha. */
		recheckedSha: text("rechecked_sha"),
		createdAt: createdAt(),
		checkedAt: ts("checked_at").notNull().defaultNow(),
	},
	(t) => [uniqueIndex("criterion_block_uniq").on(t.containerId, t.repoId, t.criterion)],
);

/**
 * A test run that ended (`lib/test-runs.ts`): what a project's list keeps of it, and where the next run of the same
 * command in the same repository takes its estimated total from when its tool announces none. Runs still going are
 * only in memory.
 */
export const testRunResult = pgTable(
	"test_run_result",
	{
		id: id("trr"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** The project it ran in; null for a baseline, which runs in the workspace's own box. */
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		/** The repository's directory name; empty when it did not run in one. */
		repo: text("repo").notNull().default(""),
		command: text("command").notNull(),
		/** Tests that were over when it ended, when it ran to its end counting tests: the next run's estimate. */
		finished: integer("finished"),
		run: jsonb("run").$type<TestRun>().notNull(),
		endedAt: ts("ended_at").notNull().defaultNow(),
	},
	(t) => [index("test_run_result_command_idx").on(t.workspaceId, t.repo, t.command, t.endedAt), index("test_run_result_container_idx").on(t.containerId, t.endedAt)],
);
