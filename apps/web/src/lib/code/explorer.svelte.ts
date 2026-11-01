/**
 * State of one repository explorer: the file list, which folders are open,
 * the file on screen, the line range being picked and the note for the next
 * highlight. It reads the repo's reference clone; highlights themselves live
 * on the repo block and come in through `highlights()`. Like the file workbench it
 * finds files by name (⌘/Ctrl+P), searches their text (⌘/Ctrl+Shift+F) and follows
 * imports (⌘/Ctrl+click).
 */
import type { Highlight } from "@yard/shared/canvas";
import { randomToken } from "@yard/shared";
import type { RepoTreeNode } from "@yard/shared/ui";

export type CodeLinesRange = { from: number; to: number };
import { SvelteSet } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { FileSearch } from "./file-search.svelte.ts";
import type { SpecifierHit } from "./navigation.ts";
import { ancestors, eventTouches, isImagePath, rangeText, rootLabel, treeRows } from "./roots.ts";

export interface ExplorerOptions {
	workspaceId: string;
	/** Repo slug: the directory under `~/repos`. */
	repo: string;
	/** The repo block's highlights, read reactively. */
	highlights: () => Highlight[];
	onchange: (next: Highlight[]) => void;
	/** File (and lines) to start on, when opened from a code block. */
	initial?: { path: string; from?: number; to?: number } | null;
}

/** How long a note in the highlights list waits for more typing before it is written to the canvas. */
const NOTE_MS = 400;

const highlightId = () => `hl_${randomToken(9)}`;

const sameTarget = (a: Pick<Highlight, "kind" | "path" | "from" | "to">, b: Pick<Highlight, "kind" | "path" | "from" | "to">) =>
	a.kind === b.kind && a.path === b.path && (a.kind !== "lines" || (a.from === b.from && a.to === b.to));

export class ExplorerState {
	files = $state.raw<string[]>([]);
	listing = $state(true);
	listError = $state<string | null>(null);
	/** The repository has more files than the list carries. */
	truncated = $state(false);
	filter = $state("");
	readonly openDirs = new SvelteSet<string>();

	/** The file in the code column. */
	path = $state<string | null>(null);
	loading = $state(false);
	fileError = $state<string | null>(null);
	/** Why there is no code to show: the file is binary, or too large to read whole. */
	notice = $state<string | null>(null);
	/** The text of the file in the code column; empty while there is none to show. */
	text = $state("");
	/** The file has text to show (empty files included). */
	hasText = $state(false);

	selection = $state.raw<CodeLinesRange | null>(null);
	/** A folder picked in the tree as the target of the next highlight. */
	folder = $state<string | null>(null);
	note = $state("");
	/** A line to bring into view once it is on screen, and text found there to mark; replaced on every jump. */
	reveal = $state.raw<{ line: number; query?: string } | null>(null);

	/** The left column: the tree, or a search through the files' text. */
	sidebar = $state<"files" | "search">("files");
	/** ⌘/Ctrl+P: the quick-open list is up. */
	quickOpen = $state(false);
	readonly finder: FileSearch;

	/** Notes typed in the highlights list that have not reached the canvas yet. */
	#drafts = $state.raw<Record<string, string>>({});
	#noteTimer: ReturnType<typeof setTimeout> | null = null;
	#request = 0;
	#off: (() => void) | null = null;

	constructor(private readonly options: ExplorerOptions) {
		this.finder = new FileSearch(options.workspaceId, { scope: "repo", repo: options.repo }, () => ({ files: this.files, truncated: this.truncated }));
	}

	/** Loads the file list and follows the repository. Returns the teardown. */
	start(): () => void {
		const { workspaceId, repo, initial } = this.options;
		this.#off = hub.subscribe(`ws:${workspaceId}`, (event) => {
			if (event.name !== "git.changed" || !eventTouches({ scope: "repo", repo }, event.payload)) return;
			this.finder.forget();
			void this.loadFiles();
			if (this.path) void this.#loadFile(this.path, true);
		});
		void this.loadFiles().then(() => {
			if (this.path) return;
			const first = initial?.path ?? this.highlights.find((h) => h.kind !== "dir")?.path ?? this.files.find((file) => /^readme(\.|$)/i.test(file)) ?? this.files[0];
			if (first && (this.files.includes(first) || initial?.path === first)) this.open(first, initial?.path === first ? initial : undefined);
		});
		return () => {
			this.#off?.();
			this.#off = null;
			this.finder.dispose();
			this.flushNotes();
		};
	}

	get highlights(): Highlight[] {
		const drafts = this.#drafts;
		return this.options.highlights().map((h) => (drafts[h.id] === undefined ? h : { ...h, note: drafts[h.id]! }));
	}

	async loadFiles(): Promise<void> {
		const { workspaceId, repo } = this.options;
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: workspaceId }, query: { scope: "repo", repo } } }));
			this.files = list.files;
			this.truncated = list.truncated;
			this.listError = null;
		} catch (err) {
			if (this.files.length === 0) this.listError = (err as Error)?.message || "Could not list the repository's files.";
		} finally {
			this.listing = false;
		}
	}

	// ── Tree ───────────────────────────────────────────────────────────────

	/** Highlighted folders keep a row of their own, so their star has somewhere to be. */
	readonly #starredDirs = $derived(new Set(this.highlights.filter((h) => h.kind === "dir").map((h) => h.path)));
	readonly #tree = $derived(treeRows(this.files, (dir) => this.openDirs.has(dir), this.filter, (dir) => this.#starredDirs.has(dir)));

	readonly nodes = $derived.by((): RepoTreeNode[] => {
		const starred = new Set(this.highlights.filter((h) => h.kind !== "lines").map((h) => `${h.kind}:${h.path}`));
		return this.#tree.rows.map((row) => ({
			path: row.path,
			name: row.dir ? `${row.name}/` : row.name,
			depth: row.depth,
			dir: row.dir,
			open: row.open,
			highlighted: starred.has(`${row.dir ? "dir" : "file"}:${row.path}`),
			selected: !row.dir && row.path === this.path,
		}));
	});

	isDir(path: string): boolean {
		return this.#tree.dirs.has(path);
	}

	toggleDir(path: string): void {
		if (!this.openDirs.delete(path)) this.openDirs.add(path);
		this.folder = path;
	}

	/** Star in the tree: adds a `file` / `dir` highlight, or removes the one that is there. */
	toggleStar(path: string): void {
		const kind = this.isDir(path) ? "dir" : "file";
		const current = this.highlights;
		const existing = current.find((h) => h.kind === kind && h.path === path);
		this.#commit(existing ? current.filter((h) => h.id !== existing.id) : [...current, { id: highlightId(), kind, path, note: "" }]);
	}

	// ── File ───────────────────────────────────────────────────────────────

	open(path: string, range?: { from?: number; to?: number }): void {
		for (const dir of ancestors(path)) this.openDirs.add(dir);
		this.folder = null;
		this.selection = range?.from ? { from: range.from, to: range.to ?? range.from } : null;
		this.reveal = range?.from ? { line: range.from } : null;
		if (path === this.path && !this.fileError) return;
		this.path = path;
		void this.#loadFile(path);
	}

	async #loadFile(path: string, quiet = false): Promise<void> {
		const { workspaceId, repo } = this.options;
		const request = ++this.#request;
		if (!quiet) {
			this.loading = true;
			this.text = "";
			this.hasText = false;
			this.notice = null;
		}
		this.fileError = null;
		try {
			if (isImagePath(path)) {
				this.notice = "This is an image. Extract it to the canvas to refer to it.";
				this.text = "";
				this.hasText = false;
				return;
			}
			const file = await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: { ws: workspaceId }, query: { scope: "repo", repo, path } } }));
			if (request !== this.#request) return;
			this.notice = file.binary ? "This is a binary file. There is no text to show." : file.truncated ? "This file is large: only its beginning is shown." : null;
			this.text = file.binary ? "" : file.content;
			this.hasText = !file.binary;
		} catch (err) {
			if (request !== this.#request || quiet) return;
			this.fileError = (err as { status?: number }).status === 404 ? "This file is not in the repository any more." : (err as Error)?.message || "Could not load the file.";
		} finally {
			if (request === this.#request) this.loading = false;
		}
	}

	/** Ranges of the open file that already have a `lines` highlight. */
	readonly marked = $derived(this.highlights.filter((h) => h.kind === "lines" && h.path === this.path && h.from !== undefined).map((h): CodeLinesRange => ({ from: h.from!, to: h.to ?? h.from! })));

	/** Lines were selected in the editor (a click or drag over the line numbers, or over the text), or the selection went. */
	select(range: CodeLinesRange | null): void {
		if (range) this.folder = null;
		if (range?.from === this.selection?.from && range?.to === this.selection?.to) return;
		this.selection = range;
	}

	// ── Finding ────────────────────────────────────────────────────────────

	/** ⌘/Ctrl+Shift+F: the search column, searching for the text that was selected, if any. */
	openSearch(selected = ""): void {
		this.sidebar = "search";
		this.finder.seed(selected);
	}

	/** A search hit: its file, at its line, with the match marked. */
	openHit(path: string, line: number): void {
		this.open(path);
		this.selection = null;
		this.reveal = { line, query: this.finder.searchedFor };
	}

	/** ⌘/Ctrl+click on an import: the file it names, when it is in this repository. */
	async navigate(hit: SpecifierHit, from: string): Promise<void> {
		const target = await this.finder.resolve(from, hit.specifier);
		if (target) this.open(target);
		else toasts.show(`${hit.specifier} is not a file in ${rootLabel({ scope: "repo", repo: this.options.repo })}.`, "error");
	}

	// ── Highlights ─────────────────────────────────────────────────────────

	/** What "Highlight …" would add right now. */
	readonly target = $derived.by((): Pick<Highlight, "kind" | "path" | "from" | "to"> | null => {
		if (this.folder) return { kind: "dir", path: this.folder };
		if (!this.path) return null;
		if (this.selection) return { kind: "lines", path: this.path, from: this.selection.from, to: this.selection.to };
		return { kind: "file", path: this.path };
	});

	readonly targetLabel = $derived.by(() => {
		const target = this.target;
		if (!target) return "No file open";
		if (target.kind === "dir") return `${target.path.split("/").pop()}/`;
		if (target.kind === "lines") return `${target.path.split("/").pop()}:${rangeText(target.from!, target.to)}`;
		return "No lines selected";
	});

	readonly targetAction = $derived(this.target?.kind === "dir" ? "Highlight folder" : this.target?.kind === "lines" ? "Highlight lines" : "Highlight file");

	/** Adds the highlight the composer describes. One that is already there gets the new note instead of a twin. */
	add(): void {
		const target = this.target;
		if (!target) return;
		const note = this.note.trim();
		const current = this.highlights;
		const existing = current.find((h) => sameTarget(h, target));
		this.#commit(existing ? current.map((h) => (h.id === existing.id && note ? { ...h, note } : h)) : [...current, { id: highlightId(), ...target, note }]);
		this.note = "";
		this.selection = null;
		this.folder = null;
	}

	remove(id: string): void {
		this.#commit(this.highlights.filter((h) => h.id !== id));
	}

	/** A note in the list was edited. Shown at once, written to the canvas when typing pauses. */
	setNote(id: string, note: string): void {
		this.#drafts = { ...this.#drafts, [id]: note };
		if (this.#noteTimer) clearTimeout(this.#noteTimer);
		this.#noteTimer = setTimeout(() => this.flushNotes(), NOTE_MS);
	}

	flushNotes(): void {
		if (this.#noteTimer) clearTimeout(this.#noteTimer);
		this.#noteTimer = null;
		if (Object.keys(this.#drafts).length === 0) return;
		this.#commit(this.highlights);
	}

	#commit(next: Highlight[]): void {
		if (this.#noteTimer) clearTimeout(this.#noteTimer);
		this.#noteTimer = null;
		this.#drafts = {};
		this.options.onchange(next);
	}

	/** Shows what a highlight points at: opens the file (at its lines), or unfolds the folder. */
	jump(highlight: Highlight): void {
		this.filter = "";
		if (highlight.kind === "dir") {
			for (const dir of [...ancestors(highlight.path), highlight.path]) this.openDirs.add(dir);
			this.folder = highlight.path;
			return;
		}
		this.open(highlight.path, highlight.kind === "lines" ? { from: highlight.from, to: highlight.to } : undefined);
	}

	/** `users/BulkActionBar.tsx:3–9`: the last two parts of the path, which is what fits the narrow list. */
	label(highlight: Highlight): string {
		const short = highlight.path.split("/").slice(-2).join("/");
		if (highlight.kind === "dir") return `${short}/`;
		return highlight.kind === "lines" && highlight.from !== undefined ? `${short}:${rangeText(highlight.from, highlight.to)}` : short;
	}
}
