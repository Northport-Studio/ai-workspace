/**
 * The workspace's Files panel beside the sidebar: the workspace home and its repositories as one tree. One folder per
 * board holds the board's docs (`docs/<slug>.md` in the board's directory), its `prototypes/` and its research (the
 * investigation tabs' directories); then `uploads`, the repositories (read-only), monitors and `sources` (the
 * workspace's `contexts/`). Folders are folded and unfolded here; what a row opens is `FileSubject`. One per workspace
 * layout; `start()` follows the runner until its teardown runs.
 */
import type { Block, DocMeta } from "@yard/shared/canvas";
import { docSlugs } from "@yard/shared/canvas";
import type { FileReference, FileTreeNode } from "@yard/shared/ui";
import { SvelteSet } from "svelte/reactivity";
import { homePath, treeRows, type CodeRoot } from "#lib/code/roots.ts";
import { formatBytes } from "#lib/board/board.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { investigationOf } from "#lib/workspace/investigations.ts";
import { relativeTime } from "#lib/workspace/time.ts";
import { projectsLinkedTo } from "#lib/container/project-page.ts";
import { RepoFilesState } from "./repo-files.svelte.ts";
import { fileIcon, repoKey, splitRepoKey } from "./repo-nodes.ts";
import { fileView } from "./view-options.svelte.ts";

/** A file the panel (or a board) opens: where it is, and its path there. */
export interface FileSubject {
	root: CodeRoot;
	path: string;
}

const BOARD = "board:";
const RESEARCH = "research:";
const REPO = "repo:";
const REPOS = "repos:";
const MONITORS = "monitors:";
/** The row under monitors that goes to the Monitors page: monitors are not files. */
export const MONITORS_PAGE = "nav:monitors";
const UPLOADS = "uploads";
const SOURCES = "contexts";

/** A board's directory in the home: the first tab of the first board is the home itself, another tab `sheets/<id>/`. */
const sheetDir = (sheetId: string | null | undefined): string => (sheetId ? `sheets/${sheetId}/` : "");

export class FilesPanelState {
	query = $state("");
	/** Folders folded or unfolded by hand, against how they start (the board on screen, uploads and the repositories open). */
	readonly #flipped = new SvelteSet<string>();
	readonly repos: RepoFilesState;

	constructor(private readonly session: WorkspaceSession) {
		this.repos = new RepoFilesState(session.workspace!.id, session.files);
	}

	get #tree() {
		return this.session.files.tree({ scope: "workspace" });
	}

	/** Lists the home and the repositories, and follows them. */
	start(): () => void {
		const stopTree = this.#tree.use();
		const stopRepos = this.repos.start();
		return () => {
			stopTree();
			stopRepos();
		};
	}

	get listing(): boolean {
		return this.#tree.listing;
	}

	get error(): string | null {
		return this.#tree.error;
	}

	/** The board whose folder starts open: the one on screen, else the first. */
	get #boardOnScreen(): string | undefined {
		const sheets = this.session.sheets;
		return (this.session.board ? sheets?.boardOf(this.session.sheetId)?.id : undefined) ?? sheets?.firstBoard?.id;
	}

	#startsOpen(key: string): boolean {
		return key === UPLOADS || key === REPOS || key === `${BOARD}${this.#boardOnScreen}`;
	}

	isOpen(key: string): boolean {
		if (this.query.trim()) return true;
		return this.#startsOpen(key) !== this.#flipped.has(key);
	}

	/** A folder's row was pressed. A repository's folders are listed the first time they open. */
	toggle(key: string): void {
		if (key.startsWith(REPO)) return this.repos.toggle(key.slice(REPO.length));
		if (!this.#flipped.delete(key)) this.#flipped.add(key);
	}

	/** What a file row opens, or null for a folder or a note. */
	subject(key: string): FileSubject | null {
		if (key.startsWith(REPO)) {
			const { slug, path } = splitRepoKey(key.slice(REPO.length));
			return path ? { root: { scope: "repo", repo: slug }, path } : null;
		}
		if (key.includes(":")) return null;
		return { root: { scope: "workspace" }, path: key };
	}

	/** The row of a file, for the tree's selection. */
	keyOf(subject: FileSubject | null): string {
		if (!subject) return "";
		if (subject.root.scope === "repo") return `${REPO}${repoKey(subject.root.repo ?? "", subject.path)}`;
		return subject.root.scope === "workspace" ? subject.path : "";
	}

	// ── The tree ─────────────────────────────────────────────────────────

	/** The home's files the tree may show: hidden ones only when asked for, never the runner's bookkeeping. */
	readonly #files = $derived(fileView.visible(this.#tree.files));

	/** Files under a directory of the home (`uploads/`), as rows from `depth`, keyed by their path in the home. */
	#under(prefix: string, depth: number, only: (rest: string) => boolean = () => true): FileTreeNode[] {
		const inside = this.#files.filter((file) => file.startsWith(prefix) && only(file.slice(prefix.length))).map((file) => file.slice(prefix.length));
		const rows = treeRows(inside, (dir) => this.isOpen(`${prefix}${dir}`), this.query).rows;
		return rows.map((row) => {
			const path = `${prefix}${row.path}`;
			return row.dir ? { path, name: row.name, depth: depth + row.depth, dir: true, open: row.open } : { path, name: row.name, depth: depth + row.depth, dir: false, icon: fileIcon(path), meta: this.#size(path) };
		});
	}

	#count(prefix: string): number {
		return this.#files.reduce((n, file) => n + (file.startsWith(prefix) ? 1 : 0), 0);
	}

	/** A file's size, where a block of the board on screen knows it. */
	#size(path: string): string | undefined {
		const block = this.#blockOf(path);
		return block?.type === "file" ? formatBytes(block.size) || undefined : undefined;
	}

	#folder(key: string, name: string, depth: number, extra: Partial<FileTreeNode> = {}): FileTreeNode {
		return { path: key, name, depth, dir: true, open: this.isOpen(key), ...extra };
	}

	#boardRows(board: { id: string; name: string }): FileTreeNode[] {
		const sheets = this.session.sheets!;
		const tabs = sheets.tabsOf(board.id);
		const first = tabs.find((tab) => !investigationOf(tab, sheets));
		const dir = sheetDir(first?.id);
		const key = `${BOARD}${board.id}`;
		const q = this.query.trim().toLowerCase();
		const docs = this.#files.filter((file) => file.startsWith(`${dir}docs/`) && !file.slice(`${dir}docs/`.length).includes("/") && (!q || file.toLowerCase().includes(q)));
		const research = tabs.flatMap((tab) => {
			const item = investigationOf(tab, sheets);
			return item ? [{ dir: sheetDir(item.sheetId), title: item.title }] : [];
		});
		const prototypes = this.#under(`${dir}prototypes/`, 2);
		const found = research.map((item) => ({ ...item, rows: this.#under(item.dir, 3, (rest) => !rest.startsWith("prototypes/")) }));
		// What was filed into the board's library: its Research folder (a write-up per topic, `files/Research/`) beside the
		// investigations, and its other folders (`files/<Folder>/`) under `files`.
		const filedDir = `${dir}files/Research/`;
		const filed = this.#under(filedDir, 2);
		const library = this.#under(`${dir}files/`, 2, (rest) => !rest.startsWith("Research/"));
		if (q && !docs.length && !prototypes.length && !filed.length && !library.length && !found.some((item) => item.rows.length)) return [];
		const rows: FileTreeNode[] = [this.#folder(key, board.name, 0, { tag: "board", icon: "board" })];
		if (!this.isOpen(key)) return rows;
		for (const file of docs) rows.push({ path: file, name: file.slice(`${dir}docs/`.length), depth: 1, dir: false, icon: "file-text" });
		const protoKey = `${dir}prototypes`;
		if (!q || prototypes.length) {
			rows.push(this.#folder(protoKey, "prototypes", 1, { meta: String(this.#count(`${dir}prototypes/`)) }));
			if (this.isOpen(protoKey)) rows.push(...prototypes);
		}
		const researchKey = `${RESEARCH}${board.id}`;
		if (!q || filed.length || found.some((item) => item.rows.length)) {
			const topics = new Set(this.#files.filter((file) => file.startsWith(filedDir)).map((file) => file.slice(filedDir.length).split("/")[0]));
			rows.push(this.#folder(researchKey, "research", 1, { meta: String(research.length + topics.size) }));
			if (this.isOpen(researchKey)) {
				rows.push(...filed);
				for (const item of found) {
					if (q && !item.rows.length) continue;
					const itemKey = item.dir.replace(/\/$/, "");
					rows.push(this.#folder(itemKey, item.title, 2, { icon: "search" }));
					if (this.isOpen(itemKey)) rows.push(...item.rows);
				}
			}
		}
		const libraryKey = `${dir}files`;
		if (library.length) {
			rows.push(this.#folder(libraryKey, "files", 1, { meta: String(this.#count(`${dir}files/`) - this.#count(filedDir)) }));
			if (this.isOpen(libraryKey)) rows.push(...library);
		}
		return rows;
	}

	readonly nodes = $derived.by((): FileTreeNode[] => {
		const q = this.query.trim().toLowerCase();
		const rows: FileTreeNode[] = [];
		for (const board of this.session.sheets?.boards ?? []) rows.push(...this.#boardRows(board));

		const uploads = this.#under(`${UPLOADS}/`, 1);
		if (!q || uploads.length) {
			rows.push(this.#folder(UPLOADS, "uploads", 0, { meta: String(this.#count(`${UPLOADS}/`)) }));
			if (this.isOpen(UPLOADS)) rows.push(...uploads);
		}

		// The repositories: each read-only, unfolding to its files as the Files page lists them.
		const repoRows = this.repos.nodes
			.filter((node) => !q || node.dir || node.note || node.name.toLowerCase().includes(q))
			.map((node): FileTreeNode => ({ ...node, path: `${REPO}${node.path}`, depth: node.depth + 1, ...(node.depth === 0 ? { tag: "read-only", meta: undefined } : {}) }));
		if (!q || repoRows.some((node) => !node.dir && !node.note)) {
			rows.push(this.#folder(REPOS, "repos", 0, { meta: this.repos.loaded && !this.repos.error ? String(this.repos.repos.length) : undefined }));
			if (this.isOpen(REPOS)) {
				if (this.repos.error) rows.push({ path: `${REPOS}error`, name: this.repos.error, depth: 1, dir: false, note: "error" });
				else if (!this.repos.loaded) rows.push({ path: `${REPOS}loading`, name: "Listing repositories…", depth: 1, dir: false, note: "plain" });
				else if (!repoRows.length) rows.push({ path: `${REPOS}none`, name: "No repository is on a board yet.", depth: 1, dir: false, note: "plain" });
				else rows.push(...repoRows);
			}
		}

		if (!q) {
			const count = this.session.monitorsNav?.count;
			rows.push(this.#folder(MONITORS, "monitors", 0, { meta: count ? String(count) : undefined }));
			if (this.isOpen(MONITORS)) rows.push({ path: MONITORS_PAGE, name: "Open Monitors", depth: 1, dir: false, icon: "activity" });
		}

		const sources = this.#under(`${SOURCES}/`, 1);
		if (!q || sources.length) {
			rows.push(this.#folder(SOURCES, "sources", 0, { meta: this.#count(`${SOURCES}/`) ? String(this.#count(`${SOURCES}/`)) : undefined }));
			if (this.isOpen(SOURCES)) rows.push(...(sources.length ? sources : [{ path: `${SOURCES}/none`, name: "Nothing here yet.", depth: 1, dir: false, note: "plain" as const }]));
		}
		return rows;
	});

	// ── What is known about a file ───────────────────────────────────────

	/** The board on screen's block that shows a file of the home. */
	#blockOf(path: string): Block | undefined {
		const board = this.session.board?.board;
		return board?.canvas.blocks.find((block) => (block.type === "file" || block.type === "image") && block.file === path);
	}

	/** The doc of the board on screen whose file this is. */
	#docOf(path: string): DocMeta | undefined {
		const screen = this.session.board;
		if (!screen) return undefined;
		const tab = this.session.sheets?.tabsOf(this.session.sheets.boardOf(this.session.sheetId)?.id ?? "").find((sheet) => !investigationOf(sheet, this.session.sheets));
		const dir = sheetDir(tab?.id);
		const slugs = docSlugs(screen.board.docs);
		return screen.board.docs.find((doc) => `${dir}docs/${slugs.get(doc.id)}.md` === path);
	}

	/** Who added or made it, and when, where the board on screen knows: `added 2 h ago by Henrik`. */
	edited(subject: FileSubject): string | undefined {
		if (subject.root.scope !== "workspace") return undefined;
		const made = this.#docOf(subject.path) ?? this.#blockOf(subject.path);
		if (!made?.createdAt) return undefined;
		const by = made.byId === this.session.user.id ? "you" : made.by;
		return `${this.#docOf(subject.path) ? "created" : "added"} ${relativeTime(made.createdAt)}${by ? ` by ${by}` : ""}`;
	}

	/** The docs that place the file and the projects started from it. */
	refs(subject: FileSubject): FileReference[] {
		if (subject.root.scope !== "workspace") return [];
		const board = this.session.board?.board;
		const block = this.#blockOf(subject.path);
		const docs = board && block ? board.placedIn(block.id).map((doc): FileReference => ({ id: doc.id, label: doc.title || "Untitled", icon: "file-text" })) : [];
		const doc = this.#docOf(subject.path);
		const linked = [...(doc ? projectsLinkedTo(this.session.containers, "doc", doc.id) : []), ...projectsLinkedTo(this.session.containers, "file", subject.path)];
		const projects = [...new Map(linked.map((container) => [container.id, container])).values()].map((container): FileReference => ({ id: container.id, label: container.title || container.slug, icon: "layers" }));
		return [...docs, ...projects];
	}

	/** Where the file is, in words: `Development board · doc “Design 2”`, `ai-workspace · read-only`. */
	where(subject: FileSubject): string {
		if (subject.root.scope === "repo") return `${subject.root.repo} repository · read-only`;
		const path = subject.path;
		if (path.startsWith(`${UPLOADS}/`)) return "Uploads of the workspace";
		if (path.startsWith(`${SOURCES}/`)) return "Sources of the workspace";
		const sheets = this.session.sheets;
		for (const board of sheets?.boards ?? []) {
			for (const tab of sheets!.tabsOf(board.id)) {
				const dir = sheetDir(tab.id);
				if (!path.startsWith(dir) || (!dir && path.startsWith("sheets/"))) continue;
				const item = investigationOf(tab, sheets);
				if (item) return `${board.name} board · research “${item.title}”`;
				if (path.startsWith(`${dir}docs/`)) {
					const doc = this.#docOf(path);
					return `${board.name} board · ${doc ? `doc “${doc.title || "Untitled"}”` : "a doc"}`;
				}
				if (path.startsWith(`${dir}prototypes/`)) return `${board.name} board · prototypes`;
				return `${board.name} board`;
			}
		}
		return FilesPanelState.location(subject);
	}

	/** Where the file is, as a terminal shows it: `~/workspace/docs`. */
	static location(subject: FileSubject): string {
		const full = homePath(subject.root, subject.path);
		return full.slice(0, full.lastIndexOf("/"));
	}

	/** The file's path in the home, as an attachment or a mention carries it: `repos/atlas/README.md`. */
	static homeRelative(subject: FileSubject): string {
		return homePath(subject.root, subject.path).slice("~/workspace/".length);
	}
}
