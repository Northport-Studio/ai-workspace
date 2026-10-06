import { randomBytes } from "node:crypto";
import { closeSync, constants, fstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { log } from "../log.ts";
import { assertChildOfRoot, assertEntryUnderRoot, assertUnderRoot } from "./jail.ts";

/**
 * File access for code that runs on the host, usually as root, inside a
 * directory the workspace user controls. That user can plant a symlink
 * anywhere in it, so nothing here follows one out of `root`:
 *
 * - every path goes through the jail (each component checked, symlinks
 *   resolved and required to stay inside);
 * - writes go to a fresh, randomly named file opened with `O_EXCL |
 *   O_NOFOLLOW` and are then renamed over the target, which replaces a
 *   symlink rather than writing through it;
 * - reads open the resolved path with `O_NOFOLLOW` and accept only regular
 *   files.
 */

const MAX_READ = 16 * 1024 * 1024;

/** Creates a directory (and its parents) under `root`. Returns its real path. */
export function safeMkdir(root: string, relPath: string): string {
	mkdirSync(assertUnderRoot(root, relPath), { recursive: true });
	// Checked again now that it exists: the first check stopped at the first missing component.
	return assertUnderRoot(root, relPath);
}

/** Writes a file under `root`, replacing whatever has that name. Returns its path. */
export function safeWrite(root: string, relPath: string, data: string | Uint8Array, mode = 0o644): string {
	const abs = assertEntryUnderRoot(root, relPath);
	const dir = dirname(abs);
	mkdirSync(dir, { recursive: true });
	const tmp = join(dir, `.yard-tmp-${randomBytes(8).toString("hex")}`);
	const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, mode);
	try {
		const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : data;
		let written = 0;
		while (written < bytes.length) written += writeSync(fd, bytes, written, bytes.length - written);
	} catch (err) {
		closeSync(fd);
		rmSync(tmp, { force: true });
		throw err;
	}
	closeSync(fd);
	try {
		renameSync(tmp, abs);
	} catch (err) {
		rmSync(tmp, { force: true });
		throw err;
	}
	return abs;
}

/** A regular file's contents, or null when it is missing, not a regular file, or resolves outside `root`. */
export function safeRead(root: string, relPath: string, maxBytes = MAX_READ): Buffer | null {
	let abs: string;
	try {
		abs = assertChildOfRoot(root, relPath);
	} catch (err) {
		if ((err as { code?: string }).code === "invalid_path") log.warn("unsafe_path_refused", { root, path: relPath, reason: (err as Error).message });
		return null;
	}
	let fd: number;
	try {
		fd = openSync(abs, constants.O_RDONLY | constants.O_NOFOLLOW);
	} catch {
		return null;
	}
	try {
		const stat = fstatSync(fd);
		if (!stat.isFile()) return null;
		const size = Math.min(stat.size, maxBytes);
		const buf = Buffer.alloc(size);
		let read = 0;
		while (read < size) {
			const n = readSync(fd, buf, read, size - read, read);
			if (n === 0) break;
			read += n;
		}
		return buf.subarray(0, read);
	} finally {
		closeSync(fd);
	}
}

/**
 * Appends to a regular file under `root`, creating it (as `safeWrite` does) when it is missing. Like a read, the final
 * component is opened with `O_NOFOLLOW` and must be a regular file, so a planted symlink is refused, not written through.
 */
export function safeAppend(root: string, relPath: string, data: string | Uint8Array): string {
	const abs = assertChildOfRoot(root, relPath);
	let fd: number;
	try {
		fd = openSync(abs, constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW);
	} catch (err) {
		if ((err as { code?: string }).code === "ENOENT") return safeWrite(root, relPath, data);
		throw err;
	}
	try {
		if (!fstatSync(fd).isFile()) throw new Error(`${relPath} is not a regular file`);
		const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : data;
		let written = 0;
		while (written < bytes.length) written += writeSync(fd, bytes, written, bytes.length - written);
	} finally {
		closeSync(fd);
	}
	return abs;
}

export const safeReadText = (root: string, relPath: string): string | null => safeRead(root, relPath)?.toString("utf8") ?? null;

/** Removes one file or symlink (never a directory, never a link's target). */
export function safeRemove(root: string, relPath: string): void {
	try {
		rmSync(assertEntryUnderRoot(root, relPath), { force: true });
	} catch (err) {
		log.warn("unsafe_path_refused", { root, path: relPath, reason: (err as Error).message });
	}
}

/** Names in a directory under `root`; empty when it is missing or not inside. */
export function safeList(root: string, relPath: string): string[] {
	try {
		return readdirSync(assertUnderRoot(root, relPath));
	} catch {
		return [];
	}
}

/** Copies one regular file between two jailed directories. False when the source is missing or not allowed. */
export function safeCopy(fromRoot: string, fromRel: string, toRoot: string, toRel: string, maxBytes = 512 * 1024 * 1024): boolean {
	const data = safeRead(fromRoot, fromRel, maxBytes);
	if (data === null) return false;
	safeWrite(toRoot, toRel, data);
	return true;
}
