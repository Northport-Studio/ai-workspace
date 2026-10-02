import type { Block, CanvasSnapshot } from "@yard/shared/canvas";
import type { HubSocket } from "@yard/shared/realtime";
import type { CanvasState } from "./canvas.svelte.ts";

/** Someone else looking at the same canvas. */
export interface CanvasPerson {
	socketId: string;
	userId: string;
	name: string;
	cursor: { x: number; y: number } | null;
	selection: string[];
}

/**
 * Everything the canvas needs from the page around it. The workspace page
 * implements this; the canvas never reaches for global state itself.
 * Properties are read reactively (implement them as getters over `$state`).
 */
export interface CanvasHost {
	readonly workspaceId: string;
	/** Container slug when this is a container's canvas; null for the workspace canvas. */
	readonly container: string | null;
	/** Collaborative document id: `ws:<workspaceId>` or `ctr:<workspaceId>:<slug>`. */
	readonly docId: string;
	readonly socket: HubSocket;
	/** View-only: the person is a viewer, or the runner is offline. */
	readonly readOnly: boolean;
	/**
	 * The workspace's runner is offline: nothing can be saved. The canvas stops what is in progress, says so when an
	 * edit is tried, and reads its document again so nothing unsaved stays on screen. Absent means "not known": the
	 * canvas then only follows `readOnly`.
	 */
	readonly runnerOffline?: boolean;
	/** Set while the runner is offline: the last synced copy, shown instead of the live document. */
	readonly snapshot: CanvasSnapshot | null;
	readonly user: { id: string; name: string };
	/** Other people on this canvas, for cursors and selection outlines. */
	readonly people: CanvasPerson[];
	/** Announce this person's cursor (canvas coordinates) and selection. Called at most ~10 times a second. */
	sendPresence(cursor: { x: number; y: number } | null, selection: string[]): void;
	/** URL the browser can load a file of this canvas from (images, attachments). `container` reads it from that project instead (a slug). */
	fileUrl(path: string, container?: string): string;
	/** Uploads a file into the workspace and resolves to its path there. */
	upload(file: File, onProgress?: (fraction: number) => void): Promise<{ path: string; size: number }>;
	toast(text: string, tone?: "default" | "error"): void;
	/** "Create spec →" was pressed with these blocks selected or, with `whole`, with nothing selected: then they are every block of the canvas that can be context. */
	createSpec(blocks: Block[], whole?: boolean): void;
	/** A container block was opened. */
	openContainer(containerId: string, slug: string): void;
	/** "Terminal" on a container block. */
	openTerminal(containerSlug: string | null): void;
	/** "Ask AI" on a block: start a chat message about it. */
	askAbout(blockIds: string[]): void;
	/** Lists reusable groups from the org's other workspaces (for the Group setup block). */
	loadContexts(): Promise<{ workspaceName: string; blockId: string; title: string; blocks: unknown[]; notes: Record<string, string> }[]>;
	/** Repositories that can be added to this canvas (for the repository menu). */
	loadRepos(): Promise<RepoOption[]>;
	/**
	 * Mounts a repository in the workspace; resolves to what the repo block needs.
	 * It waits for the clone unless `wait` is false: then it resolves as soon as the
	 * runner has started cloning, and the repo block shows the progress.
	 */
	addRepo(id: string, options?: MountOptions): Promise<MountedRepoInfo>;
	/** Creates a new repository on GitHub and mounts it. Absent when that is not possible. */
	createRepo?(name: string, options?: MountOptions): Promise<MountedRepoInfo>;
	/** Live facts about a container, for its block on the canvas. Null while unknown. */
	containerInfo(containerId: string): ContainerInfo | null;
	/** The selection changed (the chat uses it as context). */
	selectionChanged(blocks: Block[]): void;
	/**
	 * OPTIONAL ADDITION (canvas brief): "Delete…" on a container block. The
	 * host confirms and deletes the container; the canvas never deletes one
	 * itself. When absent the action only points the person at the container.
	 */
	deleteContainer?(containerId: string, slug: string): void;
	/**
	 * Blocks were dropped on a container block. The host has them copied into
	 * the container and the link recorded; it rejects with a readable message.
	 * When absent the canvas only records the link in the document.
	 */
	linkToContainer?(containerId: string, blockIds: string[]): Promise<void>;
	/**
	 * A tile was dragged out of a project's frame onto the workspace canvas and confirmed. The host has the runner
	 * write those blocks of the project's canvas into the workspace (`POST /v1/containers/{id}/sync-back`): a block
	 * linked from the workspace updates its original, one made in the project becomes a new workspace block with the
	 * same id. Rejects with a readable message. When absent, tiles cannot be dragged out.
	 */
	takeFromContainer?(containerId: string, blockIds: string[]): Promise<void>;
	/** "Unlink" on a block of a container canvas: the block leaves the container, its workspace original stays. Rejects with a readable message. */
	unlinkBlock?(blockId: string): Promise<void>;
	/**
	 * OPTIONAL ADDITION (files brief): a canvas was opened on this host. The page's file trees use it to put a
	 * file on the canvas that is on screen. The returned function is called when the canvas goes away.
	 */
	attach?(canvas: CanvasState): () => void;
	/** The drag type a row of a file tree carries. With `dropFile`, such a drag can be dropped on the canvas. */
	readonly fileDragType?: string;
	/** A file row was dropped at this point (canvas coordinates). `payload` is what the tree put on the drag. */
	dropFile?(payload: string, at: { x: number; y: number }): void;
	/** "Open in Files" on an image or file block: shows the file (a path under this canvas's directory) in the Files view. */
	openFile?(path: string): void;
	/** What a chat-log block shows: the container's chat, also after the container is gone. Null while unknown. */
	chatLog?(containerId: string): { messages: number; last: { role: string; text: string }[]; deleted: boolean } | null;
	/**
	 * What a web page says about itself, for a link block (`POST /v1/workspaces/{ws}/link-preview`: the page is read
	 * inside the workspace's box, never by the browser). Resolves to null when there is nothing to show: the page
	 * could not be read, the runner is away, the address is not one. It never rejects and never says anything to the
	 * person. When absent, link blocks keep what they were made with.
	 */
	linkPreview?(url: string): Promise<LinkPreviewInfo | null>;
}

/** What a page says about itself. Every part can be missing. */
export interface LinkPreviewInfo {
	title: string | null;
	description: string | null;
	/** Absolute http(s) address of the page's preview picture. */
	image: string | null;
	/** The site's name, or its host. */
	site: string | null;
}

export interface RepoOption {
	id: string;
	/** `owner/name`. */
	label: string;
	/** One line about it: its description, or its visibility and default branch. */
	description: string;
	private?: boolean;
	/** The repository's own description on GitHub, when it has one. */
	about?: string;
	/** Default branch. */
	branch?: string;
}

/** What a repo block needs to know about a repository mounted in the workspace. */
export interface MountedRepoInfo {
	repoId: string;
	slug: string;
	/** `owner/name`. */
	title: string;
	branch: string;
}

export interface MountOptions {
	/** False: do not wait for the clone to finish. */
	wait?: boolean;
}

export interface ContainerInfo {
	status: "creating" | "draft" | "ready" | "done";
	agentText: string | null;
	needsInput: boolean;
	additions: number;
	deletions: number;
	worktrees: number;
	/** e.g. `spec.md · 2/3 criteria`. */
	specLine: string;
}
