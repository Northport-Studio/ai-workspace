/** What the project lifecycle modules share: their dependencies, a project's repository spec, and slug checks. */
import { isValidContainerSlug, mainWorktreeSlug } from "@yard/shared";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import type { BoxManager } from "../box/manager.ts";
import type { ConflictStore } from "../conflicts/store.ts";
import type { DocStore } from "../doc/store.ts";
import type { Owner } from "../fs/ops.ts";
import type { GitOps } from "../git/ops.ts";
import type { Git, GitOptions } from "../git/run.ts";
import { RpcError } from "../rpc.ts";

export interface ContainerDeps {
	boxes: BoxManager;
	git: Git;
	gitOps: GitOps;
	docs: DocStore;
	owner(account: WorkspaceAccount): Owner;
	chown(path: string, account: WorkspaceAccount): void;
	trashDir: string;
	/** Where what cannot be merged on "Take into workspace" is kept. Without it, the project's version is written over the workspace's. */
	conflicts?: ConflictStore;
}

export interface ContainerRepo {
	slug: string;
	/** `direct`: the primary clone itself, on `branch` (no worktree); `<slug>/<repo>` is a link to `repos/<repo>`. */
	mode: "worktree" | "readonly" | "direct";
	branch: string;
	base: string;
	/** The repository's GitHub credentials, for its Git LFS files (`checkoutLfs`). Since 0.55.0. */
	auth?: GitOptions["auth"];
}

/** A repository set up without all of its Git LFS files: the worktree has pointer files for those. */
export interface SetupWarning {
	repo: string;
	text: string;
}

/** The clone a checkout comes from: a follow-up's directory (`<repo>--f<part>`) is the repository's second checkout. */
export const cloneOf = mainWorktreeSlug;

export function assertSlug(slug: string): void {
	if (!isValidContainerSlug(slug)) throw new RpcError("invalid_container", "invalid container");
}
