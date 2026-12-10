import { lstatSync } from "node:fs";
import { join } from "node:path";
import { isValidContainerSlug } from "@yard/shared";
import type { RootRef, WorkspaceAccount } from "@yard/shared/protocol";
import { RpcError } from "../rpc.ts";

/**
 * Layout of a workspace home (`~`):
 *
 *   canvas/      block files (notes, links)
 *   uploads/     uploaded files and images
 *   contexts/    reusable context groups
 *   prototypes/  what an agent mocked: `<slug>/prototype.json` and `<slug>/round-<n>/` (pages, assets/, shots/)
 *   goals/<slug>/ a goal agent's own files: its plan, and its design (research, rules, system, preview screens)
 *   studio/      Studio's files: clips/, voice/, capture/ (recipes), graphics/, videos/<slug>/ (plan.md, master, outputs)
 *   .yard/      block metadata, document state, attachments
 *   sheets/<id>/ tabs kept apart from the workspace's document (investigations, docs tabs), each laid out like `~` itself (canvas/, .yard/)
 *   repos/<r>/   primary clones (reference only)
 *   <slug>/      one directory per task container: spec.md, canvas/, .yard/
 *   <slug>/<r>/  git worktree on branch <slug>
 */
export const WORKSPACE_DIRS = ["canvas", "uploads", "contexts", "sheets", "prototypes", "goals", "studio", ".yard"] as const;
/** Studio's folders, made with the workspace home. */
export const STUDIO_DIRS = ["studio/clips", "studio/voice", "studio/capture", "studio/graphics", "studio/videos"] as const;
/**
 * The box user's own `$HOME`: tool caches and settings (`.bun`, `.npm`,
 * `.config`, shell history) go here, not into the workspace. Inside a box it
 * is `/home/<user>`, and the workspace is `~/workspace`.
 */
export const USER_HOME_DIR = ".yard/userhome";

/** What the workspace history repo tracks: an allowlist, so dotfiles and caches in `~` never get committed. */
export const WORKSPACE_EXCLUDE = [
	"/*",
	"!/canvas",
	"!/uploads",
	"!/contexts",
	"!/sheets",
	"!/prototypes",
	"!/studio",
	// Footage, takes and renders are large: history keeps Studio's plans, recipes and graphics, not its media.
	"/studio/clips/",
	"/studio/voice/",
	"/studio/videos/*/*.mp4",
	"/studio/videos/*/*.mov",
	"!/.yard",
	"/.yard/docs/",
	"/.yard/run/",
	"/.yard/snapshot.json",
	"/.yard/conflicts/",
	`/${USER_HOME_DIR}/`,
	"/sheets/*/.yard/docs/",
	"/sheets/*/.yard/run/",
	"/sheets/*/.yard/snapshot.json",
	"/sheets/*/.yard/conflicts/",
	// Dependencies (an agent's `npm install` under `.yard/sources/`) are installed again, never kept.
	"node_modules/",
].join("\n");

/** A sheet's directory, relative to the workspace home. The id is checked by the caller (`DocRef`). */
export const sheetPath = (sheet: string) => `sheets/${sheet}`;
/** Where a deleted sheet's directory goes: still in the workspace's history, off every canvas. */
export const archivedSheetPath = (sheet: string) => `.yard/archive/sheets/${sheet}`;

const REPO_SLUG = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export const isValidRepoSlug = (slug: string) => REPO_SLUG.test(slug) && !slug.includes("..");

export const repoDir = (account: Pick<WorkspaceAccount, "home">, repo: string) => join(account.home, "repos", repo);
export const containerDir = (account: Pick<WorkspaceAccount, "home">, slug: string) => join(account.home, slug);
/** Where a closed container's directory waits to be reopened. Hidden, so it is neither a container nor on the canvas. */
export const ARCHIVED_DIR = ".archived";
export const archivedDir = (account: Pick<WorkspaceAccount, "home">, slug: string) => join(account.home, ARCHIVED_DIR, slug);
export const worktreeDir = (account: Pick<WorkspaceAccount, "home">, slug: string, repo: string) => join(account.home, slug, repo);

/**
 * The directory a project's checkout of `repo` is in: its worktree, or for a direct checkout (`<slug>/<repo>` is a
 * link) the repository's own clone in `repos/<repo>`, named by its real path so git and the file jail see it as it is.
 */
export function checkoutDir(account: Pick<WorkspaceAccount, "home">, slug: string, repo: string): string {
	const dir = worktreeDir(account, slug, repo);
	try {
		if (lstatSync(dir).isSymbolicLink()) return repoDir(account, repo);
	} catch {
		// Not there (yet): the worktree's place.
	}
	return dir;
}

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
	return checkoutDir(account, ref.container, ref.repo);
}
