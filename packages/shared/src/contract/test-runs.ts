/**
 * A test run in progress, described the same way wherever it came from: a command the agent started through
 * `yard run`, a suite Yard runs itself (`yard tests compare`, a baseline), or a test command found among a project's
 * background processes. The readers are in `../tests/progress.ts`, the wording in `../tests/progress-text.ts`.
 */
import { z } from "zod";
import { TEST_TOOLS } from "../tests/progress.ts";

export const TestRunFailure = z.object({ file: z.string().max(400), name: z.string().max(400) }).meta({ id: "TestRunFailure" });
export type TestRunFailure = z.infer<typeof TestRunFailure>;

/** `passed` and `failed` say how the command exited; `oom`: the kernel ended it at the box's memory limit. */
export const TestRunState = z.enum(["running", "passed", "failed", "stopped", "timed_out", "oom"]).meta({ id: "TestRunState" });
export type TestRunState = z.infer<typeof TestRunState>;

export const TestRun = z
	.object({
		id: z.string().max(100),
		/** The command as it was started: `bun run e2e`. */
		command: z.string().max(2000),
		/** A short name for it: the script (`e2e`), the tool (`playwright`), or the test config's command name. */
		label: z.string().max(60),
		/** The repository it runs in (its checkout's directory), when it runs in one. */
		repo: z.string().max(100).nullable(),
		/** Who started it: the agent (`yard run`), or Yard for a comparison or a baseline. */
		origin: z.enum(["agent", "compare", "baseline"]),
		/** The background process it is (`BackgroundProcess.id`), when it runs past its turn. */
		processId: z.string().max(200).nullable(),
		/** The agent turn that started it (`yard run` in a turn), and the chat that turn is in: a chat lists only its own runs. */
		turnId: z.string().max(100).optional(),
		chatId: z.string().max(100).optional(),
		/**
		 * Where the counts come from: the tool's own `output`, the progress `file` the run writes
		 * (`$YARD_TEST_PROGRESS`), or `activity`: nothing could be counted, only the last line is known.
		 */
		source: z.enum(["output", "file", "activity"]),
		/** The tool recognised from the output. */
		tool: z.enum(TEST_TOOLS).nullable(),
		/** What the counts count: some tools only report whole files or packages until they end. */
		unit: z.enum(["tests", "files", "packages"]),
		passed: z.number().int().min(0),
		failed: z.number().int().min(0),
		skipped: z.number().int().min(0),
		/** How many there are to run, when it is known. Never made up. */
		total: z.number().int().min(0).nullable(),
		/** `exact`: the tool announced it. `estimate`: the total of the last finished run of the same command here. */
		totalKind: z.enum(["exact", "estimate"]).nullable(),
		/** The test file or test title running now. */
		current: z.string().max(400).nullable(),
		/** The failures so far (the first 50), as they happen. */
		failures: z.array(TestRunFailure).max(50),
		/** The last line of output; null when the output cannot be read (a run not started through `yard run`). */
		lastLine: z.string().max(400).nullable(),
		startedAt: z.string(),
		/** When it last wrote anything; null when its output cannot be read. */
		lastReportAt: z.string().nullable(),
		state: TestRunState,
		endedAt: z.string().nullable(),
		exitCode: z.number().int().nullable(),
	})
	.meta({ id: "TestRun" });
export type TestRun = z.infer<typeof TestRun>;
