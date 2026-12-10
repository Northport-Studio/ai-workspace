import { lstatSync, realpathSync } from "node:fs";
import { isAbsolute, join, normalize, sep } from "node:path";
import { RpcError } from "../rpc.ts";

const escape = (why: string) => new RpcError("invalid_path", why);

/**
 * Resolves `relPath` under `root` and proves the result stays inside it.
 *
 * A lexical check (`resolve` + `startsWith`) is not enough: a repository can
 * contain a symlink such as `evil -> /`, and `evil/etc/passwd` passes a
 * lexical check while reading outside the workspace. So every existing
 * component is `lstat`ed, symlinks are resolved with `realpath`, and
 * containment is asserted again on the real path. Components that do not
 * exist yet (a file about to be created) are allowed only below a verified
 * real directory.
 */
export function assertUnderRoot(root: string, relPath: string): string {
	if (relPath.includes("\0")) throw escape("path contains a null byte");
	if (isAbsolute(relPath)) throw escape("path must be relative");
	const cleaned = normalize(relPath || ".");
	if (cleaned === ".." || cleaned.startsWith(`..${sep}`)) throw escape("path leaves the workspace");

	let realRoot: string;
	try {
		realRoot = realpathSync(root);
	} catch {
		throw new RpcError("not_found", "root does not exist");
	}
	const inside = (p: string) => p === realRoot || p.startsWith(realRoot + sep);

	let current = realRoot;
	const parts = cleaned === "." ? [] : cleaned.split(sep).filter(Boolean);
	for (let i = 0; i < parts.length; i++) {
		const part = parts[i]!;
		if (part === "..") throw escape("path leaves the workspace");
		const next = join(current, part);
		let stat: ReturnType<typeof lstatSync> | null = null;
		try {
			stat = lstatSync(next);
		} catch {
			// Does not exist: the rest of the path is new and sits under a directory already proven safe.
			return join(current, ...parts.slice(i));
		}
		if (stat.isSymbolicLink()) {
			let real: string;
			try {
				real = realpathSync(next);
			} catch {
				throw escape("broken symlink");
			}
			if (!inside(real)) throw escape("path resolves outside the workspace");
			current = real;
		} else {
			current = next;
		}
	}
	if (!inside(current)) throw escape("path resolves outside the workspace");
	return current;
}

/** Like `assertUnderRoot`, and additionally refuses the root itself. */
export function assertChildOfRoot(root: string, relPath: string): string {
	const abs = assertUnderRoot(root, relPath);
	if (abs === realpathSync(root)) throw escape("path must name something inside the workspace");
	return abs;
}

/**
 * For operations on a directory entry itself (remove, rename): the parent
 * directory is verified, the final name is not resolved. Removing a symlink
 * that points outside the workspace must remove the link, never the target.
 */
export function assertEntryUnderRoot(root: string, relPath: string): string {
	const cleaned = normalize(relPath || ".");
	const cut = cleaned.lastIndexOf(sep);
	const name = cut === -1 ? cleaned : cleaned.slice(cut + 1);
	if (!name || name === "." || name === "..") throw escape("path must name something inside the workspace");
	return join(assertUnderRoot(root, cut === -1 ? "" : cleaned.slice(0, cut)), name);
}
