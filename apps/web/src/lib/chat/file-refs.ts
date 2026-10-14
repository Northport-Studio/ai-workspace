/**
 * File names in agent messages. Pure: what a piece of text says (`parseFileRef`)
 * and which real file it means (`FileIndex.resolve`), given the lists of
 * files the chat's directories hold. Loading those lists is
 * `file-links.svelte.ts`.
 */

/** A path as written in a message, with the line it points at. */
export interface FileRef {
	/** Relative (`src/a.ts`), home-relative (`~/task/a.ts`) or absolute (`/home/ws/task/a.ts`). No `./` in front. */
	path: string;
	line?: number;
}

/** A file that exists: the root it is in (`""` is the chat's own directory, otherwise a worktree's repo slug) and its path there. */
export interface FileTarget {
	root: string;
	path: string;
	line?: number;
}

const MAX_LENGTH = 400;
/** `:12`, `:12:5`, `:12-20` after a path; `#L12`, `#L12-L20`, `#L12C3` as GitHub writes it. */
const LINE_SUFFIX = /(?::(\d+)(?::\d+|-\d+)?|#L(\d+)(?:C\d+)?(?:-L?\d+(?:C\d+)?)?)$/;

/**
 * Reads a code span or a link target as a file path. Null for anything that
 * cannot be one: a URL, a command with spaces, a glob, a path that climbs out
 * with `..`, a directory (`src/`).
 */
export function parseFileRef(text: string): FileRef | null {
	let path = text.trim();
	if (!path || path.length > MAX_LENGTH) return null;
	// A sentence's punctuation right after the name is not part of it.
	path = path.replace(/[),;]+$/, "").replace(/\.$/, "");
	if (/[\s"'`<>|*?\\{}$=]/.test(path)) return null;
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path) || /^(mailto|tel|data|javascript):/i.test(path) || path.startsWith("//") || path.startsWith("#")) return null;

	let line: number | undefined;
	const suffix = LINE_SUFFIX.exec(path);
	if (suffix) {
		line = Number(suffix[1] ?? suffix[2]);
		path = path.slice(0, suffix.index);
	}
	while (path.startsWith("./")) path = path.slice(2);
	path = path.replace(/\/{2,}/g, "/");
	if (!path || path.endsWith("/") || path === "~") return null;
	const parts = path.split("/");
	if (parts.some((part, i) => part === ".." || part === "." || (part === "" && i > 0))) return null;
	return line && line > 0 ? { path, line } : { path };
}

/**
 * The path, relative to the chat's directory, of a path an agent wrote as it passed it to a tool: absolute in the box
 * (`/home/<user>/workspace/…`), home-relative (`~/workspace/…`) or already relative (`./` dropped). `container` is the
 * project whose directory the chat runs in (null: the workspace home); a path in the box outside it is null, as is
 * anything that is not a plain path inside the directory.
 */
export function chatRelativePath(text: string, container: string | null): string | null {
	const home = /^(?:\/home\/[^/]+|~)\/workspace\/(.+)$/.exec(text)?.[1];
	const local = home && container ? (home.startsWith(`${container}/`) ? home.slice(container.length + 1) : null) : home;
	if (home && !local) return null;
	const path = (local ?? text).replace(/^(\.\/)+/, "");
	return path && !path.startsWith("/") && !path.startsWith("~") && !path.split("/").includes("..") ? path : null;
}

interface Root {
	id: string;
	files: ReadonlySet<string>;
}

/**
 * The files a chat's messages can point at: its own directory first (the
 * container directory, or the workspace home), then each worktree in it
 * under the repo's slug. Built once per load of the lists.
 */
export class FileIndex {
	readonly #roots: Root[];
	/** Every file by its last path segment, to find a name written without its directory. */
	readonly #byName = new Map<string, { root: string; path: string }[]>();

	constructor(
		roots: { id: string; files: readonly string[] }[],
		/** The directory's name in the workspace home (the container slug), to recognise absolute paths. Null for the home itself. */
		private readonly base: string | null = null,
	) {
		this.#roots = roots.map((root) => ({ id: root.id, files: new Set(root.files) }));
		for (const root of roots) {
			for (const path of root.files) {
				const name = path.slice(path.lastIndexOf("/") + 1);
				const list = this.#byName.get(name);
				if (list) list.push({ root: root.id, path });
				else this.#byName.set(name, [{ root: root.id, path }]);
			}
		}
	}

	get size(): number {
		return this.#roots.reduce((sum, root) => sum + root.files.size, 0);
	}

	/** The file a piece of text names, if it names one that exists. */
	resolve(text: string): FileTarget | null {
		const ref = parseFileRef(text);
		if (!ref || this.#roots.length === 0) return null;
		const hit = ref.path.startsWith("/") || ref.path.startsWith("~/") ? this.#absolute(ref.path) : (this.#relative(ref.path) ?? this.#byEnding(ref.path));
		return hit ? (ref.line ? { ...hit, line: ref.line } : hit) : null;
	}

	/** A path from the chat's directory: a file of its own, or `<repo>/…` in one of its worktrees. */
	#relative(path: string): { root: string; path: string } | null {
		const [main, ...worktrees] = this.#roots;
		if (main!.files.has(path)) return { root: main!.id, path };
		const slash = path.indexOf("/");
		if (slash > 0) {
			const worktree = worktrees.find((root) => root.id === path.slice(0, slash));
			const rest = path.slice(slash + 1);
			if (worktree?.files.has(rest)) return { root: worktree.id, path: rest };
		}
		return null;
	}

	/**
	 * `/home/ws-1/task/src/a.ts`: what follows the directory's own name. The
	 * home's place on the runner is not known here, so for the workspace home
	 * the longest ending that is a file counts.
	 */
	#absolute(path: string): { root: string; path: string } | null {
		const parts = path.split("/").slice(1);
		for (let i = 0; i < parts.length; i++) {
			if (this.base !== null && parts[i] !== this.base) continue;
			const hit = this.#relative(parts.slice(this.base === null ? i : i + 1).join("/"));
			if (hit) return hit;
		}
		return null;
	}

	/**
	 * A name written without where it is (`BulkActionBar.tsx`, `components/Grid.tsx`):
	 * linked when exactly one file ends with it. A bare word with no dot is too
	 * likely to be something else.
	 */
	#byEnding(path: string): { root: string; path: string } | null {
		if (!path.includes(".") && !path.includes("/")) return null;
		const name = path.slice(path.lastIndexOf("/") + 1);
		const matches = (this.#byName.get(name) ?? []).filter((file) => file.path === path || file.path.endsWith(`/${path}`));
		return matches.length === 1 ? matches[0]! : null;
	}
}
