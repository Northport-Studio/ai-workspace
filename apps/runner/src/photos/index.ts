/**
 * The photo indexer (plan A38): every image and video in the project folder, with its sha256 and EXIF. Files are
 * found and read through the jail (`listFiles`, `safeOpenFile`: links are never followed); nothing is moved or
 * changed. What was read is cached by path, size and time in `<runtime>/photo-index/index.json`, so a second scan
 * only reads the files that changed. Not `.yard/` (bundles, runtime state), repos or worktrees.
 */
import { PHOTO_SCAN_MAX, type PhotoEntry } from "@yard/shared/protocol";
import type { Owner } from "../fs/ops.ts";
import { ensureDir, listFiles, statPath } from "../fs/ops.ts";
import { readAt, safeOpenFile, safeReadText, safeWrite } from "../fs/safe.ts";
import { runtimeDir } from "../fs/layout.ts";
import { type ExifRead, exifSafe } from "./exif.ts";

const IMAGE = new Set(["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif", "tif", "tiff", "dng", "cr2", "cr3", "nef", "arw", "raf", "orf", "rw2"]);
const VIDEO = new Set(["mp4", "mov", "m4v", "webm", "mkv", "avi", "3gp"]);
const SKIP = [".yard", "repos", "worktrees", "node_modules"];
const EXIF_BATCH = 200;

export const photoKindOf = (path: string): "photo" | "video" | null => {
	const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
	return IMAGE.has(ext) ? "photo" : VIDEO.has(ext) ? "video" : null;
};

export const photoIndexDir = (home: string): string => `${runtimeDir(home)}/photo-index`;
export const photoIndexFile = (home: string): string => `${photoIndexDir(home)}/index.json`;

interface Cached {
	size: number;
	mtimeMs: number;
	entry: PhotoEntry;
}

export interface ScanDeps {
	/** EXIF of these paths (relative to the home), by path; null when there is no exiftool. */
	exif: (paths: string[]) => Promise<Map<string, ExifRead> | null>;
}

/** The sha256 of a file under `home`, read in 1 MB pieces through the jail. */
export function sha256Under(home: string, path: string): string {
	const file = safeOpenFile(home, path);
	try {
		const hash = new Bun.CryptoHasher("sha256");
		for (let at = 0; ; ) {
			const piece = readAt(file.fd, 1024 * 1024, at);
			if (piece.length === 0) break;
			hash.update(piece);
			at += piece.length;
		}
		return hash.digest("hex");
	} finally {
		file.close();
	}
}

function readCache(home: string): Map<string, Cached> {
	try {
		const parsed = JSON.parse(safeReadText(home, photoIndexFile(home)) ?? "{}") as { v?: number; files?: Record<string, Cached> };
		return parsed.v === 1 && parsed.files ? new Map(Object.entries(parsed.files)) : new Map();
	} catch {
		return new Map();
	}
}

/**
 * The machine a photo came from: the first key of its version vector (the machine that wrote the file first, as
 * `bumpVector` keeps keys in the order they were added), else this machine when the file never travelled.
 */
export function photoSource(vv: Record<string, number> | undefined, self: string | null): string | null {
	const first = vv ? Object.keys(vv)[0] : undefined;
	return (first ?? self)?.slice(0, 64) ?? null;
}

export async function scanPhotos(home: string, owner: Owner, deps: ScanDeps): Promise<{ photos: PhotoEntry[]; truncated: boolean; tools: { exiftool: boolean } }> {
	const listed = listFiles(home, { skip: SKIP, cap: PHOTO_SCAN_MAX * 10 });
	const cache = readCache(home);
	const photos: PhotoEntry[] = [];
	const fresh: PhotoEntry[] = [];
	let truncated = listed.truncated;
	for (const path of listed.files) {
		const kind = photoKindOf(path);
		if (!kind) continue;
		if (photos.length >= PHOTO_SCAN_MAX) {
			truncated = true;
			break;
		}
		const stat = statPath(home, path);
		if (!stat || stat.dir) continue;
		const hit = cache.get(path);
		if (hit && hit.size === stat.size && hit.mtimeMs === stat.mtimeMs) {
			photos.push(hit.entry);
			continue;
		}
		let sha256: string;
		try {
			sha256 = sha256Under(home, path);
		} catch {
			continue; // gone, or a link: not a photo of this folder
		}
		const entry: PhotoEntry = { path, kind, sha256, size: stat.size, mtimeMs: stat.mtimeMs, takenAt: null, width: null, height: null, durationMs: null, shotBy: null, exif: null };
		photos.push(entry);
		fresh.push(entry);
	}

	let exiftool = true;
	const readable = fresh.filter((e) => exifSafe(e.path));
	for (let i = 0; i < readable.length; i += EXIF_BATCH) {
		const batch = readable.slice(i, i + EXIF_BATCH);
		const read = await deps.exif(batch.map((e) => e.path));
		if (!read) {
			exiftool = false;
			break;
		}
		for (const e of batch) {
			const r = read.get(e.path);
			if (r) Object.assign(e, r);
		}
	}
	// No date in the file: its time is the best there is.
	for (const e of fresh) e.takenAt ??= new Date(e.mtimeMs).toISOString();

	// The cache keeps what was read with exiftool only, so a box that gains it reads the files again.
	if (fresh.length || cache.size !== photos.length) {
		const files: Record<string, Cached> = {};
		for (const e of photos) {
			const was = cache.get(e.path);
			if (fresh.includes(e) ? exiftool : was) files[e.path] = { size: e.size, mtimeMs: e.mtimeMs, entry: e };
		}
		ensureDir(home, photoIndexDir(home), owner);
		safeWrite(home, photoIndexFile(home), JSON.stringify({ v: 1, files }));
	}
	return { photos, truncated, tools: { exiftool } };
}
