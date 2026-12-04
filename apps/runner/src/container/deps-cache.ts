import { join } from "node:path";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import type { BoxDriver, BoxSpec } from "../box/driver.ts";
import { runInBox } from "../box/driver.ts";
import { isValidRepoSlug, USER_HOME_DIR } from "../fs/layout.ts";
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

const cacheDir = (account: Pick<WorkspaceAccount, "home">, repo: string) => join(account.home, USER_HOME_DIR, DEPS_CACHE_DIR, repo);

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
