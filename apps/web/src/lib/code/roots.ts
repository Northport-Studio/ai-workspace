/** Which files a view is about, and helpers shared by the explorer, the workbench and the git view. */
import { API_URL } from "#lib/env.ts";
import { privateFilesOf } from "#lib/realtime/private-files.svelte.ts";

/**
 * A directory the files and git routes can address: the workspace home, a
 * container's own files, one of its worktrees, or a repo's reference clone.
 */
/** Where a path under `root` is in the box, as the agent sees it (`~/workspace` is the workspace home). */
export function homePath(root: CodeRoot, path: string): string {
	const base = root.scope === "workspace" ? "" : root.scope === "container" ? `${root.container}/` : root.scope === "worktree" ? `${root.container}/${root.repo}/` : `repos/${root.repo}/`;
	return `~/workspace/${base}${path}`;
}

export interface CodeRoot {
	scope: "workspace" | "container" | "worktree" | "repo";
	/** Container slug, for `container` and `worktree`. */
	container?: string;
	/** Repo slug, for `worktree` and `repo`. */
	repo?: string;
}

/** The root as query parameters, without the ones it does not use. */
export function rootQuery(root: CodeRoot): CodeRoot {
	const query: CodeRoot = { scope: root.scope };
	if (root.container && (root.scope === "container" || root.scope === "worktree")) query.container = root.container;
	if (root.repo && (root.scope === "repo" || root.scope === "worktree")) query.repo = root.repo;
	return query;
}

export const rootKey = (root: CodeRoot): string => `${root.scope}:${root.container ?? ""}:${root.repo ?? ""}`;

/**
 * The file an address asks the Files view to open, and the line to show in it: `?path=src/a.ts&line=12`.
 * `?dir=uploads/report` asks for a folder instead: it is unfolded in the tree.
 */
export function fileTarget(params: Pick<URLSearchParams, "get">): { path: string; line?: number; dir?: boolean } | null {
	const path = params.get("path");
	const dir = params.get("dir");
	if (!path && dir) return { path: dir.replace(/\/+$/, ""), dir: true };
	if (!path) return null;
	const line = Number(params.get("line"));
	return Number.isInteger(line) && line > 0 ? { path, line } : { path };
}

/** Where the root sits in the workspace home, as people see it in a terminal. */
export function rootLabel(root: CodeRoot): string {
	if (root.scope === "workspace") return "~";
	if (root.scope === "repo") return `~/repos/${root.repo}`;
	if (root.scope === "container") return `~/${root.container}`;
	return `~/${root.container}/${root.repo}`;
}

/** Where a root's file is in the workspace home: its path, and the project it is in. */
function homeFile(root: CodeRoot, path: string): { path: string; container: string | null } {
	if (root.scope === "repo") return { path: `repos/${root.repo}/${path}`, container: null };
	if (root.scope === "worktree") return { path: `${root.repo}/${path}`, container: root.container ?? null };
	return { path, container: root.scope === "container" ? (root.container ?? null) : null };
}

/**
 * URL of a file's raw bytes (images), served by the API from the runner. A private workspace's file is read over its
 * direct session: a `blob:` URL once it is here (reading this in a template shows it then).
 */
export function rawFileUrl(workspaceId: string, root: CodeRoot, path: string): string {
	const files = privateFilesOf(workspaceId);
	if (files) {
		const file = homeFile(root, path);
		return files.url(file.path, file.container);
	}
	const query = new URLSearchParams();
	if (root.scope === "repo") query.set("path", `repos/${root.repo}/${path}`);
	else if (root.scope === "worktree") query.set("path", `${root.repo}/${path}`);
	else query.set("path", path);
	if (root.scope === "container" || root.scope === "worktree") query.set("container", root.container ?? "");
	return `${API_URL}/v1/workspaces/${workspaceId}/file?${query}`;
}

/** Like `rawFileUrl`, once the bytes are here: for code that reads the file once rather than showing it. */
export async function loadedFileUrl(workspaceId: string, root: CodeRoot, path: string): Promise<string> {
	const files = privateFilesOf(workspaceId);
	if (!files) return rawFileUrl(workspaceId, root, path);
	const file = homeFile(root, path);
	return files.load(file.path, file.container);
}

/** Whether a realtime `fs.changed` / `git.changed` event is about this root. */
export function eventTouches(root: CodeRoot, payload: unknown): boolean {
	const event = (payload ?? {}) as { container?: string | null; repo?: string | null };
	const container = event.container ?? null;
	if (root.scope === "container" || root.scope === "worktree") return container === root.container && (!event.repo || root.scope === "container" || event.repo === root.repo);
	if (container !== null) return false;
	return root.scope === "workspace" || !event.repo || event.repo === root.repo;
}

const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|ico)$/i;
export const isImagePath = (path: string): boolean => IMAGE.test(path);

export interface TreeRow {
	path: string;
	name: string;
	depth: number;
	dir: boolean;
	open: boolean;
}

interface Dir {
	dirs: Map<string, Dir>;
	files: string[];
}

/**
 * Rows of a file tree in display order: directories first, then files, both
 * by name. Children of closed directories are left out. A directory whose
 * only content is one directory shares a row with it (`apps/web/src`), unless
 * `keep` says it needs a row of its own. With a filter, only files whose path
 * contains it are kept and every directory above them is shown open.
 */
export function treeRows(files: readonly string[], isOpen: (dir: string) => boolean, filter = "", keep: (dir: string) => boolean = () => false): { rows: TreeRow[]; dirs: Set<string> } {
	const needle = filter.trim().toLowerCase();
	const root: Dir = { dirs: new Map(), files: [] };
	const dirs = new Set<string>();
	for (const file of files) {
		if (needle && !file.toLowerCase().includes(needle)) continue;
		const parts = file.split("/");
		let node = root;
		let prefix = "";
		for (let i = 0; i < parts.length - 1; i++) {
			prefix = prefix ? `${prefix}/${parts[i]}` : parts[i]!;
			let next = node.dirs.get(parts[i]!);
			if (!next) {
				next = { dirs: new Map(), files: [] };
				node.dirs.set(parts[i]!, next);
				dirs.add(prefix);
			}
			node = next;
		}
		node.files.push(parts[parts.length - 1]!);
	}

	const rows: TreeRow[] = [];
	const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
	const walk = (node: Dir, prefix: string, depth: number) => {
		for (const first of [...node.dirs.keys()].sort(byName)) {
			let name = first;
			let path = prefix ? `${prefix}/${first}` : first;
			let dir = node.dirs.get(first)!;
			while (dir.files.length === 0 && dir.dirs.size === 1 && !keep(path)) {
				const [only, child] = [...dir.dirs.entries()][0]!;
				name = `${name}/${only}`;
				path = `${path}/${only}`;
				dir = child;
			}
			const open = needle ? true : isOpen(path);
			rows.push({ path, name, depth, dir: true, open });
			if (open) walk(dir, path, depth + 1);
		}
		for (const name of [...node.files].sort(byName)) rows.push({ path: prefix ? `${prefix}/${name}` : name, name, depth, dir: false, open: false });
	};
	walk(root, "", 0);
	return { rows, dirs };
}

/** Every directory above a path, outermost first: `a/b/c.ts` → `a`, `a/b`. */
export function ancestors(path: string): string[] {
	const parts = path.split("/");
	return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
}

/** `3` for a single line, `3–9` for a range. */
export const rangeText = (from: number, to: number = from): string => (from === to ? `${from}` : `${Math.min(from, to)}–${Math.max(from, to)}`);

/** "2h ago" for a commit date. */
export function relativeTime(date: string, now = Date.now()): string {
	const at = Date.parse(date);
	if (Number.isNaN(at)) return "";
	const seconds = Math.max(0, Math.round((now - at) / 1000));
	if (seconds < 60) return "just now";
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.round(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	const days = Math.round(hours / 24);
	if (days < 30) return `${days}d ago`;
	return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
