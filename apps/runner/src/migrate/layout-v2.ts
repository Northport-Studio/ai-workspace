/**
 * Layout v2 of a project home, as one migration: the runtime state under `.yard/runtime/` first, then the docs as
 * `.ydoc` bundles, the canvas, the containers as item bundles, their worktrees under `.yard/worktrees/`, and
 * `.yard/layout.json` last. Backed up, journalled and resumable like every migration (see `index.ts`);
 * `rollbackProjectLayout` puts the home back as it was.
 *
 * A home on v2 already still takes what was added since (items made after the move, worktrees of a home moved before
 * DM22): `migrateProjectLayout` then runs an incremental migration of the items and worktrees steps, with its own
 * journal and backup beside the first one (`<backup>.inc-<n>`). A rollback undoes the incremental runs newest first,
 * then the first one.
 *
 * The workspace must be quiet while it runs (no box, no open canvas): the caller stops them, and the box is made
 * again with the new mount (its `yard.layout` label differs). Moved worktrees need `git worktree repair` in the box
 * afterwards (`git/ops.ts` repairs them).
 */
import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { forgetLayoutVersion, WORKTREES_DIR } from "../fs/layout.ts";
import { type AppliedMove, type MigrationResult, migrationStatus, readJournal, rollbackMigration, runMigration } from "./index.ts";
import { fileMarker, layoutV2Marker } from "./marker.ts";
import { planCanvas } from "./steps/canvas.ts";
import { planDocs } from "./steps/docs.ts";
import { type ItemSpec, planItems } from "./steps/items.ts";
import { planRuntime } from "./steps/runtime.ts";
import { planWorktrees } from "./steps/worktrees.ts";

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

export interface ProjectLayoutResult extends MigrationResult {
	/** True when the home was on v2 already and an incremental run moved what was added since. */
	incremental: boolean;
}

/** The incremental runs' backup directories, oldest first. */
export function incrementalDirs(backupDir: string): string[] {
	const parent = dirname(backupDir);
	const prefix = `${basename(backupDir)}.inc-`;
	if (!existsSync(parent)) return [];
	return readdirSync(parent)
		.filter((name) => name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length)))
		.sort((a, b) => Number(a.slice(prefix.length)) - Number(b.slice(prefix.length)))
		.map((name) => join(parent, name));
}

/** An incremental run's marker: in its own backup directory (the runner's), written last like every marker. */
const incrementalMarker = (dir: string) => fileMarker(dir, "done.json", () => `${JSON.stringify({ doneAt: new Date().toISOString() })}\n`);

export function migrateProjectLayout(spec: ProjectLayoutSpec): ProjectLayoutResult {
	const { home } = spec;
	try {
		const marker = layoutV2Marker(home, spec.now);
		if (!marker.exists()) {
			const result = runMigration({
				name: "layout-v2",
				root: home,
				backupDir: spec.backupDir,
				marker,
				chown: spec.chown,
				plan: () => {
					// All are planned before anything moves: the docs step reads `docs/` and the index as they are now. The
					// canvas step (DM19) moves only files of `.yard/canvas/`, and the runtime step nothing from there. The
					// worktrees step (DM22) takes what is left in each container's directory once its own files are planned.
					const items = planItems(home, spec.items ?? []);
					const steps = [planRuntime(home), planDocs(home), planCanvas(home), items, planWorktrees(home, items.index, items.created)];
					return { ops: steps.flatMap((s) => s.ops), backup: steps.flatMap((s) => s.backup), meta: { home, workspaceId: spec.workspaceId ?? null, from: 1, to: 2 } };
				},
			});
			return { ...result, incremental: false };
		}
		return migrateIncrement(spec);
	} finally {
		forgetLayoutVersion(home);
	}
}

/** Items and worktrees added to a v2 home since its move. Nothing to move: nothing is written, not even a journal. */
function migrateIncrement(spec: ProjectLayoutSpec): ProjectLayoutResult {
	const { home } = spec;
	const dirs = incrementalDirs(spec.backupDir);
	const last = dirs.at(-1);
	// An unfinished incremental run is finished first, from its saved plan.
	const unfinished = last && readJournal(last) && !incrementalMarker(last).exists() && readJournal(last)!.state !== "rolled-back" ? last : null;
	if (!unfinished) {
		const items = planItems(home, spec.items ?? []);
		const worktrees = planWorktrees(home, items.index, items.created);
		if (!items.ops.length && !worktrees.ops.length) return { migrated: false, resumed: false, backup: spec.backupDir, moved: {}, incremental: true };
	}
	const n = last ? Number(last.slice(last.lastIndexOf(".inc-") + 5)) : 0;
	const dir = unfinished ?? `${spec.backupDir}.inc-${n + 1}`;
	const result = runMigration({
		name: "layout-v2-increment",
		root: home,
		backupDir: dir,
		marker: incrementalMarker(dir),
		chown: spec.chown,
		plan: () => {
			const items = planItems(home, spec.items ?? []);
			const steps = [items, planWorktrees(home, items.index, items.created)];
			return { ops: steps.flatMap((s) => s.ops), backup: [], meta: { home, workspaceId: spec.workspaceId ?? null, increment: true } };
		},
	});
	return { ...result, incremental: true };
}


export function rollbackProjectLayout(spec: Pick<ProjectLayoutSpec, "home" | "backupDir" | "chown">) {
	try {
		let reversed = 0;
		const restored: string[] = [];
		const later: AppliedMove[] = [];
		// The incremental runs first, newest first: they moved things into a layout the first run made.
		for (const dir of incrementalDirs(spec.backupDir).reverse()) {
			const journal = readJournal(dir);
			if (!journal || journal.state === "rolled-back") continue;
			const r = rollbackMigration({ backupDir: dir, marker: incrementalMarker(dir), root: spec.home, chown: spec.chown });
			reversed += r.reversed;
			restored.push(...r.restored);
			later.unshift(...r.journal.applied);
		}
		const main = rollbackMigration({ backupDir: spec.backupDir, marker: layoutV2Marker(spec.home), root: spec.home, chown: spec.chown });
		// `applied` in the order the moves were done, all runs together (callers reverse it for the bucket sync).
		return { reversed: reversed + main.reversed, restored: [...restored, ...main.restored], journal: { ...main.journal, applied: [...main.journal.applied, ...later] } };
	} finally {
		forgetLayoutVersion(spec.home);
	}
}

export const projectLayoutStatus = (spec: Pick<ProjectLayoutSpec, "home" | "backupDir">) => migrationStatus({ backupDir: spec.backupDir, marker: layoutV2Marker(spec.home) });

const unfinished = (dir: string, done: boolean) => {
	const journal = readJournal(dir);
	return !!journal && !done && journal.state !== "rolled-back" && journal.state !== "done";
};

/** The backup directory of a layout run that was cut off (a crash, a kill, a power cut), or null. */
export function interruptedLayoutRun(spec: Pick<ProjectLayoutSpec, "home" | "backupDir">): { dir: string; incremental: boolean } | null {
	if (unfinished(spec.backupDir, layoutV2Marker(spec.home).exists())) return { dir: spec.backupDir, incremental: false };
	const last = incrementalDirs(spec.backupDir).at(-1);
	if (last && unfinished(last, incrementalMarker(last).exists())) return { dir: last, incremental: true };
	return null;
}

export type LayoutRecovery = { outcome: "none" } | { outcome: "finished"; result: ProjectLayoutResult } | { outcome: "rolled-back"; error: string; reversed: number };

/**
 * On the runner's start: a layout run cut off half way is finished from its saved plan (never planned again over a
 * half-moved home), so the home is whole on one layout before anything reads it. A run that cannot finish (the same
 * error again) is undone instead, that run only: the home is as it was before it. Either way the API's next pass
 * sees a home on layout 1 or 2, never in between, and makes its rows follow.
 */
export function recoverLayout(spec: Pick<ProjectLayoutSpec, "home" | "backupDir" | "workspaceId" | "chown" | "now">): LayoutRecovery {
	const cut = interruptedLayoutRun(spec);
	if (!cut) return { outcome: "none" };
	try {
		return { outcome: "finished", result: migrateProjectLayout(spec) };
	} catch (err) {
		try {
			const marker = cut.incremental ? incrementalMarker(cut.dir) : layoutV2Marker(spec.home);
			const r = rollbackMigration({ backupDir: cut.dir, marker, root: spec.home, chown: spec.chown });
			return { outcome: "rolled-back", error: err instanceof Error ? err.message : String(err), reversed: r.reversed };
		} finally {
			forgetLayoutVersion(spec.home);
		}
	}
}
