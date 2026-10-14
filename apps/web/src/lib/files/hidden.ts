/** Which paths a file tree leaves out: the runner's own bookkeeping always, and dotfiles unless asked for. */

/** A project's report, written by its agent: the one file of `.yard/` that is listed, and never hidden. */
export const REPORT_PATH = ".yard/report.md";

/** The runner's own bookkeeping (block metadata, run state) under `.yard/`: never listed, the report aside. */
export const INTERNAL = /^\.yard(?:$|\/(?!report\.md$))/;

/** A dotfile, or anything inside a dot-folder (the report is not: it is meant to be read). */
export const isHidden = (path: string): boolean => path !== REPORT_PATH && path.split("/").some((part) => part.startsWith("."));
