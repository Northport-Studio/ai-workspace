/** A project's checkouts: made, dropped, restored, renamed, scanned for strays, and their status. */
import { existsSync, lchownSync, lstatSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { PROGRESS_FILE, parseProgressFile, readReport, REPORT_FILE } from "@yard/shared";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import type { BoxSpec } from "../box/driver.ts";
import { safeList, safeReadText } from "../fs/safe.ts";
import { checkoutDir, containerDir, isValidRepoSlug, repoDir, worktreeDir, worktreeRepoAt } from "../fs/layout.ts";
import { ensureDir } from "../fs/ops.ts";
import { assertEntryUnderRoot } from "../fs/jail.ts";
import { assertBranch, EMPTY_TREE } from "../git/ops.ts";
import type { GitOptions } from "../git/run.ts";
import { log } from "../log.ts";
import { parkNodeModules, restoreNodeModules, shareNodeModules } from "./deps-cache.ts";
import { RpcError } from "../rpc.ts";
import { assertSlug, cloneOf, type ContainerDeps, type ContainerRepo } from "./project-types.ts";

/**
 * Checks one repository out for a project: a worktree on its branch, a detached read-only one, or (direct mode) the
 * primary clone itself, held for the project (`GitOps.holdPrimary`) and linked at `<slug>/<repo>` so every path
 * that names the project's checkout reaches `repos/<repo>`. No files are copied for a direct checkout.
 */
export async function checkout(deps: Pick<ContainerDeps, "gitOps" | "owner">, spec: BoxSpec, account: WorkspaceAccount, slug: string, primary: string, target: string, repo: ContainerRepo, options: Pick<GitOptions, "auth"> = {}): Promise<string | null> {
	if (repo.mode === "worktree") return deps.gitOps.addWorktree(spec, primary, target, assertBranch(repo.branch), repo.base, options);
	if (repo.mode === "readonly") return deps.gitOps.addDetachedWorktree(spec, primary, target, repo.base, options);
	await deps.gitOps.holdPrimary(spec, primary, slug, assertBranch(repo.branch));
	if (!isLink(target)) {
		if (existsSync(target)) throw new RpcError("checkout_in_the_way", `${repo.slug} in this project is a folder already: it cannot be the repository's own checkout.`);
		// On layout v2 the place is under `.yard/worktrees/`, which may not be there yet.
		ensureDir(account.home, relative(account.home, dirname(target)), deps.owner(account));
		symlinkSync(relative(dirname(target), primary), target,process.platform === "win32" ? "junction" : undefined);
		const owner = deps.owner(account);
		if (owner.chown) lchownSync(target, owner.uid, owner.gid);
	}
	return null;
}

const isLink = (path: string): boolean => {
	try {
		return lstatSync(path).isSymbolicLink();
	} catch {
		return false;
	}
};

export async function withDependencies(deps: Pick<ContainerDeps, "boxes" | "gitOps" | "owner">, spec: BoxSpec, account: WorkspaceAccount, primary: string, repo: string, target: string): Promise<void> {
	// The repository's own checkout (direct mode) has what it has: nothing is restored into it.
	if (isLink(target)) return;
	const siblings = (await deps.gitOps.listWorktrees(spec, primary).catch(() => [])).map((w) => w.path);
	const how = await restoreNodeModules({ driver: deps.boxes.driver }, spec, account, repo, target, siblings);
	// Moved in, they are still the installing member's; hard-linked, the workspace user's. Either way bun made them 0755.
	if (how) await shareNodeModules(repo, target, deps.owner(account), true);
}

/** Drops a checkout, its dependencies moved aside first so the next checkout of the same lockfile has them. */
export async function dropCheckout(deps: Pick<ContainerDeps, "boxes" | "gitOps">, workspaceSpec: BoxSpec, account: WorkspaceAccount, slug: string, repo: { slug: string; branch: string; deleteBranch: boolean }): Promise<void> {
	const target = worktreeDir(account, slug, repo.slug);
	// The repository's own checkout (direct mode): the link goes and the clone is let go and locked again. Its files,
	// commits and branch stay where they are.
	if (isLink(target)) {
		rmSync(target, { force: true });
		await deps.gitOps.releasePrimary(workspaceSpec, repoDir(account, cloneOf(repo.slug)), slug).catch((err) => log.warn("direct_release_failed", { repo: repo.slug, error: String(err) }));
		return;
	}
	if (existsSync(join(target, "node_modules"))) await parkNodeModules({ driver: deps.boxes.driver }, workspaceSpec, account, repo.slug, target);
	await deps.gitOps
		.removeWorktree(workspaceSpec, repoDir(account, cloneOf(repo.slug)), target, { deleteBranch: repo.deleteBranch ? repo.branch : undefined })
		.catch((err) => log.warn("worktree_remove_failed", { repo: repo.slug, error: String(err) }));
}

/** Per-worktree branch state, measured against the branch's base. */
export async function containerStatus(deps: Pick<ContainerDeps, "boxes" | "git" | "gitOps">, account: WorkspaceAccount, slug: string, repos: { slug: string; base: string }[]) {
	assertSlug(slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, slug));
	const out = [];
	for (const repo of repos) {
		if (!isValidRepoSlug(repo.slug)) continue;
		const dir = checkoutDir(account, slug, repo.slug);
		if (!existsSync(join(dir, ".git"))) continue;
		const status = await deps.gitOps.status(spec, dir, repo.base);
		// A base that does not resolve is a repository that had no commit when the branch started: all of it is new.
		const hasBase = (await deps.git.run(spec, dir, ["rev-parse", "--verify", "-q", `${repo.base}^{commit}`], { allowFail: true })).code === 0;
		const mergeBase = hasBase ? (await deps.git.run(spec, dir, ["merge-base", repo.base, "HEAD"], { allowFail: true })).stdout.trim() || repo.base : EMPTY_TREE;
		const stat = (await deps.git.run(spec, dir, ["diff", "--shortstat", mergeBase], { allowFail: true })).stdout;
		const commits = Number((await deps.git.run(spec, dir, ["rev-list", "--count", hasBase ? `${mergeBase}..HEAD` : "HEAD"], { allowFail: true })).stdout.trim() || 0);
		const pushed = !!status.branch && status.upstream === `origin/${status.branch}`;
		out.push({
			slug: repo.slug,
			branch: status.branch,
			additions: Number(stat.match(/(\d+) insertion/)?.[1] ?? 0),
			deletions: Number(stat.match(/(\d+) deletion/)?.[1] ?? 0),
			dirty: status.dirty,
			commits,
			pushed,
			unpushed: pushed ? status.ahead : commits,
			aheadBase: status.aheadBase,
			behindBase: status.behindBase,
			upstreamBehind: pushed ? status.behind : 0,
			operation: status.operation,
			conflicted: status.conflicted,
			head: status.head,
		});
	}
	const dir = containerDir(account, slug);
	return { repos: out, progress: parseProgressFile(safeReadText(dir, PROGRESS_FILE)), report: readReport(safeReadText(dir, REPORT_FILE)) };
}

/** Removes worktree checkouts of a container that is done. The directory, spec and canvas stay. */
export async function dropWorktrees(deps: Pick<ContainerDeps, "boxes" | "gitOps">, account: WorkspaceAccount, input: { slug: string; repos: { slug: string; branch: string; deleteBranch: boolean }[] }): Promise<void> {
	assertSlug(input.slug);
	const workspaceSpec = await deps.boxes.ensure(deps.boxes.spec(account, null));
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) continue;
		await dropCheckout(deps, workspaceSpec, account, input.slug, repo);
	}
}

/** Checks worktrees out again (the container is being worked on once more). Ones that are still there are left alone. */
export async function restoreWorktrees(deps: Pick<ContainerDeps, "boxes" | "gitOps" | "owner">, account: WorkspaceAccount, input: { slug: string; repos: ContainerRepo[] }): Promise<void> {
	assertSlug(input.slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug));
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const primary = repoDir(account, cloneOf(repo.slug));
		if (!existsSync(join(primary, ".git"))) continue;
		const target = worktreeDir(account, input.slug, repo.slug);
		await checkout(deps, spec, account, input.slug, primary, target, repo);
		await withDependencies(deps, spec, account, primary, repo.slug, target);
	}
}

/**
 * Checks repositories out in a container that exists. A read-only checkout asked for as a worktree is put on its
 * branch in place, keeping whatever is in it. Answers the branch each checkout is on (null when detached).
 */
export async function attachRepos(deps: Pick<ContainerDeps, "boxes" | "gitOps" | "chown" | "owner">, account: WorkspaceAccount, input: { slug: string; repos: ContainerRepo[] }): Promise<{ slug: string; branch: string | null }[]> {
	assertSlug(input.slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug));
	const out = [];
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const primary = repoDir(account, cloneOf(repo.slug));
		if (!existsSync(join(primary, ".git"))) throw new RpcError("repo_not_cloned", `${repo.slug} is not cloned in this workspace yet.`);
		const target = worktreeDir(account, input.slug, repo.slug);
		if (existsSync(join(target, ".git")) && !isLink(target)) {
			if (repo.mode === "worktree") await deps.gitOps.promoteWorktree(spec, primary, target, assertBranch(repo.branch));
		} else await checkout(deps, spec, account, input.slug, primary, target, repo);
		await withDependencies(deps, spec, account, primary, repo.slug, target);
		out.push({ slug: repo.slug, branch: (await deps.gitOps.status(spec, target)).branch });
	}
	deps.chown(join(containerDir(account, input.slug), ".git", "info"), account);
	return out;
}

/**
 * A project's direct checkout becomes a worktree: its commits go on `branch` (`ctr/<slug>`), the clone goes back to
 * the workspace branch (`base`, `origin/<branch>`) and is let go (`GitOps.releaseToBranch`), and the link at
 * `<slug>/<repo>` is replaced by a worktree on `branch`, as any worktree project gets. Safe to call again after a
 * partial failure: a checkout that is a worktree already is only completed. Answers the LFS warning, if any.
 */
export async function switchToWorktree(deps: Pick<ContainerDeps, "boxes" | "gitOps" | "owner">, account: WorkspaceAccount, input: { slug: string; repo: string; branch: string; base: string }): Promise<{ branch: string | null; warning: string | null }> {
	assertSlug(input.slug);
	if (!isValidRepoSlug(input.repo)) throw new RpcError("invalid_repo", "invalid repo");
	const branch = assertBranch(input.branch);
	const workspaceBranch = input.base.replace(/^origin\//, "");
	const primary = repoDir(account, cloneOf(input.repo));
	if (!existsSync(join(primary, ".git"))) throw new RpcError("repo_not_cloned", `${input.repo} is not cloned in this workspace yet.`);
	const target = worktreeDir(account, input.slug, input.repo);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug));
	if (isLink(target)) {
		await deps.gitOps.releaseToBranch(spec, primary, input.slug, branch, workspaceBranch);
		rmSync(target, { force: true });
	} else if (existsSync(target) && !existsSync(join(target, ".git"))) {
		throw new RpcError("checkout_in_the_way", `${input.repo} in this project is a folder already: it cannot become a worktree.`);
	}
	const warning = await deps.gitOps.addWorktree(spec, primary, target, branch, input.base);
	await withDependencies(deps, spec, account, primary, input.repo, target);
	return { branch: (await deps.gitOps.status(spec, target)).branch, warning };
}

/** Renames a worktree's branch for the name an AI suggested, while it is not pushed (`GitOps.renameBranch`). */
export async function renameWorktreeBranch(deps: Pick<ContainerDeps, "boxes" | "gitOps">, account: WorkspaceAccount, input: { slug: string; repo: string; from: string; to: string }): Promise<{ renamed: boolean; reason?: string }> {
	assertSlug(input.slug);
	if (!isValidRepoSlug(input.repo)) throw new RpcError("invalid_repo", "invalid repo");
	const primary = repoDir(account, cloneOf(input.repo));
	const target = worktreeDir(account, input.slug, input.repo);
	if (!existsSync(join(primary, ".git")) || !existsSync(join(target, ".git"))) return { renamed: false, reason: "no_worktree" };
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug));
	return deps.gitOps.renameBranch(spec, primary, target, input.from, input.to);
}

/**
 * Every checkout of a workspace repository inside a container's directory, whoever made it. git records the path it
 * was made with: the host's, or the box's `~/workspace/…` for one an agent made in its box. One in a directory of
 * another name (`<slug>/atlas-wt`) is moved to `<slug>/<repo>`, where Yard keeps it, when that is free. One that
 * cannot be (that place is taken, or it is deeper: `<slug>/atlas/wt-fix`) is answered with `dir` its path inside the
 * container's directory: the API lists it as unmanaged, so work in it is not missed.
 */
export async function scanWorktrees(deps: Pick<ContainerDeps, "boxes" | "gitOps">, account: WorkspaceAccount, slug: string): Promise<{ repo: string; dir: string; branch: string | null }[]> {
	assertSlug(slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, null));
	const nameOf = nameInContainer(deps, account, spec, slug);
	const out = [];
	for (const repo of safeList(account.home, "repos")) {
		if (!isValidRepoSlug(repo)) continue;
		const primary = repoDir(account, repo);
		if (!existsSync(join(primary, ".git"))) continue;
		for (const entry of await deps.gitOps.listWorktrees(spec, primary)) {
			// Layout v2 (DM22): the item's checkouts are at `.yard/worktrees/KEY-n--<repo>`, Yard's own place for them.
			const moved = worktreeRepoAt(account, slug, entry.path, deps.boxes.driver.boxPath(spec, account.home));
			if (moved) {
				out.push({ repo, dir: moved, branch: entry.branch });
				continue;
			}
			const name = nameOf(entry.path);
			if (!name) continue;
			if (name.includes("/") || !isValidRepoSlug(name)) {
				out.push({ repo, dir: name, branch: entry.branch });
				continue;
			}
			let at = name;
			// A follow-up's checkout has its own place beside the repository's.
			if (name !== repo && cloneOf(name) !== repo && !existsSync(worktreeDir(account, slug, repo))) {
				try {
					await deps.gitOps.moveWorktree(spec, primary, entry.path, worktreeDir(account, slug, repo));
					log.info("worktree_moved", { container: slug, repo, from: name });
					at = repo;
				} catch (err) {
					log.warn("worktree_move_failed", { container: slug, repo, from: name, error: String(err) });
				}
			}
			out.push({ repo, dir: at, branch: entry.branch });
		}
	}
	return out;
}

/**
 * A checkout's path inside a container's directory, as git recorded it (the host's path, or the box's `~/workspace/…`
 * for one an agent made in its box), or "" when it is not inside it.
 */
function nameInContainer(deps: Pick<ContainerDeps, "boxes">, account: WorkspaceAccount, spec: BoxSpec, slug: string): (path: string) => string {
	const dir = containerDir(account, slug);
	// git prints `C:/…` on Windows where the runner has `C:\…`, in any letter case: compared with `/` and case-folded there.
	const norm = (p: string) => (process.platform === "win32" ? p.replace(/\\/g, "/").toLowerCase() : p);
	const prefixes = [...new Set([dir, deps.boxes.driver.boxPath(spec, dir)])].map((p) => `${norm(p).replace(/\/+$/, "")}/`);
	return (path) => {
		const prefix = prefixes.find((p) => norm(path).startsWith(p));
		return prefix ? path.slice(prefix.length).replace(/\/+$/, "") : "";
	};
}

/**
 * Removes a checkout made in a project without Yard (`git worktree add`), named by its path inside the project's
 * directory: only one git lists for that repository there, and never the project's own `<slug>/<repo>`. Its branch is
 * kept, so its commits stay in the repository. With `dryRun` nothing changes: the answer says what removing it would
 * leave behind, commits on its branch that `base` (the project's branch) has not and uncommitted files.
 */
export async function removeStrayWorktree(
	deps: Pick<ContainerDeps, "boxes" | "gitOps">,
	account: WorkspaceAccount,
	input: { slug: string; repo: string; path: string; base: string | null; dryRun: boolean },
): Promise<{ removed: boolean; branch: string | null; ahead: number | null; dirty: boolean }> {
	assertSlug(input.slug);
	if (!isValidRepoSlug(input.repo)) throw new RpcError("invalid_repo", "invalid repo");
	const name = input.path.replace(/\\/g, "/").replace(/\/+$/, "");
	if (!name || name === input.repo) throw new RpcError("invalid_path", "That is the project's own checkout: it is not removed here.");
	// The jail: the path stays inside the project's directory, symlinks included.
	const target = assertEntryUnderRoot(containerDir(account, input.slug), name);
	const primary = repoDir(account, input.repo);
	if (!existsSync(join(primary, ".git"))) throw new RpcError("worktree_not_found", "That repository is not in the workspace.");
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, null));
	const nameOf = nameInContainer(deps, account, spec, input.slug);
	const entry = (await deps.gitOps.listWorktrees(spec, primary)).find((e) => nameOf(e.path) === name);
	if (!entry) throw new RpcError("worktree_not_found", `git knows no checkout of ${input.repo} at ${name} in this project.`);
	const loss = await deps.gitOps.worktreeLoss(spec, primary, target, entry.branch, input.base);
	if (input.dryRun) return { removed: false, branch: entry.branch, ...loss };
	await deps.gitOps.removeWorktree(spec, primary, entry.path);
	log.info("worktree_removed", { container: input.slug, repo: input.repo, path: name, branch: entry.branch, ahead: loss.ahead, dirty: loss.dirty });
	return { removed: !existsSync(target), branch: entry.branch, ...loss };
}
