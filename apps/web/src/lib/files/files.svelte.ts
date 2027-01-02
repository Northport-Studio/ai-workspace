/**
 * What can be done with a file of an open workspace, wherever its tree is
 * shown: open it in the Files view, download it, delete it. One per workspace
 * session (`session.files`); the trees only report what was pressed.
 */
import { SvelteMap } from "svelte/reactivity";
import { copyText } from "#lib/format/nav.ts";
import { plural } from "@yard/shared";
import type { Block } from "@yard/shared/canvas";
import { goto } from "$app/navigation";
import { api, unwrap } from "#lib/api.ts";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import { rawFileUrl, rootKey, rootLabel, rootQuery, type CodeRoot } from "#lib/code/roots.ts";
import { worktreeRef, type WorktreeRef } from "#lib/code/code-app.svelte.ts";
import { WorktreeActions } from "#lib/code/worktree-actions.svelte.ts";
import { WorkspaceLogo } from "#lib/settings/logo.svelte.ts";
import type { RunDto as ContainerDto, ProjectContext } from "#lib/project/project-context.svelte.ts";
import { uploadFile } from "#lib/uploads.ts";
import { saveFile, saveFolder } from "./download.ts";
import { planTakeFiles, repointFiles, takeDir } from "./take-blocks.ts";
import { fileKey } from "#lib/conflicts/conflicts.svelte.ts";
import { FileTreeState } from "./tree.svelte.ts";

const nameOf = (path: string) => path.replace(/\/+$/, "").split("/").pop() || path;

/** What went wrong with a file action, as a sentence that starts with `fallback`. */
function fileErrorText(err: unknown, fallback: string): string {
	const code = (err as { code?: string }).code;
	if (code === "runner_offline") return "The computer is offline. Try again when it is back.";
	if (code === "read_only") return "Reference clones are read-only: files can be copied out of them, not moved.";
	if (code === "not_found") return "That file is not there any more.";
	const message = (err as Error)?.message;
	return message ? `${fallback} ${message}` : fallback;
}

/** What a project's read-only checkout says when something would change it. */
export const READ_ONLY_CHECKOUT = "Read-only checkout. Make it writable from the project's Git tab, or with `yard worktree add <repo>` in its terminal.";

/** Where a file added without a folder goes. */
const COPY_DIR = "uploads";

export class WorkspaceFiles {
	/** `<root>|<path>` while something is being done to that file, for the row's busy state. */
	busy = $state<string | null>(null);
	/** Picked rows waiting for "Delete?" to be answered. */
	pendingRemove = $state.raw<{ root: CodeRoot; paths: string[] } | null>(null);
	removing = $state(false);

	/** Canvases that are open in this tab, by project slug ("" for the workspace canvas). */
	readonly #canvases = new SvelteMap<string, CanvasState>();
	readonly #trees = new Map<string, FileTreeState>();

	/** A project worktree's Rename branch and Remove worktree, asked from its folder's menu (`WorktreeDialog`). */
	readonly worktrees: WorktreeActions;

	constructor(private readonly session: ProjectContext) {
		this.worktrees = new WorktreeActions({
			notify: (text, tone) => session.toast(text, tone),
			done: (container) => void session.runState?.refresh(container.id),
		});
	}

	/** The worktree a folder row is: a project's own checkout `<repo>` at the top of its directory; null otherwise. */
	worktreeAt(root: CodeRoot, path: string): WorktreeRef | null {
		if (root.scope !== "container" || !root.container) return null;
		const top = path.replace(/^\/+|\/+$/g, "");
		if (!top || top.includes("/")) return null;
		const container = this.session.runState?.bySlug(root.container);
		return container ? worktreeRef(container, top) : null;
	}

	get #ws(): string {
		return this.session.project?.id ?? "";
	}

	get canEdit(): boolean {
		return this.session.canEdit;
	}

	/** "Use as project logo" on a picture: made small in the browser and set as the project's logo. */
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
		if (this.session.project?.role === "viewer") return "You have view access to this workspace.";
		return this.session.runnerOnline ? "The workspace is not ready." : "The computer is offline.";
	}

	dispose(): void {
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
		return this.session.runs.filter((container) => !container.closedAt);
	}

	projectTitle(slug: string): string {
		return this.session.runState?.bySlug(slug)?.title ?? slug;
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
		const project = this.session.runState?.bySlug(root.container);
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
		if (root.scope === "workspace") return top === "repos" || !!this.session.runState?.bySlug(top);
		if (root.scope === "container" && root.container && parts.length === 1) return !!this.session.runState?.bySlug(root.container)?.repos.some((repo) => repo.slug === top);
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
			await unwrap(api.POST("/v1/projects/{ws}/fs/remove", { params: { path: { ws: this.#ws }, query: rootQuery(root) }, body: { paths }, ...(options.keepalive ? { keepalive: true } : {}) }));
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
			const list = await unwrap(api.GET("/v1/projects/{ws}/fs/files", { params: { path: { ws: this.#ws }, query: rootQuery(root) } }));
			const count = await saveFolder(list.files, (p) => rawFileUrl(this.#ws, root, p), name, path.replace(/\/+$/, ""));
			this.session.toast(`Zipped ${plural(count, "file")}${list.truncated ? " (the list was cut short)" : ""}`);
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
			unwrap(api.POST("/v1/projects/{ws}/fs/transfer", { params: { path: { ws } }, body: { from: { scope: "container", container, path }, to: { scope: "workspace" }, dir, move: true } }));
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
		return fileErrorText(err, fallback);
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
		let base = `/${session.orgSlug}/w/${session.project?.slug ?? session.slug}/everything`;
		if (root.scope === "container" || root.scope === "worktree") {
			base = session.runHref(root.container ?? "");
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
