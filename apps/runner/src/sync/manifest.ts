import { createHash } from "node:crypto";
import { createReadStream, lstatSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { openUnder, type Opened } from "../fs/safe.ts";

export interface ManifestEntry {
	path: string;
	size: number;
	mtimeMs: number;
	sha256: string;
}

/** A path (a file or a whole directory) that moved on disk since the last manifest, as a migration records it. */
export interface ManifestMove {
	from: string;
	to: string;
}

/**
 * Version 2 adds `moves`: what moved since the manifest before, so a reader (and the bucket) can follow a file to its
 * new key instead of seeing one file deleted and another one made.
 */
export interface Manifest {
	version: 1 | 2;
	workspaceId: string;
	updatedAt: string;
	files: ManifestEntry[];
	moves?: ManifestMove[];
	/**
	 * v2 only: paths (a file, or a directory and everything under it) a machine keeps whatever its storage mode does
	 * (plan O, O21): `sync/policy.ts` never evicts them. A v1 manifest has none.
	 */
	keep?: string[];
}

const isEntry = (e: unknown): e is ManifestEntry => {
	if (!e || typeof e !== "object") return false;
	const f = e as Record<string, unknown>;
	return typeof f.path === "string" && MOVE_PATH.test(f.path) && typeof f.size === "number" && f.size >= 0 && typeof f.mtimeMs === "number" && typeof f.sha256 === "string";
};

/**
 * Reads a manifest of either version (one downloaded from the bucket, or this runner's own copy) as a v2: a v1 one
 * gets no moves and no keep list. Entries, moves and keep paths that are not plain relative paths are dropped, since
 * a bucket's manifest is untrusted. Null: not a manifest at all.
 */
export function readManifest(raw: unknown): (Manifest & { moves: ManifestMove[]; keep: string[] }) | null {
	if (!raw || typeof raw !== "object") return null;
	const m = raw as Record<string, unknown>;
	if (m.version !== 1 && m.version !== 2) return null;
	if (typeof m.workspaceId !== "string" || !Array.isArray(m.files)) return null;
	const files = m.files.filter(isEntry).map((f) => ({ path: f.path, size: f.size, mtimeMs: f.mtimeMs, sha256: f.sha256 }));
	const v2 = m.version === 2;
	const moves = v2 && Array.isArray(m.moves) ? m.moves.filter((x): x is ManifestMove => !!x && typeof x === "object" && typeof x.from === "string" && typeof x.to === "string" && validMove(x)) : [];
	const keep = v2 && Array.isArray(m.keep) ? m.keep.filter((p): p is string => typeof p === "string" && MOVE_PATH.test(p)) : [];
	return { version: v2 ? 2 : 1, workspaceId: m.workspaceId, updatedAt: typeof m.updatedAt === "string" ? m.updatedAt : "", files, moves, keep };
}

/** A file that only moved: its bytes are in the bucket at `from` already, and are copied there, not uploaded. */
export interface MovedEntry {
	from: string;
	entry: ManifestEntry;
}

const MOVE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[^\0]+$/;
/** A move as recorded: both sides relative, no `..`, no NUL. */
export const validMove = (move: ManifestMove): boolean => MOVE_PATH.test(move.from) && MOVE_PATH.test(move.to) && move.from !== move.to;

/** `path` after `moves` (applied in order; a move of a directory takes everything under it). */
export function movedPath(path: string, moves: readonly ManifestMove[]): string {
	let at = path;
	for (const { from, to } of moves) {
		if (at === from) at = to;
		else if (at.startsWith(`${from}/`)) at = `${to}${at.slice(from.length)}`;
	}
	return at;
}

/** Directory names that are never backed up file-by-file (git data travels as bundles). */
const SKIP = new Set([".git", "node_modules"]);
/** Files larger than a single PUT allows are reported, not uploaded. */
export const MAX_OBJECT_BYTES = 5 * 1024 * 1024 * 1024;

/** Hashes a regular file under `home` through one verified fd (`openUnder`): never through a symlink. */
export function sha256File(home: string, relPath: string): Promise<string> {
	let file: Opened;
	try {
		file = openUnder(home, relPath);
	} catch (err) {
		return Promise.reject(err);
	}
	if (!file.stat.isFile()) {
		file.close();
		return Promise.reject(new Error("not a regular file"));
	}
	return new Promise<string>((resolve, reject) => {
		const hash = createHash("sha256");
		createReadStream("", { fd: file.fd, autoClose: false })
			.on("data", (chunk) => hash.update(chunk))
			.on("end", () => resolve(hash.digest("hex")))
			.on("error", reject);
	}).finally(() => file.close());
}

/** Regular files under `dirs` (relative to `home`). Symlinks are skipped: their targets may be outside the workspace. */
export function walkFiles(home: string, dirs: string[]): { path: string; size: number; mtimeMs: number }[] {
	const out: { path: string; size: number; mtimeMs: number }[] = [];
	const visit = (abs: string) => {
		let stat: ReturnType<typeof lstatSync>;
		try {
			stat = lstatSync(abs);
		} catch {
			return;
		}
		if (stat.isSymbolicLink()) return;
		if (stat.isDirectory()) {
			for (const name of readdirSync(abs).sort()) if (!SKIP.has(name)) visit(join(abs, name));
		} else if (stat.isFile()) {
			out.push({ path: relative(home, abs), size: stat.size, mtimeMs: Math.floor(stat.mtimeMs) });
		}
	};
	for (const dir of dirs) visit(join(home, dir));
	return out;
}

/**
 * Builds the next manifest, hashing only files whose size or mtime changed
 * since `previous`. Returns the entries that need uploading.
 */
export async function diffManifest(
	home: string,
	dirs: string[],
	previous: Manifest | null,
	workspaceId: string,
	moves: readonly ManifestMove[] = [],
): Promise<{ manifest: Manifest; changed: ManifestEntry[]; skipped: string[]; moved: MovedEntry[] }> {
	const valid = moves.filter(validMove);
	// The previous entries at the paths they have now: a moved file whose size and mtime are the same is the same file.
	const before = new Map<string, ManifestEntry & { from?: string }>();
	for (const f of previous?.files ?? []) {
		const path = movedPath(f.path, valid);
		before.set(path, path === f.path ? f : { ...f, path, from: f.path });
	}
	const files: ManifestEntry[] = [];
	const changed: ManifestEntry[] = [];
	const skipped: string[] = [];
	const moved: MovedEntry[] = [];
	for (const file of walkFiles(home, dirs)) {
		if (file.size > MAX_OBJECT_BYTES) {
			skipped.push(file.path);
			continue;
		}
		const old = before.get(file.path);
		if (old && old.size === file.size && old.mtimeMs === file.mtimeMs) {
			const { from, ...entry } = old;
			files.push(entry);
			if (from !== undefined) moved.push({ from, entry });
			continue;
		}
		let sha256: string;
		try {
			sha256 = await sha256File(home, file.path);
		} catch {
			// Gone, or replaced by something that is not a regular file inside the home, since the walk.
			continue;
		}
		const entry = { ...file, sha256 };
		files.push(entry);
		if (!old || old.sha256 !== entry.sha256) changed.push(entry);
		// Moved and touched, same bytes: still only a copy.
		else if (old.from !== undefined) moved.push({ from: old.from, entry });
	}
	const manifest: Manifest = { version: 2, workspaceId, updatedAt: new Date().toISOString(), files, ...(valid.length ? { moves: [...valid] } : {}) };
	return { manifest, changed, skipped, moved };
}
