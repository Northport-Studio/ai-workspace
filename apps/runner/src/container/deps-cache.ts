import { type Dirent, existsSync, fchmodSync, fchownSync, lstatSync, readdirSync, type Stats } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import type { BoxDriver, BoxSpec } from "../box/driver.ts";
import { runInBox } from "../box/driver.ts";
import { assertEntryUnderRoot } from "../fs/jail.ts";
import { isValidRepoSlug, userHomeDir } from "../fs/layout.ts";
import type { Owner } from "../fs/ops.ts";
import { type Opened, openChildDir, openDirUnder, safeList, safeReadText } from "../fs/safe.ts";
import { log } from "../log.ts";

/**
 * Installed dependencies outlive the checkout they were installed in. When a worktree is dropped, its `node_modules`
 * (the top-level one and those of workspace packages) move to `~/.cache/yard/node_modules/<repo>/<lockfile sha256>/`;
 * when a worktree of that repository is checked out again with the same lockfile, they move back. A new worktree
 * whose lockfile matches a sibling's gets the sibling's, hard-linked (`cp -al`). Everything runs in the box, as the
 * workspace user, on paths under `~/workspace`, so a move is a rename on one mount.
 */

/** Where parked dependencies live, under the user's `$HOME`. */
export const DEPS_CACHE_DIR = ".cache/yard/node_modules";
/** Parked copies kept per repository, newest first. */
export const DEPS_KEEP = 2;

const LOCKFILES = ["bun.lock", "bun.lockb", "pnpm-lock.yaml", "package-lock.json", "yarn.lock"];

/** Shared by both scripts: `lock` names the lockfile and `hash` its sha256, or the script ends. */
const LOCK = `lock=""
for f in ${LOCKFILES.join(" ")}; do if [ -f "$wt/$f" ]; then lock=$f; break; fi; done
[ -n "$lock" ] || exit 0
hash=$(sha256sum "$wt/$lock" | cut -c1-64)
# The node_modules directories of a checkout: the top one and its workspace packages', not those inside them.
modules() { (cd "$1" && find . -mindepth 1 -maxdepth 4 -name .git -prune -o -type d -name node_modules -prune -print); }
# Bun makes node_modules directories 0755 whatever the umask: what lands in a checkout is made writable to the
# workspace group (the directories this user owns), or another member's install over it fails with EACCES.
share() { find "$1" -xdev -type d -user "$(id -u)" ! -perm -g=w -exec chmod g+w {} + 2>/dev/null; true; }`;

/** `$1` worktree, `$2` the repository's cache directory, `$3` how many to keep. */
export const PARK_SCRIPT = `set -u
wt=$1; cache=$2; keep=$3
[ -d "$wt/node_modules" ] || exit 0
${LOCK}
dest="$cache/$hash"
mkdir -p "$cache" || exit 1
rm -rf "$dest.part"
mkdir "$dest.part" || exit 1
modules "$wt" | while IFS= read -r d; do
	mkdir -p "$dest.part/$(dirname "$d")" && mv "$wt/$d" "$dest.part/$d"
done
rm -rf "$dest" && mv "$dest.part" "$dest" && touch "$dest"
# The newest few per repository; anything else in there is not ours to keep either.
ls -1t "$cache" | grep -E '^[0-9a-f]{64}$' | tail -n +$((keep + 1)) | while IFS= read -r old; do rm -rf "\${cache:?}/$old"; done
echo "parked $hash"`;

/** `$1` worktree, `$2` the repository's cache directory, then sibling worktrees of the same repository. */
export const RESTORE_SCRIPT = `set -u
wt=$1; cache=$2; shift 2
[ -e "$wt/node_modules" ] && exit 0
${LOCK}
src="$cache/$hash"
if [ -d "$src" ]; then
	modules "$src" | while IFS= read -r d; do
		mkdir -p "$wt/$(dirname "$d")" && { [ -e "$wt/$d" ] || mv "$src/$d" "$wt/$d"; } && share "$wt/$d"
	done
	rm -rf "$src"
	echo "moved $hash"
	exit 0
fi
for sib in "$@"; do
	[ "$sib" != "$wt" ] && [ -d "$sib/node_modules" ] && [ -f "$sib/$lock" ] || continue
	[ "$(sha256sum "$sib/$lock" | cut -c1-64)" = "$hash" ] || continue
	modules "$sib" | while IFS= read -r d; do
		mkdir -p "$wt/$(dirname "$d")" && { [ -e "$wt/$d" ] || cp -al "$sib/$d" "$wt/$d"; } && share "$wt/$d"
	done
	echo "linked $hash"
	exit 0
done`;

export interface DepsCacheDeps {
	driver: BoxDriver;
}

const cacheDir = (account: Pick<WorkspaceAccount, "home">, repo: string) => join(account.home, userHomeDir(account.home), DEPS_CACHE_DIR, repo);

/** Moves a worktree's dependencies aside before the worktree goes. Never fails the drop. */
export async function parkNodeModules(deps: DepsCacheDeps, spec: BoxSpec, account: Pick<WorkspaceAccount, "home">, repo: string, worktree: string): Promise<void> {
	if (!isValidRepoSlug(repo)) return;
	const res = await runInBox(deps.driver, spec, ["bash", "-c", PARK_SCRIPT, "yard-park", deps.driver.boxPath(spec, worktree), deps.driver.boxPath(spec, cacheDir(account, repo)), String(DEPS_KEEP)], { timeoutMs: 5 * 60_000 }).catch((err) => ({ code: -1, stdout: "", stderr: String(err) }));
	if (res.code !== 0) log.warn("node_modules_park_failed", { repo, error: res.stderr.trim().slice(0, 300) });
	else if (res.stdout.trim()) log.info("node_modules_parked", { repo });
}

/**
 * Gives a worktree without dependencies the ones parked for its lockfile, or else a hard-linked copy of a sibling's
 * with the same lockfile. `siblings` are other checkouts of the repository (host paths). Never fails the checkout.
 */
export async function restoreNodeModules(deps: DepsCacheDeps, spec: BoxSpec, account: Pick<WorkspaceAccount, "home">, repo: string, worktree: string, siblings: string[]): Promise<"moved" | "linked" | null> {
	if (!isValidRepoSlug(repo)) return null;
	const res = await runInBox(deps.driver, spec, ["bash", "-c", RESTORE_SCRIPT, "yard-restore", deps.driver.boxPath(spec, worktree), deps.driver.boxPath(spec, cacheDir(account, repo)), ...siblings.map((s) => deps.driver.boxPath(spec, s))], { timeoutMs: 5 * 60_000 }).catch((err) => ({ code: -1, stdout: "", stderr: String(err) }));
	if (res.code !== 0) {
		log.warn("node_modules_restore_failed", { repo, error: res.stderr.trim().slice(0, 300) });
		return null;
	}
	const how = res.stdout.trim().split(" ")[0];
	if (how === "moved" || how === "linked") {
		log.info("node_modules_restored", { repo, how });
		return how;
	}
	return null;
}

/**
 * Bun creates `node_modules`, `.bun`, `.bin` and every package directory with an explicit `0755`, whatever the box's
 * umask (`withSharedUmask`). Moved in from the cache or hard-linked from a sibling, they then belong to whoever
 * installed them, and no other member (nor the workspace user) can add or replace an entry: `bun install` fails with
 * EACCES. `shareDependencyDirs` gives every directory under a worktree's `node_modules` roots the workspace group and
 * `g+rwx` (and setgid, like the workspace's other shared directories). It runs on the host, as the runner: owners and
 * files are left alone (files are hard-linked with siblings and bun's cache), and nothing is reached through a link:
 * each directory is opened by name inside its verified parent (`openChildDir`) and changed through that descriptor.
 */
export const SHARED_DIR_BITS = 0o2070;

export interface ShareOps {
	chown(fd: number, uid: number, gid: number): void;
	chmod(fd: number, mode: number): void;
}

const hostOps: ShareOps = { chown: fchownSync, chmod: fchmodSync };
/** How deep `node_modules` roots are looked for, as the `modules()` shell helper does (`find -maxdepth 4`). */
const ROOT_DEPTH = 4;
/** Directories changed before the walk yields to the event loop. */
const YIELD_EVERY = 500;

const isShared = (stat: Stats, gid: number) => stat.gid === gid && (stat.mode & 0o070) === 0o070;

function children(dir: Opened): Dirent[] {
	try {
		return readdirSync(dir.path, { withFileTypes: true }).filter((e) => e.isDirectory());
	} catch {
		return [];
	}
}

/** The `node_modules` roots of an open worktree: the top one and those of workspace packages, never inside another one or `.git`. */
function findRoots(dir: Opened, depth: number, rel: string, out: { rel: string; dir: Opened }[]): void {
	for (const entry of children(dir)) {
		if (entry.name === ".git") continue;
		const child = openChildDir(dir, entry.name);
		if (!child) continue;
		const childRel = rel ? `${rel}/${entry.name}` : entry.name;
		if (entry.name === "node_modules") {
			out.push({ rel: childRel, dir: child });
			continue;
		}
		try {
			if (depth < ROOT_DEPTH) findRoots(child, depth + 1, childRel, out);
		} finally {
			child.close();
		}
	}
}

/**
 * Makes every directory under the worktree's `node_modules` roots group `gid` and group-writable. Answers how many it
 * changed. Never follows a link and never leaves the worktree; files are not touched.
 */
export async function shareDependencyDirs(worktree: string, gid: number, chown: ShareOps["chown"] = hostOps.chown, chmod: ShareOps["chmod"] = hostOps.chmod): Promise<number> {
	let changed = 0;
	let seen = 0;
	const share = ({ stat, fd }: Opened) => {
		const mode = stat.mode & 0o7777;
		const wanted = mode | SHARED_DIR_BITS;
		if (stat.gid === gid && wanted === mode) return;
		// The owner stays: the group is changed first, so the mode set next keeps its setgid bit.
		if (stat.gid !== gid) chown(fd, stat.uid, gid);
		if (wanted !== mode) chmod(fd, wanted);
		changed++;
	};
	const walk = async (dir: Opened): Promise<void> => {
		share(dir);
		if (++seen % YIELD_EVERY === 0) await new Promise((r) => setImmediate(r));
		for (const entry of children(dir)) {
			const child = openChildDir(dir, entry.name);
			if (!child) continue;
			try {
				await walk(child);
			} finally {
				child.close();
			}
		}
	};
	// The worktree itself is opened inside its parent, so a worktree swapped for a link is not followed either.
	const parent = openDirUnder(dirname(worktree), "");
	let top: Opened | null;
	try {
		top = openChildDir(parent, basename(worktree));
	} finally {
		parent.close();
	}
	if (!top) return 0;
	const roots: { rel: string; dir: Opened }[] = [];
	try {
		findRoots(top, 1, "", roots);
	} finally {
		top.close();
	}
	try {
		for (const root of roots) await walk(root.dir);
	} finally {
		for (const root of roots) root.dir.close();
	}
	return changed;
}

/** The workspace package directories a root `package.json` names: literal paths and `dir/*` globs only. */
function workspacePackages(worktree: string): string[] {
	let globs: unknown;
	try {
		const pkg = JSON.parse(safeReadText(worktree, "package.json") ?? "{}");
		globs = Array.isArray(pkg.workspaces) ? pkg.workspaces : pkg.workspaces?.packages;
	} catch {
		return [];
	}
	if (!Array.isArray(globs)) return [];
	const out: string[] = [];
	for (const glob of globs) {
		if (typeof glob !== "string" || glob.startsWith("!")) continue;
		const clean = glob.replace(/^\.\//, "").replace(/\/+$/, "");
		if (!clean || clean.split("/").includes("..")) continue;
		if (clean.endsWith("/*") && !clean.slice(0, -2).includes("*")) {
			const parent = clean.slice(0, -2);
			for (const name of safeList(worktree, parent)) out.push(`${parent}/${name}`);
		} else if (!clean.includes("*")) out.push(clean);
	}
	return out;
}

/**
 * Whether `shareDependencyDirs` has work to do, from a few `lstat`s: the top `node_modules` and those of the workspace
 * packages `package.json` names, each with its `.bun` and `.bin`, must be in group `gid` and group-writable. A tree
 * that passes is not walked.
 */
export function needsSharing(worktree: string, gid: number): boolean {
	// Missing, a link or a file: nothing of ours to share there.
	const closed = (rel: string) => {
		let stat: Stats;
		try {
			stat = lstatSync(assertEntryUnderRoot(worktree, rel));
		} catch {
			return false;
		}
		return stat.isDirectory() && !isShared(stat, gid);
	};
	for (const pkg of ["", ...workspacePackages(worktree)]) {
		const root = pkg ? `${pkg}/node_modules` : "node_modules";
		if ([root, `${root}/.bun`, `${root}/.bin`].some(closed)) return true;
	}
	return false;
}

/** Shares a worktree's dependency directories with the workspace group when they need it. Never throws. */
export async function shareNodeModules(repo: string, worktree: string, owner: Owner, force = false): Promise<void> {
	if (!owner.chown || process.platform === "win32") return;
	try {
		if (!existsSync(join(worktree, "node_modules")) || (!force && !needsSharing(worktree, owner.gid))) return;
		const dirs = await shareDependencyDirs(worktree, owner.gid);
		if (dirs > 0) log.info("node_modules_shared", { repo, dirs });
	} catch (err) {
		log.warn("node_modules_share_failed", { repo, error: String(err) });
	}
}
