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

export interface Manifest {
	version: 1;
	workspaceId: string;
	updatedAt: string;
	files: ManifestEntry[];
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
export async function diffManifest(home: string, dirs: string[], previous: Manifest | null, workspaceId: string): Promise<{ manifest: Manifest; changed: ManifestEntry[]; skipped: string[] }> {
	const before = new Map((previous?.files ?? []).map((f) => [f.path, f]));
	const files: ManifestEntry[] = [];
	const changed: ManifestEntry[] = [];
	const skipped: string[] = [];
	for (const file of walkFiles(home, dirs)) {
		if (file.size > MAX_OBJECT_BYTES) {
			skipped.push(file.path);
			continue;
		}
		const old = before.get(file.path);
		if (old && old.size === file.size && old.mtimeMs === file.mtimeMs) {
			files.push(old);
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
	}
	return { manifest: { version: 1, workspaceId, updatedAt: new Date().toISOString(), files }, changed, skipped };
}
