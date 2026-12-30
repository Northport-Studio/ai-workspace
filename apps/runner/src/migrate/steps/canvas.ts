/**
 * Layout v2, step 3 (DM19): the home's canvas becomes a `.ycanvas` bundle. What was directly in `.yard/canvas/` (each
 * block's `<id>.json`, `edges.json`, `settings.json`) moves to `.yard/canvas/main.ycanvas/`, and `.meta/meta.json`
 * says what the bundle is (`yard/canvas@1`). The notes stay where they are, in `canvas/` (default D4): the blocks
 * name them there, and an agent writes new ones there.
 *
 * Only the home: sheets (`sheets/<id>/`) and projects keep their own `.yard/canvas/` (they have no layout marker). An
 * entry of `.yard/canvas/` that is not a regular file (a bundle already, a directory, a link) stays where it is.
 * Moves are renames, so a rollback renames them back and nothing needs a copy.
 */
import { CANVAS_BUNDLE, META_DIR_NAME } from "../../fs/layout.ts";
import { safeList } from "../../fs/safe.ts";
import { entryKind } from "../backup.ts";
import type { MigrationOp } from "../index.ts";
import type { StepPlan } from "./runtime.ts";

const CANVAS_DIR = ".yard/canvas";

export const canvasMetaText = (name: string) => `${JSON.stringify({ schema: "yard/canvas@1", name }, null, 2)}\n`;

export function planCanvas(home: string): StepPlan {
	const ops: MigrationOp[] = [];
	if (entryKind(home, CANVAS_DIR) !== "dir") return { ops, backup: [] };
	for (const name of safeList(home, CANVAS_DIR).sort()) {
		const from = `${CANVAS_DIR}/${name}`;
		if (entryKind(home, from) !== "file") continue;
		ops.push({ op: "move", from, to: `${CANVAS_BUNDLE}/${name}` });
	}
	ops.push({ op: "write", path: `${CANVAS_BUNDLE}/${META_DIR_NAME}/meta.json`, data: canvasMetaText("main") });
	return { ops, backup: [] };
}
