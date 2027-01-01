/**
 * Jailed tree operations for migrations: copy a tree out of a root into a backup directory the runner owns, copy it
 * back, move and remove entries. The root may be a project home its user controls, so nothing here follows a link:
 * entries are reached through their verified parent directory (`withEntryUnder`), files are opened `O_NOFOLLOW`
 * (`openUnder`), and a link is copied as a link, never as what it points at.
 */
import { randomBytes } from "node:crypto";
import { constants, copyFileSync, lstatSync, mkdirSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { openUnder, safeList, safeMkdir, withEntryUnder } from "../fs/safe.ts";

export type EntryKind = "file" | "dir" | "link" | null;

/** What `rel` under `root` is, without following it. */
export function entryKind(root: string, rel: string): EntryKind {
	try {
		return withEntryUnder(root, rel, (parent, name) => {
			let stat: ReturnType<typeof lstatSync>;
			try {
				stat = lstatSync(join(parent.path, name));
			} catch {
				return null;
			}
			return stat.isSymbolicLink() ? "link" : stat.isDirectory() ? "dir" : stat.isFile() ? "file" : null;
		});
	} catch {
		return null;
	}
}

/** Parent of a relative path, "" for a top-level name. */
export const parentOf = (rel: string) => (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "");

/**
 * Copies `rel` under `root` (a file, a directory tree or a link) to `dest`, an absolute path the runner owns. Files are
 * read through one verified fd; links are recreated as links. Returns the number of entries copied.
 */
export function copyOut(root: string, rel: string, dest: string): number {
	const kind = entryKind(root, rel);
	if (kind === null) return 0;
	mkdirSync(dirname(dest), { recursive: true });
	if (kind === "link") {
		const target = withEntryUnder(root, rel, (parent, name) => readlinkSync(join(parent.path, name)));
		rmSync(dest, { force: true });
		symlinkSync(target, dest);
		return 1;
	}
	if (kind === "file") {
		const file = openUnder(root, rel);
		try {
			copyFileSync(file.path, dest);
		} finally {
			file.close();
		}
		return 1;
	}
	mkdirSync(dest, { recursive: true });
	let n = 1;
	for (const name of safeList(root, rel)) n += copyOut(root, `${rel}/${name}`, join(dest, name));
	return n;
}

/**
 * Copies `src` (an absolute path the runner owns) to `rel` under `root`, replacing what is there. Files are copied to a
 * fresh name in the verified parent and renamed into place, so a link planted at `rel` is replaced, not written
 * through. `chown` is called on each entry made.
 */
export function copyIn(src: string, root: string, rel: string, chown: (abs: string) => void = () => {}): void {
	const stat = lstatSync(src);
	safeMkdir(root, parentOf(rel));
	if (stat.isDirectory()) {
		if (entryKind(root, rel) !== "dir") removeEntry(root, rel);
		chown(safeMkdir(root, rel));
		for (const name of readdirSync(src)) copyIn(join(src, name), root, `${rel}/${name}`, chown);
		return;
	}
	withEntryUnder(root, rel, (parent, name) => {
		const tmp = join(parent.path, `.yard-tmp-${randomBytes(8).toString("hex")}`);
		if (stat.isSymbolicLink()) symlinkSync(readlinkSync(src), tmp);
		else copyFileSync(src, tmp, constants.COPYFILE_EXCL);
		const target = join(parent.path, name);
		try {
			if (lstatSync(target).isDirectory()) rmSync(target, { recursive: true, force: true });
		} catch {
			// Not there.
		}
		renameSync(tmp, target);
		if (!stat.isSymbolicLink()) chown(target);
	});
}

/** Removes `rel` under `root` (a whole tree; a link itself, never its target). Missing: nothing happens. */
export function removeEntry(root: string, rel: string): void {
	if (entryKind(root, rel) === null) return;
	withEntryUnder(root, rel, (parent, name) => rmSync(join(parent.path, name), { recursive: true, force: true }));
}

/** Renames `from` to `to`, both under `root`, through their verified parents. The parent of `to` is made. */
export function renameEntry(root: string, from: string, to: string, chown: (abs: string) => void = () => {}): void {
	makeDirs(root, parentOf(to), chown);
	withEntryUnder(root, from, (src, srcName) => withEntryUnder(root, to, (dst, dstName) => renameSync(join(src.path, srcName), join(dst.path, dstName))));
}

/** Makes `rel` and its missing parents under `root`, calling `chown` on each one made. */
export function makeDirs(root: string, rel: string, chown: (abs: string) => void = () => {}): void {
	if (!rel) return;
	let at = "";
	for (const part of rel.split("/")) {
		at = at ? `${at}/${part}` : part;
		if (entryKind(root, at) === "dir") continue;
		chown(safeMkdir(root, at));
	}
}
