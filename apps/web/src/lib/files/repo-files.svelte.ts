/**
 * The repositories of a workspace on its Files page: which ones it has, their
 * files (listed when a repository is first unfolded), the file that is being
 * read, and finding a file by name across the workspace's own files and the
 * repositories. Repository files are only read here: the reference clone is
 * never written, and "Add to canvas" makes a read-only block of the file.
 * One per Files page; `start()` follows the runner until its teardown runs.
 */
import type { components } from "@yard/shared/client";
import type { FileFinderGroup, FilePreviewText, FileTreeNode } from "@yard/shared/ui";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { highlightFences, renderMarkdown } from "#lib/chat/markdown.ts";
import { fileCache, type CachedFile } from "#lib/code/file-cache.svelte.ts";
import { ancestors, rawFileUrl, type CodeRoot } from "#lib/code/roots.ts";
import { rankFiles } from "#lib/code/search.ts";
import { hub } from "#lib/realtime/hub.ts";
import { saveFile } from "./download.ts";
import { printMarkdown, readWholeFile } from "./export-markdown.ts";
import type { WorkspaceFiles } from "./files.svelte.ts";
import { isTextual, mayBeText, previewKind, workspaceUrlFor, type PreviewKind } from "./preview-kind.ts";
import { githubFileUrl, repoKey, repoName, repoNodes, splitRepoKey, type RepoListing, type RepoRoot } from "./repo-nodes.ts";
import { fileView, INTERNAL } from "./view-options.svelte.ts";

type WorkspaceRepo = components["schemas"]["WorkspaceRepo"];

/** The repository file on screen. */
export interface OpenRepoFile {
	repo: WorkspaceRepo;
	root: CodeRoot;
	path: string;
	/** The repository's name, then the folders and the file. */
	crumbs: string[];
	branch: string;
	githubUrl: string;
	kind: PreviewKind;
	/** The file is read as text (Markdown, code, plain text, or a name that says nothing). */
	reads: boolean;
}

const RELOAD_MS = 300;
/** At most this many hits of one place in the "Find a file" list. */
const HITS_PER_PLACE = 12;
const WORKSPACE_HIT = "ws:";
const REPO_HIT = "repo:";

const split = (path: string) => {
	const at = path.lastIndexOf("/");
	return { name: path.slice(at + 1), dir: at < 0 ? undefined : path.slice(0, at) };
};

export class RepoFilesState {
	repos = $state.raw<WorkspaceRepo[]>([]);
	/** The first answer about which repositories there are has come. */
	loaded = $state(false);
	error = $state<string | null>(null);
	/** Unfolded rows, by key: a repository (`atlas`) or a folder of one (`atlas/docs`). */
	readonly open = new SvelteSet<string>();
	/** The file picked in the repositories' tree; the page shows it in place of the workspace's editor. */
	selected = $state.raw<{ slug: string; path: string } | null>(null);
	/** What was typed into "Find a file". */
	query = $state("");
	/** "Remove from workspace…" is being confirmed for this repository, and then carried out (`busy`). */
	removing = $state.raw<{ repo: WorkspaceRepo; busy: boolean } | null>(null);

	readonly #lists = new SvelteMap<string, RepoListing>();
	readonly #inFlight = new Set<string>();
	/** The workspace's own files, listed for "Find a file" when the field is first entered; null until then. */
	#workspaceFiles = $state.raw<string[] | null>(null);
	/** They changed since they were listed: the next look for a file lists them again. */
	#workspaceStale = true;
	#listingWorkspace = false;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(
		private readonly workspaceId: string,
		private readonly files: WorkspaceFiles | null,
	) {}

	/** Reads which repositories the workspace has and follows them. Returns the teardown. */
	start(): () => void {
		const off = hub.subscribe(
			`ws:${this.workspaceId}`,
			(event) => {
				const payload = (event.payload ?? {}) as { container?: string | null; repo?: string | null };
				if (payload.container) return;
				// The workspace's own files changed: "Find a file" lists them again when it is next asked.
				if (event.name === "fs.changed") this.#workspaceStale = true;
				// A repository was added to a board or left the last one, was cloned, fetched, or moved to another branch.
				if (event.name === "git.changed") this.#reloadSoon(payload.repo ?? null);
			},
			// Back after the socket dropped: what changed meanwhile was never announced to this tab.
			{ onReady: () => this.#reloadSoon(null) },
		);
		void this.load();
		return () => {
			off();
			if (this.#timer) clearTimeout(this.#timer);
			this.#timer = null;
		};
	}

	#stale = new Set<string | null>();
	#reloadSoon(repo: string | null): void {
		this.#stale.add(repo);
		this.#timer ??= setTimeout(() => {
			this.#timer = null;
			const stale = this.#stale;
			this.#stale = new Set();
			void this.load();
			for (const slug of [...this.#lists.keys()]) if (stale.has(null) || stale.has(slug)) void this.#list(slug, true);
		}, RELOAD_MS);
	}

	async load(): Promise<void> {
		try {
			const { repos } = await unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws: this.workspaceId } } }));
			this.repos = [...repos].sort((a, b) => repoName(a.repo.fullName).localeCompare(repoName(b.repo.fullName)));
			this.error = null;
			// A repository that left the workspace takes its list along.
			const slugs = new Set(repos.map((mount) => mount.repo.slug));
			for (const slug of [...this.#lists.keys()]) if (!slugs.has(slug)) this.#lists.delete(slug);
			// One that was still being cloned when it was unfolded can be listed now.
			for (const mount of repos) if (this.open.has(mount.repo.slug) && this.#lists.get(mount.repo.slug)?.status === "error") void this.#list(mount.repo.slug, true);
		} catch (err) {
			// What was listed before stays on screen.
			if (!this.loaded) this.error = (err as Error)?.message || "The repositories could not be read.";
		} finally {
			this.loaded = true;
		}
	}

	async #list(slug: string, again = false): Promise<void> {
		if (this.#inFlight.has(slug) || (!again && this.#lists.has(slug))) return;
		this.#inFlight.add(slug);
		if (!this.#lists.has(slug)) this.#lists.set(slug, { status: "loading", files: [], truncated: false, error: null });
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: this.workspaceId }, query: { scope: "repo", repo: slug } } }));
			this.#lists.set(slug, { status: "ready", files: list.files, truncated: list.truncated, error: null });
		} catch (err) {
			// A list that was there stays: an offline runner does not empty the tree.
			if (this.#lists.get(slug)?.status !== "ready") {
				const code = (err as { code?: string }).code;
				this.#lists.set(slug, { status: "error", files: [], truncated: false, error: code === "runner_offline" ? "The computer is offline." : (err as Error)?.message || "The files could not be listed." });
			}
		} finally {
			this.#inFlight.delete(slug);
		}
	}

	// ── Tree ───────────────────────────────────────────────────────────────

	readonly roots = $derived(
		this.repos.map((mount): RepoRoot => ({ slug: mount.repo.slug, fullName: mount.repo.fullName, branch: mount.branch || mount.repo.defaultBranch, busy: mount.state === "cloning" ? "Cloning…" : null })),
	);

	/** The files of a repository the tree lists: hidden ones only when the person asked for them (see `fileView`). */
	#shown(slug: string): RepoListing | undefined {
		const list = this.#lists.get(slug);
		return list && list.status === "ready" ? { ...list, files: fileView.visible(list.files) } : list;
	}

	readonly nodes = $derived.by((): FileTreeNode[] => repoNodes(this.roots, (slug) => this.#shown(slug), (key) => this.open.has(key)));

	/** A repository's files as the tree lists them (none until it is listed), for a search to follow. */
	listed(slug: string): { files: readonly string[]; truncated: boolean } {
		const list = this.#shown(slug);
		return list?.status === "ready" ? { files: list.files, truncated: list.truncated } : { files: [], truncated: true };
	}

	/** The selected file's row key, for the tree. */
	readonly selectedKey = $derived(this.selected ? repoKey(this.selected.slug, this.selected.path) : "");

	/** A repository or one of its folders was pressed: it unfolds (its files are listed the first time) or folds. */
	toggle(key: string): void {
		if (this.open.delete(key)) return;
		this.open.add(key);
		void this.#list(splitRepoKey(key).slug);
	}

	/** A file's row was pressed (its key), or a link asked for it: it is read on the right. */
	select(key: string): void {
		const { slug, path } = splitRepoKey(key);
		if (!path) return;
		this.open.add(slug);
		for (const dir of ancestors(path)) this.open.add(repoKey(slug, dir));
		void this.#list(slug);
		this.selected = { slug, path };
	}

	/** A file of the workspace was picked instead: its editor shows again. */
	clear(): void {
		this.selected = null;
	}

	// ── The file on screen ─────────────────────────────────────────────────

	/** Null while nothing of a repository is picked, or when its repository is not in the workspace (any more). */
	readonly current = $derived.by((): OpenRepoFile | null => {
		const picked = this.selected;
		const repo = picked && this.repos.find((mount) => mount.repo.slug === picked.slug);
		if (!picked || !repo) return null;
		const branch = repo.branch || repo.repo.defaultBranch;
		const kind = previewKind(picked.path);
		return {
			repo,
			root: { scope: "repo", repo: picked.slug },
			path: picked.path,
			crumbs: [repoName(repo.repo.fullName), ...picked.path.split("/")],
			branch,
			githubUrl: githubFileUrl(repo.repo.fullName, branch, picked.path),
			kind,
			reads: isTextual(kind) || mayBeText(picked.path),
		};
	});

	/** The text of the file on screen, shared with the code blocks that show the same file; null for what is not read as text. */
	readonly file = $derived.by((): CachedFile | null => {
		const current = this.current;
		return current?.reads ? fileCache.get(this.workspaceId, current.root, current.path) : null;
	});

	/** Bumped when the fenced code of the Markdown on screen has been highlighted: it is rendered again with it. */
	#fences = $state(0);

	/**
	 * What the page shows of the file: its kind, where a picture or a recording loads from, and its text (Markdown
	 * as a page, code highlighted). A name that says nothing is read once: text shows as text, anything else has no
	 * preview.
	 */
	readonly preview = $derived.by((): { kind: PreviewKind; src?: string; text?: FilePreviewText; cut?: boolean } | null => {
		const current = this.current;
		if (!current) return null;
		const url = rawFileUrl(this.workspaceId, current.root, current.path);
		const file = this.file;
		// Not read as text: a picture or a recording loads from its address; anything else has no preview here.
		if (!file) return current.kind === "image" || current.kind === "video" || current.kind === "audio" ? { kind: current.kind, src: url } : { kind: "other" };
		const kind = isTextual(current.kind) ? current.kind : "text";
		if (file.status === "loading") return { kind, text: { status: "loading", text: "", truncated: false } };
		if (file.status === "error") return { kind, text: { status: "error", text: "", truncated: false, error: file.error ?? undefined } };
		if (file.binary) return isTextual(current.kind) ? { kind, text: { status: "binary", text: "", truncated: false } } : { kind: "other" };
		if (kind === "markdown") return void this.#fences, { kind, cut: file.truncated, text: { status: "ready", text: file.text, truncated: false, html: renderMarkdown(file.text, { workspaceUrl: workspaceUrlFor(url) }) } };
		// `cut`: the file is larger than is read (2 MB). The page says so, with where the rest is.
		return { kind, cut: file.truncated, text: { status: "ready", text: file.text, truncated: false, lines: kind === "code" ? file.lines : undefined } };
	});

	/** The Markdown on screen, for `highlight`. */
	readonly markdown = $derived(this.current?.kind === "markdown" && this.file?.status === "ready" && !this.file.binary ? this.file.text : null);

	/** The Markdown file on screen, exported: the file itself as `.md`, or its page as a PDF. */
	exportMarkdown(as: "markdown" | "pdf"): void {
		const current = this.current;
		const html = this.preview?.kind === "markdown" ? this.preview.text?.html : undefined;
		if (!current || html === undefined) return;
		const name = current.path.split("/").pop() ?? current.path;
		if (as === "markdown") saveFile(rawFileUrl(this.workspaceId, current.root, current.path), name);
		else void this.#printWhole(html, name, rawFileUrl(this.workspaceId, current.root, current.path));
	}

	/** The PDF holds the whole file: one larger than is read (2 MB) is fetched in full; if that fails, it prints what is shown. */
	async #printWhole(html: string, name: string, url: string): Promise<void> {
		const whole = this.file?.truncated ? await readWholeFile(url).catch(() => null) : null;
		await printMarkdown(whole === null ? html : renderMarkdown(whole, { workspaceUrl: workspaceUrlFor(url) }), name);
	}

	/** Highlights the fenced code of the Markdown on screen; the page calls it when that text changes. */
	async highlight(): Promise<void> {
		const text = this.markdown;
		if (text && (await highlightFences(text))) this.#fences++;
	}

	/** "Add to canvas" is under way for the file on screen. */
	get adding(): boolean {
		const current = this.current;
		return !!current && !!this.files && this.files.busy === this.files.busyKey(current.root, current.path);
	}

	/**
	 * "Add to canvas": a read-only block of the file, linked to its repository, on the board that shows the
	 * repository. A picture or anything else without lines to show is copied to the workspace's files and becomes a
	 * file block, as "Extract" in the repository's explorer does.
	 */
	async addToCanvas(key: string = this.selectedKey): Promise<void> {
		const { slug, path } = splitRepoKey(key);
		const repo = this.repos.find((mount) => mount.repo.slug === slug);
		if (!repo || !path || !this.files) return;
		if (isTextual(previewKind(path)) || mayBeText(path)) await this.files.extractToCanvas({ id: repo.repo.id, slug, title: repo.repo.fullName }, path);
		else await this.files.addToCanvas({ root: { scope: "repo", repo: slug }, path }, { canvas: null });
	}

	/** The row whose "Add to canvas" is under way, for the tree. */
	readonly busyKey = $derived.by((): string | null => {
		const busy = this.files?.busy;
		if (!busy || !this.files) return null;
		for (const root of this.roots) {
			const prefix = this.files.busyKey({ scope: "repo", repo: root.slug }, "");
			if (busy.startsWith(prefix)) return repoKey(root.slug, busy.slice(prefix.length));
		}
		return null;
	});

	// ── Row menu ───────────────────────────────────────────────────────────

	/** The repository a row's key belongs to, and the path inside it; null when it is not in the workspace (any more). */
	row(key: string): { repo: WorkspaceRepo; path: string } | null {
		const { slug, path } = splitRepoKey(key);
		const repo = this.repos.find((mount) => mount.repo.slug === slug);
		return repo ? { repo, path } : null;
	}

	/** Where a row is on GitHub, at the branch the workspace reads. */
	githubUrl(key: string, dir: boolean): string | null {
		const row = this.row(key);
		return row ? githubFileUrl(row.repo.repo.fullName, row.repo.branch || row.repo.repo.defaultBranch, row.path, dir) : null;
	}

	askRemove(slug: string): void {
		const repo = this.repos.find((mount) => mount.repo.slug === slug);
		if (repo) this.removing = { repo, busy: false };
	}

	/**
	 * Takes the repository being confirmed out of the workspace: its reference clone goes, its blocks stay on the
	 * boards. Refused while a project works in it. Returns what to tell the person and whether it went.
	 */
	async confirmRemove(): Promise<{ ok: boolean; text: string } | null> {
		const asked = this.removing;
		if (!asked || asked.busy) return null;
		const name = repoName(asked.repo.repo.fullName);
		this.removing = { ...asked, busy: true };
		try {
			await unwrap(api.DELETE("/v1/workspaces/{ws}/repos/{id}", { params: { path: { ws: this.workspaceId, id: asked.repo.repo.id } } }));
			const slug = asked.repo.repo.slug;
			this.repos = this.repos.filter((mount) => mount.repo.slug !== slug);
			this.#lists.delete(slug);
			for (const key of [...this.open]) if (splitRepoKey(key).slug === slug) this.open.delete(key);
			if (this.selected?.slug === slug) this.selected = null;
			void this.load();
			return { ok: true, text: `Removed ${name} from the workspace` };
		} catch (err) {
			return { ok: false, text: (err as Error)?.message || `${name} could not be removed.` };
		} finally {
			this.removing = null;
		}
	}

	// ── Find a file ────────────────────────────────────────────────────────

	/**
	 * The field was entered or typed in: every place a file can be found in is listed. A repository is listed once
	 * (and again when it changes, see `start`); the workspace's own files again when they changed since.
	 */
	prepare(): void {
		for (const mount of this.repos) void this.#list(mount.repo.slug);
		if (!this.#workspaceStale || this.#listingWorkspace) return;
		this.#listingWorkspace = true;
		this.#workspaceStale = false;
		void unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: this.workspaceId }, query: { scope: "workspace" } } }))
			.then((list) => (this.#workspaceFiles = list.files.filter((file) => !INTERNAL.test(file))))
			// What was listed before stays; nothing listed yet is an empty list, not a wait without end.
			.catch(() => (this.#workspaceFiles ??= []))
			.finally(() => (this.#listingWorkspace = false));
	}

	/** Something was typed into the field. */
	find(query: string): void {
		this.query = query;
		this.prepare();
	}

	/** Something is still being listed: the list of hits is not complete yet. */
	readonly finding = $derived(this.query.trim() !== "" && (this.#workspaceFiles === null || this.repos.some((mount) => (this.#lists.get(mount.repo.slug)?.status ?? "loading") === "loading")));

	/** The files whose name matches, the workspace's own first, then each repository's. */
	readonly hits = $derived.by((): FileFinderGroup[] => {
		const query = this.query;
		if (!query.trim()) return [];
		const groups: FileFinderGroup[] = [{ id: "workspace", title: "Workspace files", hits: rankFiles(fileView.visible(this.#workspaceFiles ?? []), query, HITS_PER_PLACE).map((path) => ({ id: `${WORKSPACE_HIT}${path}`, ...split(path) })) }];
		for (const root of this.roots) {
			const files = this.#shown(root.slug)?.files ?? [];
			groups.push({ id: root.slug, title: repoName(root.fullName), hits: rankFiles(files, query, HITS_PER_PLACE).map((path) => ({ id: `${REPO_HIT}${repoKey(root.slug, path)}`, ...split(path) })) });
		}
		return groups;
	});

	/**
	 * A hit was picked. A repository's file is shown here; for one of the workspace's own the path is returned, and the
	 * page opens it in the editor.
	 */
	pick(id: string): string | null {
		this.query = "";
		if (id.startsWith(REPO_HIT)) {
			this.select(id.slice(REPO_HIT.length));
			return null;
		}
		this.clear();
		return id.slice(WORKSPACE_HIT.length);
	}
}
