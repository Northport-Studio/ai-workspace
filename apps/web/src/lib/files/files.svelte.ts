/**
 * What can be done with a file of an open workspace, wherever its tree is
 * shown: put it on a canvas, copy or move it between a project and the
 * workspace, open it in the Files view. One per workspace session
 * (`session.files`); the trees only report what was pressed.
 */
import { SvelteMap } from "svelte/reactivity";
import * as Y from "yjs";
import { addBlock, DEFAULT_WIDTH, docIds, emptySpot, noteFilePath, readBlocks, type Block } from "@yard/shared/canvas";
import { DocProvider } from "@yard/shared/realtime";
import { goto } from "$app/navigation";
import { api, unwrap } from "#lib/api.ts";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import { isImagePath, rootKey, rootLabel, rootQuery, type CodeRoot } from "#lib/code/roots.ts";
import { hub } from "#lib/realtime/hub.ts";
import type { ContainerDto, WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { readFileDrag, type FileRef } from "./drag.ts";
import { FileTreeState } from "./tree.svelte.ts";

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

	/** Canvases that are open in this tab, by project slug ("" for the workspace canvas). */
	readonly #canvases = new SvelteMap<string, CanvasState>();
	/** Files that were copied onto a canvas from elsewhere in this session, so asking again shows the block instead of copying again. */
	readonly #copies = new Map<string, { blockId: string; path: string }>();
	readonly #trees = new Map<string, FileTreeState>();
	#focusTimer: ReturnType<typeof setInterval> | null = null;

	constructor(private readonly session: WorkspaceSession) {}

	get #ws(): string {
		return this.session.workspace?.id ?? "";
	}

	get canEdit(): boolean {
		return this.session.canEdit;
	}

	/** Why nothing can be changed right now, in a sentence; null when it can. */
	get readOnlyReason(): string | null {
		if (this.session.canEdit) return null;
		if (this.session.workspace?.role === "viewer") return "You have view access to this workspace.";
		return this.session.runnerOnline ? "The workspace is not ready." : "The runner is offline.";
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
			found = new FileTreeState(this.#ws, root);
			this.#trees.set(key, found);
		}
		return found;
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

	/** Whether the file has a block on its canvas, as far as this tab knows (the canvas has to be open). Read reactively. */
	onCanvas(root: CodeRoot, path: string): boolean {
		if (root.scope !== "workspace" && root.scope !== "container") return false;
		const live = this.#live(root.scope === "container" ? (root.container ?? null) : null);
		return !!live && blockFor(live.blocks, path) !== null;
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
			return { id: block.id, existing: false };
		} catch {
			return null;
		} finally {
			// The update went out as it was made; leaving the room does not take it back.
			provider.destroy();
			doc.destroy();
		}
	}

	async #sizeOf(root: CodeRoot, path: string): Promise<number | undefined> {
		try {
			return (await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: { ws: this.#ws }, query: { ...rootQuery(root), path } } }))).size;
		} catch {
			return undefined;
		}
	}

	/** A file row was dropped on a canvas (the canvas host calls this with what the drag carried). */
	dropped(canvas: string | null, payload: string, at: { x: number; y: number }): void {
		const ref = readFileDrag(payload);
		if (ref) void this.addToCanvas(ref, { canvas, at });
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
	 * name gets a number. Resolves to the new path, or null after an error toast.
	 */
	async transfer(source: FileRef & { dir?: boolean }, to: CodeRoot, move = false): Promise<string | null> {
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
			session.toast(`${move ? "Moved" : "Copied"} ${name} to ${where} · ${rootLabel(to)}/${result.path}${source.dir ? "/" : ""}`, "default", { label: "Show", run: () => this.showFile(to, result.path, source.dir) });
			// The runner announces the change; the trees on screen do not wait for it.
			this.#trees.get(rootKey(to))?.refresh();
			if (move) this.#trees.get(rootKey(source.root))?.refresh();
			return result.path;
		} catch (err) {
			session.toast(this.#errorText(err, `${name} could not be ${move ? "moved" : "copied"}.`), "error");
			return null;
		} finally {
			if (this.busy === key) this.busy = null;
		}
	}

	#errorText(err: unknown, fallback: string): string {
		const code = (err as { code?: string }).code;
		if (code === "runner_offline") return "The runner is offline. Try again when it is back.";
		if (code === "read_only") return "Reference clones are read-only: files can be copied out of them, not moved.";
		if (code === "not_found") return "That file is not there any more.";
		const message = (err as Error)?.message;
		return message ? `${fallback} ${message}` : fallback;
	}

	// ── The Files view ──────────────────────────────────────────────────

	/** The address of a file (or, with `dir`, a folder) in the Files view of its root. */
	fileHref(root: CodeRoot, path?: string, dir = false): string {
		const session = this.session;
		const query = new URLSearchParams();
		let base = `/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}/files`;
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
