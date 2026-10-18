/*
 * The pictures a project's page shows under Screenshots: what its agent and "Take a screenshot" saved in
 * `.yard/screenshots/`, then the pictures in its `uploads/` (where they went before). Plain logic, tested on its own.
 */
import { SCREENSHOTS_DIR } from "@yard/shared";
import { previewKind } from "#lib/files/preview-kind.ts";

const DIRS = [`${SCREENSHOTS_DIR}/`, "uploads/"];

/** The pictures among a project's files (paths relative to its directory): `.yard/screenshots/` first, each folder newest name first. */
export function projectScreenshots(paths: readonly string[]): string[] {
	return DIRS.flatMap((dir) =>
		paths
			.filter((path) => path.startsWith(dir) && previewKind(path) === "image")
			.sort()
			.reverse(),
	);
}
