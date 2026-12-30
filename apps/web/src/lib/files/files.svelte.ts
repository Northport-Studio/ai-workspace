/**
 * What can be done with a file of an open workspace, wherever its tree is
 * shown: put it on a canvas, copy or move it between a project and the
 * workspace, open it in the Files view. One per workspace session
 * (`session.files`); the trees only report what was pressed.
 */
import { SvelteMap } from "svelte/reactivity";
import { copyText } from "#lib/format/nav.ts";
import * as Y from "yjs";
import { addBlock, codeHeightFor, connectBlocks, DEFAULT_WIDTH, docIds, emptySpot, noteFilePath, placeNew, readBlocks, readEdges, readSettings, spotBeside, type Block } from "@yard/shared/canvas";
import { DocProvider } from "@yard/shared/realtime";
import { goto } from "$app/navigation";
import { api, unwrap } from "#lib/api.ts";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import { isImagePath, rawFileUrl, rootKey, rootLabel, rootQuery, type CodeRoot } from "#lib/code/roots.ts";
import { worktreeRef, type WorktreeRef } from "#lib/code/code-app.svelte.ts";
import { WorktreeActions } from "#lib/code/worktree-actions.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { WorkspaceLogo } from "#lib/settings/logo.svelte.ts";
import { tabName } from "#lib/state/sheets.svelte.ts";
import type { ContainerDto, WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { uploadFile } from "#lib/uploads.ts";
import { saveFile, saveFolder } from "./download.ts";
import type { FileRef } from "./drag.ts";
import { planTakeFiles, repointFiles, takeDir } from "./take-blocks.ts";
import { fileKey } from "#lib/conflicts/conflicts.svelte.ts";
import { FileTreeState } from "./tree.svelte.ts";

/** What a project's read-only checkout says when something would change it. */
export const READ_ONLY_CHECKOUT = "Read-only checkout. Make it writable from the project's Git tab, or with `yard worktree add <repo>` in its terminal.";

export type { FileRef } from "./drag.ts";

export interface AddToCanvasOptions {
	/**
	 * Which canvas: a project's slug, or null for the workspace canvas. Left
	 * out, it is the canvas of the file's own root: a project's for its files
	 * and worktrees, the workspace's otherwise.
	 */
	canvas?: string | null;
	/** Where on that canvas (canvas coordinates, a drop). Left out, a free place. */
	at?: { x: number; y: number };
	/** No toast: the caller says what happened. */
	quiet?: boolean;
}

/** A read-only block of a repository file, made by "Add to canvas" on the Files page. */
export interface AddedExcerpt {
	blockId: string;
	/** The board tab it is on; null is the workspace canvas, the first tab of the first board. */
	sheetId: string | null;
	/** Nothing was added: the file already had a block there. */
	existing: boolean;
}

export interface AddedFile {
	/** The block that shows the file. */
	blockId: string;
	/** The canvas it is on: a project's slug, or null for the workspace canvas. */
	canvas: string | null;
	/** The path the block points at, under that canvas's directory. */
	path: string;
	/** The file lived somewhere else and was copied into the canvas's `uploads/` first. */
	copied: boolean;
	/** Nothing was added: the file already had a block, which is now selected. */
	existing: boolean;
}

/** At most this many files of a copied folder go on the canvas. */
const MAX_PLACED = 24;
const COPIES_KEY = "yard:copies-to-canvas";

function readCopiesToCanvas(): boolean {
	try {
		return localStorage.getItem(COPIES_KEY) !== "off";
	} catch {
		return true;
	}
}

/** Where copies made for a canvas go, under that canvas's directory. */
const COPY_DIR = "uploads";
const FOCUS_POLL_MS = 100;
const FOCUS_GIVE_UP_MS = 12_000;

const nameOf = (path: string) => path.replace(/\/+$/, "").split("/").pop() || path;
const firstName = (name: string): string => name.trim().split(/\s+/)[0] || "You";

/** The directory a canvas lives in: the workspace home, or a project's own directory. */
export const canvasRoot = (canvas: string | null): CodeRoot => (canvas ? { scope: "container", container: canvas } : { scope: "workspace" });

/** The block that already shows this file: an image or file block that points at it, or the note whose text the file is. */
const blockFor = (blocks: readonly Block[], path: string): Block | null =>
	blocks.find((block) => ((block.type === "image" || block.type === "file") && block.file === path) || (block.type === "note" && noteFilePath(block) === path)) ?? null;

export class WorkspaceFiles {
	/** `<root>|<path>` while something is being done to that file, for the row's busy state. */
	busy = $state<string | null>(null);
	/** Picked rows waiting for "Delete?" to be answered. */
	pendingRemove = $state.raw<{ root: CodeRoot; paths: string[] } | null>(null);
	removing = $state(false);
	/** Copies and moves into the workspace put the files on the workspace canvas too. Remembered on this browser. */
	copiesToCanvas = $state(readCopiesToCanvas());

	/** Canvases that are open in this tab, by project slug ("" for the workspace canvas). */
	readonly #canvases = new SvelteMap<string, CanvasState>();
	/** The blocks of canvases a Files view watches while the canvas itself is not open here (`watchCanvas`). */
	readonly #watched = new SvelteMap<string, readonly Block[]>();
	readonly #watchers = new Map<string, { count: number; stop: () => void }>();
	/** Files that were copied onto a canvas from elsewhere in this session, so asking again shows the block instead of copying again. */
	readonly #copies = new Map<string, { blockId: string; path: string }>();
	readonly #trees = new Map<string, FileTreeState>();
	#focusTimer: ReturnType<typeof setInterval> | null = null;

	/** A project worktree's Rename branch and Remove worktree, asked from its folder's menu (`WorktreeDialog`). */
	readonly worktrees: WorktreeActions;

	constructor(private readonly session: WorkspaceSession) {
		this.worktrees = new WorktreeActions({
			notify: (text, tone) => session.toast(text, tone),
			done: (container) => void session.containerState?.refresh(container.id),
		});
	}

	/** The worktree a folder row is: a project's own checkout `<repo>` at the top of its directory; null otherwise. */
	worktreeAt(root: CodeRoot, path: string): WorktreeRef | null {
		if (root.scope !== "container" || !root.container) return null;
		const top = path.replace(/^\/+|\/+$/g, "");
		if (!top || top.includes("/")) return null;
		const container = this.session.containerState?.bySlug(root.container);
		return container ? worktreeRef(container, top) : null;
	}

	get #ws(): string {
		return this.session.workspace?.id ?? "";
	}

	get canEdit(): boolean {
		return this.session.canEdit;
	}

	/** "Use as workspace logo" on a picture: made small in the browser and set as the workspace's logo. */
	async useAsLogo(root: CodeRoot, path: string): Promise<void> {
		const ws = this.#ws;
		if (!ws) return;
		const logo = new WorkspaceLogo(ws, () => void this.session.refresh());
		if (await logo.fromFile(rawFileUrl(ws, root, path), path)) this.session.toast(`${path.split("/").pop()} is now the workspace's logo.`);
		else this.session.toast(logo.error ?? "The logo could not be changed.", "error");
	}

	/** Why nothing can be changed right now, in a sentence; null when it can. */
	get readOnlyReason(): string | null {
		if (this.session.canEdit) return null;
		if (this.session.workspace?.role === "viewer") return "You have view access to this workspace.";
		return this.session.runnerOnline ? "The workspace is not ready." : "The computer is offline.";
	}

	dispose(): void {
		if (this.#focusTimer) clearInterval(this.#focusTimer);
		this.#focusTimer = null;
		this.#canvases.clear();
	}

	// ── Trees ───────────────────────────────────────────────────────────

	/** The tree of a root, shared by whatever shows it, so open folders survive a change of page. */
	tree(root: CodeRoot): FileTreeState {
		const key = rootKey(root);
		let found = this.#trees.get(key);
		if (!found) {
			found = new FileTreeState(this.#ws, root, (path) => this.conflicted(root, path));
			this.#trees.set(key, found);
		}
		return found;
	}

	/** Whether a file has an open conflict. Only the workspace's and a project's own files have them (worktrees have git for that). */
	conflicted(root: CodeRoot, path: string): boolean {
		const where = root.scope === "workspace" ? null : root.scope === "container" ? (root.container ?? null) : undefined;
		return where !== undefined && !!this.session.conflicts?.byFile.has(fileKey(where, path));
	}

	busyKey(root: CodeRoot, path: string): string {
		return `${rootKey(root)}|${path}`;
	}

	/** Projects a workspace file can be copied or moved into: the open ones whose directory exists. */
	get projects(): ContainerDto[] {
		return this.session.containers.filter((container) => !container.closedAt);
	}

	projectTitle(slug: string): string {
		return this.session.containerState?.bySlug(slug)?.title ?? slug;
	}

	// ── Canvases ────────────────────────────────────────────────────────

	/** A canvas opened in this tab (the canvas host calls this). Returns the release. */
	attach(container: string | null, canvas: CanvasState): () => void {
		const key = container ?? "";
		this.#canvases.set(key, canvas);
		return () => {
			if (this.#canvases.get(key) === canvas) this.#canvases.delete(key);
		};
	}

	#live(container: string | null): CanvasState | null {
		return this.#canvases.get(container ?? "") ?? null;
	}

	/** The canvas (a project's slug, or null for the workspace's) when it is open in this tab. */
	liveCanvas(container: string | null): CanvasState | null {
		return this.#live(container);
	}

	/** The canvas a file of this root belongs beside: its project's, or the workspace's. A reference clone goes with the canvas on screen. */
	canvasFor(root: CodeRoot): string | null {
		if (root.scope === "container" || root.scope === "worktree") return root.container ?? null;
		if (root.scope === "repo") return this.session.openContainerDto?.slug ?? null;
		return null;
	}

	/** Whether the canvas (a project's slug, or null for the workspace's) is on screen right now. */
	canvasVisible(container: string | null): boolean {
		if (!this.#live(container) || this.session.view !== (container ?? "canvas")) return false;
		// A project's page can be on another tab, or showing its spec where the two do not fit side by side.
		return typeof document !== "undefined" && document.querySelector("[data-canvas]") !== null;
	}

	/** Whether the file has a block on its canvas: the open one, or the one a Files view watches (`watchCanvas`). Read reactively. */
	onCanvas(root: CodeRoot, path: string): boolean {
		if (root.scope !== "workspace" && root.scope !== "container") return false;
		const canvas = root.scope === "container" ? (root.container ?? null) : null;
		const blocks = this.#live(canvas)?.blocks ?? this.#watched.get(canvas ?? "");
		return !!blocks && blockFor(blocks, path) !== null;
	}

	/**
	 * Follows the blocks of a root's canvas while it is not open in this tab (the Files tab shows instead of it), so
	 * `onCanvas` can still mark the files that are on it. Returns what stops following; the document is left when the
	 * last view that follows it stops.
	 */
	watchCanvas(root: CodeRoot): () => void {
		if (root.scope !== "workspace" && root.scope !== "container") return () => {};
		const key = root.scope === "container" ? (root.container ?? "") : "";
		const unwatch = () => {
			const watcher = this.#watchers.get(key);
			if (!watcher || --watcher.count > 0) return;
			watcher.stop();
			this.#watchers.delete(key);
			this.#watched.delete(key);
		};
		const found = this.#watchers.get(key);
		if (found) {
			found.count += 1;
			return unwatch;
		}
		const doc = new Y.Doc();
		const provider = new DocProvider(hub, key ? docIds.container(this.#ws, key) : docIds.workspace(this.#ws), doc);
		const read = () => this.#watched.set(key, readBlocks(doc));
		doc.on("update", read);
		this.#watchers.set(key, {
			count: 1,
			stop: () => {
				doc.off("update", read);
				provider.destroy();
				doc.destroy();
			},
		});
		void provider.whenSynced().then(read, () => {});
		return unwatch;
	}

	canvasName(container: string | null): string {
		return container ? `the canvas of ${this.projectTitle(container)}` : "the workspace canvas";
	}

	/**
	 * Puts a file on a canvas: an image block for an image, a file block
	 * otherwise. A file that lives in the canvas's own directory is
	 * referenced where it is; one from elsewhere (another project, a worktree,
	 * a reference clone, the workspace for a project's canvas) is copied into
	 * the canvas's `uploads/` first and the copy is referenced, so the block
	 * survives the place it came from. A file that is already on the canvas is
	 * selected instead of added twice. Works whether or not the canvas is on
	 * screen; when it is not, the toast offers "Show on canvas".
	 *
	 * Resolves to what was done, or null after an error toast.
	 */
	async addToCanvas(source: FileRef, options: AddToCanvasOptions = {}): Promise<AddedFile | null> {
		const session = this.session;
		const say = (text: string, tone: "default" | "error" = "default", action?: { label: string; run: () => void }) => {
			if (!options.quiet || tone === "error") session.toast(text, tone, action);
		};
		if (!session.canEdit) {
			say(`${this.readOnlyReason ?? "Read-only."} Nothing can be added to the canvas.`, "error");
			return null;
		}
		const canvas = options.canvas !== undefined ? options.canvas : this.canvasFor(source.root);
		const home = canvasRoot(canvas);
		const name = nameOf(source.path);
		const key = this.busyKey(source.root, source.path);
		if (this.busy === key) return null;
		this.busy = key;
		try {
			let path = source.path;
			let copied = false;
			if (rootKey(home) !== rootKey(rootQuery(source.root))) {
				// Copied here before, and the block is still there: show it.
				const copyKey = `${canvas ?? ""}|${key}`;
				const before = this.#copies.get(copyKey);
				const live = this.#live(canvas);
				if (before && live?.byId.has(before.blockId)) {
					live.focusBlock(before.blockId);
					const again: AddedFile = { blockId: before.blockId, canvas, path: before.path, copied: false, existing: true };
					this.#report(again, name, say);
					return again;
				}
				const result = await unwrap(api.POST("/v1/workspaces/{ws}/fs/transfer", { params: { path: { ws: this.#ws } }, body: { from: { ...rootQuery(source.root), path: source.path }, to: rootQuery(home), dir: COPY_DIR, move: false } }));
				path = result.path;
				copied = true;
				const block = await this.#place(canvas, path, options.at);
				if (!block) return this.#failed(say);
				this.#copies.set(copyKey, { blockId: block.id, path });
				const added: AddedFile = { blockId: block.id, canvas, path, copied, existing: false };
				this.#report(added, name, say);
				return added;
			}
			const block = await this.#place(canvas, path, options.at);
			if (!block) return this.#failed(say);
			const added: AddedFile = { blockId: block.id, canvas, path, copied, existing: block.existing };
			this.#report(added, name, say);
			return added;
		} catch (err) {
			say(this.#errorText(err, `${name} could not be added to the canvas.`), "error");
			return null;
		} finally {
			if (this.busy === key) this.busy = null;
		}
	}

	#failed(say: (text: string, tone: "error") => void): null {
		say("The canvas could not be changed. Try again once it has loaded.", "error");
		return null;
	}

	#report(added: AddedFile, name: string, say: (text: string, tone?: "default" | "error", action?: { label: string; run: () => void }) => void): void {
		const where = this.canvasName(added.canvas);
		const visible = this.canvasVisible(added.canvas);
		const show = visible ? undefined : { label: "Show on canvas", run: () => this.showOnCanvas(added.canvas, added.blockId) };
		if (added.existing) say(`${name} is already on ${where}`, "default", show);
		else if (added.copied) say(`Copied to ${rootLabel(canvasRoot(added.canvas))}/${added.path} and added to ${where}`, "default", show);
		else if (!visible) say(`Added ${name} to ${where}`, "default", show);
	}

	/** Adds the block (or finds the one that is there) on the open canvas, or on the document when the canvas is not open in this tab. */
	async #place(canvas: string | null, path: string, at?: { x: number; y: number }): Promise<{ id: string; existing: boolean } | null> {
		const image = isImagePath(path);
		const size = image ? undefined : await this.#sizeOf(canvasRoot(canvas), path);
		const live = this.#live(canvas);
		if (live) {
			// A note's own markdown file: the note is its block.
			const note = blockFor(live.blocks, path);
			if (note?.type === "note") {
				live.focusBlock(note.id);
				return { id: note.id, existing: true };
			}
			const before = live.fileBlock(path);
			const block = live.addFileBlock({ path, image, size }, at);
			return block ? { id: block.id, existing: before?.id === block.id } : null;
		}
		return this.#placeOffscreen(canvas, { path, image, size });
	}

	/** The canvas is not open here: join its document for as long as it takes to add the block. */
	async #placeOffscreen(canvas: string | null, file: { path: string; image: boolean; size?: number }): Promise<{ id: string; existing: boolean } | null> {
		const doc = new Y.Doc();
		const provider = new DocProvider(hub, canvas ? docIds.container(this.#ws, canvas) : docIds.workspace(this.#ws), doc);
		try {
			await provider.whenSynced();
			const blocks = readBlocks(doc);
			const existing = blockFor(blocks, file.path);
			if (existing) return { id: existing.id, existing: true };
			const type = file.image ? "image" : "file";
			const spot = emptySpot(blocks, DEFAULT_WIDTH[type], file.image ? 165 : 84);
			const title = nameOf(file.path);
			const by = firstName(this.session.user.name);
			const block: Block = addBlock(doc, file.image ? { type: "image", x: spot.x, y: spot.y, title, file: file.path, by } : { type: "file", x: spot.x, y: spot.y, title, file: file.path, size: file.size, by }, "files");
			// A Files view of this tab following the same canvas (`watchCanvas`) is not sent this tab's own update back: it marks the file now.
			const key = canvas ?? "";
			if (this.#watchers.has(key)) this.#watched.set(key, readBlocks(doc));
			return { id: block.id, existing: false };
		} catch {
			return null;
		} finally {
			// The update went out as it was made; leaving the room does not take it back.
			provider.destroy();
			doc.destroy();
		}
	}

	/**
	 * "Add to canvas" on a file of a repository, from the Files page: a read-only code block of the whole file, linked
	 * to the repository, as "Extract this file" in the repository's explorer makes (`CanvasState.extractCode`) and
	 * `yard-canvas extract` does for an agent. Nothing is copied: the block reads the repository, on the branch the
	 * workspace has it at. It goes beside the repository's block, on the board tab that has one; a repository no tab
	 * this person can change shows gets its block on the first tab they can change, naming the repository itself.
	 * A file that already has such a block is not added twice. Resolves to what was done, or null after an error toast.
	 */
	async extractToCanvas(repo: { id: string; slug: string; title: string }, path: string): Promise<AddedExcerpt | null> {
		const session = this.session;
		const name = nameOf(path);
		if (!session.canEdit) {
			session.toast(`${this.readOnlyReason ?? "Read-only."} Nothing can be added to the canvas.`, "error");
			return null;
		}
		const key = this.busyKey({ scope: "repo", repo: repo.slug }, path);
		if (this.busy === key) return null;
		this.busy = key;
		// The tabs this person may change (an investigation's tab is its agent's); before the list is read, the workspace canvas.
		const listed = (session.sheets?.items ?? []).filter((sheet) => sheet.role !== "viewer" && sheet.kind === "tab").map((sheet) => ({ id: sheet.id, docId: sheet.docId, name: tabName(sheet) }));
		const tabs = listed.length || session.sheets?.loaded ? listed : [{ id: null, docId: docIds.workspace(this.#ws), name: tabName({ id: null, name: "" }) }];
		const rooms = tabs.map((tab) => {
			const doc = new Y.Doc();
			return { tab, doc, provider: new DocProvider(hub, tab.docId, doc), blocks: null as Block[] | null };
		});
		try {
			await Promise.all(rooms.map((room) => room.provider.whenSynced().then(() => void (room.blocks = readBlocks(room.doc)), () => {})));
			const isRepo = (block: Block) => block.type === "repo" && block.repoId === repo.id;
			const room = rooms.find((candidate) => candidate.blocks?.some(isRepo)) ?? rooms.find((candidate) => candidate.blocks);
			if (!room?.blocks) {
				session.toast(tabs.length ? "The canvas could not be changed. Try again once it has loaded." : "You have view access to every canvas of this workspace. Nothing can be added to the canvas.", "error");
				return null;
			}
			const blocks = room.blocks;
			const anchor = blocks.find(isRepo);
			const same = blocks.find((block) => block.type === "code" && block.path === path && block.from === undefined && (anchor ? block.repoBlockId === anchor.id : !block.repoBlockId && block.repo === repo.slug));
			const where = tabs.length > 1 ? `the ${room.tab.name} tab` : "the canvas";
			const show = (blockId: string) => ({ label: "Show on canvas", run: () => this.#showOnSheet(room.tab.id, blockId) });
			if (same) {
				session.toast(`${name} is already on ${where}`, "default", show(same.id));
				return { blockId: same.id, sheetId: room.tab.id, existing: true };
			}
			const w = DEFAULT_WIDTH.code;
			const h = codeHeightFor();
			const layout = readSettings(room.doc).layout;
			const spot = !anchor ? placeNew(blocks, w, h, layout) : layout === "free" ? spotBeside(blocks, anchor, w, h) : placeNew(blocks, w, h, layout, { near: { x: anchor.x + anchor.w + 40, y: anchor.y } });
			const block = addBlock(
				room.doc,
				{ type: "code", x: spot.x, y: spot.y, repoBlockId: anchor?.id ?? "", repoId: repo.id, ...(anchor ? {} : { repo: repo.slug }), path, by: firstName(session.user.name), byId: session.user.id },
				"files",
			);
			session.toast(`Added ${name} to ${where}, read-only`, "default", show(block.id));
			return { blockId: block.id, sheetId: room.tab.id, existing: false };
		} catch (err) {
			session.toast(this.#errorText(err, `${name} could not be added to the canvas.`), "error");
			return null;
		} finally {
			// The update went out as it was made; leaving the rooms does not take it back.
			for (const room of rooms) {
				room.provider.destroy();
				room.doc.destroy();
			}
			if (this.busy === key) this.busy = null;
		}
	}

	/**
	 * A file dropped on a canvas's row in the sidebar, or on a prototype's: it goes on that canvas (the prototype's own
	 * document for a prototype), without opening it. A workspace file is an image or file block of where it is (the
	 * workspace's documents read the workspace's files); a repository file is a read-only code block of the
	 * repository, as "Add to canvas" makes it. With `linkTo` (a prototype) the block is connected to it, so its agent
	 * reads the file as context. A file that is there already is not added twice. Resolves to whether it was done.
	 */
	async addToSheet(source: { path: string; repo?: { id: string; slug: string } }, sheetId: string | null, options: { title: string; linkTo?: string }): Promise<boolean> {
		const session = this.session;
		const name = nameOf(source.path);
		if (!session.canEdit) {
			session.toast(`${this.readOnlyReason ?? "Read-only."} Nothing can be added.`, "error");
			return false;
		}
		const docId = sheetId ? session.sheets?.byId(sheetId)?.docId : docIds.workspace(this.#ws);
		if (!docId) {
			session.toast(`${options.title} could not be found.`, "error");
			return false;
		}
		const image = isImagePath(source.path);
		const size = source.repo || image ? undefined : await this.#sizeOf({ scope: "workspace" }, source.path);
		const doc = new Y.Doc();
		const provider = new DocProvider(hub, docId, doc);
		try {
			await provider.whenSynced();
			const blocks = readBlocks(doc);
			const by = { by: firstName(session.user.name), byId: session.user.id };
			const repo = source.repo;
			let block = repo ? blocks.find((b) => b.type === "code" && b.repoId === repo.id && b.path === source.path && b.from === undefined) : blockFor(blocks, source.path);
			const existing = !!block && (!options.linkTo || readEdges(doc).some((e) => (e.from === block!.id && e.to === options.linkTo) || (e.to === block!.id && e.from === options.linkTo)));
			if (!block) {
				const type = repo ? "code" : image ? "image" : "file";
				const h = repo ? codeHeightFor() : image ? 165 : 84;
				const anchor = options.linkTo ? blocks.find((b) => b.id === options.linkTo) : undefined;
				const spot = anchor ? spotBeside(blocks, anchor, DEFAULT_WIDTH[type], h) : emptySpot(blocks, DEFAULT_WIDTH[type], h);
				block = addBlock(
					doc,
					repo
						? { type: "code", x: spot.x, y: spot.y, repoBlockId: "", repoId: repo.id, repo: repo.slug, path: source.path, ...by }
						: image
							? { type: "image", x: spot.x, y: spot.y, title: name, file: source.path, by: by.by }
							: { type: "file", x: spot.x, y: spot.y, title: name, file: source.path, size, by: by.by },
					"files",
				);
			}
			if (options.linkTo && !connectBlocks(doc, block.id, options.linkTo, by, "files")) {
				session.toast(`${options.title} could not be found.`, "error");
				return false;
			}
			const id = block.id;
			const show = { label: "Show", run: () => this.#showOnSheet(sheetId, id) };
			session.toast(existing ? `${name} is already on ${options.title}` : `Added ${name} to ${options.title}`, "default", show);
			return true;
		} catch (err) {
			session.toast(this.#errorText(err, `${name} could not be added to ${options.title}.`), "error");
			return false;
		} finally {
			// The update went out as it was made; leaving the room does not take it back.
			provider.destroy();
			doc.destroy();
		}
	}

	/** Goes to a tab of the workspace's boards and selects the block there, once that tab has it. */
	#showOnSheet(sheetId: string | null, blockId: string): void {
		const session = this.session;
		session.showOnCanvasLater(blockId);
		void goto(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}${sheetId ? `/canvases/${encodeURIComponent(sheetId)}` : ""}`);
	}

	async #sizeOf(root: CodeRoot, path: string): Promise<number | undefined> {
		try {
			return (await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: { ws: this.#ws }, query: { ...rootQuery(root), path } } }))).size;
		} catch {
			return undefined;
		}
	}

	/** Goes to the canvas and selects the block there, bringing it into view. */
	showOnCanvas(canvas: string | null, blockId: string): void {
		if (!canvas) return this.session.showOnCanvas(blockId);
		void goto(this.session.containerHref(canvas));
		if (this.#focusTimer) clearInterval(this.#focusTimer);
		const started = Date.now();
		// The project's canvas may still be opening, or hidden behind another tab of its page.
		this.#focusTimer = setInterval(() => {
			const live = this.#live(canvas);
			const ready = !!live && live.sync === "synced" && live.size.w > 0 && live.byId.has(blockId) && this.canvasVisible(canvas);
			if (ready) live.focusBlock(blockId);
			if (ready || Date.now() - started > FOCUS_GIVE_UP_MS) {
				if (this.#focusTimer) clearInterval(this.#focusTimer);
				this.#focusTimer = null;
			}
		}, FOCUS_POLL_MS);
	}

	// ── Between a project and the workspace ─────────────────────────────

	/** Whether a file or directory of this root may be taken away from it: not out of a worktree or a reference clone. */
	canMoveFrom(root: CodeRoot): boolean {
		return root.scope === "workspace" || root.scope === "container";
	}

	/**
	 * Copies (or moves) a file or a directory into the workspace or a project.
	 * It lands in the destination's `uploads/` and never overwrites: a taken
	 * name gets a number. What goes into the workspace is also put on the
	 * workspace canvas, unless `toCanvas` (or the menu's remembered choice,
	 * `copiesToCanvas`) says not to; a folder puts its files there. Resolves to
	 * the new path, or null after an error toast.
	 */
	async transfer(source: FileRef & { dir?: boolean }, to: CodeRoot, move = false, options: { toCanvas?: boolean } = {}): Promise<string | null> {
		const session = this.session;
		const name = nameOf(source.path);
		if (!session.canEdit) {
			session.toast(`${this.readOnlyReason ?? "Read-only."} Files cannot be ${move ? "moved" : "copied"}.`, "error");
			return null;
		}
		const key = this.busyKey(source.root, source.path);
		this.busy = key;
		try {
			const result = await unwrap(api.POST("/v1/workspaces/{ws}/fs/transfer", { params: { path: { ws: this.#ws } }, body: { from: { ...rootQuery(source.root), path: source.path }, to: rootQuery(to), move } }));
			const where = to.scope === "workspace" ? "the workspace" : this.projectTitle(to.container ?? "");
			const said = `${move ? "Moved" : "Copied"} ${name} to ${where} (${rootLabel(to)}/${result.path}${source.dir ? "/" : ""})`;
			// The runner announces the change; the trees on screen do not wait for it.
			this.#trees.get(rootKey(to))?.refresh();
			if (move) this.#trees.get(rootKey(source.root))?.refresh();
			const place = to.scope === "workspace" && (options.toCanvas ?? this.copiesToCanvas);
			const placed = place ? await this.#placeInWorkspace(result.path, !!source.dir) : null;
			if (placed && placed.added > 0) {
				const blockId = placed.last!;
				const count = placed.added === 1 ? (source.dir ? "its file" : "it") : `${placed.added} files`;
				session.toast(`${said} and added ${count} to the workspace canvas${placed.left ? ` (${placed.left} more are in Files)` : ""}`, "default", { label: "Show on canvas", run: () => this.showOnCanvas(null, blockId) });
			} else session.toast(said, "default", { label: "Show", run: () => this.showFile(to, result.path, source.dir) });
			return result.path;
		} catch (err) {
			session.toast(this.#errorText(err, `${name} could not be ${move ? "moved" : "copied"}.`), "error");
			return null;
		} finally {
			if (this.busy === key) this.busy = null;
		}
	}

	/** Asks before deleting what was picked in a tree. Nothing is asked where nothing can be deleted. */
	askRemove(root: CodeRoot, paths: string[]): void {
		if (paths.length === 0) return;
		const why = this.removeRefusal(root);
		if (why) this.session.toast(why, "error");
		else this.pendingRemove = { root, paths };
	}

	/** Whether this root is a project's read-only checkout of a repository (detached, no branch to commit to). */
	isReadOnlyCheckout(root: CodeRoot): boolean {
		if (root.scope !== "worktree" || !root.container) return false;
		const project = this.session.containerState?.bySlug(root.container);
		return !!project?.repos.some((repo) => repo.slug === root.repo && repo.mode === "readonly");
	}

	/** Why the rows of this root cannot be deleted; null when they can. */
	removeRefusal(root: CodeRoot): string | null {
		if (root.scope === "repo") return "Reference clones are read-only. Make changes in a project.";
		if (this.isReadOnlyCheckout(root)) return READ_ONLY_CHECKOUT;
		return this.readOnlyReason;
	}

	/**
	 * Whether a row is one Yard keeps for itself and the API refuses to delete (see `fs/remove`): its own state, the
	 * reference clones, a project's directory in the workspace, a worktree in a project.
	 */
	isProtected(root: CodeRoot, path: string): boolean {
		const parts = path.replace(/^\/+|\/+$/g, "").split("/");
		const top = parts[0] ?? "";
		if (top === ".yard" || top === ".git" || top === ".archived") return true;
		if (root.scope === "workspace") return top === "repos" || !!this.session.containerState?.bySlug(top);
		if (root.scope === "container" && root.container && parts.length === 1) return !!this.session.containerState?.bySlug(root.container)?.repos.some((repo) => repo.slug === top);
		return false;
	}

	/**
	 * Deletes files and folders of one root; a folder goes with everything in it. `quiet`: no toast says so (the
	 * Files list's Undo toast said it already); `keepalive`: the request outlives the tab closing.
	 */
	async remove(root: CodeRoot, paths: string[], options: { quiet?: boolean; keepalive?: boolean } = {}): Promise<boolean> {
		const session = this.session;
		this.removing = true;
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/fs/remove", { params: { path: { ws: this.#ws }, query: rootQuery(root) }, body: { paths }, ...(options.keepalive ? { keepalive: true } : {}) }));
			const tree = this.#trees.get(rootKey(root));
			tree?.clearSelection();
			// The runner announces the change; the tree on screen does not wait for it. Quiet, the list was hiding
			// them: it is read now, so they do not come back for a moment.
			if (options.quiet) await tree?.load();
			else tree?.refresh();
			if (!options.quiet) session.toast(paths.length === 1 ? `Deleted ${nameOf(paths[0]!)}` : `Deleted ${paths.length} items`);
			return true;
		} catch (err) {
			session.toast(this.#errorText(err, paths.length === 1 ? `${nameOf(paths[0]!)} could not be deleted.` : "The items could not be deleted."), "error");
			return false;
		} finally {
			this.removing = false;
			this.pendingRemove = null;
		}
	}

	/** "Download": saves the file to this computer, under its own name. */
	download(root: CodeRoot, path: string): void {
		saveFile(rawFileUrl(this.#ws, root, path), nameOf(path));
	}

	/** "Download as zip" on a folder: every file under it, zipped here (a project folder with no git, plan 11). */
	async downloadFolder(root: CodeRoot, path: string, name = nameOf(path) || rootLabel(root)): Promise<void> {
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: this.#ws }, query: rootQuery(root) } }));
			const count = await saveFolder(list.files, (p) => rawFileUrl(this.#ws, root, p), name, path.replace(/\/+$/, ""));
			this.session.toast(`Zipped ${count} file${count === 1 ? "" : "s"}${list.truncated ? " (the list was cut short)" : ""}`);
		} catch (err) {
			this.session.toast(err instanceof Error ? err.message : "The folder could not be zipped.", "error");
		}
	}

	/** "Copy path": where the file is in the workspace home, as a terminal or an agent names it. */
	async copyPath(root: CodeRoot, path: string): Promise<void> {
		const inside = path.replace(/\/+$/, "");
		const text = inside ? `${rootLabel(root)}/${inside}` : rootLabel(root);
		if (await copyText(text)) this.session.toast(`Copied ${text}`);
		else this.session.toast("The path could not be copied: this browser does not allow it here.", "error");
	}

	setCopiesToCanvas(on: boolean): void {
		this.copiesToCanvas = on;
		try {
			localStorage.setItem(COPIES_KEY, on ? "on" : "off");
		} catch {
			// Not remembered, then.
		}
	}

	/** Puts a file that just arrived in the workspace (or the files of a folder, the first few) on the workspace canvas. */
	async #placeInWorkspace(path: string, dir: boolean): Promise<{ added: number; last: string | null; left: number }> {
		let paths = [path];
		if (dir) {
			try {
				const { files } = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: this.#ws }, query: { scope: "workspace" } } }));
				paths = files.filter((file) => file.startsWith(`${path}/`)).sort();
			} catch {
				paths = [];
			}
		}
		let added = 0;
		let last: string | null = null;
		for (const file of paths.slice(0, MAX_PLACED)) {
			const block = await this.addToCanvas({ root: { scope: "workspace" }, path: file }, { canvas: null, quiet: true });
			if (block) {
				added++;
				last = block.blockId;
			}
		}
		return { added, last, left: Math.max(0, paths.length - MAX_PLACED) };
	}

	/**
	 * "Take into workspace" on a project's canvas, with the files the blocks point at. The files of blocks made in
	 * the project move into the workspace (`POST …/fs/transfer`, into the same folder, so a path stays the same
	 * when it is free there); those of linked blocks are skipped, the workspace has them. Then the runner writes
	 * the blocks into the workspace (`sync-back`), pointing at the moved files, and the project's blocks whose
	 * files left are linked back from the workspace, so the project still shows them. `blockIds` are the chosen
	 * blocks and everything inside them. Throws with a readable message.
	 */
	async takeBlocks(container: string, containerId: string, blockIds: string[]): Promise<{ moved: number; skipped: number; conflicts: { id: string; path: string }[] }> {
		const ws = this.#ws;
		const live = this.#live(container);
		const members = live ? blockIds.flatMap((id) => live.byId.get(id) ?? []) : [];
		const plan = live ? planTakeFiles(live.doc, members) : { move: [], skip: [] };
		/** Which files each block pointed at before anything moved. */
		const filesBefore = new Map(live ? members.map((block) => [block.id, planTakeFiles(live.doc, [block]).move.map((file) => file.path)]) : []);
		const moved = new Map<string, string>();
		const move = (path: string, dir: string) =>
			unwrap(api.POST("/v1/workspaces/{ws}/fs/transfer", { params: { path: { ws } }, body: { from: { scope: "container", container, path }, to: { scope: "workspace" }, dir, move: true } }));
		for (const file of plan.move) {
			try {
				let result;
				try {
					result = await move(file.path, takeDir(file.path));
				} catch (err) {
					// A folder the workspace cannot have (Yard's own, say): the file goes to `uploads/` instead.
					if ((err as { code?: string }).code !== "invalid_path") throw err;
					result = await move(file.path, "uploads");
				}
				moved.set(file.path, result.path);
			} catch (err) {
				// Gone already (moved by an earlier take): the block keeps pointing where it did.
				if ((err as { code?: string }).code === "not_found") continue;
				const done = moved.size ? `${moved.size} of ${plan.move.length} files moved, then: ` : "";
				throw new Error(`${done}${this.#errorText(err, `${file.title} could not be moved.`)}`);
			}
		}
		// A name that was taken in the workspace got a number: the blocks follow their file there.
		if (live && repointFiles(live.doc, members, moved)) await new Promise((resolve) => setTimeout(resolve, 250));
		// What the workspace changed meanwhile is merged with it; what cannot be merged comes back as conflicts.
		const { conflicts } = await unwrap(api.POST("/v1/containers/{id}/sync-back", { params: { path: { id: containerId } }, body: { blockIds } }));
		if (moved.size > 0 && live) {
			// The project's own copies lost their files to the workspace: they become links to the workspace's blocks
			// (the top of each taken tree, so a group keeps its place and its contents).
			const owns = new Set(members.filter((block) => !block.origin && filesBefore.get(block.id)?.some((path) => moved.has(path))).map((block) => block.id));
			const taken = new Set(blockIds);
			const relink = members.filter((block) => !(block.parent && taken.has(block.parent)) && (owns.has(block.id) || members.some((other) => owns.has(other.id) && this.#inside(live, other, block.id)))).map((block) => block.id);
			if (relink.length) await unwrap(api.POST("/v1/containers/{id}/links", { params: { path: { id: containerId } }, body: { blockIds: relink } }));
		}
		this.#trees.get(rootKey({ scope: "workspace" }))?.refresh();
		this.#trees.get(rootKey({ scope: "container", container }))?.refresh();
		return { moved: moved.size, skipped: plan.skip.length, conflicts: conflicts.flatMap((conflict) => (conflict ? [conflict] : [])) };
	}

	/** Whether `block` lies inside the group `groupId`, however deep. */
	#inside(live: CanvasState, block: Block, groupId: string): boolean {
		for (let parent = block.parent; parent; parent = live.byId.get(parent)?.parent) if (parent === groupId) return true;
		return false;
	}

	#errorText(err: unknown, fallback: string): string {
		const code = (err as { code?: string }).code;
		if (code === "runner_offline") return "The computer is offline. Try again when it is back.";
		if (code === "read_only") return "Reference clones are read-only: files can be copied out of them, not moved.";
		if (code === "not_found") return "That file is not there any more.";
		const message = (err as Error)?.message;
		return message ? `${fallback} ${message}` : fallback;
	}

	// ── The Files view ──────────────────────────────────────────────────

	/** "Upload" on the Files page is under way. */
	uploading = $state(false);

	/**
	 * "Upload" on the Files page: the files go into the workspace's `uploads/`, as a file dropped on a board does, but
	 * no block is made. Resolves to the path of the last one that arrived, or null when none did.
	 */
	async upload(files: readonly File[]): Promise<string | null> {
		const session = this.session;
		if (files.length === 0 || this.uploading) return null;
		if (!session.canEdit) {
			session.toast(`${this.readOnlyReason ?? "Read-only."} Nothing can be uploaded.`, "error");
			return null;
		}
		this.uploading = true;
		let last: string | null = null;
		let arrived = 0;
		try {
			for (const file of files) {
				try {
					last = (await uploadFile(this.#ws, file)).path;
					arrived++;
				} catch (err) {
					session.toast(this.#errorText(err, `${file.name || "The file"} could not be uploaded.`), "error");
				}
			}
			if (last) {
				// The runner announces the change; the trees on screen do not wait for it.
				this.#trees.get(rootKey({ scope: "workspace" }))?.refresh();
				session.toast(arrived === 1 ? `Uploaded ${nameOf(last)} to ${rootLabel({ scope: "workspace" })}/${last}` : `Uploaded ${arrived} files to ${rootLabel({ scope: "workspace" })}/${COPY_DIR}`);
			}
			return last;
		} finally {
			this.uploading = false;
		}
	}

	/** The address of a file (or, with `dir`, a folder) in the Files view of its root. */
	fileHref(root: CodeRoot, path?: string, dir = false): string {
		const session = this.session;
		const query = new URLSearchParams();
		let base = `/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}/everything`;
		if (root.scope === "container" || root.scope === "worktree") {
			base = session.containerHref(root.container ?? "");
			query.set("tab", "files");
			if (root.scope === "worktree" && root.repo) query.set("root", root.repo);
		} else if (root.scope === "repo") query.set("root", `repo:${root.repo}`);
		if (path) query.set(dir ? "dir" : "path", path);
		const text = query.toString();
		return text ? `${base}?${text}` : base;
	}

	/** Opens the Files view on this file. */
	showFile(root: CodeRoot, path?: string, dir = false): void {
		void goto(this.fileHref(root, path, dir));
	}
}
