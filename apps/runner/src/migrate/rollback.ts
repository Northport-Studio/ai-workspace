/**
 * Undoes a migration from its journal and backup (`index.ts`): the renames it did are reversed newest first, the files
 * it wrote are removed (or put back from the backup when they replaced one), the paths the plan backed up are
 * restored byte for byte, and the marker goes. The backup stays, marked `rolled-back`; a later run starts afresh.
 * Stop whatever uses the root first.
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { safeRemoveDir } from "../fs/safe.ts";
import { copyIn, entryKind, parentOf, removeEntry, renameEntry } from "./backup.ts";
import { type AppliedMove, BACKUP_FILES, type Journal, MigrationError, readJournal, saveJournal } from "./index.ts";
import type { Marker } from "./marker.ts";

export interface RollbackSpec {
	backupDir: string;
	marker: Marker;
	/** Defaults to the root the journal names. */
	root?: string;
	chown?: (abs: string) => void;
}

export interface RollbackResult {
	/** Renames reversed. */
	reversed: number;
	/** Paths restored from the backup copies. */
	restored: string[];
	journal: Journal;
}

const lexists = (abs: string) => {
	try {
		lstatSync(abs);
		return true;
	} catch {
		return false;
	}
};

export function rollbackMigration(spec: RollbackSpec): RollbackResult {
	const journal = readJournal(spec.backupDir);
	if (!journal) throw new MigrationError("no_backup", `no migration backup in ${spec.backupDir}`);
	const root = spec.root ?? journal.root;
	const chown = spec.chown ?? (() => {});
	if (journal.state === "rolled-back") {
		spec.marker.remove();
		return { reversed: 0, restored: [], journal };
	}
	// The marker first: a rollback that stops half way must not leave a root that says it is migrated.
	spec.marker.remove();
	// Nothing was moved or written yet (a crash while backing up): the root is as it was, and a backup copy that may
	// be partial must not be put over it.
	if (journal.state === "planned" || journal.state === "backed-up") {
		journal.state = "rolled-back";
		saveJournal(spec.backupDir, journal);
		return { reversed: 0, restored: [], journal };
	}
	// The empty directories the run made above `rel`; never one that was there before it (`kept`).
	const kept = new Set(journal.kept ?? []);
	const pruneAbove = (rel: string) => {
		for (let dir = parentOf(rel); dir && !kept.has(dir); dir = parentOf(dir)) safeRemoveDir(root, dir);
	};
	let reversed = 0;
	/** Moves whose old place is taken (a later step made a directory there): tried again once the written files went. */
	const blocked: AppliedMove[] = [];
	const reverse = ({ from, to }: AppliedMove) => {
		renameEntry(root, to, from, chown);
		reversed++;
		// The directories the move made, when nothing else is in them now.
		pruneAbove(to);
	};
	for (const move of [...journal.applied].reverse()) {
		// Recorded before it was done: a crash may have stopped it, so it is undone only when it happened.
		if (entryKind(root, move.to) === null) continue;
		if (entryKind(root, move.from) !== null) blocked.push(move);
		else reverse(move);
	}
	const files = join(spec.backupDir, BACKUP_FILES);
	const restored: string[] = [];
	const backedUp = new Set([...journal.plan.backup, ...journal.replaced]);
	for (const op of journal.plan.ops) {
		if (op.op !== "write" || backedUp.has(op.path)) continue;
		removeEntry(root, op.path);
		pruneAbove(op.path);
	}
	for (const move of blocked) if (entryKind(root, move.to) !== null && entryKind(root, move.from) === null) reverse(move);
	for (const rel of backedUp) {
		const src = join(files, rel);
		// Not there before the run: nothing to restore (and nothing is removed on a guess).
		if (!lexists(src)) continue;
		removeEntry(root, rel);
		copyIn(src, root, rel, chown);
		restored.push(rel);
	}
	journal.state = "rolled-back";
	saveJournal(spec.backupDir, journal);
	return { reversed, restored, journal };
}
