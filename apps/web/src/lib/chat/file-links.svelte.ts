/**
 * Which files an agent's messages can link to: the real file lists of the
 * chat's directory, loaded when a chat is first shown, shared by everything
 * that shows it and kept fresh from the runner's change events. What a piece
 * of text means is decided in `file-refs.ts`.
 */
import { api, unwrap } from "#lib/api.ts";
import { eventTouches, fileTarget, rootKey, rootQuery, type CodeRoot } from "#lib/code/roots.ts";
import { hub } from "#lib/realtime/hub.ts";
import { FileIndex, type FileTarget } from "./file-refs.ts";

/** Several changes in a row (an agent writing files) make one request. */
const RELOAD_MS = 400;

interface Listed {
	root: CodeRoot;
	/** `""` for the chat's own directory, the repo slug for a worktree. */
	id: string;
	files: readonly string[];
}

/**
 * The files under one chat's directory: a container's own files and each of
 * its worktrees, or the workspace home. `use()` it from an `$effect` while
 * the chat is on screen; `resolve` is reactive and fills in when the lists
 * arrive.
 */
export class ChatFiles {
	#index = $state.raw(new FileIndex([]));
	/** The lists have been read at least once. */
	loaded = $state(false);
	/** Every file, relative to the chat's directory (a worktree's under its repo slug): what `@` offers in the composer. */
	paths = $state.raw<string[]>([]);

	#lists = new Map<string, Listed>();
	#worktrees: string[] = [];
	#users = 0;
	#off: (() => void) | null = null;
	#timer: ReturnType<typeof setTimeout> | null = null;
	/** Roots waiting for the timer. */
	#stale = new Set<string>();
	/** Bumped per root on every request, so a slow answer cannot overwrite a newer one. */
	#stamps = new Map<string, number>();

	constructor(
		readonly workspaceId: string,
		/** The container's slug, or null for the workspace chat. */
		readonly container: string | null,
	) {}

	get #roots(): { id: string; root: CodeRoot }[] {
		const container = this.container;
		if (!container) return [{ id: "", root: { scope: "workspace" } }];
		return [{ id: "", root: { scope: "container", container } }, ...this.#worktrees.map((repo) => ({ id: repo, root: { scope: "worktree", container, repo } as CodeRoot }))];
	}

	/** Starts following the directory; call the returned function when done (it is what an `$effect` returns). */
	use(): () => void {
		if (this.#users++ === 0) {
			this.#off = hub.subscribe(`ws:${this.workspaceId}`, (event) => {
				if (event.name === "runner.status") return this.refresh();
				if (event.name !== "fs.changed" && event.name !== "git.changed") return;
				for (const { root } of this.#roots) if (eventTouches(root, event.payload)) this.#stale.add(rootKey(root));
				if (this.#stale.size) this.#soon();
			});
			this.refresh();
		}
		let released = false;
		return () => {
			if (released) return;
			released = true;
			if (--this.#users > 0) return;
			this.#off?.();
			this.#off = null;
			if (this.#timer) clearTimeout(this.#timer);
			this.#timer = null;
		};
	}

	/** The container's worktrees, by repo slug. New ones are listed; removed ones are forgotten. */
	setWorktrees(repos: string[]): void {
		if (repos.length === this.#worktrees.length && repos.every((repo, i) => repo === this.#worktrees[i])) return;
		this.#worktrees = [...repos];
		const keep = new Set(this.#roots.map(({ root }) => rootKey(root)));
		for (const key of [...this.#lists.keys()]) if (!keep.has(key)) this.#lists.delete(key);
		this.#build();
		if (this.#users > 0) for (const key of keep) if (!this.#lists.has(key)) this.#stale.add(key);
		if (this.#stale.size) this.#soon(0);
	}

	/** Reads every list again shortly: after a turn, in case a change event was missed. */
	refresh(): void {
		for (const { root } of this.#roots) this.#stale.add(rootKey(root));
		this.#soon(this.loaded ? RELOAD_MS : 0);
	}

	#soon(wait = RELOAD_MS): void {
		this.#timer ??= setTimeout(() => {
			this.#timer = null;
			const stale = this.#stale;
			this.#stale = new Set();
			void Promise.all(this.#roots.filter(({ root }) => stale.has(rootKey(root))).map((entry) => this.#load(entry.id, entry.root))).then(() => (this.loaded = true));
		}, wait);
	}

	async #load(id: string, root: CodeRoot): Promise<void> {
		const key = rootKey(root);
		const stamp = (this.#stamps.get(key) ?? 0) + 1;
		this.#stamps.set(key, stamp);
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: this.workspaceId }, query: rootQuery(root) } }));
			if (this.#stamps.get(key) !== stamp || !this.#roots.some((entry) => rootKey(entry.root) === key)) return;
			const known = this.#lists.get(key);
			// The same list again (most change events are about one file's content) is not a change.
			if (known && known.files.length === list.files.length && known.files.every((file, i) => file === list.files[i])) return;
			this.#lists.set(key, { root, id, files: list.files });
			this.#build();
		} catch {
			// The runner is offline, the directory is gone or not there yet: names stay as they were (plain text at first).
		}
	}

	#build(): void {
		this.paths = [...new Set(this.#roots.flatMap(({ id, root }) => (this.#lists.get(rootKey(root))?.files ?? []).map((file) => (id ? `${id}/${file}` : file))))];
		this.#index = new FileIndex(
			this.#roots.flatMap(({ id, root }) => {
				const list = this.#lists.get(rootKey(root));
				return list ? [{ id, files: list.files }] : id === "" ? [{ id, files: [] }] : [];
			}),
			this.container,
		);
	}

	/** The file a piece of text names, if it names one that exists here. Read it in a `$derived`. */
	resolve(text: string): FileTarget | null {
		return this.#index.resolve(text);
	}
}

const all = new Map<string, ChatFiles>();

/** The shared file lists of a container's chat, or of the workspace chat with `null`. */
export function chatFilesOf(workspaceId: string, container: string | null): ChatFiles {
	const key = `${workspaceId}\n${container ?? ""}`;
	let found = all.get(key);
	if (!found) {
		found = new ChatFiles(workspaceId, container);
		all.set(key, found);
	}
	return found;
}

/** Where a file opens: the Files tab of its container, or the workspace's Files view. `base` is the workspace's address. */
export function fileHref(base: string, container: string | null, target: FileTarget): string {
	const query = new URLSearchParams();
	if (container) {
		query.set("tab", "files");
		if (target.root) query.set("root", target.root);
	}
	query.set("path", target.path);
	if (target.line) query.set("line", String(target.line));
	return `${base}${container ? `/c/${container}` : "/everything"}?${query}`;
}

/** The file a link made by `fileHref` opens, or null for any other address. */
export function linkTarget(href: string): FileTarget | null {
	let url: URL;
	try {
		url = new URL(href, location.origin);
	} catch {
		return null;
	}
	if (url.origin !== location.origin) return null;
	const target = fileTarget(url.searchParams);
	if (!target || target.dir) return null;
	const root = url.searchParams.get("root") ?? "";
	return target.line ? { root, path: target.path, line: target.line } : { root, path: target.path };
}
