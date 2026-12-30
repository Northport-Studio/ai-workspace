/**
 * Layout v2 of a project home, as one migration: the runtime state under `.yard/runtime/` first, then the docs as
 * `.ydoc` bundles, and `.yard/layout.json` last. Backed up, journalled and resumable like every migration (see
 * `index.ts`); `rollbackProjectLayout` puts the home back as it was.
 *
 * The workspace must be quiet while it runs (no box, no open canvas): the caller stops them, and the box is made
 * again with the new mount (its `yard.layout` label differs).
 */
import { join } from "node:path";
import { forgetLayoutVersion } from "../fs/layout.ts";
import { type MigrationResult, migrationStatus, rollbackMigration, runMigration } from "./index.ts";
import { layoutV2Marker } from "./marker.ts";
import { planCanvas } from "./steps/canvas.ts";
import { planDocs } from "./steps/docs.ts";
import { type ItemSpec, planItems } from "./steps/items.ts";
import { planRuntime } from "./steps/runtime.ts";

export const LAYOUT_V2_BACKUP = "backup-layout-v2";

/** Where a workspace's layout v2 backup goes: the runner's org directory, never the home itself. */
export const layoutBackupDir = (orgDir: string, workspaceId: string) => join(orgDir, LAYOUT_V2_BACKUP, workspaceId);

export interface ProjectLayoutSpec {
	home: string;
	backupDir: string;
	workspaceId?: string;
	/** Containers to move to item bundles (DM21), with their item's key and number. Others stay where v1 has them. */
	items?: readonly ItemSpec[];
	chown?: (abs: string) => void;
	now?: () => Date;
}

export function migrateProjectLayout(spec: ProjectLayoutSpec): MigrationResult {
	const { home } = spec;
	try {
		return runMigration({
			name: "layout-v2",
			root: home,
			backupDir: spec.backupDir,
			marker: layoutV2Marker(home, spec.now),
			chown: spec.chown,
			plan: () => {
				// All are planned before anything moves: the docs step reads `docs/` and the index as they are now. The
				// canvas step (DM19) moves only files of `.yard/canvas/`, and the runtime step nothing from there.
				const steps = [planRuntime(home), planDocs(home), planCanvas(home), planItems(home, spec.items ?? [])];
				return { ops: steps.flatMap((s) => s.ops), backup: steps.flatMap((s) => s.backup), meta: { home, workspaceId: spec.workspaceId ?? null, from: 1, to: 2 } };
			},
		});
	} finally {
		forgetLayoutVersion(home);
	}
}

export function rollbackProjectLayout(spec: Pick<ProjectLayoutSpec, "home" | "backupDir" | "chown">) {
	try {
		return rollbackMigration({ backupDir: spec.backupDir, marker: layoutV2Marker(spec.home), root: spec.home, chown: spec.chown });
	} finally {
		forgetLayoutVersion(spec.home);
	}
}

export const projectLayoutStatus = (spec: Pick<ProjectLayoutSpec, "home" | "backupDir">) => migrationStatus({ backupDir: spec.backupDir, marker: layoutV2Marker(spec.home) });
