import { SCREENSHOTS_DIR } from "@yard/shared";

/** Which paths a file tree leaves out: the runner's own bookkeeping always, and dotfiles unless asked for. */

/** A project's report, written by its agent: listed under `.yard/`, and never hidden. */
export const REPORT_PATH = ".yard/report.md";

/** The runner's own bookkeeping (block metadata, run state) under `.yard/`: never listed, the report and the screenshots aside. */
export const INTERNAL = /^\.yard(?:$|\/(?!report\.md$|screenshots\/))/;

/** A dotfile, or anything inside a dot-folder (the report and the screenshots are not: they are meant to be seen). */
export const isHidden = (path: string): boolean => path !== REPORT_PATH && !path.startsWith(`${SCREENSHOTS_DIR}/`) && path.split("/").some((part) => part.startsWith("."));
