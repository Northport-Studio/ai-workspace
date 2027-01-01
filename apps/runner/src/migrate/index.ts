/**
 * The runner's migration framework: one shape for every move of files on disk (the per-org layout, layout v2 of a
 * project home). Generalised from the first one, `migrateToOrgLayout`.
 *
 * A run goes: marker there → nothing to do. Otherwise the plan is made once and saved (`migration.json`, plus
 * `moved.json`: old path → new path), what the plan names for backup is copied out, the moves and writes are applied,
 * and the marker is written last. Every step is recorded in the journal before it is done, so a run that crashed
 * anywhere is finished by the next one from the saved plan (the tree is never planned again half-moved), and
 * `rollbackMigration` (`rollback.ts`) can undo exactly what was done.
 *
 * All paths in a plan are relative to the migration's root and go through the path jail (`fs/jail.ts`, `fs/safe.ts`).
 * The backup directory is the runner's own (outside any project home).
 */
import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { safeList, safeRemoveDir, safeWrite } from "../fs/safe.ts";
import { writeFileAtomic } from "../persist.ts";
import { copyOut, entryKind, makeDirs, parentOf, renameEntry } from "./backup.ts";
import type { Marker } from "./marker.ts";

export type MigrationOp =
	/** Moves an entry. A directory moved onto a directory that is there already is merged into it, entry by entry. */
	| { op: "move"; from: string; to: string }
	/** Writes a text file (made, or replaced: a replaced file is backed up first). */
	| { op: "write"; path: string; data: string; mode?: number };

export interface MigrationPlan {
	ops: MigrationOp[];
	/** Paths (relative to the root) copied in full before anything moves, and restored by a rollback. */
	backup: string[];
	/** Anything the caller wants kept beside the plan (`moved.json` carries it too). */
	meta?: Record<string, unknown>;
}

export interface MigrationSpec {
	/** `org-layout`, `layout-v2`, … */
	name: string;
	/** Absolute root every planned path is relative to. */
	root: string;
	/** Absolute directory the runner owns for the journal and the backup copies. */
	backupDir: string;
	marker: Marker;
	/** Called once, on the first run, before anything moves. */
	plan(): MigrationPlan;
	/** Called on every directory and file the migration makes (so a home's entries belong to its user). */
	chown?: (abs: string) => void;
}

/** One rename the run did (or was about to do), in order: what a rollback reverses. */
export interface AppliedMove {
	from: string;
	to: string;
}

export type MigrationState = "planned" | "backed-up" | "applying" | "applied" | "done" | "rolled-back";

export interface Journal {
	name: string;
	root: string;
	state: MigrationState;
	startedAt: string;
	finishedAt?: string;
	plan: MigrationPlan;
	/** Write targets that were there before the run, backed up under `files/`. */
	replaced: string[];
	/**
	 * Directories above the planned paths that were there before the run: a rollback never removes them, even when the
	 * run left them empty (a home's `.git/info` whose `exclude` the run wrote). Missing in journals from before.
	 */
	kept?: string[];
	/** Renames in the order they were done. Each is recorded before it is done. */
	applied: AppliedMove[];
	/** Index into `plan.ops` of the next op to apply. */
	next: number;
}

export interface MigrationResult {
	/** False when the marker was there already: nothing was done. */
	migrated: boolean;
	/** True when an unfinished earlier run was finished. */
	resumed: boolean;
	backup: string;
	/** Old path → new path, for every planned move (what `moved.json` holds). */
	moved: Record<string, string>;
}

export class MigrationError extends Error {
	constructor(
		readonly code: "conflict" | "no_backup" | "unsafe_path",
		message: string,
	) {
		super(message);
	}
}

export const JOURNAL = "migration.json";
export const MOVED = "moved.json";
/** Where the backup copies are inside the backup directory. */
export const BACKUP_FILES = "files";

export function readJournal(backupDir: string): Journal | null {
	const file = join(backupDir, JOURNAL);
	if (!existsSync(file)) return null;
	try {
		return JSON.parse(readFileSync(file, "utf8")) as Journal;
	} catch {
		return null;
	}
}

export function saveJournal(backupDir: string, journal: Journal): void {
	writeFileAtomic(join(backupDir, JOURNAL), `${JSON.stringify(journal, null, 1)}\n`, 0o600);
}

export const movedMap = (plan: MigrationPlan): Record<string, string> => Object.fromEntries(plan.ops.flatMap((op) => (op.op === "move" ? [[op.from, op.to]] : [])));

const checkRel = (rel: string) => {
	if (!rel || rel.startsWith("/") || rel.includes("\0") || rel.split("/").some((p) => p === ".." || p === "." || p === "")) throw new MigrationError("unsafe_path", `not a plain relative path: ${JSON.stringify(rel)}`);
};

/** Runs (or finishes) a migration. Idempotent: with the marker there it does nothing. */
export function runMigration(spec: MigrationSpec): MigrationResult {
	const { backupDir, marker, root } = spec;
	const chown = spec.chown ?? (() => {});
	if (marker.exists()) {
		const done = readJournal(backupDir);
		return { migrated: false, resumed: false, backup: backupDir, moved: done && done.state !== "rolled-back" ? movedMap(done.plan) : {} };
	}
	let journal = readJournal(backupDir);
	// A migration rolled back earlier starts over: its backup is kept aside, never overwritten.
	if (journal?.state === "rolled-back") {
		renameSync(backupDir, `${backupDir}.rolled-back-${Date.now()}`);
		journal = null;
	}
	const resumed = journal !== null;
	mkdirSync(backupDir, { recursive: true, mode: 0o700 });
	if (!journal) {
		const plan = spec.plan();
		for (const rel of plan.backup) checkRel(rel);
		for (const op of plan.ops) for (const rel of op.op === "move" ? [op.from, op.to] : [op.path]) checkRel(rel);
		const replaced = [...new Set(plan.ops.flatMap((op) => (op.op === "write" && entryKind(root, op.path) !== null ? [op.path] : [])))];
		// Not a directory that moves away (or one inside it): its place must be free again for the move back.
		const sources = new Set(plan.ops.flatMap((op) => (op.op === "move" ? [op.from] : [])));
		const movesAway = (dir: string) => {
			for (let at = dir; at; at = parentOf(at)) if (sources.has(at)) return true;
			return false;
		};
		const kept = new Set<string>();
		for (const op of plan.ops) {
			for (const rel of op.op === "move" ? [op.from, op.to] : [op.path]) {
				for (let dir = parentOf(rel); dir && !kept.has(dir); dir = parentOf(dir)) if (!movesAway(dir) && entryKind(root, dir) === "dir") kept.add(dir);
			}
		}
		journal = { name: spec.name, root, state: "planned", startedAt: new Date().toISOString(), plan, replaced, kept: [...kept].sort(), applied: [], next: 0 };
		const moves = plan.ops.flatMap((op) => (op.op === "move" ? [{ from: op.from, to: op.to }] : []));
		writeFileAtomic(join(backupDir, MOVED), `${JSON.stringify({ ...plan.meta, name: spec.name, moves }, null, 1)}\n`, 0o600);
		saveJournal(backupDir, journal);
	}
	if (journal.state === "planned") {
		// Copied again from the start: a crash in the middle of the copy left part of it. Nothing has moved yet.
		const files = join(backupDir, BACKUP_FILES);
		for (const rel of [...new Set([...journal.plan.backup, ...journal.replaced])]) copyOut(root, rel, join(files, rel));
		journal.state = "backed-up";
		saveJournal(backupDir, journal);
	}
	if (journal.state === "backed-up" || journal.state === "applying") {
		journal.state = "applying";
		const ops = journal.plan.ops;
		while (journal.next < ops.length) {
			const op = ops[journal.next]!;
			if (op.op === "write") {
				ensureDirs(root, parentOf(op.path), chown);
				chown(safeWrite(root, op.path, op.data, op.mode ?? 0o664));
			} else {
				move(spec, journal, op.from, op.to, chown);
			}
			journal.next++;
			saveJournal(backupDir, journal);
		}
		journal.state = "applied";
		saveJournal(backupDir, journal);
	}
	marker.write();
	journal.state = "done";
	journal.finishedAt = new Date().toISOString();
	saveJournal(backupDir, journal);
	return { migrated: true, resumed, backup: backupDir, moved: movedMap(journal.plan) };
}

/** Makes the directories of `rel`, refusing a file or a link in the way (a planted link must not redirect a move). */
function ensureDirs(root: string, rel: string, chown: (abs: string) => void): void {
	let at = "";
	for (const part of rel ? rel.split("/") : []) {
		at = at ? `${at}/${part}` : part;
		const kind = entryKind(root, at);
		if (kind !== null && kind !== "dir") throw new MigrationError("conflict", `${at} is in the way of a directory`);
	}
	makeDirs(root, rel, chown);
}

/**
 * Moves `from` to `to` idempotently: done already (only `to` there) → nothing; nothing at either → nothing (the source
 * went); a directory onto a directory → merged entry by entry; anything else onto something → a conflict.
 */
function move(spec: MigrationSpec, journal: Journal, from: string, to: string, chown: (abs: string) => void): void {
	const { root } = spec;
	const src = entryKind(root, from);
	if (src === null) return;
	const dst = entryKind(root, to);
	if (dst === null) {
		ensureDirs(root, parentOf(to), chown);
		journal.applied.push({ from, to });
		saveJournal(spec.backupDir, journal);
		renameEntry(root, from, to);
		return;
	}
	if (src === "dir" && dst === "dir") {
		for (const name of safeList(root, from)) move(spec, journal, `${from}/${name}`, `${to}/${name}`, chown);
		// The emptied source goes; a rollback makes it again.
		safeRemoveDir(root, from);
		return;
	}
	throw new MigrationError("conflict", `cannot move ${from}: ${to} is there already`);
}

/** What a migration's backup directory says, for `yard runner layout status`. */
export function migrationStatus(spec: Pick<MigrationSpec, "backupDir" | "marker">): { done: boolean; state: MigrationState | null; journal: Journal | null } {
	const journal = readJournal(spec.backupDir);
	return { done: spec.marker.exists(), state: journal?.state ?? null, journal };
}

export { rollbackMigration } from "./rollback.ts";
