import { join } from "node:path";
import { isValidContainerSlug } from "@horus/shared";
import type { RootRef, WorkspaceAccount } from "@horus/shared/protocol";
import { RpcError } from "../rpc.ts";

/**
 * Layout of a workspace home (`~`):
 *
 *   canvas/      block files (notes, links)
 *   uploads/     uploaded files and images
 *   contexts/    reusable context groups
 *   .horus/      block metadata, document state, attachments
 *   repos/<r>/   primary clones (reference only)
 *   <slug>/      one directory per task container: spec.md, canvas/, .horus/
 *   <slug>/<r>/  git worktree on branch ctr/<slug>
 */
export const WORKSPACE_DIRS = ["canvas", "uploads", "contexts", ".horus"] as const;
export const CONTAINER_DIRS = ["canvas", ".horus"] as const;

/** What the workspace history repo tracks: an allowlist, so dotfiles and caches in `~` never get committed. */
export const WORKSPACE_EXCLUDE = ["/*", "!/canvas", "!/uploads", "!/contexts", "!/.horus", "/.horus/docs/", "/.horus/run/", "/.horus/snapshot.json"].join("\n");

const REPO_SLUG = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export const isValidRepoSlug = (slug: string) => REPO_SLUG.test(slug) && !slug.includes("..");

export const repoDir = (account: Pick<WorkspaceAccount, "home">, repo: string) => join(account.home, "repos", repo);
export const containerDir = (account: Pick<WorkspaceAccount, "home">, slug: string) => join(account.home, slug);
export const worktreeDir = (account: Pick<WorkspaceAccount, "home">, slug: string, repo: string) => join(account.home, slug, repo);

/** Absolute directory a `RootRef` points at. Slugs are validated so they cannot smuggle path segments. */
export function resolveRoot(account: Pick<WorkspaceAccount, "home">, ref: RootRef): string {
	if (ref.scope === "workspace") return account.home;
	if (ref.scope === "repo") {
		if (!ref.repo || !isValidRepoSlug(ref.repo)) throw new RpcError("invalid_repo", "invalid repo");
		return repoDir(account, ref.repo);
	}
	if (!ref.container || !isValidContainerSlug(ref.container)) throw new RpcError("invalid_container", "invalid container");
	if (ref.scope === "container") return containerDir(account, ref.container);
	if (!ref.repo || !isValidRepoSlug(ref.repo)) throw new RpcError("invalid_repo", "invalid repo");
	return worktreeDir(account, ref.container, ref.repo);
}
