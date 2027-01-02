import { lchownSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, type Stats } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import type { FsEntry } from "@yard/shared/protocol";
import { RpcError } from "../rpc.ts";
import { openChildDir, openDirUnder, type Opened, safeRead, safeReadCapped, safeWrite, withEntryUnder } from "./safe.ts";
import { assertChildOfRoot, assertEntryUnderRoot, assertUnderRoot } from "./jail.ts";

/*
 * Everything here runs on the host (as root in production) on files the workspace user owns and can swap for
 * symlinks at any moment. So nothing acts on a path it checked earlier: directories are opened once
 * (`openDirUnder`, `openChildDir`) and entries are reached through the open directory, files are opened with
 * `O_NOFOLLOW` and their inode is proven inside the root (`safe.ts`).
 */

const MAX_ENTRIES = 5000;
const MAX_READ = 2 * 1024 * 1024;
/** Ceiling for any single read over the link (images shown on the canvas). */
const MAX_BINARY_READ = 25 * 1024 * 1024;
const ALWAYS_SKIP = new Set([".git", "node_modules"]);

export interface Owner {
	uid: number;
	gid: number;
	/** False in tests (`posixMode: off`), where files stay with the current user. */
	chown: boolean;
}

function own(path: string, owner: Owner): void {
	if (!owner.chown) return;
	try {
		lchownSync(path, owner.uid, owner.gid);
	} catch {
		// Not fatal: the box can still read files the runner created, and a later chownTree heals it.
	}
}

/** mkdir -p under a verified root, giving each created directory to the workspace user. */
export function ensureDir(root: string, relPath: string, owner: Owner): string {
	const abs = assertUnderRoot(root, relPath);
	const missing: string[] = [];
	let cursor = abs;
	for (;;) {
		try {
			lstatSync(cursor);
			break;
		} catch {
			missing.unshift(cursor);
			cursor = dirname(cursor);
		}
	}
	mkdirSync(abs, { recursive: true });
	for (const dir of missing) own(dir, owner);
	return abs;
}

function entryOf(rel: string, name: string, stat: Stats): FsEntry {
	return { path: rel, name, dir: stat.isDirectory(), size: stat.size, mtimeMs: stat.mtimeMs };
}

/**
 * Lists a directory. Each directory is opened once and its entries are `lstat`ed through that fd, so a link is
 * listed as a link (never a directory) and never walked into, and a directory swapped for a link mid-walk is skipped.
 */
export function listDir(root: string, relPath: string, options: { recursive: boolean; includeHidden: boolean }): { entries: FsEntry[]; truncated: boolean } {
	const base = assertUnderRoot(root, "");
	// Listed paths use `/` everywhere, on Windows too.
	const startRel = relative(base, assertUnderRoot(root, relPath)).split(sep).join("/");
	let start: Opened;
	try {
		start = openDirUnder(root, startRel);
	} catch (err) {
		if (err instanceof RpcError) throw err;
		return { entries: [], truncated: false };
	}
	const entries: FsEntry[] = [];
	let truncated = false;
	const walk = (dir: Opened, rel: string) => {
		let names: string[];
		try {
			names = readdirSync(dir.path).sort();
		} catch {
			return;
		}
		for (const name of names) {
			if (ALWAYS_SKIP.has(name) || (!options.includeHidden && name.startsWith("."))) continue;
			if (entries.length >= MAX_ENTRIES) {
				truncated = true;
				return;
			}
			let stat: Stats;
			try {
				stat = lstatSync(join(dir.path, name));
			} catch {
				continue;
			}
			const path = rel ? `${rel}/${name}` : name;
			entries.push(entryOf(path, name, stat));
			if (!options.recursive || !stat.isDirectory()) continue;
			const child = openChildDir(dir, name);
			if (!child) continue;
			try {
				walk(child, path);
			} finally {
				child.close();
			}
		}
	};
	try {
		walk(start, startRel);
	} finally {
		start.close();
	}
	return { entries, truncated };
}

/** Whether a name exists in a directory, without following a link. */
const present = (path: string) => {
	try {
		lstatSync(path);
		return true;
	} catch {
		return false;
	}
};

/**
 * Every file under a workspace or container directory, as relative paths:
 * what is really there, whatever the history repo tracks. Nested checkouts
 * (primary clones, a container's worktrees, a workspace's containers) are
 * roots of their own and are left out, as are the paths in `skip`.
 * Symlinks are listed and never followed.
 */
export function listFiles(root: string, options: { skip?: string[]; cap?: number } = {}): { files: string[]; truncated: boolean } {
	const cap = options.cap ?? 20_000;
	const skip = new Set(options.skip ?? []);
	const files: string[] = [];
	let truncated = false;
	const walk = (dir: Opened, rel: string) => {
		let names: string[];
		try {
			names = readdirSync(dir.path).sort();
		} catch {
			return;
		}
		// Anything with its own `.git` below the root is another checkout.
		if (rel !== "" && names.includes(".git")) return;
		for (const name of names) {
			if (truncated) return;
			if (ALWAYS_SKIP.has(name)) continue;
			const path = rel ? `${rel}/${name}` : name;
			if (skip.has(path)) continue;
			let isDir = false;
			try {
				isDir = lstatSync(join(dir.path, name)).isDirectory();
			} catch {
				continue;
			}
			if (isDir) {
				const child = openChildDir(dir, name);
				if (!child) continue;
				try {
					walk(child, path);
				} finally {
					child.close();
				}
			} else if (files.length >= cap) truncated = true;
			else files.push(path);
		}
	};
	let start: Opened;
	try {
		start = openDirUnder(root, "");
	} catch {
		return { files, truncated };
	}
	try {
		walk(start, "");
	} finally {
		start.close();
	}
	return { files, truncated };
}

/**
 * Copies (or moves) one file or one directory from a root to a directory
 * under another root: out of a task into the workspace, or back. Both ends
 * are jailed and nothing is read or written through a symlink. An existing
 * name at the destination is not overwritten; the copy gets a numbered one.
 */
export function transferPath(fromRoot: string, fromPath: string, toRoot: string, toDir: string, options: { move: boolean; owner: Owner }): { path: string; files: number } {
	// The source entry is looked at through its opened parent: a link is refused, never resolved.
	const src = withEntryUnder(fromRoot, fromPath, (parent, name) => {
		let stat: Stats;
		try {
			stat = lstatSync(join(parent.path, name));
		} catch {
			throw new RpcError("not_found", "file not found");
		}
		if (stat.isSymbolicLink()) throw new RpcError("invalid_path", "a link cannot be moved between directories");
		const checkout = stat.isDirectory() && present(join(parent.path, name, ".git"));
		return { name, stat, checkout };
	});
	const { name, stat } = src;
	if (ALWAYS_SKIP.has(name) || src.checkout) throw new RpcError("invalid_path", "a checkout cannot be moved this way");
	const dir = toDir.replace(/^\/+|\/+$/g, "");
	const base = assertUnderRoot(toRoot, dir);
	// A free name: `plan.md`, then `plan-2.md`, `plan-3.md`, …
	const dot = name.lastIndexOf(".");
	const [stem, ext] = dot > 0 && !stat.isDirectory() ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
	let target = name;
	for (let n = 2; present(join(base, target)); n++) target = `${stem}-${n}${ext}`;
	const rel = dir ? `${dir}/${target}` : target;

	const fromRel = fromPath.replace(/\/+$/, "");
	// The listing only supplies names; every file is then read relative to `fromRoot` through a verified fd.
	const sources = stat.isDirectory() ? listFiles(assertUnderRoot(fromRoot, fromRel)).files.map((file) => ({ from: `${fromRel}/${file}`, to: `${rel}/${file}` })) : [{ from: fromRel, to: rel }];
	let files = 0;
	for (const item of sources) {
		// A link, or anything that is not a regular file inside the root, is left behind.
		const data = safeRead(fromRoot, item.from, 512 * 1024 * 1024);
		if (data === null) continue;
		ensureDir(toRoot, dirname(item.to) === "." ? "" : dirname(item.to), options.owner);
		own(safeWrite(toRoot, item.to, data), options.owner);
		files++;
	}
	if (options.move && files > 0) removePath(fromRoot, fromPath);
	return { path: rel, files };
}

/** The entry itself, `lstat`ed through its opened parent: a link is reported as a link (not a directory), never followed. */
export function statPath(root: string, relPath: string): FsEntry | null {
	const base = assertUnderRoot(root, "");
	const cleaned = relPath.replace(/^\/+|\/+$/g, "");
	if (cleaned === "" || cleaned === ".") {
		const stat = lstatSync(base);
		return entryOf("", base.slice(base.lastIndexOf("/") + 1), stat);
	}
	try {
		return withEntryUnder(root, cleaned, (parent, name) => {
			const stat = lstatSync(join(parent.path, name));
			return entryOf(cleaned, name, stat);
		});
	} catch (err) {
		if (err instanceof RpcError && err.code === "invalid_path") throw err;
		return null;
	}
}

const looksBinary = (buf: Buffer) => buf.subarray(0, 8000).includes(0);

export function readFile(root: string, relPath: string, maxBytes = MAX_READ, forceBase64 = false): { content: string; encoding: "utf8" | "base64"; size: number; truncated: boolean } {
	const cap = Math.min(maxBytes, MAX_BINARY_READ);
	// One fd, opened without following the last component and proven inside the root; size and bytes come from it.
	const { data, size } = safeReadCapped(root, relPath, cap);
	const binary = forceBase64 || looksBinary(data);
	return { content: data.toString(binary ? "base64" : "utf8"), encoding: binary ? "base64" : "utf8", size, truncated: size > cap };
}

export function writeFile(root: string, relPath: string, content: string, encoding: "utf8" | "base64", owner: Owner): { size: number } {
	const abs = assertChildOfRoot(root, relPath);
	ensureDir(root, relative(assertUnderRoot(root, ""), dirname(abs)), owner);
	const data = Buffer.from(content, encoding);
	// Written beside the target under a fresh name and renamed, so readers never see a half-written file
	// and a symlink planted at either name is replaced, never written through.
	own(safeWrite(root, relative(assertUnderRoot(root, ""), abs), data), owner);
	return { size: data.length };
}

/**
 * Renames an entry (a link moves as the link). Both parents are opened and the rename goes through them, the
 * equivalent of `renameat`: a parent swapped for a symlink after the check cannot move anything outside the root.
 */
export function movePath(root: string, from: string, to: string, owner: Owner): void {
	assertEntryUnderRoot(root, to);
	const dstRel = to.replace(/\/+$/, "");
	ensureDir(root, dirname(dstRel) === "." ? "" : dirname(dstRel), owner);
	withEntryUnder(root, from, (srcParent, srcName) => {
		withEntryUnder(root, dstRel, (dstParent, dstName) => {
			renameSync(join(srcParent.path, srcName), join(dstParent.path, dstName));
		});
	});
}

export function removePath(root: string, relPath: string): void {
	// Through the opened parent: rmSync does not follow a link in the last component (a link is unlinked, a real
	// directory is removed with its contents), and the parent cannot be swapped for a link in between.
	withEntryUnder(root, relPath, (parent, name) => {
		rmSync(join(parent.path, name), { recursive: true, force: true });
	});
}
