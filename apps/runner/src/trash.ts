import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { BUNDLE_KINDS, kindOfBundleName } from "@yard/shared/objects";
import type { TrashedEntry } from "@yard/shared/protocol";
import { movePath, type Owner, removePath, statPath, writeFile } from "./fs/ops.ts";
import { safeList, safeReadText } from "./fs/safe.ts";
import { pingHeartbeat } from "./heartbeat.ts";
import { log } from "./log.ts";
import { restoreBundle, TRASH_DIR } from "./objects/rename.ts";
import { entryType } from "./objects/validate.ts";
import { RpcError } from "./rpc.ts";

/**
 * Deletes entries of a holding directory (trash, archive) that have been
 * there longer than `olderThanMs`. Only direct children are considered, and
 * only by when they were moved there. Returns the names removed.
 */
export function sweepDirectory(dir: string, olderThanMs: number, now = Date.now()): string[] {
	if (olderThanMs <= 0 || !existsSync(dir)) return [];
	const removed: string[] = [];
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		try {
			// Entries are named `<what>-<moved at, ms>`; fall back to the change time for anything else.
			const stamp = Number(name.match(/-(\d{13})$/)?.[1]) || statSync(path).ctimeMs;
			if (now - stamp < olderThanMs) continue;
			rmSync(path, { recursive: true, force: true });
			removed.push(name);
			// Said for every entry, so a copy that is gone for good can be traced in the logs.
			log.warn("archive_swept", { dir, entry: name, ageDays: Math.round(((now - stamp) / 86_400_000) * 10) / 10 });
		} catch (err) {
			log.warn("sweep_failed", { path, error: String(err) });
		}
	}
	if (removed.length) log.info("swept", { dir, removed: removed.length });
	return removed;
}

/**
 * One housekeeping run: empties `trash/` and old archives, then tells the heartbeat URL (when one is set) how it
 * went. A run that throws is logged and reported as failed, never thrown on: the timer that calls this keeps
 * going. Resolves once the ping is answered; callers do not wait for it.
 */
export function runHousekeeping(
	dirs: { trash: string; archive: string },
	config: { trashHours: number; archiveDays: number; housekeepingPingUrl: string | null },
	options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<void> {
	try {
		sweepDirectory(dirs.trash, config.trashHours * 3600_000);
		sweepDirectory(dirs.archive, config.archiveDays * 24 * 3600_000);
	} catch (err) {
		log.error("housekeeping_failed", { error: String(err) });
		return pingHeartbeat(config.housekeepingPingUrl, "fail", options);
	}
	return pingHeartbeat(config.housekeepingPingUrl, "success", options);
}

/*
 * A project's trash (plan A12, `trash@1`): what the Files page puts away goes to `.yard/trash/<name>-<ms>`, beside the
 * bundles `objects.trash` puts there. `.yard/trash/.index.json` says, per entry, where it came from and who put it
 * there; a bundle without a row goes back where its kind lives. Every move goes through the opened parents
 * (`movePath`, `removePath`), so a folder swapped for a link cannot move or delete anything outside the home.
 */

const INDEX = `${TRASH_DIR}/.index.json`;
const ENTRY = /^([A-Za-z0-9][A-Za-z0-9._-]{0,99})-(\d{13})$/;
const MAX_LISTED = 2000;

interface IndexRow {
	from: string;
	by: string | null;
	at: number;
}
type TrashIndex = Record<string, IndexRow>;

function readIndex(home: string): TrashIndex {
	const text = safeReadText(home, INDEX);
	if (!text) return {};
	try {
		const parsed = JSON.parse(text) as unknown;
		return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as TrashIndex) : {};
	} catch {
		return {};
	}
}

function writeIndex(home: string, owner: Owner, index: TrashIndex): void {
	writeFile(home, INDEX, `${JSON.stringify(index, null, "\t")}\n`, "utf8", owner);
}

/** A name that fits `ENTRY`: anything else becomes `-`, and it starts with a letter or digit. */
export function trashName(name: string): string {
	const cleaned = name
		.replace(/[^A-Za-z0-9._-]+/g, "-")
		.replace(/^[^A-Za-z0-9]+/, "")
		.slice(0, 100);
	return cleaned || "file";
}

/** Paths the Files page may not put away: the project's own folder of objects, and git's. */
function refusedPath(path: string): boolean {
	const top = path.split("/")[0];
	return top === ".yard" || top === ".git";
}

function entryOf(home: string, id: string, row: IndexRow | undefined): TrashedEntry | null {
	const match = ENTRY.exec(id);
	if (!match) return null;
	const stat = statPath(home, `${TRASH_DIR}/${id}`);
	if (!stat) return null;
	const name = match[1]!;
	const bundleKind = row ? null : kindOfBundleName(name);
	return {
		id,
		name: row ? (row.from.split("/").at(-1) ?? name) : name,
		from: row?.from ?? (bundleKind ? `${BUNDLE_KINDS[bundleKind].dir}/${name}` : name),
		dir: stat.dir,
		size: stat.dir ? null : stat.size,
		trashedAt: row?.at ?? Number(match[2]),
		by: row?.by ?? null,
		bundle: !row && bundleKind !== null,
	};
}

/** The project's trash, newest first. */
export function listTrash(home: string): { entries: TrashedEntry[]; truncated: boolean } {
	const index = readIndex(home);
	const ids = safeList(home, TRASH_DIR).filter((n) => ENTRY.test(n));
	const entries = ids
		.map((id) => entryOf(home, id, index[id]))
		.filter((e): e is TrashedEntry => e !== null)
		.sort((a, b) => b.trashedAt - a.trashedAt);
	return { entries: entries.slice(0, MAX_LISTED), truncated: entries.length > MAX_LISTED };
}

type Failure = { id: string; code: string; message: string };
const failureOf = (id: string, err: unknown): Failure => ({ id, code: err instanceof RpcError ? err.code : "failed", message: err instanceof Error ? err.message : String(err) });

/** Moves files and folders to the trash, each named `<name>-<ms>` (made unique), and notes where they came from. */
export function putInTrash(home: string, owner: Owner, paths: string[], by: string, now = Date.now()): { trashed: TrashedEntry[]; failed: Failure[] } {
	const index = readIndex(home);
	const trashed: TrashedEntry[] = [];
	const failed: Failure[] = [];
	for (const path of [...new Set(paths)]) {
		try {
			if (refusedPath(path)) throw new RpcError("invalid_path", "objects in .yard are trashed from their own page");
			if (entryType(home, path) === null) throw new RpcError("not_found", `${path} is not there`);
			const base = trashName(path.split("/").at(-1)!);
			let stamp = now;
			while (entryType(home, `${TRASH_DIR}/${base}-${stamp}`) !== null || index[`${base}-${stamp}`]) stamp++;
			const id = `${base}-${stamp}`;
			movePath(home, path, `${TRASH_DIR}/${id}`, owner);
			index[id] = { from: path, by, at: now };
			const entry = entryOf(home, id, index[id]);
			if (entry) trashed.push(entry);
		} catch (err) {
			failed.push(failureOf(path, err));
		}
	}
	if (trashed.length) writeIndex(home, owner, index);
	return { trashed, failed };
}

/** Puts entries back where they came from (a bundle where its kind lives); a place that is taken again fails with `exists`. */
export function restoreFromTrash(home: string, owner: Owner, ids: string[]): { restored: { id: string; path: string }[]; failed: Failure[] } {
	const index = readIndex(home);
	const restored: { id: string; path: string }[] = [];
	const failed: Failure[] = [];
	let changed = false;
	for (const id of [...new Set(ids)]) {
		try {
			if (!ENTRY.test(id)) throw new RpcError("invalid_path", "not a trash entry");
			const at = `${TRASH_DIR}/${id}`;
			const type = entryType(home, at);
			if (type === null) throw new RpcError("not_found", "no such entry in the trash");
			const row = index[id];
			if (!row) {
				restored.push({ id, path: restoreBundle(home, owner, at).path });
				continue;
			}
			if (refusedPath(row.from)) throw new RpcError("invalid_path", "not a place files go back to");
			if (entryType(home, row.from) !== null) throw new RpcError("exists", `${row.from} exists again; move it first`);
			movePath(home, at, row.from, owner);
			delete index[id];
			changed = true;
			restored.push({ id, path: row.from });
		} catch (err) {
			failed.push(failureOf(id, err));
		}
	}
	if (changed) writeIndex(home, owner, index);
	return { restored, failed };
}

/** Deletes entries for good. Ones that are gone already count as removed. */
export function purgeTrash(home: string, owner: Owner, ids: string[]): { removed: string[] } {
	const index = readIndex(home);
	const removed: string[] = [];
	for (const id of [...new Set(ids)]) {
		if (!ENTRY.test(id)) continue;
		if (entryType(home, `${TRASH_DIR}/${id}`) !== null) removePath(home, `${TRASH_DIR}/${id}`);
		delete index[id];
		removed.push(id);
	}
	if (removed.length) writeIndex(home, owner, index);
	return { removed };
}
