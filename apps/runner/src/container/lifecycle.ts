import { existsSync, lchownSync, mkdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { isValidContainerSlug } from "@yard/shared";
import { Block, blocksMap, noteFilePath, noteFragmentName, readBlocks } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import type { BoxSpec } from "../box/driver.ts";
import type { BoxManager } from "../box/manager.ts";
import type { DocStore } from "../doc/store.ts";
import { safeCopy, safeRead, safeReadText, safeWrite } from "../fs/safe.ts";
import { containerDir, isValidRepoSlug, repoDir, worktreeDir } from "../fs/layout.ts";
import { ensureDir, type Owner } from "../fs/ops.ts";
import { assertBranch, type GitOps } from "../git/ops.ts";
import type { Git } from "../git/run.ts";
import { log } from "../log.ts";
import { RpcError } from "../rpc.ts";

/** What a container's own history repo tracks: its spec and canvas, never its worktrees. */
export const CONTAINER_EXCLUDE = ["/*", "!/spec.md", "!/canvas", "!/uploads", "!/.yard", "/.yard/docs/", "/.yard/run/", "/.yard/snapshot.json"].join("\n");

export interface ContainerDeps {
	boxes: BoxManager;
	git: Git;
	gitOps: GitOps;
	docs: DocStore;
	owner(account: WorkspaceAccount): Owner;
	chown(path: string, account: WorkspaceAccount): void;
	trashDir: string;
}

export interface ContainerRepo {
	slug: string;
	mode: "worktree" | "readonly";
	branch: string;
	base: string;
}

function assertSlug(slug: string): void {
	if (!isValidContainerSlug(slug)) throw new RpcError("invalid_container", "invalid container");
}

/** Where linked cards land on a fresh container canvas (two columns, as in the design). */
const cardSpot = (index: number) => ({ x: 30 + (index % 2) * 250, y: 44 + Math.floor(index / 2) * 130 });

/**
 * Copies blocks between two canvas documents. Linking brings workspace
 * blocks into a container (remembering where each came from); syncing back
 * writes a container's edits over the workspace originals.
 */
export async function copyBlocks(
	deps: Pick<ContainerDeps, "docs" | "owner">,
	account: WorkspaceAccount,
	slug: string,
	direction: "link" | "syncBack",
	blockIds: string[],
): Promise<number> {
	const workspaceRef = { workspaceId: account.workspaceId, container: null };
	const containerRef = { workspaceId: account.workspaceId, container: slug };
	const from = await deps.docs.open(direction === "link" ? workspaceRef : containerRef);
	const to = await deps.docs.open(direction === "link" ? containerRef : workspaceRef);
	const fromDir = direction === "link" ? account.home : containerDir(account, slug);
	const toDir = direction === "link" ? containerDir(account, slug) : account.home;
	const source = new Map(readBlocks(from.doc).map((b) => [b.id, b]));

	// A context travels with its children.
	const wanted = new Set(blockIds);
	for (const block of source.values()) if (block.parent && wanted.has(block.parent)) wanted.add(block.id);

	let copied = 0;
	const existing = readBlocks(to.doc);
	let slot = existing.filter((b) => !b.parent).length;
	for (const id of wanted) {
		const block = source.get(id);
		if (!block || block.type === "container" || block.type === "setup" || block.type === "chatlog") continue;
		const markdown = block.type === "note" ? fragmentToMarkdown(from.doc.getXmlFragment(noteFragmentName(id))) : null;

		// Files the block points at (an image, an attachment) are copied too, so each side is self-contained.
		if ((block.type === "image" || block.type === "file") && block.file) {
			try {
				// Each side is self-contained; an existing file on the other side is kept.
				if (safeRead(toDir, block.file, 1) === null && safeCopy(fromDir, block.file, toDir, block.file)) {
					const owner = deps.owner(account);
					if (owner.chown) lchownSync(join(toDir, block.file), owner.uid, owner.gid);
				}
			} catch (err) {
				log.warn("block_file_copy_failed", { block: id, error: String(err) });
			}
		}

		if (direction === "link") {
			const already = existing.find((b) => b.id === id);
			const spot = already ?? (block.parent ? { x: 0, y: 0 } : cardSpot(slot++));
			const { localEdit: _l, ...rest } = block;
			const next = Block.parse({ ...rest, x: spot.x, y: spot.y, origin: id });
			to.doc.transact(() => blocksMap(to.doc).set(id, next), "runner");
		} else {
			const targetId = block.origin ?? id;
			const target = existing.find((b) => b.id === targetId);
			// The workspace keeps its own position and grouping; only content comes back.
			const { origin: _o, localEdit: _l, x, y, w, h, parent, ...content } = block;
			const next = Block.parse(target ? { ...target, ...content, id: targetId } : { ...content, id: targetId, x, y, w, h });
			to.doc.transact(() => blocksMap(to.doc).set(targetId, next), "runner");
			const { localEdit: _gone, ...clean } = block;
			from.doc.transact(() => blocksMap(from.doc).set(id, Block.parse(clean)), "runner");
			void parent;
		}
		if (markdown !== null) applyMarkdownToFragment(to.doc.getXmlFragment(noteFragmentName(direction === "link" ? id : (block.origin ?? id))), markdown, "runner");
		copied++;
	}
	return copied;
}

/** Creates a container: directory, history repo, linked blocks, worktrees and box. Safe to call again after a partial failure. */
export async function createContainer(
	deps: ContainerDeps,
	account: WorkspaceAccount,
	input: { slug: string; repos: ContainerRepo[]; blockIds: string[]; attachments: string[]; gpu?: boolean },
): Promise<{ path: string; spec: BoxSpec }> {
	assertSlug(input.slug);
	const owner = deps.owner(account);
	const dir = containerDir(account, input.slug);
	for (const sub of ["", "canvas", ".yard", ".yard/canvas", ".yard/docs", ".yard/attachments"]) ensureDir(account.home, join(input.slug, sub), owner);

	// Seed the container's canvas files from the workspace blocks before the document is first opened.
	const workspace = await deps.docs.open({ workspaceId: account.workspaceId, container: null });
	const source = new Map(readBlocks(workspace.doc).map((b) => [b.id, b]));
	const wanted = new Set(input.blockIds);
	for (const block of source.values()) if (block.parent && wanted.has(block.parent)) wanted.add(block.id);
	let slot = 0;
	for (const id of wanted) {
		const block = source.get(id);
		if (!block || block.type === "container" || block.type === "setup" || block.type === "chatlog") continue;
		const metaFile = `.yard/canvas/${id}.json`;
		if (safeRead(dir, metaFile, 1) !== null) continue;
		const spot = block.parent ? { x: 0, y: 0 } : cardSpot(slot++);
		const { file: noteFile, ...rest } = block as Block & { file?: string };
		const copy = Block.parse({ ...(block.type === "note" ? rest : block), x: spot.x, y: spot.y, origin: id });
		safeWrite(dir, metaFile, `${JSON.stringify(copy, null, 2)}\n`);
		if (block.type === "note") {
			safeWrite(dir, noteFilePath(copy), fragmentToMarkdown(workspace.doc.getXmlFragment(noteFragmentName(id))));
		} else if ((block.type === "image" || block.type === "file") && block.file) {
			try {
				safeCopy(account.home, block.file, dir, block.file);
			} catch (err) {
				log.warn("block_file_copy_failed", { block: id, error: String(err) });
			}
		}
		void noteFile;
	}
	for (const path of input.attachments) {
		try {
			const name = path.split("/").pop() ?? "";
			if (name && name !== "." && name !== "..") safeCopy(account.home, path, dir, `.yard/attachments/${name}`);
		} catch (err) {
			log.warn("attachment_copy_failed", { path, error: String(err) });
		}
	}
	if (safeRead(dir, "spec.md", 1) === null) safeWrite(dir, "spec.md", "");
	deps.chown(dir, account);

	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug, { gpu: input.gpu }));
	await deps.gitOps.initHistoryRepo(spec, dir, CONTAINER_EXCLUDE);

	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const primary = repoDir(account, repo.slug);
		if (!existsSync(join(primary, ".git"))) throw new RpcError("repo_not_cloned", `${repo.slug} is not cloned in this workspace yet.`);
		const target = worktreeDir(account, input.slug, repo.slug);
		if (repo.mode === "worktree") await deps.gitOps.addWorktree(spec, primary, target, assertBranch(repo.branch), repo.base);
		else await deps.gitOps.addDetachedWorktree(spec, primary, target, repo.base);
	}
	deps.chown(join(dir, ".git", "info"), account);
	return { path: dir, spec };
}

/** Per-worktree branch state, measured against the branch's base. */
export async function containerStatus(deps: Pick<ContainerDeps, "boxes" | "git" | "gitOps">, account: WorkspaceAccount, slug: string, repos: { slug: string; base: string }[]) {
	assertSlug(slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, slug));
	const out = [];
	for (const repo of repos) {
		if (!isValidRepoSlug(repo.slug)) continue;
		const dir = worktreeDir(account, slug, repo.slug);
		if (!existsSync(join(dir, ".git"))) continue;
		const status = await deps.gitOps.status(spec, dir);
		const mergeBase = (await deps.git.run(spec, dir, ["merge-base", repo.base, "HEAD"], { allowFail: true })).stdout.trim() || repo.base;
		const stat = (await deps.git.run(spec, dir, ["diff", "--shortstat", mergeBase], { allowFail: true })).stdout;
		const commits = Number((await deps.git.run(spec, dir, ["rev-list", "--count", `${mergeBase}..HEAD`], { allowFail: true })).stdout.trim() || 0);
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
		});
	}
	return { repos: out };
}

/** Removes worktree checkouts of a container that is done. The directory, spec and canvas stay. */
export async function dropWorktrees(deps: Pick<ContainerDeps, "boxes" | "gitOps">, account: WorkspaceAccount, input: { slug: string; repos: { slug: string; branch: string; deleteBranch: boolean }[] }): Promise<void> {
	assertSlug(input.slug);
	const workspaceSpec = await deps.boxes.ensure(deps.boxes.spec(account, null));
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) continue;
		await deps.gitOps
			.removeWorktree(workspaceSpec, repoDir(account, repo.slug), worktreeDir(account, input.slug, repo.slug), { deleteBranch: repo.deleteBranch ? repo.branch : undefined })
			.catch((err) => log.warn("worktree_remove_failed", { repo: repo.slug, error: String(err) }));
	}
}

/** Checks worktrees out again (the container is being worked on once more). Ones that are still there are left alone. */
export async function restoreWorktrees(deps: Pick<ContainerDeps, "boxes" | "gitOps">, account: WorkspaceAccount, input: { slug: string; repos: ContainerRepo[] }): Promise<void> {
	assertSlug(input.slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug));
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const primary = repoDir(account, repo.slug);
		if (!existsSync(join(primary, ".git"))) continue;
		const target = worktreeDir(account, input.slug, repo.slug);
		if (repo.mode === "worktree") await deps.gitOps.addWorktree(spec, primary, target, assertBranch(repo.branch), repo.base);
		else await deps.gitOps.addDetachedWorktree(spec, primary, target, repo.base);
	}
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
		await deps.gitOps
			.removeWorktree(workspaceSpec, repoDir(account, repo.slug), worktreeDir(account, input.slug, repo.slug), { deleteBranch: repo.deleteBranch ? repo.branch : undefined })
			.catch((err) => log.warn("worktree_remove_failed", { repo: repo.slug, error: String(err) }));
	}
	await deps.boxes.remove(deps.boxes.spec(account, input.slug).id).catch(() => {});
	if (existsSync(dir)) {
		mkdirSync(deps.trashDir, { recursive: true });
		renameSync(dir, join(deps.trashDir, `${account.user}-${input.slug}-${Date.now()}`));
	}
}

/** The spec as it is on disk right now. */
export function readSpec(account: WorkspaceAccount, slug: string): string {
	assertSlug(slug);
	return safeReadText(containerDir(account, slug), "spec.md") ?? "";
}
