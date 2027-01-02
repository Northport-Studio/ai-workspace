import { SCRATCH_DIR, WORK_PATHS } from "@yard/shared";
import { elsewhere, type Place, tucked } from "./organize.ts";

/** Which paths a file tree leaves out: the runner's own bookkeeping always, and dotfiles unless asked for. */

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

/** What a folder's row needs for the toggle: its path in the project, and what `classify` said of it. */
interface Pathed {
	path: string;
	place?: Place;
}

/**
 * Behind the switch in the folder that lists it: a dotfile, or one of Yard's own folders. Only the entry's own name
 * counts, so opening `.yard` shows what is in it.
 */
export const isTucked = (entry: Pathed): boolean => tucked(entry.place) || (entry.path.split("/").pop() ?? "").startsWith(".");

/**
 * The rows a Files folder shows (A6): every entry with the switch on, else the ones `isTucked` keeps. An item's folder
 * and the clones are never rows: they are under Items and Repositories. The listing is read with its hidden entries, so
 * the toggle is instant and does not read the folder again.
 */
export function visibleEntries<T extends Pathed>(entries: readonly T[], showHidden: boolean): T[] {
	return entries.filter((entry) => !elsewhere(entry.place) && (showHidden || !isTucked(entry)));
}

/** How many entries the switch would add: the count next to the toggle. */
export const hiddenCount = (entries: readonly Pathed[]): number => entries.filter((entry) => !elsewhere(entry.place) && isTucked(entry)).length;
