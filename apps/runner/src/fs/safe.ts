import { randomBytes } from "node:crypto";
import { closeSync, constants, copyFileSync, existsSync, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, readdirSync, readlinkSync, readSync, realpathSync, renameSync, rmdirSync, rmSync, type Stats, writeSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import { log } from "../log.ts";
import { RpcError } from "../rpc.ts";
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
 *   files, then prove the inode they opened is inside `root` (`openUnder`):
 *   the jail checks a path, but a parent directory swapped for a symlink
 *   between that check and the `open` would otherwise take the read out;
 * - directories are opened once and everything below them is reached
 *   through `/proc/self/fd/<fd>` (`openDirUnder`), the equivalent of
 *   `openat`/`renameat`: no ancestor is resolved by name again.
 */

const MAX_READ = 16 * 1024 * 1024;

/** `/proc/self/fd` names an open fd's inode without resolving any path again. Linux only; elsewhere checks fall back to comparing inodes. */
const PROC_FD = existsSync("/proc/self/fd") ? "/proc/self/fd" : null;

const escape = (why: string) => new RpcError("invalid_path", why);

/**
 * Windows (direct mode) cannot open a directory as a file descriptor and has no `O_NOFOLLOW`: a directory there is
 * checked by the jail and `lstat`, and reached by its path. The runner and the workspace's programs run as the same
 * account on Windows anyway (there is no workspace user to defend against), so this loses no separation it had.
 */
const WINDOWS = process.platform === "win32";

function openedDirByPath(abs: string): Opened {
	const stat = lstatSync(abs);
	if (stat.isSymbolicLink() || !stat.isDirectory()) throw Object.assign(new Error(`ENOTDIR: not a directory, open '${abs}'`), { code: "ENOTDIR" });
	return { fd: -1, stat, path: abs, close: () => {} };
}

function insideRoot(root: string, path: string): boolean {
	const real = realpathSync(root);
	return path === real || path.startsWith(real + sep);
}

/** Throws unless the inode behind `fd` is the one `again()` names now, inside `root`. */
function verifyOpened(fd: number, stat: Stats, root: string, again: () => string): void {
	if (PROC_FD) {
		const opened = readlinkSync(`${PROC_FD}/${fd}`).replace(/ \(deleted\)$/, "");
		if (!insideRoot(root, opened)) throw escape("path resolves outside the workspace");
		return;
	}
	let now: Stats;
	try {
		now = lstatSync(again());
	} catch {
		throw escape("path changed while it was opened");
	}
	if (now.dev !== stat.dev || now.ino !== stat.ino) throw escape("path changed while it was opened");
}

export interface Opened {
	fd: number;
	stat: Stats;
	/** A path that names the opened inode itself (`/proc/self/fd/<fd>` on Linux); entries below a directory are reached through it. */
	path: string;
	close(): void;
}

function opened(fd: number, stat: Stats, abs: string): Opened {
	return { fd, stat, path: PROC_FD ? `${PROC_FD}/${fd}` : abs, close: () => closeSync(fd) };
}

/**
 * Opens a file under `root` for reading: the jail resolves the path, the final component is opened with `O_NOFOLLOW`
 * (and `O_NONBLOCK`, so a planted FIFO cannot hang the runner), and the opened inode is proven to be inside `root`.
 * Throws `invalid_path` for an escape and the `open` error (ENOENT, ELOOP) otherwise. The caller closes it.
 */
export function openUnder(root: string, relPath: string): Opened {
	const abs = assertChildOfRoot(root, relPath);
	const fd = openSync(abs, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	try {
		const stat = fstatSync(fd);
		verifyOpened(fd, stat, root, () => assertChildOfRoot(root, relPath));
		return opened(fd, stat, abs);
	} catch (err) {
		closeSync(fd);
		throw err;
	}
}

/** Opens a directory under `root` (the root itself for "") the same way. Throws as `openUnder`, ENOTDIR for a file. */
export function openDirUnder(root: string, relPath: string): Opened {
	const abs = assertUnderRoot(root, relPath);
	if (WINDOWS) return openedDirByPath(abs);
	const fd = openSync(abs, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
	try {
		const stat = fstatSync(fd);
		verifyOpened(fd, stat, root, () => assertUnderRoot(root, relPath));
		return opened(fd, stat, abs);
	} catch (err) {
		closeSync(fd);
		throw err;
	}
}

/**
 * Opens the real directory `name` inside an open directory, never through a link: `openat(parent, name, O_NOFOLLOW)`.
 * Null when it is missing, a link or not a directory.
 */
export function openChildDir(parent: Opened, name: string): Opened | null {
	const abs = join(parent.path, name);
	if (WINDOWS) {
		try {
			return openedDirByPath(abs);
		} catch {
			return null;
		}
	}
	let fd: number;
	try {
		fd = openSync(abs, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
	} catch {
		return null;
	}
	const stat = fstatSync(fd);
	if (!PROC_FD) {
		// Without /proc the name is resolved again by path: only accept it when it is still the same inode.
		try {
			const now = lstatSync(abs);
			if (now.dev !== stat.dev || now.ino !== stat.ino) throw new Error("changed");
		} catch {
			closeSync(fd);
			return null;
		}
	}
	return opened(fd, stat, abs);
}

/**
 * Runs `fn` with the verified parent directory of an entry and the entry's name, for operations on the entry itself
 * (lstat, rename, remove): the parent is opened once, so a parent swapped for a symlink afterwards changes nothing.
 */
export function withEntryUnder<T>(root: string, relPath: string, fn: (parent: Opened, name: string) => T): T {
	const abs = assertEntryUnderRoot(root, relPath);
	const name = basename(abs);
	const real = realpathSync(root);
	const parentRel = dirname(abs) === real ? "" : dirname(abs).slice(real.length + 1);
	const parent = openDirUnder(root, parentRel);
	try {
		return fn(parent, name);
	} finally {
		parent.close();
	}
}

function readAll(fd: number, size: number, from = 0): Buffer {
	const buf = Buffer.alloc(size);
	let read = 0;
	while (read < size) {
		const n = readSync(fd, buf, read, size - read, from + read);
		if (n === 0) break;
		read += n;
	}
	return buf.subarray(0, read);
}

/**
 * A regular file's first `maxBytes`, with its full size: what `fs.read` returns. Throws `not_found`, `not_a_file` or
 * `invalid_path`; never reads through a symlink at any component.
 */
export function safeReadCapped(root: string, relPath: string, maxBytes: number): { data: Buffer; size: number } {
	const file = safeOpenFile(root, relPath);
	try {
		return { data: readAll(file.fd, Math.min(file.stat.size, maxBytes)), size: file.stat.size };
	} finally {
		file.close();
	}
}

/**
 * Opens a regular file under `root` to read it in pieces (`fs.readStream`, the direct file route), with the same
 * checks as `safeReadCapped`: throws `not_found`, `not_a_file` or `invalid_path`. The caller closes it.
 */
export function safeOpenFile(root: string, relPath: string): Opened {
	let file: Opened;
	try {
		file = openUnder(root, relPath);
	} catch (err) {
		if (err instanceof RpcError) throw err;
		const code = (err as { code?: string }).code;
		if (code === "ELOOP") throw escape("path is a link");
		throw new RpcError("not_found", "file not found");
	}
	if (!file.stat.isFile()) {
		file.close();
		throw new RpcError("not_a_file", "not a file");
	}
	return file;
}

/** Up to `length` bytes of an opened file from `position`; fewer at its end. */
export function readAt(fd: number, length: number, position: number): Buffer {
	return readAll(fd, length, position);
}


/** Creates a directory (and its parents) under `root`. Returns its real path. */
export function safeMkdir(root: string, relPath: string): string {
	mkdirSync(assertUnderRoot(root, relPath), { recursive: true });
	// Checked again now that it exists: the first check stopped at the first missing component.
	return assertUnderRoot(root, relPath);
}

/** How `replaceWith` moves and copies files; tests replace them to act out Windows. */
export interface ReplaceIo {
	platform: NodeJS.Platform;
	rename: (from: string, to: string) => void;
	copy: (from: string, to: string) => void;
	remove: (path: string) => void;
	sleep: (ms: number) => void;
}

const defaultReplaceIo = (): ReplaceIo => ({
	platform: process.platform,
	rename: renameSync,
	copy: copyFileSync,
	remove: (path) => rmSync(path, { force: true }),
	sleep: (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
});

/** Windows codes for a file another process has open (git, an editor, an antivirus scan): worth a short retry. */
const BUSY = new Set(["EPERM", "EBUSY", "EACCES"]);
const RETRY_MS = [50, 100, 200, 400, 800];

/**
 * Puts the finished temporary file `tmp` in place of `target` (both in the same, already verified directory) and never
 * leaves `tmp` behind.
 *
 * POSIX: one `rename`, atomic, through the opened parent directory.
 *
 * Windows: `rename` first. Windows refuses to rename over a file another program has open (git, an editor, a virus
 * scan: EPERM, EBUSY or EACCES), so when it fails the file is copied over the target instead, retried for about 1.5 s
 * while the target is busy, and then fails with a message that names the target. A copy is not atomic, which costs
 * nothing there: the runner and the workspace's programs run as the same account on Windows (see the top of this file).
 *
 * (The `ENOENT … rename '…\info\.yard-tmp-…' -> '…\info\C:\…\info\exclude'` of runners before 0.50.2 was not this:
 * `withEntryUnder` took the name after the last `/`, which a Windows path does not have. It uses `basename` since.)
 */
export function replaceWith(tmp: string, target: string, io: ReplaceIo = defaultReplaceIo()): void {
	try {
		io.rename(tmp, target);
		return;
	} catch (err) {
		if (io.platform !== "win32") {
			io.remove(tmp);
			throw err;
		}
	}
	try {
		for (let attempt = 0; ; attempt++) {
			try {
				io.copy(tmp, target);
				return;
			} catch (err) {
				const code = (err as { code?: string }).code ?? "";
				if (!BUSY.has(code) || attempt >= RETRY_MS.length) {
					throw Object.assign(new Error(`${code ? `${code}: ` : ""}could not replace ${target}${BUSY.has(code) ? " (another program has it open; close it and try again)" : `: ${(err as Error).message}`}`), { code });
				}
				io.sleep(RETRY_MS[attempt]!);
			}
		}
	} finally {
		io.remove(tmp);
	}
}

/**
 * Moves a directory. Windows refuses while any program has something in it open or works in it (an agent that is just
 * ending, git, a virus scan), so there it is tried again for about 6 s, and then fails saying so.
 */
export async function moveDir(from: string, to: string, io: { platform: string; rename: (from: string, to: string) => void; sleep: (ms: number) => Promise<unknown> } = { platform: process.platform, rename: renameSync, sleep: (ms) => Bun.sleep(ms) }): Promise<void> {
	const waits = [...RETRY_MS, 1500, 3000];
	for (let attempt = 0; ; attempt++) {
		try {
			io.rename(from, to);
			return;
		} catch (err) {
			const code = (err as { code?: string }).code ?? "";
			if (io.platform !== "win32" || !BUSY.has(code)) throw err;
			if (attempt >= waits.length) throw Object.assign(new Error(`${code}: could not move ${from} (another program has a file in it open or is running in it; close it and try again)`), { code });
			await io.sleep(waits[attempt]!);
		}
	}
}

/** Writes a file under `root`, replacing whatever has that name. Returns its path. */
export function safeWrite(root: string, relPath: string, data: string | Uint8Array, mode = 0o664): string {
	const abs = assertEntryUnderRoot(root, relPath);
	mkdirSync(dirname(abs), { recursive: true });
	// The temporary file and the rename go through the opened parent directory, so a parent swapped for a symlink
	// after the check above cannot move the write outside `root`.
	withEntryUnder(root, relPath, (parent, name) => {
		const tmp = join(parent.path, `.yard-tmp-${randomBytes(8).toString("hex")}`);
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
		replaceWith(tmp, join(parent.path, name));
	});
	return abs;
}

/**
 * Rewrites a regular file under `root` in place (same inode), or creates it with `safeWrite` when it is missing. For a
 * file a running container has bind-mounted (`/etc/passwd` of a box): a rename would leave the box on the old inode.
 * A link in its place is never written through (`O_NOFOLLOW`); it is replaced like `safeWrite` replaces one.
 */
export function safeOverwrite(root: string, relPath: string, data: string, mode = 0o644): string {
	const abs = assertEntryUnderRoot(root, relPath);
	const done = withEntryUnder(root, relPath, (parent, name) => {
		let fd: number;
		try {
			fd = openSync(join(parent.path, name), constants.O_WRONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
		} catch {
			return false;
		}
		try {
			if (!fstatSync(fd).isFile()) return false;
			ftruncateSync(fd, 0);
			const bytes = Buffer.from(data, "utf8");
			let written = 0;
			while (written < bytes.length) written += writeSync(fd, bytes, written, bytes.length - written, written);
			return true;
		} finally {
			closeSync(fd);
		}
	});
	if (!done) safeWrite(root, relPath, data, mode);
	return abs;
}

/**
 * `safeWrite` for a body that arrives in chunks (a download): written to a fresh file in the opened parent directory
 * and renamed over the target. Returns the number of bytes written.
 */
export async function safeWriteStream(root: string, relPath: string, chunks: AsyncIterable<Uint8Array>, mode = 0o664): Promise<number> {
	const abs = assertEntryUnderRoot(root, relPath);
	mkdirSync(dirname(abs), { recursive: true });
	const name = basename(abs);
	const real = realpathSync(root);
	const parent = openDirUnder(root, dirname(abs) === real ? "" : dirname(abs).slice(real.length + 1));
	const tmp = join(parent.path, `.yard-tmp-${randomBytes(8).toString("hex")}`);
	let size = 0;
	try {
		const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, mode);
		try {
			for await (const chunk of chunks) {
				let written = 0;
				while (written < chunk.length) written += writeSync(fd, chunk, written, chunk.length - written);
				size += chunk.length;
			}
		} finally {
			closeSync(fd);
		}
		replaceWith(tmp, join(parent.path, name));
	} catch (err) {
		rmSync(tmp, { force: true });
		throw err;
	} finally {
		parent.close();
	}
	return size;
}

/** A regular file's contents, or null when it is missing, not a regular file, or resolves outside `root`. */
export function safeRead(root: string, relPath: string, maxBytes = MAX_READ): Buffer | null {
	let file: Opened;
	try {
		file = openUnder(root, relPath);
	} catch (err) {
		if ((err as { code?: string }).code === "invalid_path") log.warn("unsafe_path_refused", { root, path: relPath, reason: (err as Error).message });
		return null;
	}
	try {
		if (!file.stat.isFile()) return null;
		return readAll(file.fd, Math.min(file.stat.size, maxBytes));
	} finally {
		file.close();
	}
}

/**
 * What was appended to a regular file since `offset`, at most `maxBytes` of it, and the file's size now: how a log
 * that is still being written is followed. Null as `safeRead`. A file that became shorter is read from its start.
 */
export function safeReadFrom(root: string, relPath: string, offset: number, maxBytes = 1024 * 1024): { data: Buffer; size: number; offset: number } | null {
	let file: Opened;
	try {
		file = openUnder(root, relPath);
	} catch {
		return null;
	}
	try {
		const { stat } = file;
		if (!stat.isFile()) return null;
		const from = offset > stat.size ? 0 : offset;
		const data = readAll(file.fd, Math.min(stat.size - from, maxBytes), from);
		return { data, size: stat.size, offset: from + data.length };
	} finally {
		file.close();
	}
}

/** Removes an empty directory under `root` (never the root, never through a link). Missing or not empty: left as it is. */
export function safeRemoveDir(root: string, relPath: string): void {
	try {
		rmdirSync(assertEntryUnderRoot(root, relPath));
	} catch {
		// Not empty, or gone already.
	}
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
	let dir: Opened;
	try {
		dir = openDirUnder(root, relPath);
	} catch {
		return [];
	}
	try {
		return readdirSync(dir.path);
	} catch {
		return [];
	} finally {
		dir.close();
	}
}

/** Copies one regular file between two jailed directories. False when the source is missing or not allowed. */
export function safeCopy(fromRoot: string, fromRel: string, toRoot: string, toRel: string, maxBytes = 512 * 1024 * 1024): boolean {
	const data = safeRead(fromRoot, fromRel, maxBytes);
	if (data === null) return false;
	safeWrite(toRoot, toRel, data);
	return true;
}
