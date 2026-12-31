import { lstatSync } from "node:fs";
import { join } from "node:path";
import { isValidContainerSlug } from "@yard/shared";
import type { RootRef, WorkspaceAccount } from "@yard/shared/protocol";
import { RpcError } from "../rpc.ts";
import { assertUnderRoot } from "./jail.ts";
import { safeReadText } from "./safe.ts";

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

// Layout v2 (spec 3.7) ---------------------------------------------------------------------------------------------
//
// A project home on layout v2 has `.yard/layout.json` (`{"v":2,…}`, written last by the migration in
// `migrate/layout-v2.ts`). Its objects are bundles under `.yard/` (`items/KEY-n.item`, `docs/<slug>.ydoc`,
// `prototypes/<slug>.yproto`, `canvas/<name>.ycanvas`, `automations/<slug>.flow`), each with its meta in `.meta/`, and
// everything that was runtime state directly under `.yard/` is in `.yard/runtime/` (out of history and sync).
// A directory without the marker (a v1 home, a container's directory, a sheet's) keeps the v1 paths, so every helper
// here answers for both.

export type LayoutVersion = 1 | 2;
export const LAYOUT_FILE = ".yard/layout.json";
export const RUNTIME_DIR = ".yard/runtime";
/** Bundles keep their meta (mirrors of the database: item.json, chat.jsonl, comments.jsonl, runs/) here. */
export const META_DIR_NAME = ".meta";

const versions = new Map<string, { version: LayoutVersion; at: number }>();
const VERSION_TTL_MS = 2000;

/** The layout `dir` is on: 2 when its `.yard/layout.json` says so, else 1. Read through the jail; cached briefly. */
export function layoutVersion(dir: string): LayoutVersion {
	const cached = versions.get(dir);
	if (cached && Date.now() - cached.at < VERSION_TTL_MS) return cached.version;
	let version: LayoutVersion = 1;
	try {
		const text = safeReadText(dir, LAYOUT_FILE);
		if (text !== null && (JSON.parse(text) as { v?: unknown }).v === 2) version = 2;
	} catch {
		// Missing or broken: v1.
	}
	versions.set(dir, { version, at: Date.now() });
	return version;
}

/** Drops the cached version of `dir` (the migration and its rollback call it). */
export const forgetLayoutVersion = (dir: string) => {
	versions.delete(dir);
	itemIndexes.delete(dir);
};

/**
 * What was runtime state directly under `.yard/` on v1 and is under `.yard/runtime/` on v2 (A7). `.yard/run/` stays:
 * the box's tools (`yard canvas`, generated context) write there by that name. `agent-sessions/` is inside `userhome/`.
 */
export const RUNTIME_ENTRIES = ["docs", "snapshot.json", "conflicts", "action-runs", "action-state", "action-tmp", "toolbox", "userhome"] as const;
export type RuntimeEntry = (typeof RUNTIME_ENTRIES)[number];

/** The directory runtime state is in, relative to `dir`: `.yard` on v1, `.yard/runtime` on v2. */
export const runtimeDir = (dir: string): string => (layoutVersion(dir) === 2 ? RUNTIME_DIR : ".yard");
/** One runtime entry's path relative to `dir`, for its layout (`.yard/conflicts` or `.yard/runtime/conflicts`). */
export const runtimePath = (dir: string, entry: RuntimeEntry, ...rest: string[]): string => [runtimeDir(dir), entry, ...rest].join("/");
/** The box user's `$HOME`, relative to the workspace home: `USER_HOME_DIR` on v1, `.yard/runtime/userhome` on v2. */
export const userHomeDir = (home: string): string => runtimePath(home, "userhome");

type BundleKind = "item" | "ydoc" | "yproto" | "ycanvas" | "flow" | "app" | "yalbum" | "yexample";
const BUNDLE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(item|ydoc|yproto|ycanvas|flow|app|yalbum|yexample)$/;
/** A bundle's directory name: `<name>.<kind>`, no path separators, no `..`, no NUL. */
export const isValidBundleName = (name: string): boolean => BUNDLE_NAME.test(name) && !name.includes("..");

const ITEM_KEY = /^[A-Z][A-Z0-9]{0,9}$/;
const invalidBundle = (why: string) => new RpcError("invalid_path", why);

function bundle(parent: string, name: string): string {
	if (!isValidBundleName(name)) throw invalidBundle(`invalid bundle name: ${JSON.stringify(name)}`);
	return `${parent}/${name}`;
}

/** `.yard/items/KEY-n.item`, relative to the home. */
export function itemBundlePath(key: string, n: number): string {
	if (!ITEM_KEY.test(key) || !Number.isSafeInteger(n) || n < 1) throw invalidBundle("invalid item key");
	return bundle(".yard/items", `${key}-${n}.item`);
}
export const docBundlePath = (slug: string) => bundle(".yard/docs", `${slug}.ydoc`);
export const protoBundlePath = (slug: string) => bundle(".yard/prototypes", `${slug}.yproto`);
export const canvasBundlePath = (name: string) => bundle(".yard/canvas", `${name}.ycanvas`);
export const flowBundlePath = (slug: string) => bundle(".yard/automations", `${slug}.flow`);
/** A file in a bundle's `.meta/`. */
export const bundleMetaPath = (bundlePath: string, file: string) => `${bundlePath}/${META_DIR_NAME}/${file}`;
/** The home's canvas on layout v2: its block metadata, connectors and settings (DM19). Its notes stay in `canvas/`. */
export const CANVAS_BUNDLE = ".yard/canvas/main.ycanvas";

/** `.yard/worktrees/KEY-n--<repo>[--f<part>]`, outside the item bundle so bundles stay small (A8). */
export function worktreePath(key: string, n: number, repo: string, part?: number): string {
	if (!ITEM_KEY.test(key) || !Number.isSafeInteger(n) || n < 1) throw invalidBundle("invalid item key");
	if (!isValidRepoSlug(repo)) throw new RpcError("invalid_repo", "invalid repo");
	if (part !== undefined && (!Number.isSafeInteger(part) || part < 1)) throw invalidBundle("invalid part");
	return `.yard/worktrees/${key}-${n}--${repo}${part === undefined ? "" : `--f${part}`}`;
}


/**
 * The absolute path of a bundle under `home`, proved inside it by the jail (a symlinked parent that leaves the home is
 * refused). The name is checked first: a bundle path is always `<dir>/<valid bundle name>`.
 */
export function resolveBundle(home: string, bundlePath: string): string {
	if (bundlePath.includes("\0")) throw invalidBundle("path contains a null byte");
	const name = bundlePath.slice(bundlePath.lastIndexOf("/") + 1);
	if (!isValidBundleName(name)) throw invalidBundle(`invalid bundle name: ${JSON.stringify(name)}`);
	return assertUnderRoot(home, bundlePath);
}

/** The top-level directories of a v2 home that are the workspace's own (synced, in history). Legacy ones stay until their step moves them. */
export const WORKSPACE_DIRS_V2 = [...["canvas", "uploads", "contexts", "sheets", "prototypes", "goals", "studio", ".yard"], "files"] as const;
export const workspaceDirs = (version: LayoutVersion): readonly string[] => (version === 2 ? WORKSPACE_DIRS_V2 : WORKSPACE_DIRS);
/** Entries of a v2 home's `.yard/` that are not backed up file by file: runtime state, and git that travels as git. */
export const YARD_UNSYNCED_V2 = ["runtime", "repos", "worktrees"] as const;

/** Layout v2's history allowlist: `.yard/runtime/` out, `.yard/repos/` and `.yard/worktrees/` out (their own git), `.meta/` in. */
export const WORKSPACE_EXCLUDE_V2 = [
	"/*",
	"!/canvas",
	"!/uploads",
	"!/contexts",
	"!/sheets",
	"!/prototypes",
	"!/studio",
	"!/files",
	"/studio/clips/",
	"/studio/voice/",
	"/studio/videos/*/*.mp4",
	"/studio/videos/*/*.mov",
	"!/.yard",
	`/${RUNTIME_DIR}/`,
	"/.yard/run/",
	"/.yard/repos/",
	"/.yard/worktrees/",
	"/sheets/*/.yard/docs/",
	"/sheets/*/.yard/run/",
	"/sheets/*/.yard/snapshot.json",
	"/sheets/*/.yard/conflicts/",
	"node_modules/",
].join("\n");

export const workspaceExclude = (version: LayoutVersion): string => (version === 2 ? WORKSPACE_EXCLUDE_V2 : WORKSPACE_EXCLUDE);

/** A sheet's directory, relative to the workspace home. The id is checked by the caller (`DocRef`). */
export const sheetPath = (sheet: string) => `sheets/${sheet}`;
/** Where a deleted sheet's directory goes: still in the workspace's history, off every canvas. */
export const archivedSheetPath = (sheet: string) => `.yard/archive/sheets/${sheet}`;

const REPO_SLUG = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export const isValidRepoSlug = (slug: string) => REPO_SLUG.test(slug) && !slug.includes("..");

export const repoDir = (account: Pick<WorkspaceAccount, "home">, repo: string) => join(account.home, "repos", repo);

/**
 * Layout v2 (DM21): a container's own files (spec, canvas, history, …) are an item bundle `.yard/items/KEY-n.item/`,
 * a closed one's `.yard/archive/items/KEY-n.item/`. Which slug is which bundle is `.yard/items/index.json`
 * (`{"v":1,"items":{"<slug>":"KEY-n.item"}}`), written by the migration. Its worktrees stay at `<slug>/<repo>` until
 * they move too (DM22). A slug the index does not name (a project made since) is where it was on v1.
 */
export const ITEMS_DIR = ".yard/items";
export const ITEMS_INDEX = ".yard/items/index.json";
export const ARCHIVED_ITEMS_DIR = ".yard/archive/items";

const itemIndexes = new Map<string, { items: Record<string, string>; at: number }>();

/** The item bundle names of a v2 home, by container slug; empty on v1. Read through the jail; cached briefly. */
export function itemBundles(home: string): Record<string, string> {
	if (layoutVersion(home) !== 2) return {};
	const cached = itemIndexes.get(home);
	if (cached && Date.now() - cached.at < VERSION_TTL_MS) return cached.items;
	const items: Record<string, string> = {};
	try {
		const parsed = JSON.parse(safeReadText(home, ITEMS_INDEX) ?? "{}") as { items?: Record<string, unknown> };
		for (const [slug, name] of Object.entries(parsed.items ?? {})) {
			if (isValidContainerSlug(slug) && typeof name === "string" && name.endsWith(".item") && isValidBundleName(name)) items[slug] = name;
		}
	} catch {
		// Missing or broken: every container is where v1 has it.
	}
	itemIndexes.set(home, { items, at: Date.now() });
	return items;
}


export const containerDir = (account: Pick<WorkspaceAccount, "home">, slug: string) => {
	const bundle = itemBundles(account.home)[slug];
	return bundle ? join(account.home, ITEMS_DIR, bundle) : join(account.home, slug);
};
/** Where a closed container's directory waits to be reopened. Hidden, so it is neither a container nor on the canvas. */
export const ARCHIVED_DIR = ".archived";
export const archivedDir = (account: Pick<WorkspaceAccount, "home">, slug: string) => {
	const bundle = itemBundles(account.home)[slug];
	return bundle ? join(account.home, ARCHIVED_ITEMS_DIR, bundle) : join(account.home, ARCHIVED_DIR, slug);
};
/** Where layout v2 keeps worktrees (DM22): `.yard/worktrees/<KEY-n>--<repo>`, outside the item bundles. */
export const WORKTREES_DIR = ".yard/worktrees";

const lexists = (abs: string): boolean => {
	try {
		lstatSync(abs);
		return true;
	} catch {
		return false;
	}
};

/**
 * A project's checkout of `repo`. On v1, and for a container without an item bundle, `<slug>/<repo>`. For an item
 * bundle (`KEY-n.item`, layout v2) it is `.yard/worktrees/KEY-n--<repo>` (DM22), unless a checkout is still at the old
 * place (made before its home's worktrees moved, or a direct-mode link left there): then that one.
 */
export const worktreeDir = (account: Pick<WorkspaceAccount, "home">, slug: string, repo: string): string => {
	const legacy = join(account.home, slug, repo);
	const bundle = itemBundles(account.home)[slug];
	if (!bundle || !isValidRepoSlug(repo) || lexists(legacy)) return legacy;
	return join(account.home, WORKTREES_DIR, `${bundle.slice(0, -".item".length)}--${repo}`);
};

/** The repo slug of a checkout path (absolute, as git lists it) of `slug` at the v2 place, or null when it is not one. */
export function worktreeRepoAt(account: Pick<WorkspaceAccount, "home">, slug: string, path: string, boxHome?: string): string | null {
	const bundle = itemBundles(account.home)[slug];
	if (!bundle) return null;
	const norm = (p: string) => (process.platform === "win32" ? p.replace(/\\/g, "/").toLowerCase() : p).replace(/\/+$/, "");
	const prefix = `${bundle.slice(0, -".item".length)}--`;
	for (const root of [account.home, boxHome].filter((r): r is string => !!r)) {
		const dir = `${norm(join(root, WORKTREES_DIR))}/${process.platform === "win32" ? prefix.toLowerCase() : prefix}`;
		const p = norm(path);
		if (!p.startsWith(dir)) continue;
		const repo = path.replace(/\/+$/, "").slice(dir.length);
		return isValidRepoSlug(repo) ? repo : null;
	}
	return null;
}

/** The `worktree` pointer file of an item bundle: one block per checkout (`repo=…`, `path=…`, `mode=…`), never a link. */
export const worktreePointerText = (checkouts: readonly { repo: string; path: string; mode: "worktree" | "direct"; branch?: string | null }[]): string =>
	`${checkouts.map((c) => [`repo=${c.repo}`, `path=${c.path}`, `mode=${c.mode}`, ...(c.branch ? [`branch=${c.branch}`] : [])].join("\n")).join("\n\n")}\n`;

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
