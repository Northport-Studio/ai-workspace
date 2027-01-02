/**
 * A project's life on the runner: made (`createContainer`), closed, reopened and removed. Linking blocks and context
 * into it is `link-blocks.ts`, its checkouts `worktrees.ts`; both are re-exported here.
 */
import { existsSync, lchownSync, lstatSync, mkdirSync, renameSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { SCRATCH_DIR } from "@yard/shared";
import { BlockPath, specImages } from "@yard/shared/canvas";
import type { ProjectPlan, WorkspaceAccount } from "@yard/shared/protocol";
import type { BoxSpec } from "../box/driver.ts";
import { moveDir, safeList, safeRead, safeReadText, safeWrite } from "../fs/safe.ts";
import { archivedDir, containerDir, isValidRepoSlug, repoDir, worktreeDir } from "../fs/layout.ts";
import { ensureDir, type Owner } from "../fs/ops.ts";
import { assertEntryUnderRoot } from "../fs/jail.ts";
import { ownTree } from "../posix/accounts.ts";
import { log } from "../log.ts";
import { shareNodeModules } from "./deps-cache.ts";
import { RpcError } from "../rpc.ts";
import { applyPlan, MAX_ATTACHMENT, MAX_FILE, writeOwned } from "./link-blocks.ts";
import { assertSlug, cloneOf, type ContainerDeps, type ContainerRepo, type SetupWarning } from "./project-types.ts";
import { checkout, dropCheckout, dropWorktrees, restoreWorktrees, withDependencies } from "./worktrees.ts";

export * from "./link-blocks.ts";
export * from "./project-types.ts";
export * from "./worktrees.ts";

/** What a container's own history repo tracks: its spec and canvas, never its worktrees. */
export const CONTAINER_EXCLUDE = ["/*", "!/spec.md", "!/canvas", "!/uploads", "!/prototypes", "!/.yard", "/.yard/docs/", "/.yard/run/", "/.yard/snapshot.json", "/.yard/bases/", "/.yard/conflicts/", `/${SCRATCH_DIR}/`, "node_modules/"].join("\n");

/**
 * A project's scratch folder (`.yard/scratch/`), where its agent keeps throwaway files and its CLI's scratchpad: made
 * for the workspace user (group-writable like the rest of the directory, so every member's agent can write there),
 * and left out of history. A project made before the folder existed gets it, and its exclude list, on its next turn.
 */
export function ensureScratch(account: WorkspaceAccount, slug: string, owner: Owner): void {
	assertSlug(slug);
	const dir = containerDir(account, slug);
	// `<slug>/` on v1, its item bundle on v2.
	ensureDir(account.home, join(relative(account.home, dir), SCRATCH_DIR), owner);
	const exclude = safeReadText(dir, ".git/info/exclude");
	if (exclude !== null && !exclude.split("\n").includes(`/${SCRATCH_DIR}/`)) safeWrite(dir, ".git/info/exclude", `${CONTAINER_EXCLUDE}\n`);
}

/**
 * Before a person's turn: their agent CLI's temp folder in the project (`.yard/scratch/claude-<uid>/`, see the Claude
 * adapter) must be owned by the uid the CLI runs as, or the CLI refuses to start. One left owned by another uid (by a
 * runner from before `ownTree` kept out of the scratch folder) is given back with what is in it, never following a
 * link. Anything else at that name (a symlink, a file) is moved to the trash, its target untouched. Runs on the host.
 */
export function ensureAgentTmp(account: WorkspaceAccount, slug: string, member: Owner, trashDir: string, chown: (path: string, uid: number, gid: number) => void = lchownSync): void {
	assertSlug(slug);
	if (!member.chown) return;
	const name = `claude-${member.uid}`;
	let abs: string;
	let stat: ReturnType<typeof lstatSync>;
	try {
		// The scratch folder itself is proven inside the project: a box could have swapped it for a link.
		abs = assertEntryUnderRoot(containerDir(account, slug), `${SCRATCH_DIR}/${name}`);
		stat = lstatSync(abs);
	} catch {
		return;
	}
	if (stat.isDirectory() && stat.uid === member.uid) return;
	if (stat.isDirectory()) ownTree(abs, member.uid, member.gid, chown);
	else {
		try {
			mkdirSync(trashDir, { recursive: true });
			renameSync(abs, join(trashDir, `${account.user}-${slug}-${name}-${Date.now()}`));
		} catch (err) {
			log.warn("agent_tmp_repair_failed", { workspaceId: account.workspaceId, container: slug, uid: member.uid, error: String(err) });
			return;
		}
	}
	log.info("agent_tmp_repaired", { workspaceId: account.workspaceId, container: slug, uid: member.uid, was: stat.isDirectory() ? `owned by ${stat.uid}` : "not a directory" });
}

/**
 * Before a person's turn or terminal: the dependency directories of the project's worktrees must be open to the
 * workspace group, or `bun install` as another member fails with EACCES (`shareNodeModules` in `deps-cache.ts`). A few
 * `lstat`s per worktree when they are; otherwise the directories are repaired, nothing deleted. Runs on the host.
 */
export async function ensureSharedDependencies(account: WorkspaceAccount, slug: string, owner: Owner): Promise<void> {
	assertSlug(slug);
	if (!owner.chown || process.platform === "win32") return;
	const dir = containerDir(account, slug);
	for (const repo of safeList(dir, "")) {
		if (!isValidRepoSlug(repo)) continue;
		let target: string;
		try {
			target = assertEntryUnderRoot(dir, repo);
			if (!lstatSync(target).isDirectory() || !existsSync(join(target, ".git"))) continue;
		} catch {
			continue;
		}
		await shareNodeModules(repo, target, owner);
	}
}

/** Creates a container: directory, history repo, linked blocks, worktrees and box. Safe to call again after a partial failure. */
export async function createContainer(
	deps: ContainerDeps,
	account: WorkspaceAccount,
	input: { slug: string; repos: ContainerRepo[]; blockIds: string[]; attachments: string[]; gpu?: boolean; kvm?: boolean; sheet?: string | null; sources?: string[]; spec?: string; plan?: ProjectPlan },
): Promise<{ path: string; spec: BoxSpec; warnings: SetupWarning[] }> {
	assertSlug(input.slug);
	const owner = deps.owner(account);
	const dir = containerDir(account, input.slug);
	for (const sub of ["", "canvas", ".yard", ".yard/canvas", ".yard/docs", ".yard/attachments", SCRATCH_DIR]) ensureDir(account.home, join(relative(account.home, dir), sub), owner);

	for (const path of input.attachments) {
		try {
			const name = path.split("/").pop() ?? "";
			const data = name && name !== "." && name !== ".." ? safeRead(account.home, path, MAX_ATTACHMENT) : null;
			if (data !== null) writeOwned(deps, account, dir, `.yard/attachments/${name}`, data);
		} catch (err) {
			log.warn("attachment_copy_failed", { path, error: String(err) });
		}
	}
	// A project made from a spec block starts with that spec. Only on the first call: a retry never overwrites what was written since.
	if (safeRead(dir, "spec.md", 1) === null) {
		writeOwned(deps, account, dir, "spec.md", input.spec ?? "");
		// The pictures it shows are files of the workspace (or of the sheet it was on): the project gets its own copies at the same paths.
		const prefix = input.sheet ? `sheets/${input.sheet}/` : "";
		for (const image of specImages(input.spec ?? "").slice(0, 100)) {
			if (!BlockPath.safeParse(image.path).success || image.path.startsWith(".yard/")) continue;
			try {
				const data = safeRead(account.home, `${prefix}${image.path}`, MAX_FILE) ?? (prefix ? safeRead(account.home, image.path, MAX_FILE) : null);
				if (data !== null) writeOwned(deps, account, dir, image.path, data);
			} catch (err) {
				log.warn("spec_image_copy_failed", { path: image.path, error: String(err) });
			}
		}
	}
	// Only what this call wrote is chowned (`writeOwned`), never the directory as a whole: on a retry, its agents'
	// temp folders under `.yard/scratch/` are there already and keep their owners.

	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug, { gpu: input.gpu, kvm: input.kvm }));
	await setupStep(input.slug, null, "history repo", () => deps.gitOps.initHistoryRepo(spec, dir, CONTAINER_EXCLUDE));

	const warnings: SetupWarning[] = [];
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const primary = repoDir(account, cloneOf(repo.slug));
		if (!existsSync(join(primary, ".git"))) throw new RpcError("repo_not_cloned", `${repo.slug} is not cloned in this workspace yet.`);
		const target = worktreeDir(account, input.slug, repo.slug);
		const options = { auth: repo.auth };
		const warning = await setupStep(input.slug, repo.slug, "worktree", () => checkout(deps, spec, account, input.slug, primary, target, repo, options));
		if (warning) {
			log.warn("container_setup_lfs", { slug: input.slug, repo: repo.slug, warning });
			warnings.push({ repo: repo.slug, text: warning });
		}
		await setupStep(input.slug, repo.slug, "dependencies", () => withDependencies(deps, spec, account, primary, repo.slug, target));
	}
	deps.chown(join(dir, ".git", "info"), account);
	// What it was made from, linked the way anything is linked later. An API from before plans names the blocks of one sheet.
	await applyPlan(deps, account, input.slug, input.plan ?? { blocks: [{ sheet: input.sheet ?? null, ids: input.blockIds }], files: [], generated: [], manifest: [] });
	return { path: dir, spec, warnings };
}

/** A checkout that has just been made gets the dependencies installed for its lockfile before (`deps-cache.ts`). */
/**
 * One step of setting a project up. A failure is logged as `container_setup_failed` with everything it left behind (a
 * git failure's detail: the command, its output, the PATH it had) where the runner's log is read, the terminal of
 * `yard runner start` included, and the error's detail names the step and repository for the API.
 */
async function setupStep<T>(slug: string, repo: string | null, step: string, run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (err) {
		const detail = err instanceof RpcError ? err.detail : undefined;
		log.error("container_setup_failed", { slug, repo, step, code: err instanceof RpcError ? err.code : "internal", error: err instanceof Error ? err.message : String(err), ...detail });
		if (err instanceof RpcError) err.detail = { ...detail, step, ...(repo ? { repo } : {}) };
		throw err;
	}
}

/**
 * Closes a container: its worktrees and box go, and its directory — spec,
 * canvas, history and whatever was made in it — moves to `~/.archived/<slug>`.
 */
export async function closeContainer(deps: ContainerDeps, account: WorkspaceAccount, input: { slug: string; repos: { slug: string; branch: string; deleteBranch: boolean }[] }): Promise<void> {
	assertSlug(input.slug);
	const dir = containerDir(account, input.slug);
	await deps.docs.closeDoc({ workspaceId: account.workspaceId, container: input.slug });
	await dropWorktrees(deps, account, input);
	await deps.boxes.remove(deps.boxes.spec(account, input.slug).id).catch(() => {});
	if (!existsSync(dir)) return;
	const target = archivedDir(account, input.slug);
	// `.archived/` on v1; `.yard/archive/items/` for an item bundle of a v2 home.
	ensureDir(account.home, relative(account.home, dirname(target)), deps.owner(account));
	// A leftover from an earlier close under the same name goes to trash rather than being merged into.
	if (existsSync(target)) {
		mkdirSync(deps.trashDir, { recursive: true });
		await moveDir(target, join(deps.trashDir, `${account.user}-${input.slug}-${Date.now()}`));
	}
	await moveDir(dir, target);
}

/**
 * Brings a closed container back to where it was, with its worktrees checked out again.
 *
 * While it was closed, its directory may have been made again by the host: a write for it (`safeWrite` makes missing
 * parents, as root) or a box's mount. That folder is not the project: the archived one is moved back in its place, and
 * the stray one goes to trash. Either way the directory ends up the workspace user's, or git, which runs in the box
 * as that user, cannot make the checkouts in it ("could not create leading directories … Permission denied").
 */
export async function reopenContainer(deps: Pick<ContainerDeps, "boxes" | "gitOps" | "owner" | "trashDir">, account: WorkspaceAccount, input: { slug: string; repos: ContainerRepo[] }, chown: (path: string, uid: number, gid: number) => void = lchownSync): Promise<void> {
	assertSlug(input.slug);
	const dir = containerDir(account, input.slug);
	const from = archivedDir(account, input.slug);
	if (existsSync(dir) && existsSync(from)) {
		mkdirSync(deps.trashDir, { recursive: true });
		const stray = join(deps.trashDir, `${account.user}-${input.slug}-reopened-${Date.now()}`);
		await moveDir(dir, stray);
		log.warn("container_reopen_stray_dir", { workspaceId: account.workspaceId, container: input.slug, movedTo: stray });
	}
	if (!existsSync(dir)) {
		if (!existsSync(from)) throw new RpcError("not_found", "This container's files are no longer in the archive.");
		await moveDir(from, dir);
	}
	const owner = deps.owner(account);
	giveBack(dir, owner, chown);
	ensureScratch(account, input.slug, owner);
	await restoreWorktrees(deps, account, input);
}

/** A project's directory (only the directory itself, never a link) given to the workspace user when someone else owns it. */
function giveBack(dir: string, owner: Owner, chown: (path: string, uid: number, gid: number) => void): void {
	if (!owner.chown) return;
	const stat = lstatSync(dir);
	if (!stat.isDirectory() || (stat.uid === owner.uid && stat.gid === owner.gid)) return;
	chown(dir, owner.uid, owner.gid);
	log.info("container_dir_repaired", { dir, was: `${stat.uid}:${stat.gid}` });
}

/** Removes a container's runtime: box, worktrees, live document. Its directory goes to trash for a grace period. */
export async function removeContainer(
	deps: ContainerDeps,
	account: WorkspaceAccount,
	input: { slug: string; repos: { slug: string; branch: string; deleteBranch: boolean }[] },
): Promise<void> {
	assertSlug(input.slug);
	const dir = containerDir(account, input.slug);
	await deps.docs.closeDoc({ workspaceId: account.workspaceId, container: input.slug });
	const workspaceSpec = await deps.boxes.ensure(deps.boxes.spec(account, null));
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) continue;
		await dropCheckout(deps, workspaceSpec, account, input.slug, repo);
	}
	await deps.boxes.remove(deps.boxes.spec(account, input.slug).id).catch(() => {});
	// A closed container's directory is in the archive instead.
	for (const [at, tag] of [[dir, ""], [archivedDir(account, input.slug), "-archived"]] as const) {
		if (!existsSync(at)) continue;
		mkdirSync(deps.trashDir, { recursive: true });
		await moveDir(at, join(deps.trashDir, `${account.user}-${input.slug}${tag}-${Date.now()}`));
	}
}
