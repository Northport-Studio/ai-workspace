import { existsSync, lchownSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { FsEntry } from "@yard/shared/protocol";
import { RpcError } from "../rpc.ts";
import { safeWrite } from "./safe.ts";
import { assertChildOfRoot, assertEntryUnderRoot, assertUnderRoot } from "./jail.ts";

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

function entryFor(root: string, abs: string): FsEntry {
	const stat = lstatSync(abs);
	return { path: relative(root, abs), name: abs.slice(abs.lastIndexOf("/") + 1), dir: stat.isDirectory(), size: stat.size, mtimeMs: stat.mtimeMs };
}

export function listDir(root: string, relPath: string, options: { recursive: boolean; includeHidden: boolean }): { entries: FsEntry[]; truncated: boolean } {
	const start = assertUnderRoot(root, relPath);
	const base = assertUnderRoot(root, "");
	const entries: FsEntry[] = [];
	let truncated = false;
	const walk = (dir: string) => {
		let names: string[];
		try {
			names = readdirSync(dir).sort();
		} catch {
			return;
		}
		for (const name of names) {
			if (ALWAYS_SKIP.has(name) || (!options.includeHidden && name.startsWith("."))) continue;
			if (entries.length >= MAX_ENTRIES) {
				truncated = true;
				return;
			}
			const abs = join(dir, name);
			// lstat: a symlinked directory is listed as an entry but never walked into.
			const entry = entryFor(base, abs);
			entries.push(entry);
			if (options.recursive && entry.dir) walk(abs);
		}
	};
	walk(start);
	return { entries, truncated };
}

/**
 * Every file under a workspace or container directory, as relative paths:
 * what is really there, whatever the history repo tracks. Nested checkouts
 * (primary clones, a container's worktrees, a workspace's containers) are
 * roots of their own and are left out, as are the paths in `skip`.
 * Symlinks are listed and never followed.
 */
export function listFiles(root: string, options: { skip?: string[]; cap?: number } = {}): { files: string[]; truncated: boolean } {
	const base = assertUnderRoot(root, "");
	const cap = options.cap ?? 20_000;
	const skip = new Set(options.skip ?? []);
	const files: string[] = [];
	let truncated = false;
	const walk = (dir: string, rel: string) => {
		let names: string[];
		try {
			names = readdirSync(dir).sort();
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
			let dir0 = false;
			try {
				dir0 = lstatSync(join(dir, name)).isDirectory();
			} catch {
				continue;
			}
			if (dir0) walk(join(dir, name), path);
			else if (files.length >= cap) truncated = true;
			else files.push(path);
		}
	};
	walk(base, "");
	return { files, truncated };
}

/**
 * Copies (or moves) one file or one directory from a root to a directory
 * under another root: out of a task into the workspace, or back. Both ends
 * are jailed and nothing is read or written through a symlink. An existing
 * name at the destination is not overwritten; the copy gets a numbered one.
 */
export function transferPath(fromRoot: string, fromPath: string, toRoot: string, toDir: string, options: { move: boolean; owner: Owner }): { path: string; files: number } {
	const src = assertEntryUnderRoot(fromRoot, fromPath);
	let stat: ReturnType<typeof lstatSync>;
	try {
		stat = lstatSync(src);
	} catch {
		throw new RpcError("not_found", "file not found");
	}
	if (stat.isSymbolicLink()) throw new RpcError("invalid_path", "a link cannot be moved between directories");
	const name = src.slice(src.lastIndexOf("/") + 1);
	if (ALWAYS_SKIP.has(name) || (stat.isDirectory() && existsSync(join(src, ".git")))) throw new RpcError("invalid_path", "a checkout cannot be moved this way");
	const dir = toDir.replace(/^\/+|\/+$/g, "");
	const base = assertUnderRoot(toRoot, dir);
	// A free name: `plan.md`, then `plan-2.md`, `plan-3.md`, …
	const dot = name.lastIndexOf(".");
	const [stem, ext] = dot > 0 && !stat.isDirectory() ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
	let target = name;
	for (let n = 2; existsSync(join(base, target)); n++) target = `${stem}-${n}${ext}`;
	const rel = dir ? `${dir}/${target}` : target;

	const sources = stat.isDirectory() ? listFiles(src).files.map((file) => ({ from: `${fromPath.replace(/\/+$/, "")}/${file}`, to: `${rel}/${file}` })) : [{ from: fromPath, to: rel }];
	let files = 0;
	for (const item of sources) {
		const abs = assertChildOfRoot(fromRoot, item.from);
		let data: Buffer;
		try {
			// Not a regular file (a link, a socket): left behind.
			if (!lstatSync(abs).isFile()) continue;
			data = readFileSync(abs);
		} catch {
			continue;
		}
		ensureDir(toRoot, dirname(item.to) === "." ? "" : dirname(item.to), options.owner);
		own(safeWrite(toRoot, item.to, data), options.owner);
		files++;
	}
	if (options.move && files > 0) removePath(fromRoot, fromPath);
	return { path: rel, files };
}

export function statPath(root: string, relPath: string): FsEntry | null {
	const abs = assertUnderRoot(root, relPath);
	try {
		return entryFor(assertUnderRoot(root, ""), abs);
	} catch {
		return null;
	}
}

const looksBinary = (buf: Buffer) => buf.subarray(0, 8000).includes(0);

export function readFile(root: string, relPath: string, maxBytes = MAX_READ, forceBase64 = false): { content: string; encoding: "utf8" | "base64"; size: number; truncated: boolean } {
	const abs = assertChildOfRoot(root, relPath);
	let stat: ReturnType<typeof statSync>;
	try {
		stat = statSync(abs);
	} catch {
		throw new RpcError("not_found", "file not found");
	}
	if (!stat.isFile()) throw new RpcError("not_a_file", "not a file");
	const cap = Math.min(maxBytes, MAX_BINARY_READ);
	const buf = readFileSync(abs).subarray(0, cap);
	const binary = forceBase64 || looksBinary(buf);
	return { content: buf.toString(binary ? "base64" : "utf8"), encoding: binary ? "base64" : "utf8", size: stat.size, truncated: stat.size > cap };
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

export function movePath(root: string, from: string, to: string, owner: Owner): void {
	const src = assertEntryUnderRoot(root, from);
	const dst = assertEntryUnderRoot(root, to);
	ensureDir(root, relative(assertUnderRoot(root, ""), dirname(dst)), owner);
	renameSync(src, dst);
}

export function removePath(root: string, relPath: string): void {
	// rmSync does not follow symlinks: a link is unlinked, a real directory is removed with its contents.
	const abs = assertEntryUnderRoot(root, relPath);
	rmSync(abs, { recursive: true, force: true });
}
