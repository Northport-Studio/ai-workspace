/**
 * The files under one root as a tree: what is on disk, which folders are
 * open and what has uncommitted changes. `use()` keeps it in step with the
 * runner for as long as something on screen shows it.
 */
import type { FileTreeNode } from "@yard/shared/ui";
import { SvelteSet } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { eventTouches, rootQuery, treeRows, type CodeRoot } from "#lib/code/roots.ts";
import { hub } from "#lib/realtime/hub.ts";
import { fileView } from "./view-options.svelte.ts";

type Badge = NonNullable<FileTreeNode["badge"]>;

const RELOAD_MS = 300;
/** The runner's own bookkeeping (block metadata, run state): not something to browse beside a canvas. */
const INTERNAL = /^\.yard(\/|$)/;

export class FileTreeState {
	files = $state.raw<string[]>([]);
	/** The first listing has not come back yet. */
	listing = $state(true);
	error = $state<string | null>(null);
	/** Why the last listing failed: `runner_offline`, … */
	errorCode = $state<string | null>(null);
	truncated = $state(false);
	readonly openDirs = new SvelteSet<string>();
	/** Files and folders picked in the explorer: added to the chat or deleted together. */
	readonly selected = new SvelteSet<string>();
	/** Where a Shift-click range starts. */
	#anchor: string | null = null;
	#badges = $state.raw<ReadonlyMap<string, Badge>>(new Map());

	#users = 0;
	#off: (() => void) | null = null;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(
		readonly workspaceId: string,
		readonly root: CodeRoot,
		/** Whether a file of this root has an open conflict: its row is marked `C` whatever git says. */
		private readonly conflicted: (path: string) => boolean = () => false,
	) {}

	get #params() {
		return { path: { ws: this.workspaceId }, query: rootQuery(this.root) };
	}

	/** Starts following the root; call the returned function when done (it is what an `$effect` returns). */
	use(): () => void {
		if (this.#users++ === 0) {
			this.#off = hub.subscribe(`ws:${this.workspaceId}`, (event) => {
				if ((event.name === "fs.changed" || event.name === "git.changed") && eventTouches(this.root, event.payload)) this.refresh();
			});
			void this.load();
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

	/** Lists again shortly; several events in a row make one request. */
	refresh(): void {
		this.#timer ??= setTimeout(() => {
			this.#timer = null;
			void this.load();
		}, RELOAD_MS);
	}

	async load(): Promise<void> {
		// The tree does not wait for the change badges: on a busy runner those take several git commands.
		void unwrap(api.GET("/v1/workspaces/{ws}/git/diff-files", { params: { path: this.#params.path, query: { ...this.#params.query, target: "uncommitted" } } }))
			// Not every root is a git checkout; without one there are simply no badges.
			.catch(() => ({ files: [] }))
			.then((changes) => {
				this.#badges = new Map(changes.files.map((change) => [change.path, change.status === "A" || change.status === "U" ? "A" : change.status === "D" ? "D" : "M"]));
			});
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: this.#params }));
			this.files = list.files.filter((file) => !INTERNAL.test(file));
			// What was deleted or moved away is no longer picked.
			for (const path of [...this.selected]) if (!this.files.some((file) => file === path || file.startsWith(`${path}/`))) this.selected.delete(path);
			this.truncated = list.truncated;
			this.error = null;
			this.errorCode = null;
		} catch (err) {
			// What was listed before stays on screen: an offline runner does not empty the tree.
			this.error = (err as Error)?.message || "Could not list the files.";
			this.errorCode = (err as { code?: string }).code ?? null;
		} finally {
			this.listing = false;
		}
	}

	/**
	 * A row was pressed. Plain: it alone is picked. `toggle` (Cmd/Ctrl): it is added or taken out. `range` (Shift):
	 * the rows from the last one pressed to it, in the order `visible` lists them.
	 */
	pick(path: string, mods: { toggle: boolean; range: boolean }, visible: string[]): void {
		if (mods.range && this.#anchor !== null) {
			const from = visible.indexOf(this.#anchor);
			const to = visible.indexOf(path);
			if (from > -1 && to > -1) {
				if (!mods.toggle) this.selected.clear();
				for (const row of visible.slice(Math.min(from, to), Math.max(from, to) + 1)) this.selected.add(row);
				return;
			}
		}
		if (mods.toggle) {
			if (!this.selected.delete(path)) this.selected.add(path);
		} else {
			this.selected.clear();
			this.selected.add(path);
		}
		this.#anchor = path;
	}

	clearSelection(): void {
		this.selected.clear();
		this.#anchor = null;
	}

	toggleDir(path: string): void {
		if (!this.openDirs.delete(path)) this.openDirs.add(path);
	}

	/** The files the tree shows: hidden ones only when the person asked for them (see `fileView`). */
	get shown(): string[] {
		return fileView.visible(this.files);
	}

	/** Rows in display order. `onCanvas` says which files have a block on the canvas beside the tree. */
	nodes(onCanvas: (path: string) => boolean = () => false): FileTreeNode[] {
		const badges = this.#badges;
		return treeRows(this.shown, (dir) => this.openDirs.has(dir)).rows.map((row) => ({
			path: row.path,
			name: row.dir ? `${row.name}/` : row.name,
			depth: row.depth,
			dir: row.dir,
			open: row.dir ? row.open : undefined,
			badge: row.dir ? undefined : this.conflicted(row.path) ? "C" : badges.get(row.path),
			onCanvas: !row.dir && onCanvas(row.path),
		}));
	}
}
