import { REPORT_FILE, SCRATCH_DIR, WORK_PATHS } from "@yard/shared";

/** Which paths a file tree leaves out: the runner's own bookkeeping always, and dotfiles unless asked for. */

/** A project's report, written by its agent: listed under `.yard/`, and never hidden. */
export const REPORT_PATH = REPORT_FILE;

/**
 * Claude Code's own temp files in a project's scratch folder: `claude-<uid>/<cwd>/<session>/` holds its `scratchpad/`
 * (the agent's, shown) and the CLI's bookkeeping (`tasks/`, not). See `apps/runner/src/agent/adapters/__fixtures__/claude-tmpdir-layout.txt`.
 */
const CLI_TEMP = new RegExp(`^${SCRATCH_DIR.replace(".", "\\.")}/claude-\\d+/[^/]+/[^/]+/(?!scratchpad/)`);

/** The report itself, or a file inside one of the agent's work folders (`.yard/screenshots/`, `sources/`, `scratch/`). */
const isWorkPath = (path: string): boolean => !CLI_TEMP.test(path) && WORK_PATHS.some((work) => (work.endsWith("/") ? path.startsWith(work) : path === work));

/** The runner's own bookkeeping (block metadata, run state) under `.yard/`: never listed, the report and the agent's work folders aside. */
export const INTERNAL = { test: (path: string): boolean => /^\.yard(?:$|\/)/.test(path) && !isWorkPath(path) };

/** A dotfile, or anything inside a dot-folder (the report and the agent's work folders are not: they are meant to be seen). */
export const isHidden = (path: string): boolean => !isWorkPath(path) && path.split("/").some((part) => part.startsWith("."));
