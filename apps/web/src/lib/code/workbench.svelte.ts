/**
 * State of one file workbench: the files under a root, the open file and its
 * tabs, the unsaved text and saving it, searching the root's files and
 * following an import to its file. Created per root; `start()` follows
 * realtime changes until its teardown is called.
 */
export type PaperFileNode = { path: string; name: string; depth: number; dir: boolean; open?: boolean; badge?: "A" | "M" | "D" | "C" };

import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { fileView, INTERNAL, type FileViewOptions } from "#lib/files/view-options.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { FileSearch } from "./file-search.svelte.ts";
import type { SpecifierHit } from "./navigation.ts";
import { ancestors, eventTouches, isImagePath, rootLabel, rootQuery, treeRows, type CodeRoot } from "./roots.ts";
import { addTab, closeTab } from "./search.ts";


export interface OpenFile {
	path: string;
	kind: "text" | "image" | "binary" | "large";
	/** What is on disk, as last loaded or saved. */
	saved: string;
	size: number;
}

export interface WorkbenchOptions {
	workspaceId: string;
	root: CodeRoot;
	toast?: (text: string, tone?: "default" | "error") => void;
	/** Path to open first; otherwise the first file that looks like a document. */
	initialPath?: string | null;
	/** A save clashed with changes made since the file was loaded, and both versions were kept: open the review. */
	onconflict?: (id: string) => void;
	/** Whether a file has an open conflict: its row is marked `C`. */
	conflicted?: (path: string) => boolean;
}

type Badge = NonNullable<PaperFileNode["badge"]>;

const RELOAD_MS = 300;

export class WorkbenchState {
	files = $state.raw<string[]>([]);
	listing = $state(true);
	listError = $state<string | null>(null);
	truncated = $state(false);
	readonly openDirs = new SvelteSet<string>();
	/** Which files the tree shows (hidden ones or not), for every workbench. */
	readonly view: FileViewOptions = fileView;
	/** Preview or Source for each Markdown file, kept for the session. */
	readonly markdownViews: MarkdownViews = markdownViews;
	/** Uncommitted changes by path, for the `A` / `M` / `D` badges. Empty where the root is not under git. */
	#badges = $state.raw<ReadonlyMap<string, Badge>>(new Map());

	/** Uncommitted changes by path (`A` / `M` / `D`), for the Code app's tree and its Changes count. */
	get changes(): ReadonlyMap<string, Badge> {
		return this.#badges;
	}

	/** Reads the change badges again (after a commit). */
	reloadChanges(): void {
		this.#loadBadges();
	}

	/** The path picked in the tree; `file` catches up when it has loaded. */
	path = $state<string | null>(null);
	file = $state.raw<OpenFile | null>(null);
	loading = $state(false);
	fileError = $state<string | null>(null);
	/** The text in the editor. */
	draft = $state("");
	saving = $state(false);
	/**
	 * What waits for "Discard changes" while the open file has unsaved ones: another file to open (`open`), and/or
	 * its tab to close (`close`). Closing the last tab opens nothing.
	 */
	pending = $state.raw<{ open: string | null; close: string | null } | null>(null);
	/** Open files, in tab order. The one on screen is `path`. */
	tabs = $state.raw<string[]>([]);
	/** The open file changed on disk while it had unsaved edits here. */
	stale = $state(false);
	/** A line the address asked for (a link in the chat) or a search hit, and the file it is in: the editor scrolls there and marks `query`. */
	reveal = $state.raw<{ path: string; line: number; query?: string } | null>(null);

	/** The side bar: the file tree, or searching the files' text. */
	sidebar = $state<"files" | "search">("files");
	/** ⌘/Ctrl+P: the quick-open list is up. */
	quickOpen = $state(false);
	/** ⌘/Ctrl+Shift+F, and following imports. */
	readonly finder: FileSearch;

	#request = 0;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(private readonly options: WorkbenchOptions) {
		this.finder = new FileSearch(options.workspaceId, options.root, () => ({ files: this.files, truncated: this.truncated }));
	}

	get root(): CodeRoot {
		return this.options.root;
	}

	get dirty(): boolean {
		return this.file?.kind === "text" && this.draft !== this.file.saved;
	}

	get #params() {
		return { path: { ws: this.options.workspaceId }, query: rootQuery(this.options.root) };
	}

	start(): () => void {
		const off = hub.subscribe(`ws:${this.options.workspaceId}`, (event) => {
			// A report arriving means the agent wrote `.yard/report.md`, which no fs event announces. One removed (the
			// project closing, its directory going to the archive) leaves nothing here to list.
			const payload = event.payload as { container?: string; reportAt?: string | null } | null;
			const report = event.name === "container.report" && (this.options.root.scope === "container" || this.options.root.scope === "worktree") && payload?.container === this.options.root.container && !!payload?.reportAt;
			if (!report && ((event.name !== "fs.changed" && event.name !== "git.changed") || !eventTouches(this.options.root, event.payload))) return;
			this.#timer ??= setTimeout(() => {
				this.#timer = null;
				void this.refresh();
			}, RELOAD_MS);
		});
		// Shown before (the Code app keeps its workbenches): what is open stays, and is brought up to date behind it.
		if (!this.listing) void this.refresh();
		else void this.loadFiles().then(() => {
			if (this.path) return;
			const wanted = this.options.initialPath;
			const first = wanted && this.files.includes(wanted) ? wanted : (this.files.find((file) => /(^|\/)readme\.md$/i.test(file)) ?? this.files.find((file) => !file.startsWith(".")) ?? this.files[0]);
			if (first) void this.#load(first);
		});
		return () => {
			off();
			if (this.#timer) clearTimeout(this.#timer);
			this.finder.dispose();
			this.#timer = null;
		};
	}

	/** Something changed on the runner: list again, and show the open file's new text unless it is being edited. */
	async refresh(): Promise<void> {
		// A tsconfig or package.json may be what changed.
		this.finder.forget();
		await this.loadFiles();
		const open = this.file;
		if (!open || open.kind !== "text" || this.saving) return;
		// Gone from the list (deleted, or moved to another root): there is nothing to read; what is on screen stays until the person moves on.
		if (!this.truncated && !this.listError && !this.files.includes(open.path)) return;
		try {
			const file = await unwrap(api.GET("/v1/projects/{ws}/fs/file", { params: { path: this.#params.path, query: { ...this.#params.query, path: open.path } } }));
			if (this.file !== open || file.binary || file.truncated || file.content === open.saved) return;
			if (this.dirty) {
				this.stale = true;
				return;
			}
			this.file = { ...open, saved: file.content, size: file.size };
			this.draft = file.content;
		} catch {
			// Deleted or unreadable: the tree shows it; what is on screen stays until the person moves on.
		}
	}

	/** The change badges, after the listing: the tree does not wait for them (on a busy runner they take several git commands). */
	#loadBadges(): void {
		void unwrap(api.GET("/v1/projects/{ws}/git/diff-files", { params: { path: this.#params.path, query: { ...this.#params.query, target: "uncommitted" } } }))
			// Not every root is a git checkout; without one there are simply no badges.
			.catch(() => ({ files: [] }))
			.then((changes) => {
				this.#badges = new Map(changes.files.map((change) => [change.path, change.status === "A" || change.status === "U" ? "A" : change.status === "D" ? "D" : "M"]));
			});
	}

	async loadFiles(): Promise<void> {
		try {
			const list = await unwrap(api.GET("/v1/projects/{ws}/fs/files", { params: this.#params }));
			// The runner's own bookkeeping is never shown, hidden files on or off.
			this.files = list.files.filter((file) => !INTERNAL.test(file));
			this.truncated = list.truncated;
			this.listError = null;
			// No files (a project whose folder is not made yet): nothing to badge, and no git to ask.
			if (this.files.length) this.#loadBadges();
		} catch (err) {
			if (this.files.length === 0) this.listError = (err as Error)?.message || "Could not list the files.";
		} finally {
			this.listing = false;
		}
	}

	readonly nodes = $derived.by((): PaperFileNode[] => {
		const badges = this.#badges;
		const conflicted = this.options.conflicted ?? (() => false);
		// Hidden files are left out of the tree unless asked for; one opened from a link still opens.
		return treeRows(fileView.visible(this.files), (dir) => this.openDirs.has(dir)).rows.map((row) => ({ path: row.path, name: row.dir ? `${row.name}/` : row.name, depth: row.depth, dir: row.dir, open: row.dir ? row.open : undefined, badge: row.dir ? undefined : conflicted(row.path) ? "C" : badges.get(row.path) }));
	});

	toggleDir(path: string): void {
		if (!this.openDirs.delete(path)) this.openDirs.add(path);
	}

	/**
	 * The address asks for a file (a link in the chat was followed): it opens, at `line` when one was given.
	 * It does not wait for the list, and opens a file the list (cut off, or a moment old) does not have.
	 */
	show(path: string, line: number | null = null, query?: string): void {
		this.reveal = line ? { path, line, ...(query ? { query } : {}) } : null;
		this.open(path);
	}

	/** The address asks for a folder (something was just copied there): it and everything above it are unfolded. */
	expand(dir: string): void {
		for (const above of [...ancestors(dir), dir]) this.openDirs.add(above);
	}

	/** A file was picked in the tree. With unsaved changes in the open one, the switch waits for `confirmSwitch`. */
	open(path: string): void {
		if (path === this.path && !this.fileError) return;
		if (this.dirty) {
			this.pending = { open: path, close: null };
			return;
		}
		void this.#load(path);
	}

	/** A tab's close button. Closing the open file with unsaved changes waits for `confirmSwitch`. */
	close(path: string): void {
		const { tabs, next } = closeTab(this.tabs, path, this.path);
		if (path !== this.path) {
			this.tabs = tabs;
			return;
		}
		if (this.dirty) {
			this.pending = { open: next, close: path };
			return;
		}
		this.tabs = tabs;
		if (next) void this.#load(next);
		else this.#clear();
	}

	/**
	 * Files or folders were deleted from this root: their tabs close without asking (their unsaved edits have
	 * nowhere to go), the open file gives way to the next tab, and the tree is listed again.
	 */
	removed(paths: readonly string[]): void {
		const gone = (file: string) => paths.some((path) => file === path || file.startsWith(`${path}/`));
		const active = this.path;
		let tabs = this.tabs;
		let next = active;
		for (const tab of this.tabs.filter(gone)) ({ tabs, next } = closeTab(tabs, tab, next));
		this.tabs = tabs;
		if (this.pending && ((this.pending.open && gone(this.pending.open)) || (this.pending.close && gone(this.pending.close)))) this.pending = null;
		if (active && gone(active)) {
			if (next) void this.#load(next);
			else this.#clear();
		}
		void this.refresh();
	}

	confirmSwitch(): void {
		const pending = this.pending;
		this.pending = null;
		if (!pending) return;
		if (pending.close) this.tabs = this.tabs.filter((tab) => tab !== pending.close);
		if (pending.open) void this.#load(pending.open);
		else this.#clear();
	}

	cancelSwitch(): void {
		this.pending = null;
	}

	/** Nothing open: the last tab was closed. */
	#clear(): void {
		this.#request++;
		this.path = null;
		this.file = null;
		this.draft = "";
		this.fileError = null;
		this.loading = false;
		this.stale = false;
		this.reveal = null;
	}

	/** ⌘/Ctrl+Shift+F: the search side bar, searching for the text that was selected in the editor, if any. */
	openSearch(selected = ""): void {
		this.sidebar = "search";
		this.finder.seed(selected);
	}

	/** Opens the file an import in `from` names, when it is a file of this root. */
	async navigate(hit: SpecifierHit, from: string): Promise<void> {
		const target = await this.finder.resolve(from, hit.specifier);
		if (target) {
			this.show(target);
			return;
		}
		const toast = this.options.toast ?? ((text, tone) => void toasts.show(text, tone));
		toast(`${hit.specifier} is not a file in ${rootLabel(this.options.root)}.`, "error");
	}

	async #load(path: string): Promise<void> {
		const request = ++this.#request;
		for (const dir of ancestors(path)) this.openDirs.add(dir);
		this.tabs = addTab(this.tabs, path, this.path);
		this.path = path;
		this.loading = true;
		this.fileError = null;
		this.stale = false;
		try {
			if (isImagePath(path)) {
				if (request !== this.#request) return;
				this.file = { path, kind: "image", saved: "", size: 0 };
				this.draft = "";
				return;
			}
			const file = await unwrap(api.GET("/v1/projects/{ws}/fs/file", { params: { path: this.#params.path, query: { ...this.#params.query, path } } }));
			if (request !== this.#request) return;
			this.file = { path, kind: file.binary ? "binary" : file.truncated ? "large" : "text", saved: file.binary || file.truncated ? "" : file.content, size: file.size };
			this.draft = this.file.saved;
		} catch (err) {
			if (request !== this.#request) return;
			this.file = null;
			this.fileError = (err as { status?: number }).status === 404 ? "This file does not exist any more." : (err as Error)?.message || "Could not open the file.";
		} finally {
			if (request === this.#request) this.loading = false;
		}
	}

	/** Loads the open file again, dropping unsaved edits. */
	reload(): void {
		if (this.path) void this.#load(this.path);
	}

	edit(text: string): void {
		this.draft = text;
	}

	/** Writes the editor's text to the file. Returns whether it was saved. */
	async save(): Promise<boolean> {
		const open = this.file;
		if (!open || open.kind !== "text" || this.saving || !this.dirty) return false;
		const text = this.draft;
		this.saving = true;
		const toast = this.options.toast ?? ((text, tone) => void toasts.show(text, tone));
		try {
			// Sent with what was loaded: when someone (an agent) changed the file since, the runner merges the two instead of writing over theirs.
			const result = await unwrap(api.PUT("/v1/projects/{ws}/fs/file", { params: { path: this.#params.path, query: { ...this.#params.query, path: open.path } }, body: { content: text, base: open.saved } }));
			const conflict = result.conflict;
			if (conflict) {
				// Nothing was written: the file keeps the other version, and this one is kept with the conflict. The editor keeps it too.
				this.stale = true;
				const name = open.path.split("/").pop() ?? open.path;
				if (this.options.onconflict) toasts.show(`${name} changed while you edited it, on the same lines. Both versions are kept.`, "error", { label: "Review", run: () => this.options.onconflict?.(conflict.id) });
				else toast(`${name} changed while you edited it, on the same lines. Both versions are kept: see Conflicts.`, "error");
				return false;
			}
			if (result.merged) {
				// Written merged with the other change: the editor shows the file as it is now, unless typing went on.
				const fresh = await unwrap(api.GET("/v1/projects/{ws}/fs/file", { params: { path: this.#params.path, query: { ...this.#params.query, path: open.path } } })).catch(() => null);
				if (fresh && this.file === open) {
					this.file = { ...open, saved: fresh.content, size: fresh.size };
					if (this.draft === text) this.draft = fresh.content;
				}
				toast("Saved, merged with changes made while you edited.");
			} else if (this.file === open) {
				// Typing may have continued while the request was out: only what was sent is saved.
				this.file = { ...open, saved: text, size: new TextEncoder().encode(text).length };
			}
			this.stale = false;
			void this.loadFiles();
			return true;
		} catch (err) {
			const code = (err as { code?: string }).code;
			toast(code === "read_only" ? "Reference clones are read-only. Make changes in a project." : code === "runner_offline" ? "The computer is offline. Your changes are still in the editor." : `Could not save. ${(err as Error)?.message ?? ""}`.trim(), "error");
			return false;
		} finally {
			this.saving = false;
		}
	}
}

/** A Markdown file: opened rendered, with Source a switch away. */
export const isMarkdownPath = (path: string): boolean => /\.(md|markdown)$/i.test(path);

/**
 * How each Markdown file was last shown (Preview or Source), for the rest of the browser session: by root and path, so
 * a file opened again (in this workbench, another one, or after a reload) is shown the way it was left. Kept in
 * `sessionStorage` where the browser allows it; without it, until the page is left.
 */
class MarkdownViews {
	static readonly KEY = "yard:md-views";
	readonly #views = new SvelteMap<string, "preview" | "raw">();
	#key = (root: CodeRoot, path: string) => `${root.scope}:${root.container ?? ""}:${root.repo ?? ""}:${path}`;

	constructor() {
		try {
			const saved = JSON.parse(sessionStorage.getItem(MarkdownViews.KEY) ?? "{}") as Record<string, unknown>;
			for (const [key, view] of Object.entries(saved)) if (view === "preview" || view === "raw") this.#views.set(key, view);
		} catch {
			// Nothing kept, or no storage here: every file starts in Preview.
		}
	}

	get(root: CodeRoot, path: string): "preview" | "raw" | undefined {
		return this.#views.get(this.#key(root, path));
	}

	set(root: CodeRoot, path: string, view: "preview" | "raw"): void {
		this.#views.set(this.#key(root, path), view);
		try {
			sessionStorage.setItem(MarkdownViews.KEY, JSON.stringify(Object.fromEntries(this.#views)));
		} catch {
			// Remembered until the page is left.
		}
	}
}

export const markdownViews = new MarkdownViews();
