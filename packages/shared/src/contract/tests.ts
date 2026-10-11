/**
 * Test baselines: which tests and type errors fail on a repository's base branch, so a project's run can be sorted
 * into what it broke and what was already broken (`docs/public/test-baselines.md`).
 */
import { z } from "zod";
import { TEST_FORMATS } from "../tests/types.ts";
import { TestRun } from "./test-runs.ts";

export const TestFormat = z.enum(TEST_FORMATS).meta({ id: "TestFormat" });

export const TestCommand = z
	.object({
		/** Short name shown in results: `unit`, `typecheck`, `e2e`. */
		name: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/, "a short lower-case name"),
		/** A shell command, run from the repository's root in its box. */
		run: z.string().min(1).max(2000),
		format: TestFormat,
		timeoutMin: z.number().int().min(1).max(120).default(30),
	})
	.meta({ id: "TestCommand" });
export type TestCommand = z.infer<typeof TestCommand>;

export const TestConfigBody = z
	.object({
		/** Run once before the commands, e.g. `bun install --frozen-lockfile`. */
		setup: z.string().min(1).max(2000).nullable().default(null),
		commands: z.array(TestCommand).min(1).max(10),
	})
	.meta({ id: "TestConfigBody" });
export type TestConfigBody = z.infer<typeof TestConfigBody>;

export const TestConfig = TestConfigBody.extend({ repo: z.string(), updatedAt: z.string() }).meta({ id: "TestConfig" });
export type TestConfig = z.infer<typeof TestConfig>;

export const TestFailure = z
	.object({
		kind: z.enum(["test", "type"]),
		file: z.string(),
		name: z.string(),
		/** The test command whose output it was read from. */
		command: z.string().optional(),
	})
	.meta({ id: "TestFailure" });
export type TestFailure = z.infer<typeof TestFailure>;

/** How one command of a run went. `ok: false` is "no result" (OOM, timeout, no summary), never "nothing fails". */
export const TestCommandResult = z
	.object({
		name: z.string(),
		exit: z.number().int().nullable(),
		ok: z.boolean(),
		/** Failures read from its output; 0 when `ok` is false. */
		count: z.number().int(),
		oomKilled: z.boolean(),
		/** Why there is no result, when `ok` is false. */
		why: z.string().nullable(),
	})
	.meta({ id: "TestCommandResult" });
export type TestCommandResult = z.infer<typeof TestCommandResult>;

export const TestBaselineStatus = z.enum(["running", "ready", "failed"]);

export const TestBaseline = z
	.object({
		id: z.string(),
		repo: z.string(),
		branch: z.string(),
		sha: z.string(),
		status: TestBaselineStatus,
		failures: z.array(TestFailure),
		perCommand: z.array(TestCommandResult),
		/** Why the baseline could not be taken (a command with no result, the runner, a checkout). */
		error: z.string().nullable(),
		startedAt: z.string(),
		finishedAt: z.string().nullable(),
		/** Taken at a commit that is no longer the branch's head. */
		stale: z.boolean(),
	})
	.meta({ id: "TestBaseline" });
export type TestBaseline = z.infer<typeof TestBaseline>;

export const TestBaselineView = z
	.object({
		/** The latest baseline for the workspace's branch, or null when none was taken. */
		baseline: TestBaseline.nullable(),
		/** No test config: Yard does not know how to run this repository's tests. */
		configured: z.boolean(),
		/** While a baseline is being taken: its commands that run now, as far as they are. */
		progress: z.array(TestRun),
	})
	.meta({ id: "TestBaselineView" });
export type TestBaselineView = z.infer<typeof TestBaselineView>;

export const TestComparison = z
	.object({
		repo: z.string(),
		baseline: TestBaseline,
		/** The project's checkout as it was run. */
		head: z.string().nullable(),
		dirty: z.boolean(),
		perCommand: z.array(TestCommandResult),
		new: z.array(TestFailure),
		alsoOnBase: z.array(TestFailure),
		fixed: z.array(TestFailure),
		/** A baseline was taken first, because none was there or it was stale. */
		refreshedBaseline: z.boolean(),
		/** With `--for`: what happened to the criterion. */
		criterion: z.enum(["blocked", "clear", "failing"]).nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "TestComparison" });
export type TestComparison = z.infer<typeof TestComparison>;
